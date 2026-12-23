"""Exercise the same project HTTP boundary as the browser without a real model."""

import json
from types import SimpleNamespace

import pytest

import project_evidence
import web_app
from project_api import create_api
from test_web_app import _get, _post_json

BASE = "/api/v1/projects"


@pytest.fixture
def projects(tmp_path, monkeypatch, http_server):
    kb = tmp_path / "kb.json"
    chunks = [
        {
            "doc_id": key,
            "title": title,
            "chunk_id": key + "-0",
            "page_number": page,
            "content": f"Method: {title} attention. On the Ada dataset, accuracy was {score}%.",
        }
        for key, title, page, score in [("a", "Atlas", 2, 91.5), ("b", "Boreal", 5, 72)]
    ]
    kb.write_text(json.dumps(chunks))
    profiles = {
        role: {"api_key": "", "model_name": "test"}
        for role in ("default", "simple", "complex")
    }
    settings = SimpleNamespace(snapshot=lambda: (profiles, False))
    db = tmp_path / "local.sqlite3"

    def restart():
        monkeypatch.setattr(
            web_app, "PROJECT_API", create_api(db, lambda: kb, settings)
        )

    restart()
    monkeypatch.setattr(web_app, "KNOWLEDGE_BASE_PATH", str(kb))

    def post(path, data, status=200):
        actual, result = _post_json(http_server, BASE + path, data)
        assert actual == status, result
        return result

    def get(pid="library"):
        return _get(http_server, BASE + "?project=" + pid)[1]

    assert get()["docs"] == ["a", "b"]
    pid = post("", {"name": "实验"})["id"]
    path = "/" + pid
    post(path + "/change", {"action": "add", "doc": "a"})
    return SimpleNamespace(
        post=post, get=get, pid=pid, path=path, profiles=profiles, restart=restart
    )


def test_project_scope_is_enforced_before_retrieval(projects):
    p = projects
    ask = p.path + "/ask"
    p.post(ask, {"docs": [], "question": "accuracy"}, 400)
    p.post(ask, {"docs": ["a", "b"], "question": "accuracy"}, 403)
    p.post(p.path + "/change", {"action": "note", "doc": "b", "text": "wrong"}, 403)
    result = p.post(ask, {"docs": ["a"], "question": "实验结果"})
    assert result["mode"] == "excerpt"
    assert [(r["doc"], r["page"]) for r in result["refs"]] == [("a", 2)]
    assert "Boreal" not in str(result)
    assert p.post(ask, {"docs": ["a"], "question": "unrelatedxyz"})["mode"] == "empty"
    p.post(p.path + "/change", {"action": "add", "doc": "b"})
    result = p.post(ask, {"docs": ["a", "b"], "question": "accuracy"})
    assert {r["doc"] for r in result["refs"]} == {"a", "b"}
    assert not p.get()["messages"]


def test_project_persistence_matrix_and_manual_edits(projects):
    p = projects
    change = p.path + "/change"
    p.post(
        change,
        {"action": "note", "doc": "a", "quote": "Ada", "text": "check", "page": 2},
    )
    p.post(change, {"action": "column", "text": "accuracy"})
    key = p.get(p.pid)["columns"][-1]["id"]
    body = {"column": key, "docs": ["a"]}
    cell = p.post(p.path + "/ask", body)
    assert cell["text"] == "On the Ada dataset, accuracy was 91.5%."
    p.post(change, {"action": "edit", "doc": "a", "key": key, "text": "verified"})
    p.post(p.path + "/ask", {**body, "previous": cell["id"]}, 409)
    p.restart()
    state = p.get(p.pid)
    assert state["cells"]["a"][key]["text"] == "verified"
    assert state["cells"]["a"][key]["refs"][0]["page"] == 2
    assert state["notes"][0]["quote"] == "Ada"
    p.post(change, {"action": "remove", "doc": "a"})
    p.post(change, {"action": "add", "doc": "a"})
    state = p.get(p.pid)
    assert not state["notes"] and not state["cells"]
    assert p.get()["docs"] == ["a", "b"]


def test_project_model_only_receives_selected_sources(projects, monkeypatch):
    p = projects
    p.profiles["default"]["api_key"] = "fixture"
    replies = iter(["accuracy 91.5% [1]", "bad citation [8]", "missing citation"])

    def chat(self, messages, **kwargs):
        payload = json.loads(messages[1]["content"])
        assert [item["论文"] for item in payload["证据"]] == ["Atlas"]
        assert "Boreal" not in str(messages)
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=next(replies)))]
        )

    monkeypatch.setattr(project_evidence.LLMClient, "chat", chat)
    for expected in ["model", "unverified", "unverified"]:
        result = p.post(p.path + "/ask", {"docs": ["a"], "question": "accuracy"})
        assert result["mode"] == expected
        assert "bad citation" not in result["text"]


def test_pdf_only_serves_managed_copies(tmp_path):
    kb = tmp_path / "kb.json"
    name = "a" * 64 + ".pdf"
    key = "upload-" + "a" * 20
    folder = tmp_path / "uploads"
    folder.mkdir()
    external = tmp_path / name
    external.write_bytes(b"private")
    items = [{"source_path": str(external)}]
    assert not project_evidence.managed_pdf(kb, key, items)
    path = folder / name
    path.symlink_to(external)
    assert not project_evidence.managed_pdf(kb, key, items)
    path.unlink()
    path.write_bytes(b"managed")
    assert project_evidence.managed_pdf(kb, key, items) == path
    assert not project_evidence.managed_pdf(kb, "other", items)


def test_project_rejects_other_origins(http_server):
    status, _ = _post_json(
        http_server, BASE, {"name": "x"}, {"Origin": "https://example.invalid"}
    )
    assert status == 403


def test_new_research_threads_only_use_their_own_papers(projects):
    p = projects
    blank = p.get("new")
    assert blank["id"] == "new" and not blank["docs"] and not blank["messages"]
    assert p.get("new")["projects"] == p.get()["projects"]
    other = p.post("", {"name": "B", "docs": ["b", "b"]})["id"]
    assert p.get(other)["docs"] == ["b"]
    assert p.get(p.pid)["docs"] == ["a"]
    p.post("/" + other + "/ask", {"docs": ["a"], "question": "accuracy"}, 403)
    p.post("/" + other + "/jobs", {"docs": ["a"], "kind": "matrix"}, 403)
    p.post("/" + other + "/ask", {"docs": ["b"], "question": "accuracy"})
    assert not p.get(p.pid)["messages"]
    p.post("/" + other + "/change", {"action": "add", "docs": ["a", "unknown"]}, 404)
    assert p.get(other)["docs"] == ["b"]
    p.post("/" + other + "/change", {"action": "add", "docs": ["a", "b"]})
    assert set(p.get(other)["docs"]) == {"a", "b"}
    assert p.get(p.pid)["docs"] == ["a"]


def test_reader_has_no_provider_translation_endpoint(projects, monkeypatch):
    p = projects
    p.profiles["default"]["api_key"] = "local-test"
    monkeypatch.setattr(project_evidence, "LLMClient", lambda **_: pytest.fail("provider called"))
    for scope in (p.path, "/library"):
        p.post(scope + "/translate", {"doc": "a", "text": "Atlas attention."}, 404)
    assert not p.get(p.pid)["messages"]


def test_highlight_offset_survives_restart(projects):
    p = projects
    p.post(
        p.path + "/change",
        {"action": "note", "doc": "a", "quote": "Atlas", "page": 2, "offset": 7},
    )
    p.restart()
    assert p.get(p.pid)["notes"][0]["offset"] == 7


def test_default_conversation_title_follows_first_question_only(projects):
    p = projects

    def create():
        return p.post("", {"name": "source.pdf", "docs": ["a"], "auto_title": True})[
            "id"
        ]

    def title(pid):
        return next(r["name"] for r in p.get(pid)["projects"] if r["id"] == pid)

    pid = create()
    for question in ["研究方法是什么？", "有哪些局限？"]:
        p.post("/" + pid + "/ask", {"docs": ["a"], "question": question})
        assert title(pid) == "研究方法是什么？"
    renamed = create()
    p.post("/" + renamed + "/change", {"action": "rename", "text": "自定研究主题"})
    p.post("/" + renamed + "/ask", {"docs": ["a"], "question": "问题"})
    assert title(renamed) == "自定研究主题"


def test_spaces_group_conversations_without_sharing_papers(projects):
    p = projects
    sid = p.post("/spaces", {"name": "  Vision  ", "background": "Compare thresholds"})[
        "id"
    ]
    p.post(p.path + "/change", {"action": "move", "key": sid})
    sibling = p.post("", {"name": "Second", "space_id": sid, "docs": ["b"]})["id"]
    p.post("", {"name": "Invalid", "space_id": "missing"}, 404)
    p.post("/library/change", {"action": "move", "key": sid}, 400)
    p.post("/" + sibling + "/ask", {"docs": ["a"], "question": "accuracy"}, 403)
    p.post(p.path + "/change", {"action": "move", "key": "missing"}, 404)
    p.restart()
    state = p.get(p.pid)
    assert state["spaces"] == [{"id": sid, "name": "Vision"}]
    assert "Compare thresholds" not in str(state)
    assert {t["id"] for t in state["projects"] if t["space_id"] == sid} == {
        p.pid,
        sibling,
    }
    assert p.get(sibling)["docs"] == ["b"]
    p.post("/spaces/" + sid, {"action": "delete", "name": "Vision"})
    assert p.get(p.pid)["docs"] == ["a"]
    assert p.get(sibling)["docs"] == ["b"]
    assert all(not t["space_id"] for t in p.get()["projects"])
    assert p.get()["spaces"] == []


def test_project_context_is_resolved_once_per_model_call(projects, monkeypatch):
    p = projects
    p.profiles["default"]["api_key"] = "test"
    calls = []

    def chat(self, messages, **kwargs):
        calls.append(messages)
        return SimpleNamespace(
            choices=[
                SimpleNamespace(message=SimpleNamespace(content="accuracy 91.5% [1]"))
            ]
        )

    monkeypatch.setattr(project_evidence.LLMClient, "chat", chat)
    bg = "PROJECT_CONTEXT_version_1"
    sid = p.post("/spaces", {"name": "Test", "background": bg})["id"]
    p.post(p.path + "/change", {"action": "move", "key": sid})
    for _ in range(2):
        p.post(
            p.path + "/ask",
            {"docs": ["a"], "question": "accuracy", "context": "selected text"},
        )
        assert str(calls[-1]).count(bg) == 1
        payload = json.loads(calls[-1][1]["content"])
        assert payload["项目背景"] == bg and payload["上下文"] == "selected text"
    assert bg not in str(p.get(p.pid))
    revised = "PROJECT_CONTEXT_version_2"
    p.post("/spaces/" + sid, {"name": "Renamed", "background": revised})
    key = p.get(p.pid)["columns"][0]["id"]
    p.post(p.path + "/ask", {"docs": ["a"], "column": key, "context": "Atlas"})
    assert (
        len(calls) == 3
        and str(calls[-1]).count(revised) == 1
        and bg not in str(calls[-1])
    )
    p.post(p.path + "/change", {"action": "move", "key": ""})
    p.post(p.path + "/ask", {"docs": ["a"], "question": "accuracy"})
    assert revised not in str(calls[-1]) and "项目背景" not in str(calls[-1])
    p.post("/spaces/" + sid, {"name": "Renamed", "background": ""})
    p.post(p.path + "/change", {"action": "move", "key": sid})
    p.post(p.path + "/ask", {"docs": ["a"], "question": "accuracy"})
    assert revised not in str(calls[-1])


def test_discussion_then_attachment_and_clear_are_thread_local(projects, monkeypatch):
    p = projects
    bg = "space-only-context"
    sid = p.post("/spaces", {"name": "Test", "background": bg})["id"]
    body = {"question": "plan", "space_id": sid}
    p.post("/new/discuss", body, 400)
    p.profiles["default"]["api_key"] = "test"
    calls = []

    def chat(self, messages, **kwargs):
        calls.append(messages)
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content="Response [1]"))]
        )

    monkeypatch.setattr(project_evidence.LLMClient, "chat", chat)
    pid = p.post("/new/discuss", body)["id"]
    path = "/" + pid
    p.post(path + "/discuss", {"question": "continue"})
    assert all(str(call).count(bg) == 1 and "Atlas" not in str(call) for call in calls)
    assert "plan" in str(calls[-1])
    p.post(path + "/change", {"action": "add", "docs": ["a", "b"]})
    p.post(path + "/discuss", {"question": "more ideas"})
    assert str(calls[-1]).count(bg) == 1
    assert "continue" in str(calls[-1]) and "Atlas" not in str(calls[-1])
    p.post(path + "/ask", {"docs": ["a"], "question": "accuracy"})
    p.post(path + "/change", {"action": "note", "doc": "a", "quote": "Atlas"})
    p.post(path + "/change", {"action": "clear_papers"})
    state = p.get(pid)
    assert not state["notes"] and not state["docs"]
    assert [m["question"] for m in state["messages"]] == ["plan", "continue", "more ideas"]
    assert bg not in str(state)
    assert p.get(p.pid)["docs"] == ["a"]
    p.post("/library/change", {"action": "clear_papers"}, 400)
    p.post(path + "/change", {"action": "delete"})
    assert not any(t["id"] == pid for t in p.get()["projects"])
    assert p.get()["docs"] == ["a", "b"]


def test_empty_scope_skips_papers_and_keeps_discussion_separate(projects, monkeypatch):
    p = projects
    p.post(p.path + "/ask", {"docs": ["a"], "question": "Atlas accuracy"})
    p.profiles["default"]["api_key"] = "test"
    calls = []

    def chat(self, messages, **kwargs):
        calls.append(json.loads(messages[1]["content"]))
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content="general answer"))]
        )

    monkeypatch.setattr(project_evidence.LLMClient, "chat", chat)
    with monkeypatch.context() as no_papers:
        no_papers.setattr("project_api.catalog", lambda *_: pytest.fail("read paper index"))
        p.post(p.path + "/discuss", {"question": "first topic"})
        turn = p.post(p.path + "/ask", {"docs": [], "question": "写一份研究报告"})
        p.post("/library/discuss", {"question": "reader topic"})
    assert turn["mode"] == "discussion" and turn["docs"] == turn["refs"] == []
    assert calls[0]["最近对话"] == calls[2]["最近对话"] == []
    assert calls[1]["最近对话"] == [{"问题": "first topic", "回答": "general answer"}]
    assert "Atlas" not in str(calls) and "91.5" not in str(calls)
    for extra in ({"context": "quote"}, {"page": 2}, {"column": "id"}, {"followup": "old"}):
        p.post(p.path + "/ask", {"docs": [], "question": "test", **extra}, 400)
    assert len(calls) == 3
    assert p.get(p.pid)["docs"] == ["a"]
    p.post(p.path + "/change", {"action": "clear", "docs": []})
    assert [m["docs"] for m in p.get(p.pid)["messages"]] == [["a"]]
    assert [m["question"] for m in p.get()["messages"]] == ["reader topic"]


def test_clear_reader_history_only_affects_exact_paper_selection(projects):
    p = projects
    p.post(p.path + "/change", {"action": "add", "doc": "b"})
    for ids in (["a"], ["b"], ["a", "b"]):
        p.post(p.path + "/ask", {"docs": ids, "question": "accuracy"})
    p.post(p.path + "/change", {"action": "clear", "docs": ["a"]})
    assert [m["docs"] for m in p.get(p.pid)["messages"]] == [["b"], ["a", "b"]]
    p.post(p.path + "/change", {"action": "clear"})
    assert not p.get(p.pid)["messages"]
    assert p.get(p.pid)["docs"] == ["a", "b"]


@pytest.mark.parametrize(
    "question",
    [
        "这两篇分别讲的什么",
        "这两篇",
        "这两篇文章分别讲了什么？",
        "What are these papers about?",
    ],
)
def test_multilingual_overview_uses_all_papers_without_keyword_overlap(
    projects, monkeypatch, question
):
    p = projects
    p.post(p.path + "/change", {"action": "add", "doc": "b"})
    p.profiles["default"]["api_key"] = "test"
    calls = []

    def chat(self, messages, **kwargs):
        calls.append(json.loads(messages[1]["content"]))
        return SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(
                        content="Atlas 研究注意力[1]。Boreal 也研究注意力[2]。"
                    )
                )
            ]
        )

    monkeypatch.setattr(project_evidence.LLMClient, "chat", chat)
    result = p.post(p.path + "/ask", {"docs": ["a", "b"], "question": question})
    assert result["mode"] == "model"
    assert len(calls) == 1
    assert [r["论文"] for r in calls[0]["证据"]] == ["Atlas", "Boreal"]
    assert [(r["doc"], r["page"]) for r in result["refs"]] == [("a", 2), ("b", 5)]
    assert (
        p.post(
            p.path + "/ask",
            {"docs": ["a", "b"], "question": "这两篇提到过 xenonxyz 吗"},
        )["mode"]
        == "empty"
    )
    assert len(calls) == 1


def test_overview_prioritizes_abstract_merges_overlap_and_respects_page():
    docs = {
        "x": [
            {"content": "Cover credits", "page_number": 1},
            {"content": "Abstract", "page_number": 2},
            {"content": "bstract\nWe present an example.", "page_number": 2},
            {"content": "Methods and details.", "page_number": 3},
        ]
    }
    refs = project_evidence.evidence(docs, ["x"], "分别讲了什么")
    assert refs[0]["page"] == 2 and "We present" in refs[0]["text"]
    assert refs[0]["text"].count("bstract") == 1
    assert "Methods" not in refs[0]["text"]
    assert project_evidence.evidence(docs, ["x"], "这篇", 3)[0]["page"] == 3


def test_conversation_direct_question_never_searches_papers(projects, monkeypatch):
    from research import conversation

    p = projects
    p.profiles["default"]["api_key"] = "test"
    p.post(p.path + "/change", {"action": "add", "doc": "b"})
    calls = []

    def direct(self, messages, **kwargs):
        calls.append(json.loads(messages[1]["content"]))
        assert "证据" not in calls[-1] and "91.5" not in str(messages)
        return SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(
                        content=r"$$AC\cdot BD = AB\cdot CD + AD\cdot BC$$"
                    )
                )
            ]
        )

    monkeypatch.setattr(project_evidence.LLMClient, "chat", direct)
    monkeypatch.setattr(
        conversation, "evidence", lambda *a, **kw: pytest.fail("searched")
    )
    turn = p.post(p.path + "/ask", {"question": "托勒密定理的数学公式是什么"})
    assert turn["mode"] == "discussion" and not turn["docs"] and not turn["refs"]
    p.post(p.path + "/ask", {"question": "给一个例子"})
    assert calls[1]["最近对话"][0]["回答"] == turn["text"]
    p.post(p.path + "/change", {"action": "clear_papers"})
    assert len(p.get(p.pid)["messages"]) == 2
    p.post("/library/ask", {"question": "托勒密定理"}, 400)


def test_conversation_tool_search_is_scoped_and_follows_up(projects, monkeypatch):
    p = projects
    p.profiles["default"]["api_key"] = "test"
    p.post(p.path + "/change", {"action": "add", "doc": "b"})
    calls = []

    def chat(self, messages, **kwargs):
        payload = json.loads(messages[1]["content"])
        calls.append(payload)
        if kwargs.get("tools"):
            fn = SimpleNamespace(
                name="search_papers", arguments='{"query":"accuracy", "docs":["b"]}'
            )
            msg = SimpleNamespace(
                content=None, tool_calls=[SimpleNamespace(function=fn)]
            )
        else:
            assert all(r["论文"] == "Atlas" for r in payload["证据"])
            msg = SimpleNamespace(content="准确率是 91.5% [1]。")
        assert "Boreal" not in str(messages)
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)])

    monkeypatch.setattr(project_evidence.LLMClient, "chat", chat)
    turn = p.post(p.path + "/ask", {"question": "表现怎样", "docs": ["a"]})
    assert turn["mode"] == "model" and len(calls) == 2
    followup = p.post(p.path + "/ask", {"question": "它有什么优势？"})
    assert len(calls) == 3 and calls[-1]["最近对话"][0]["回答"] == turn["text"]
    assert {r["doc"] for r in followup["refs"]} == {"a"}


def test_question_uses_persisted_index_and_changes_with_upload(projects, monkeypatch):
    from research import search

    p = projects
    kb = web_app.PROJECT_API.state.papers.path(p.pid)
    index = kb.with_name("search.sqlite3")
    assert search.current(index, search.signature(kb))
    snapshot = index.stat().st_mtime_ns
    monkeypatch.setattr(
        search.KeywordRetriever, "search", lambda *a, **kw: pytest.fail("rebuilt")
    )
    for _ in range(2):
        result = p.post(p.path + "/ask", {"question": "accuracy"})
        assert [r["doc"] for r in result["refs"]] == ["a"]
    p.restart()
    p.get(p.pid)
    assert snapshot == index.stat().st_mtime_ns
    p.post(p.path + "/change", {"action": "add", "doc": "b"})
    result = p.post(p.path + "/ask", {"question": "accuracy"})
    assert {r["doc"] for r in result["refs"]} == {"a", "b"}
    p.post(p.path + "/change", {"action": "remove", "doc": "a"})
    result = p.post(p.path + "/ask", {"question": "accuracy"})
    assert [r["doc"] for r in result["refs"]] == ["b"]
    assert search.current(index, search.signature(kb))


def test_research_model_selection_respects_current_settings():
    profiles = {
        role: {"api_key": "test", "model_name": role}
        for role in ("simple", "complex", "default")
    }
    settings = SimpleNamespace(snapshot=lambda: (profiles, True))
    choose = project_evidence.project_profile
    assert choose(settings, "什么是 RAG") == profiles["simple"]
    assert choose(settings, "请推导这个公式") == profiles["complex"]
    assert choose(settings, "简单解释", deep=True) == profiles["complex"]
    profiles["complex"]["api_key"] = ""
    assert choose(settings, "请证明这个式子") == profiles["simple"]
    settings.snapshot = lambda: (profiles, False)
    assert choose(settings, "请推导这个公式") == profiles["default"]
