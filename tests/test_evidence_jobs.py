"""Exercise checkpoint boundaries with real SQLite state and no network calls."""

import json
import sqlite3
import threading
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from project_api import create_api
from research import jobs
from research.checks import check_claims
from research.tables import page_results


@pytest.fixture
def workspace(tmp_path):
    kb = tmp_path / "papers.json"
    kb.write_text(
        json.dumps(
            [
                dict(
                    doc_id=i,
                    title=i,
                    content="RTE accuracy 85.7% on the dev set.",
                    page_number=4,
                )
                for i in ["a", "b"]
            ]
        )
    )
    db = tmp_path / "research.db"
    settings = SimpleNamespace(snapshot=lambda: ({"default": {"api_key": ""}}, False))

    def open_app():
        client = TestClient(create_api(db, lambda: kb, settings))
        assert client.get("/api/v1/projects").status_code == 200
        return client

    client = open_app()
    return SimpleNamespace(
        client=client,
        db=db,
        restart=open_app,
        kb=client.app.state.papers.path("library"),
    )


BASE = "/api/v1/projects/library/jobs"


def wait_for(client, kind, status):
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        response = client.get(BASE, params={"kind": kind})
        job = response.json()["job"]
        if job and job["status"] == status:
            return job
        time.sleep(0.03)
    pytest.fail("Task did not reach " + status + "; last state: " + str(job))


def test_citation_checks_use_only_local_evidence():
    refs = [{"text": "Accuracy 91.50%. Latency 2 ms."}, {"text": "Accuracy 84%."}]
    result = check_claims(
        "准确率为91.5% [1]。耗时 2 s [1]。分数84% [1]。没有来源。", refs
    )
    assert [r["status"] for r in result] == ["matched", "missing", "missing", "uncited"]
    assert result[1]["missing"] == ["2 s"]
    assert check_claims("84% [2]", refs)[0]["status"] == "matched"


def test_table_geometry_skips_empty_cells_and_preserves_groups():
    def line(y, *words):
        return [
            dict(text=text, x=x, y=y, top=y, bottom=y + 5, x0=x - 5, x1=x + 5)
            for x, text in words
        ]

    page = SimpleNamespace(width=200, height=200)
    rows = [
        line(10, (30, "Method"), (90, "RTE"), (150, "CoLA")),
        line(25, (20, "dev")),
        line(38, (20, "Atlas"), (90, "80.0"), (150, "50.2")),
        line(50, (20, "Blank"), (90, "79.0"), (150, "–")),
        line(65, (20, "test")),
        line(76, (20, "Atlas"), (90, "78.0"), (150, "44.2")),
        line(86, (30, "Table"), (60, "4:"), (90, "GLUE")),
    ]
    hits = list(page_results(page, 3, "CoLA", rows=rows))
    assert [(r["method"], r["value"], r["split"], r["table"]) for r in hits] == [
        ("Atlas", "50.2", "dev", "4"),
        ("Atlas", "44.2", "test", "4"),
    ]
    assert hits[0]["box"] == [0.725, 0.19, 0.775, 0.215]
    assert not list(page_results(page, 3, "CoLA", "unrelated", rows=rows))


def test_matrix_pause_resume_does_not_overwrite_human_edit(workspace, monkeypatch):
    client = workspace.client
    columns = client.get("/api/v1/projects").json()["columns"]
    slow, release = threading.Event(), threading.Event()

    def extract(*args, **kwargs):
        slow.set()
        assert release.wait(timeout=6)
        return {"text": "computed", "mode": "excerpt", "refs": []}

    monkeypatch.setattr(jobs, "answer", extract)
    body = {"kind": "matrix", "docs": ["a"]}
    key = client.post(BASE, json=body).json()["id"]
    assert slow.wait(timeout=4)
    try:
        assert client.post(BASE, json=body).status_code == 409
        assert (
            client.post(BASE + "/" + key, json={"action": "pause"}).status_code == 200
        )
        assert (
            client.post(
                "/api/v1/projects/library/change",
                json=dict(action="edit", key=columns[0]["id"], doc="a", text="manual"),
            ).status_code
            == 200
        )
    finally:
        release.set()
    job = wait_for(client, "matrix", "paused")
    assert len(job["trace"]) == 1 and job["trace"][0]["outcome"] == "skipped"
    # After an interrupted process, the first request must not spend money automatically.
    with sqlite3.connect(client.app.state.conversations.path("library")) as db:
        db.execute("UPDATE research_jobs SET status='running' WHERE id=?", (key,))
    client = workspace.restart()
    assert wait_for(client, "matrix", "paused")["trace"] == job["trace"]
    assert client.post(BASE + "/" + key, json={"action": "resume"}).status_code == 200
    assert len(wait_for(client, "matrix", "done")["trace"]) == 3
    cells = client.get("/api/v1/projects").json()["cells"]["a"]
    assert len(cells) == 3 and cells[columns[0]["id"]]["text"] == "manual"


def test_failure_retries_only_uncommitted_step(workspace, monkeypatch):
    calls = []

    def flaky(*args, **kwargs):
        calls.append(args[3])
        if len(calls) == 2:
            raise RuntimeError("internal fake secret")
        return {"text": "done", "mode": "excerpt", "refs": []}

    monkeypatch.setattr(jobs, "answer", flaky)
    client = workspace.client
    key = client.post(BASE, json={"kind": "matrix", "docs": ["a"]}).json()["id"]
    job = wait_for(client, "matrix", "failed")
    assert len(job["trace"]) == 1 and "secret" not in str(job)
    client.post(BASE + "/" + key, json={"action": "resume"}).raise_for_status()
    wait_for(client, "matrix", "done")
    assert len(calls) == 4 and calls[1] == calls[2] and calls.count(calls[0]) == 1


def test_report_scope_history_and_no_pdf(workspace):
    client = workspace.client
    body = dict(kind="report", docs=["a", "b"], query="RTE")
    pid = client.post("/api/v1/projects", json={"name": "empty"}).json()["id"]
    assert client.post(BASE.replace("library", pid), json=body).status_code == 403
    client.post(BASE, json=body).raise_for_status()
    job = wait_for(client, "report", "done")
    assert len(job["trace"]) == 3
    assert {r["doc"] for r in job["results"][-1]["refs"]} == {"a", "b"}
    assert job["results"][-1]["mode"] == "excerpt"
    assert (
        client.get(
            BASE.replace("library", pid), params={"kind": "report", "key": job["id"]}
        ).json()["job"]
        is None
    )
    client.post(BASE, json=dict(body, kind="tables")).raise_for_status()
    no_pdf = wait_for(client, "tables", "done")
    assert no_pdf["results"][0]["reason"] == "未保存 PDF 原件"
    workspace.kb.write_text("[]")
    assert client.get(BASE, params={"kind": "report"}).json()["history"] == []


def test_cancel_discards_inflight_response(workspace, monkeypatch):
    start, release, finished = threading.Event(), threading.Event(), threading.Event()

    def blocked(*args, **kwargs):
        start.set()
        release.wait(timeout=5)
        finished.set()
        return {"mode": "excerpt", "text": "late", "refs": []}

    monkeypatch.setattr(jobs, "answer", blocked)
    client = workspace.client
    run = client.post(BASE, json={"kind": "matrix", "docs": ["a"]}).json()["id"]
    try:
        assert start.wait(timeout=5)
        client.post(BASE + "/" + run, json={"action": "cancel"}).raise_for_status()
    finally:
        release.set()
    assert finished.wait(timeout=5)
    assert wait_for(client, "matrix", "cancelled")["trace"] == []
    assert client.get("/api/v1/projects").json()["cells"] == {}


def test_report_checks_cited_values_without_a_live_provider(monkeypatch):
    from project_evidence import generate, LLMClient

    settings = SimpleNamespace(
        snapshot=lambda: (
            {"default": {"api_key": "fixture", "model_name": "test"}},
            False,
        )
    )
    refs = [{"text": "Accuracy was 81.5%.", "doc": "a", "page": 1}]

    def reply(*args, **kwargs):
        message = SimpleNamespace(content="准确率为91.5% [1]。")
        return SimpleNamespace(choices=[SimpleNamespace(message=message)])

    monkeypatch.setattr(LLMClient, "chat", reply)
    result = generate(settings, {"a": [{"title": "Atlas"}]}, refs, "准确率是多少？")
    assert result["mode"] == "unverified"
    assert result["checks"][0]["missing"] == ["91.5%"]


def test_chat_job_turns_persist_and_can_be_followed_up(workspace):
    client = workspace.client
    report = dict(
        kind="report", docs=["a", "b"], query="RTE", prompt="生成 RTE 研究报告"
    )
    key = client.post(BASE, json=report).json()["id"]
    wait_for(client, "report", "done")
    for i in range(10):
        client.post(
            BASE, json={**report, "query": f"RTE {i}", "prompt": f"/报告 RTE {i}"}
        )
        wait_for(client, "report", "done")
    result = client.get(BASE, params={"kind": "report", "key": key}).json()
    assert len(result["history"]) == 10
    assert result["job"]["query"] == "RTE"
    messages = client.get("/api/v1/projects").json()["messages"]
    assert messages[0]["question"] == report["prompt"]
    assert messages[0]["id"] == key
    assert messages[0]["kind"] == "report"
    assert client.get(BASE, params={"kind": "tables", "key": key}).json()["job"] is None
    ask = BASE.removesuffix("jobs") + "ask"
    followup = dict(question="准确率是多少？", docs=["b", "a"], followup=key)
    assert client.post(ask, json={**followup, "docs": ["a"]}).status_code == 403
    assert "85.7%" in client.post(ask, json=followup).json()["context"]


def test_chat_matrix_reopens_existing_cells_without_new_work(workspace):
    client = workspace.client
    body = dict(kind="matrix", docs=["a"], prompt="对比实验结果")
    assert client.post(BASE, json={**body, "docs": ["missing"]}).status_code == 403
    assert client.post(BASE, json=body).status_code == 200
    wait_for(client, "matrix", "done")
    before = client.get("/api/v1/projects").json()
    key = client.post(BASE, json=body).json()["id"]
    job = wait_for(client, "matrix", "done")
    assert job["id"] == key and not job["steps"]
    after = client.get("/api/v1/projects").json()
    assert len(after["messages"]) == 2
    assert after["messages"][-1]["id"] == key
    assert after["cells"] == before["cells"]
    assert client.post(BASE, json={**body, "prompt": ""}).status_code == 400


def test_background_is_live_for_report_and_matrix_and_absent_from_jobs(
    workspace, monkeypatch
):
    client = workspace.client
    base = "/api/v1/projects"
    marker = "BACKGROUND_MARKER"
    sid = client.post(
        base + "/spaces", json={"name": "Focus", "background": marker}
    ).json()["id"]
    pid = client.post(
        base, json={"name": "Paper", "docs": ["a"], "space_id": sid}
    ).json()["id"]
    endpoint = base + "/" + pid + "/jobs"
    seen = []

    def capture(*args, **kwargs):
        seen.append(kwargs["background"])
        return {"mode": "model", "text": "ok", "refs": []}

    monkeypatch.setattr(jobs, "generate", capture)
    monkeypatch.setattr(jobs, "answer", capture)
    for kind in ("matrix", "report"):
        client.post(
            endpoint,
            json={
                "docs": ["a"],
                "kind": kind,
                "query": "accuracy",
                "prompt": "analyze",
            },
        ).raise_for_status()
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            job = client.get(endpoint, params={"kind": kind}).json()["job"]
            if job["status"] == "done":
                break
            time.sleep(0.03)
        assert job["status"] == "done" and marker not in str(job)
    assert seen == [marker] * 4
    with sqlite3.connect(client.app.state.conversations.path(pid)) as db:
        assert not db.execute(
            "SELECT id FROM research_jobs WHERE payload LIKE ?", ("%" + marker + "%",)
        ).fetchall()
    client.post(
        base + "/" + pid + "/change", json={"action": "clear_papers"}
    ).raise_for_status()
    assert client.get(endpoint, params={"kind": "matrix"}).json()["history"] == []
    assert client.get(base, params={"project": pid}).json()["cells"] == {}
