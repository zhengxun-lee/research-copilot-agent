"""Single-process project worker. A checkpoint and any cell write commit together."""

from __future__ import annotations

import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, Field

from project_evidence import answer, catalog, evidence, generate, managed_pdf
from research import spaces
from research.tables import lookup, norm

log = logging.getLogger(__name__)
Kind = Literal["matrix", "tables", "report"]


class Request(BaseModel):
    kind: Kind
    docs: list[str] = Field(min_length=1, max_length=100)
    query: str = Field(default="", max_length=600)
    method: str = Field(default="", max_length=80)
    prompt: str = Field(default="", max_length=3000)


class Command(BaseModel):
    action: Literal["pause", "resume", "cancel"]


def require(condition, message, code=409):
    if not condition:
        raise HTTPException(code, message)


def setup(db):
    db.execute("""CREATE TABLE IF NOT EXISTS research_jobs (
        id TEXT PRIMARY KEY, project TEXT NOT NULL, kind TEXT NOT NULL,
        status TEXT NOT NULL, payload TEXT NOT NULL)""")
    db.execute("CREATE INDEX IF NOT EXISTS research_project ON research_jobs(project, kind)")


def followup_context(db, pid, messages, key, ids, docs):
    """Include a bounded excerpt only from a visible turn with the same papers."""
    message = next((m for m in messages if m["id"] == key), None)
    require(
        message and message.get("kind") in {"report", "tables"} and set(message["docs"]) == set(ids),
        "请重新选择要追问的结果",
        403,
    )
    row = db.execute(
        "SELECT payload FROM local.research_jobs WHERE project=? AND kind=? AND id=?",
        (pid, message["kind"], key),
    ).fetchone()
    require(row, "找不到要追问的结果", 404)
    job = json.loads(row["payload"])
    require(set(job["docs"]) == set(ids), "论文范围已变化", 403)
    parts = [job["query"]]
    for item in job["results"]:
        if not item["doc"]:
            if item.get("mode") != "excerpt" and item.get("text"):
                parts.insert(1, item["text"])
            continue
        title = docs[item["doc"]][0].get("title") or item["doc"]
        for ref in item.get("refs", []):
            parts.append(f"{title} p.{ref['page']} {ref['text'][:300]}")
        for hit in item.get("rows", [])[:12]:
            parts.append(f"{title} p.{hit['page']} {hit['method']} {hit['header']} {hit['value']} {hit['split']}")
    return "\n".join(parts)[:4000]


def install(app, connect, get, store, available, kb_path, settings):
    pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="research")

    def read(db, pid, key):
        row = db.execute("SELECT * FROM local.research_jobs WHERE project=? AND id=?", (pid, key)).fetchone()
        require(row, "任务不存在", 404)
        return {**json.loads(row["payload"]), "status": row["status"]}

    def save(db, job):
        db.execute(
            "UPDATE local.research_jobs SET status=?,payload=? WHERE id=?",
            (job["status"], json.dumps(job, ensure_ascii=False), job["id"]),
        )

    def scope(db, pid, docs, ids):
        data = get(db, pid)
        require(set(ids) <= available(pid, data, docs), "论文不在当前项目中", 403)
        return data

    def compute(pid, job, step, docs, background):
        kind = job["kind"]
        doc = step["doc"]
        if kind == "matrix":
            return answer(settings, docs, [doc], step["name"], cell=True, background=background)
        if kind == "tables":
            path = managed_pdf(kb_path(pid), doc, docs[doc])
            if not path:
                return {"rows": [], "reason": "未保存 PDF 原件"}
            rows = lookup(path, job["query"], job["method"], limit=101)
            return {"rows": rows[:100], "truncated": len(rows) > 100}
        if doc:
            refs = evidence(docs, [doc], job["query"])[:2]
            return {"refs": refs}
        refs = [ref for part in job["results"] for ref in part["refs"]]
        return generate(
            settings,
            docs,
            refs,
            job["query"],
            "按研究问题总结共同发现、分歧和证据缺口。逐项引用，不直接排名。",
            background=background,
        )

    def work(pid, key):
        try:
            while True:
                docs = catalog(kb_path(pid))
                with connect(pid=pid) as db:
                    job = read(db, pid, key)
                    if job["status"] not in ("running", "pausing"):
                        return
                    data = scope(db, pid, docs, job["docs"])
                    background = spaces.background(db, pid)
                if job["status"] == "pausing":
                    with connect(True, pid) as db:
                        db.execute(
                            "UPDATE local.research_jobs SET status='paused' WHERE id=? AND status='pausing'",
                            (key,),
                        )
                    return
                i = len(job["trace"])
                step = job["steps"][i]
                doc, col = step["doc"], step.get("column")
                start = time.monotonic()

                def writable(state):
                    return any(c["id"] == col for c in state["columns"]) and not state["cells"].get(doc, {}).get(col)

                result = None if col and not writable(data) else compute(pid, job, step, docs, background)
                with connect(True, pid) as db:
                    latest = read(db, pid, key)
                    if latest["status"] not in ("running", "pausing") or len(latest["trace"]) != i:
                        return
                    data = scope(db, pid, catalog(kb_path(pid)), job["docs"])
                    if job["kind"] != "tables" and background != spaces.background(db, pid):
                        raise ValueError("项目背景已变更，请重试")
                    outcome = "done"
                    if col:
                        if result is not None and writable(data):
                            data["cells"].setdefault(doc, {})[col] = dict(result, id=uuid4().hex)
                            store(db, pid, data)
                            outcome = result["mode"]
                        else:
                            outcome = "skipped"
                    else:
                        latest["results"].append(dict(result, doc=doc))
                        if job["kind"] == "tables" and not result["rows"]:
                            outcome = "empty"
                        if job["kind"] == "report" and not result["refs"]:
                            outcome = "empty"
                    latest["trace"].append(
                        {
                            "outcome": outcome,
                            "ms": round((time.monotonic() - start) * 1000),
                        }
                    )
                    if i + 1 == len(latest["steps"]):
                        latest["status"] = "done"
                    elif latest["status"] == "pausing":
                        latest["status"] = "paused"
                    save(db, latest)
                    if latest["status"] != "running":
                        return
        except Exception as exc:
            if isinstance(exc, HTTPException) and exc.status_code == 404:
                return  # Removed while the worker was outside the transaction.
            log.warning("Research step failed (%s, %s)", key, type(exc).__name__)
            try:
                with connect(True, pid) as db:
                    db.execute(
                        "UPDATE local.research_jobs SET status='failed' WHERE id=? AND status IN ('running','pausing')",
                        (key,),
                    )
            except HTTPException as error:
                if error.status_code != 404:
                    raise

    @app.post("/api/v1/projects/{pid}/jobs")
    def submit(pid: str, body: Request):
        ids = list(dict.fromkeys(body.docs))
        query = body.query.strip()
        with connect(True, pid) as db:
            data = scope(db, pid, catalog(kb_path(pid)), ids)
            if body.kind == "matrix":
                steps = [
                    {"doc": d, "column": c["id"], "name": c["name"]}
                    for d in ids
                    for c in data["columns"]
                    if not data["cells"].get(d, {}).get(c["id"])
                ]
                require(len(steps) <= 500, "每次最多填充 500 格", 400)
                require(steps or body.prompt.strip(), "没有待填充的单元格", 400)
            else:
                require(len(ids) <= 12, "请一次选择不超过 12 篇论文", 400)
                require(query, "请输入研究问题或表头", 400)
                steps = [{"doc": d} for d in ids]
                if body.kind == "report":
                    steps.append({"doc": ""})
                else:
                    require(len(query) <= 64 and norm(query), "请输入表头关键词", 400)
            active = db.execute(
                "SELECT id,payload FROM local.research_jobs WHERE project=? AND kind=? AND status "
                "IN ('running','pausing','paused','failed')",
                (pid, body.kind),
            ).fetchall()
            for run in active:
                if set(json.loads(run["payload"])["docs"]) <= available(pid, data, catalog(kb_path(pid))):
                    raise HTTPException(409, "请先恢复或取消上一项任务")
                db.execute("DELETE FROM local.research_jobs WHERE id=?", (run["id"],))
            key = uuid4().hex
            job = dict(
                id=key,
                kind=body.kind,
                docs=ids,
                query=query,
                method=body.method.strip(),
                steps=steps,
                results=[],
                trace=[],
                created=int(time.time()),
            )
            db.execute(
                "INSERT INTO local.research_jobs VALUES(?,?,?,?,?)",
                (
                    key,
                    pid,
                    body.kind,
                    "running" if steps else "done",
                    json.dumps(job, ensure_ascii=False),
                ),
            )
            # Commit the conversational turn alongside its task, before starting a worker.
            if body.prompt.strip():
                message = dict(
                    id=key,
                    kind=body.kind,
                    question=body.prompt.strip(),
                    docs=ids,
                    text="",
                    context="",
                    refs=[],
                    mode="task",
                )
                data["messages"] = (data["messages"] + [message])[-100:]
                store(db, pid, data)
        if steps:
            pool.submit(work, pid, key)
        return {"id": key}

    @app.get("/api/v1/projects/{pid}/jobs")
    def inspect(pid: str, kind: Kind, key: str = ""):
        with connect(pid=pid) as db:
            data = get(db, pid)
            allowed = available(pid, data, catalog(kb_path(pid)))
            history = []
            current = None
            if key:
                row = db.execute(
                    "SELECT * FROM local.research_jobs WHERE project=? AND kind=? AND id=?",
                    (pid, kind, key),
                ).fetchone()
                if row:
                    job = json.loads(row["payload"])
                    if set(job["docs"]) <= allowed:
                        current = dict(job, status=row["status"])
            for row in db.execute(
                "SELECT * FROM local.research_jobs WHERE project=? AND kind=? ORDER BY rowid DESC",
                (pid, kind),
            ):
                job = json.loads(row["payload"])
                if not set(job["docs"]) <= allowed:
                    continue
                if not key and not current:
                    current = dict(job, status=row["status"])
                history.append(
                    {
                        "id": job["id"],
                        "query": job["query"],
                        "status": row["status"],
                        "created": job["created"],
                    }
                )
                if len(history) == 10:
                    break
            return {"job": current, "history": history}

    @app.post("/api/v1/projects/{pid}/jobs/{key}")
    def control(pid: str, key: str, body: Command):
        with connect(True, pid) as db:
            job = read(db, pid, key)
            scope(db, pid, catalog(kb_path(pid)), job["docs"])
            before = job["status"]
            if body.action == "resume":
                require(before in ("paused", "failed"), "当前任务不能恢复")
                job["status"] = "running"
            elif body.action == "pause":
                require(before == "running", "当前任务不能暂停")
                job["status"] = "pausing"
            else:
                require(before not in ("done", "cancelled"), "当前任务已结束")
                job["status"] = "cancelled"
            save(db, job)
        if body.action == "resume":
            pool.submit(work, pid, key)
        return {"id": key}
