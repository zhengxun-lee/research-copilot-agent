"""Local project API. All writes use short SQLite transactions, outside model calls."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal, Optional
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from research import jobs, spaces
from research.conversation import respond
from research.papers import PaperStore
from research.storage import Conversations
from project_evidence import (
    answer,
    discuss,
    catalog,
    managed_pdf,
    page_of,
    project_profile,
)


class Discussion(BaseModel):
    question: str = Field(min_length=1, max_length=3000)
    space_id: str = Field(default="", max_length=32)


class Name(BaseModel):
    space_id: str = Field(default="", max_length=32)
    auto_title: bool = False
    docs: list[str] = Field(default_factory=list, max_length=100)
    name: str = Field(min_length=1, max_length=80)


class Change(BaseModel):
    action: Literal[
        "add",
        "remove",
        "clear_papers",
        "move",
        "rename",
        "delete",
        "column",
        "drop",
        "note",
        "discard",
        "edit",
        "clear",
    ]
    doc: str = Field(default="", max_length=1000)
    key: str = Field(default="", max_length=128)
    text: str = Field(default="", max_length=6000)
    quote: str = Field(default="", max_length=3000)
    offset: Optional[int] = Field(default=None, ge=0)
    docs: list[str] = Field(default_factory=list, max_length=100)
    page: int = Field(default=1, ge=1, le=100000)


class Query(BaseModel):
    docs: Optional[list[str]] = Field(default=None, max_length=100)
    question: str = Field(default="", max_length=3000)
    context: str = Field(default="", max_length=4000)
    page: Optional[int] = Field(default=None, ge=1)
    column: str = Field(default="", max_length=128)
    previous: str = Field(default="", max_length=64)
    followup: str = Field(default="", max_length=64)


def uid():
    return uuid4().hex


def initial():
    return {
        "docs": [],
        "notes": [],
        "messages": [],
        "cells": {},
        "columns": [
            {"id": uid(), "name": s} for s in ["核心方法", "数据集", "实验指标与结果"]
        ],
    }


def require(condition, message="请检查输入内容", code=400):
    if not condition:
        raise HTTPException(code, message)


def name_check(name):
    require(0 < len(name.strip()) <= 80, "名称应为 1 至 80 个字符")
    return name.strip()


def create_api(database, kb_path, settings):
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    database = Path(database)
    papers = PaperStore(database.parent / "papers", kb_path)
    app.state.papers = papers

    conversations = Conversations(database, papers, initial)
    app.state.conversations = conversations
    connect = conversations.connect

    spaces.install(app, connect, name_check)

    def get(db, pid):
        row = db.execute(
            "SELECT data FROM local.conversation WHERE id=?", (pid,)
        ).fetchone()
        require(row, "对话不存在", 404)
        return json.loads(row["data"])

    def store(db, pid, data):
        if data.get("auto_title") and data["messages"]:
            title = " ".join(data["messages"][0]["question"].split())[:50]
            db.execute("UPDATE local.conversation SET name=? WHERE id=?", (title, pid))
            data.pop("auto_title")
        db.execute(
            "UPDATE local.conversation SET data=? WHERE id=?",
            (json.dumps(data, ensure_ascii=False), pid),
        )

    def available(pid, data, docs):
        return set(docs) if pid == "library" else set(data["docs"]).intersection(docs)

    def column(data, key):
        col = next((c for c in data["columns"] if c["id"] == key), None)
        require(col, "对比列不存在", 404)
        return col["name"]

    @app.get("/api/v1/projects")
    def projects(project: str = "library"):
        with connect() as db:
            rows = conversations.listing(db)
            folders = [
                dict(r)
                for r in db.execute(
                    "SELECT id,name FROM research_spaces ORDER BY rowid DESC"
                )
            ]
            if project != "new" and not any(row["id"] == project for row in rows):
                project = "new"
            if project != "new":
                conversations.attach(db, project)
            data = initial() if project == "new" else get(db, project)
            kb = papers.path(project) if project != "new" else None
            docs = catalog(kb) if kb else {}
        scope = available(project, data, docs)
        data["docs"] = [key for key in docs if key in scope]
        data["notes"] = [n for n in data["notes"] if n["doc"] in scope]
        data["messages"] = [m for m in data["messages"] if set(m["docs"]) <= scope]
        data["cells"] = {k: v for k, v in data["cells"].items() if k in scope}
        summaries = [
            {
                "id": key,
                "title": items[0].get("title") or key,
                "pages": max(map(page_of, items)),
                "pdf": bool(managed_pdf(kb, key, items)),
                "chunks": len(items),
            }
            for key, items in docs.items()
            if key in scope
        ]
        return {
            "projects": rows,
            "spaces": folders,
            "papers": summaries,
            "id": project,
            "model": (project_profile(settings) or {}).get("model_name"),
            **data,
        }

    def contents(pid, doc):
        with connect(pid=pid) as db:
            data = get(db, pid) if pid != "library" else None
            if data is not None and doc not in data["docs"]:
                return None
            return catalog(papers.path(pid)).get(doc)

    def pdf(pid, doc):
        try:
            return managed_pdf(papers.path(pid), doc, contents(pid, doc))
        except HTTPException:
            return None

    app.state.pdf = pdf

    @app.get("/api/v1/page")
    def page(doc: str, page: int, project: str = "library"):
        items = contents(project, doc)
        require(items, "论文不存在", 404)
        return {
            "text": "\n\n".join(
                i.get("content", "") for i in items if page_of(i) == page
            )
        }

    @app.post("/api/v1/projects")
    def create(body: Name):
        pid = uid()
        data = initial()
        if body.auto_title:
            data["auto_title"] = True
        if body.docs:
            data["docs"] = list(dict.fromkeys(body.docs))
        with papers.edit() as files, connect(True) as db:
            conversations.create(
                db, files, pid, name_check(body.name), data, body.space_id
            )
            if data["docs"]:
                source = papers.path("library")
                files.copy(source, pid, catalog(source), data["docs"])
        return {"id": pid}

    @app.post("/api/v1/projects/{pid}/change")
    def change(pid: str, body: Change):
        action, key, doc, value = body.action, body.key, body.doc, body.text.strip()
        with papers.edit() as files, connect(True) as db:
            if action == "delete":
                require(pid != "library", "无法删除阅读器")
                require(
                    db.execute("DELETE FROM projects WHERE id=?", (pid,)).rowcount,
                    "对话不存在",
                    404,
                )
                files.delete_thread(pid)
                return {"id": "library"}
            conversations.attach(db, pid)
            data = get(db, pid)
            docs = catalog(papers.path(pid))
            if action in ("rename", "add", "clear_papers", "move"):
                require(pid != "library", "无法修改全部论文集合")
            if action in ("note", "edit"):
                require(doc in available(pid, data, docs), "论文不在当前对话中", 403)
            if action == "move":
                spaces.assign(db, pid, key)
            elif action == "rename":
                data.pop("auto_title", None)
                db.execute(
                    "UPDATE local.conversation SET name=? WHERE id=?",
                    (name_check(value), pid),
                )
            elif action == "add":
                additions = body.docs or [doc]
                source = papers.path("library")
                files.copy(source, pid, catalog(source), additions)
                data["docs"] = list(dict.fromkeys([*data["docs"], *additions]))
            elif action in ("remove", "clear_papers"):
                removed = (
                    set(data["docs"])
                    if action == "clear_papers"
                    else set(body.docs or [doc])
                )
                require(
                    removed <= (set(docs) if pid == "library" else set(data["docs"])),
                    "论文不存在",
                    404,
                )
                if action == "clear_papers":
                    data["paper_epoch"] = uid()
                files.remove(pid, removed)
                for run in db.execute(
                    "SELECT id,payload FROM local.research_jobs WHERE project=?", (pid,)
                ).fetchall():
                    if removed.intersection(json.loads(run["payload"])["docs"]):
                        db.execute(
                            "DELETE FROM local.research_jobs WHERE id=?", (run["id"],)
                        )
                data["docs"] = [i for i in data["docs"] if i not in removed]
                data["notes"] = [n for n in data["notes"] if n["doc"] not in removed]
                data["messages"] = [
                    m for m in data["messages"] if not removed.intersection(m["docs"])
                ]
                for item in removed:
                    data["cells"].pop(item, None)
                data["revision"] = uid()
            elif action == "column":
                name = name_check(value)
                require(all(c["name"] != name for c in data["columns"]), "此列已存在")
                data["columns"].append({"id": uid(), "name": name})
            elif action == "drop":
                column(data, key)
                data["columns"] = [c for c in data["columns"] if c["id"] != key]
                for row in data["cells"].values():
                    row.pop(key, None)
            elif action == "note":
                require(value or body.quote.strip(), "笔记不能为空")
                if key:
                    note = next(
                        (
                            n
                            for n in data["notes"]
                            if n["id"] == key and n["doc"] == doc
                        ),
                        None,
                    )
                    require(note, "笔记不存在", 404)
                    note["text"] = value
                else:
                    data["notes"].insert(
                        0,
                        {
                            "id": uid(),
                            "doc": doc,
                            "page": body.page,
                            "quote": body.quote,
                            **(
                                {"offset": body.offset}
                                if body.offset is not None
                                else {}
                            ),
                            "text": value,
                        },
                    )
            elif action == "discard":
                data["notes"] = [n for n in data["notes"] if n["id"] != key]
            elif action == "edit":
                column(data, key)
                row = data["cells"].setdefault(doc, {})
                if value:
                    row[key] = {
                        "id": uid(),
                        "text": value,
                        "mode": "manual",
                        "refs": row.get(key, {}).get("refs", []),
                    }
                else:
                    row.pop(key, None)
            elif action == "clear":
                # Only an omitted scope clears all messages. [] is the
                # paper-free discussion, including in the reader.
                scoped = "docs" in body.model_fields_set
                selection = set(body.docs)
                require(
                    selection <= available(pid, data, docs),
                    "所选论文不在当前对话中",
                    403,
                )
                data["messages"] = [
                    m
                    for m in data["messages"]
                    if scoped and set(m["docs"]) != selection
                ]
                data["revision"] = uid()
            store(db, pid, data)
        return {"id": pid}

    def prepare_import(pid):
        def import_state(db):
            if not db.execute("SELECT 1 FROM projects WHERE id=?", (pid,)).fetchone():
                raise ValueError("对话不存在或已删除，请重新选择对话。")
            conversations.attach(db, pid)
            return get(db, pid)

        with connect() as db:
            epoch = import_state(db).get("paper_epoch")

        def publish(source, doc):
            with papers.edit() as files, connect(True) as db:
                data = import_state(db)
                if data.get("paper_epoch") != epoch:
                    raise ValueError("对话论文已清空，已取消导入。")
                added = files.copy(source, pid, catalog(source), [doc])
                if pid != "library" and doc not in data["docs"]:
                    data["docs"].append(doc)
                    store(db, pid, data)
                return added

        return publish

    app.state.prepare_import = prepare_import

    def run_discussion(pid, question, space_id=""):
        question = question.strip()
        require(question, "请输入问题")
        profile = project_profile(settings, question)
        require(profile, "请先在设置中连接模型，再直接提问。")
        draft = pid == "new"
        with connect(pid=None if draft else pid) as db:
            data = initial() if draft else get(db, pid)
            background = (
                (spaces.read(db, space_id)["background"] if space_id else "")
                if draft
                else spaces.background(db, pid)
            )
            history = [m for m in data["messages"] if not m["docs"]][-4:]
        try:
            text = discuss(profile, question, history, background)
        except Exception as exc:
            raise HTTPException(502, "模型请求失败，请检查模型配置后重试") from exc
        with papers.edit() as files, connect(True) as db:
            if draft:
                pid = uid()
                conversations.create(
                    db, files, pid, " ".join(question.split())[:50], data, space_id
                )
            conversations.attach(db, pid)
            latest = get(db, pid)
            require(
                latest.get("revision") == data.get("revision")
                and background == spaces.background(db, pid),
                "对话或项目背景已变更，请重试",
                409,
            )
            turn = dict(
                id=uid(),
                question=question,
                context="",
                docs=[],
                text=text,
                mode="discussion",
                refs=[],
            )
            latest["messages"] = (latest["messages"] + [turn])[-100:]
            store(db, pid, latest)
        return pid, turn

    @app.post("/api/v1/projects/{pid}/discuss")
    def discussion(pid: str, body: Discussion):
        pid, _ = run_discussion(pid, body.question, body.space_id)
        return {"id": pid}

    @app.post("/api/v1/projects/{pid}/ask")
    def ask(pid: str, body: Query):
        context = body.context
        with connect(pid=pid) as db:
            data = get(db, pid)
            require(body.docs is not None or pid != "library", "请选择论文范围")
            ids = list(dict.fromkeys(body.docs if body.docs is not None else data["docs"]))
            if ids:
                docs = catalog(papers.path(pid))
                require(
                    set(ids) <= available(pid, data, docs), "所选论文不在当前对话中", 403
                )
                background = spaces.background(db, pid)
                revision = data.get("revision")
                if body.followup and not body.column:
                    context = jobs.followup_context(
                        db, pid, data["messages"], body.followup, ids, docs
                    )
        if not ids:
            require(
                not (body.column or context or body.page or body.followup or body.previous),
                "引用原文或分析论文时需要选择论文",
            )
            _, turn = run_discussion(pid, body.question)
            return turn
        question = body.question.strip()
        if body.column:
            require(len(ids) == 1, "每次仅提取一篇论文")
            question = column(data, body.column)
        require(question, "请输入问题")
        history = [
            m
            for m in data["messages"]
            if not m.get("kind")
            and m["mode"] != "empty"
            and (not m["docs"] or set(m["docs"]) <= set(ids))
        ][-4:]
        try:
            if pid != "library" and not (
                body.column or context or body.page or body.followup
            ):
                result = respond(settings, docs, ids, question, history, background)
            else:
                result = answer(
                    settings,
                    docs,
                    ids,
                    question,
                    context,
                    body.page,
                    bool(body.column),
                    [] if body.column else [m["question"][:300] for m in history],
                    background=background,
                )
        except Exception as exc:
            raise HTTPException(
                502, "分析失败，请检查模型配置和论文索引后重试"
            ) from exc
        result["id"] = uid()
        with connect(True, pid) as db:
            data = get(db, pid)
            require(
                set(ids) <= available(pid, data, catalog(papers.path(pid)))
                and (body.docs is not None or ids == data["docs"])
                and data.get("revision") == revision
                and background == spaces.background(db, pid),
                "对话、论文或项目背景已变更，请重试",
                409,
            )
            if body.column:
                column(data, body.column)
                row = data["cells"].setdefault(ids[0], {})
                require(
                    row.get(body.column, {}).get("id", "") == body.previous,
                    "单元格已变更，保留最新内容",
                    409,
                )
                row[body.column] = result
            else:
                result.update(
                    docs=[] if result["mode"] == "discussion" else ids,
                    question=question,
                    context=context,
                )
                data["messages"] = (data["messages"] + [result])[-100:]
            store(db, pid, data)
        return result

    jobs.install(app, connect, get, store, available, papers.path, settings)
    return app
