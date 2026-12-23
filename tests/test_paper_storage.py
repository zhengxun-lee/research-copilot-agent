"""Physical isolation, one-time migration and scoped question answering."""

import json
import sqlite3
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from ingest.web_import import import_uploaded_pdf
from project_api import create_api, initial
from project_evidence import catalog, managed_pdf
from retrievers.loader import get_chunk_index
from test_pdf_upload import pdf_bytes

BASE = "/api/v1/projects"
settings = SimpleNamespace(snapshot=lambda: ({"default": {"api_key": ""}}, False))


def workspace(tmp_path):
    legacy = tmp_path / "legacy" / "kb.json"
    db = tmp_path / "state" / "projects.sqlite3"
    api = create_api(db, lambda: legacy, settings)
    return TestClient(api), legacy, db


def test_migration_copies_each_scope_and_never_reads_legacy_again(tmp_path):
    client, legacy, db = workspace(tmp_path)
    body = pdf_bytes("Abstract. A study of attention.")
    doc = import_uploaded_pdf(body, "A.pdf", legacy)["document"]
    a, b = "a" * 32, "b" * 32
    db.parent.mkdir(parents=True)
    with sqlite3.connect(db) as conn:
        conn.execute("CREATE TABLE projects(id TEXT PRIMARY KEY, name TEXT, data TEXT)")
        for key in (a, b):
            state = initial()
            state["docs"] = [doc]
            state["notes"] = [{"doc": doc, "text": "keep"}]
            conn.execute("INSERT INTO projects VALUES(?,?,?)", (key, key, json.dumps(state)))

    def get(pid):
        return client.get(BASE, params={"project": pid}).json()

    assert get(a)["notes"][0]["text"] == "keep"
    store = client.app.state.papers
    paths = [legacy, store.path("library"), store.path(a), store.path(b)]
    files = [managed_pdf(k, doc, catalog(k)[doc]) for k in paths]
    assert len({p.stat().st_ino for p in files}) == 4
    for index, pdf in zip(paths, files):
        assert pdf.read_bytes() == body
        assert pdf.parent == index.parent / "uploads"
        assert catalog(index)[doc][0]["source_path"] == str(pdf)
    files[0].unlink()
    legacy.write_text("invalid legacy data")
    client.post(BASE + "/library/change", json={"action": "remove", "doc": doc}).raise_for_status()
    assert not files[1].exists() and not get("library")["docs"]
    assert client.app.state.pdf(a, doc).read_bytes() == body
    client.post(BASE + "/" + a + "/change", json={"action": "clear_papers"}).raise_for_status()
    assert not files[2].exists()
    assert not get(a)["docs"]
    assert client.get("/api/v1/page", params={"project": a, "doc": doc, "page": 1}).status_code == 404
    assert client.get("/api/v1/page", params={"project": b, "doc": doc, "page": 1}).status_code == 200
    client, _, _ = workspace(tmp_path)
    assert get(b)["docs"] == [doc] and not get("library")["docs"] and not get(a)["docs"]
    client.post(BASE + "/" + b + "/change", json={"action": "delete"}).raise_for_status()
    assert not paths[3].parent.exists()


def test_late_upload_cannot_repopulate_cleared_or_deleted_thread(tmp_path):
    client, legacy, _ = workspace(tmp_path)
    pid = client.post(BASE, json={"name": "test"}).json()["id"]
    temp = tmp_path / "staging" / "index.json"
    doc = import_uploaded_pdf(pdf_bytes(), "test.pdf", temp)["document"]
    store = client.app.state.papers
    for action in ("clear_papers", "delete"):
        publish = client.app.state.prepare_import(pid)
        client.post(BASE + "/" + pid + "/change", json={"action": action}).raise_for_status()
        with pytest.raises(ValueError):
            publish(temp, doc)
        if action == "clear_papers":
            assert client.app.state.conversations.path(pid).is_file()
            assert catalog(store.path(pid)) == {}
        else:
            assert not store.path(pid).parent.exists()
    assert not legacy.exists()
    assert client.get(BASE).json()["docs"] == []


def test_copy_and_delete_rollback_on_index_write_error(tmp_path, monkeypatch):
    client, legacy, _ = workspace(tmp_path)
    doc = import_uploaded_pdf(pdf_bytes(), "paper.pdf", legacy)["document"]
    pid = client.post(BASE, json={"name": "test", "docs": [doc]}).json()["id"]
    api = client.app
    pdf = api.state.pdf(pid, doc)

    def fail(*args):
        raise OSError("disk full")

    monkeypatch.setattr("research.papers.save_knowledge_base", fail)
    with pytest.raises(OSError):
        client.post(BASE + "/" + pid + "/change", json={"action": "remove", "doc": doc})
    assert api.state.pdf(pid, doc) == pdf and pdf.is_file()
    assert client.get(BASE, params={"project": pid}).json()["docs"] == [doc]


def test_neighbour_index_cannot_cross_file_boundaries(tmp_path):
    a = tmp_path / "a.json"
    b = tmp_path / "b.json"
    for path in (a, b):
        path.write_text(json.dumps([{"chunk_id": "shared", "content": path.name}]))
    assert get_chunk_index(a)["shared"]["content"] == "a.json"
    assert get_chunk_index(b)["shared"]["content"] == "b.json"
    assert get_chunk_index(tmp_path / "missing.json") == {}
    assert get_chunk_index(a)["shared"]["content"] == "a.json"


def test_migrate_conversation_content_and_jobs_preserves_membership(tmp_path):
    from research import jobs, spaces

    client, _, db = workspace(tmp_path)
    db.parent.mkdir(parents=True)
    ids = ["library", *(f"{i:032x}" for i in range(14))]
    with sqlite3.connect(db) as conn:
        conn.execute("CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT,data TEXT)")
        conn.row_factory = sqlite3.Row
        spaces.setup(conn)
        jobs.setup(conn)
        conn.execute("INSERT INTO research_spaces VALUES('group','test','shared background')")
        for pid in ids:
            data = initial()
            data["messages"] = [{"question": "private-" + pid, "docs": []}]
            data["notes"] = [{"doc": "a", "text": "note-" + pid}]
            data["cells"] = {"a": {"k": {"text": "cell-" + pid}}}
            conn.execute(
                "INSERT INTO projects VALUES(?,?,?)",
                (pid, "title-" + pid, json.dumps(data)),
            )
            if pid != "library":
                spaces.assign(conn, pid, "group")
            conn.execute(
                "INSERT INTO research_jobs VALUES(?,?,?,?,?)",
                (
                    pid,
                    pid,
                    "report",
                    "running",
                    json.dumps({"results": ["result-" + pid]}),
                ),
            )

    result = client.get(BASE, params={"project": ids[1]}).json()
    assert [p["id"] for p in result["projects"]] == ids
    assert all(p["space_id"] == "group" for p in result["projects"][1:])
    with sqlite3.connect(db) as conn:
        assert [r[1] for r in conn.execute("PRAGMA table_info(projects)")] == ["id"]
        assert not conn.execute("SELECT 1 FROM sqlite_master WHERE name='research_jobs'").fetchone()
        assert not conn.execute("PRAGMA foreign_key_check").fetchall()
    for pid in ids:
        path = client.app.state.papers.path(pid).with_name("conversation.sqlite3")
        assert path.stat().st_mode & 0o777 == 0o600
        with sqlite3.connect(path) as conn:
            [(key, title, raw)] = conn.execute("SELECT * FROM conversation")
            data = json.loads(raw)
            assert (key, title) == (pid, "title-" + pid)
            assert data["messages"][0]["question"] == "private-" + pid
            assert data["notes"][0]["text"] == "note-" + pid
            assert data["cells"]["a"]["k"]["text"] == "cell-" + pid
            [(owner, status, payload)] = conn.execute("SELECT project,status,payload FROM research_jobs")
            assert owner == pid and status == "paused"
            assert json.loads(payload)["results"] == ["result-" + pid]
    assert client.post(BASE + "/" + ids[1] + "/change", json={"action": "rename", "text": "renamed"}).is_success
    client, _, _ = workspace(tmp_path)
    assert client.get(BASE).json()["projects"][1]["name"] == "renamed"


def test_migration_failure_rolls_back_before_retry(tmp_path, monkeypatch):
    client, _, db = workspace(tmp_path)
    db.parent.mkdir(parents=True)
    ids = ["a" * 32, "b" * 32]
    with sqlite3.connect(db) as conn:
        conn.execute("CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT,data TEXT)")
        for pid in ids:
            conn.execute("INSERT INTO projects VALUES(?,?,?)", (pid, pid, json.dumps(initial())))
    storage = client.app.state.conversations
    publish = storage._publish

    def interrupt(files, pid, *args):
        if pid == ids[1]:
            raise OSError("disk full")
        return publish(files, pid, *args)

    monkeypatch.setattr(storage, "_publish", interrupt)
    with pytest.raises(OSError):
        client.get(BASE)
    assert all(not storage.path(pid).exists() for pid in ids)
    with sqlite3.connect(db) as conn:
        assert len(conn.execute("SELECT id,name,data FROM projects").fetchall()) == 2
    monkeypatch.setattr(storage, "_publish", publish)
    assert client.get(BASE).is_success
    assert all(storage.path(pid).is_file() for pid in ids)


def test_folder_roundtrip_without_original_catalog(tmp_path):
    import shutil

    client, legacy, db = workspace(tmp_path / "source")
    doc = import_uploaded_pdf(pdf_bytes("Abstract. A study of attention."), "paper.pdf", legacy)["document"]
    pid = client.post(BASE, json={"name": "paper A", "docs": [doc]}).json()["id"]
    root = BASE + "/" + pid
    client.post(root + "/change", json={"action": "note", "doc": doc, "text": "important"}).raise_for_status()
    client.post(root + "/ask", json={"question": "attention"}).raise_for_status()
    state = client.get(BASE, params={"project": pid}).json()
    before = client.app.state.papers.path(pid).parent
    restored, _, _ = workspace(tmp_path / "restored")
    after = restored.app.state.papers.path(pid).parent
    shutil.copytree(before, after)
    loaded = restored.get(BASE, params={"project": pid}).json()
    for key in ("id", "messages", "notes", "columns", "docs", "papers"):
        assert loaded[key] == state[key]
    assert restored.app.state.pdf(pid, doc).parent == after / "uploads"
    assert restored.get(BASE).json()["docs"] == []
    restored.post(root + "/change", json={"action": "delete"}).raise_for_status()
    assert not after.exists() and before.exists()
    assert restored.get(BASE, params={"project": pid}).json()["id"] == "new"
