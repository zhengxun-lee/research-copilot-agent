"""Shared project backgrounds and grouping of independent conversation folders."""

from uuid import uuid4
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field


class Space(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    background: str = Field(default="", max_length=4000)


class UpdateSpace(Space):
    action: Literal["update", "delete"] = "update"


def setup(db):
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("""CREATE TABLE IF NOT EXISTS research_spaces (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, background TEXT NOT NULL
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS research_members (
        thread TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
        space TEXT NOT NULL REFERENCES research_spaces(id) ON DELETE CASCADE
    )""")


def read(db, sid):
    row = db.execute("SELECT * FROM research_spaces WHERE id=?", (sid,)).fetchone()
    if not row:
        raise HTTPException(404, "项目不存在或已被删除")
    return dict(row)


def assign(db, pid, sid):
    if sid:
        read(db, sid)
        db.execute("INSERT OR REPLACE INTO research_members VALUES (?,?)", (pid, sid))
    else:
        db.execute("DELETE FROM research_members WHERE thread=?", (pid,))


def background(db, pid):
    row = db.execute(
        """SELECT background FROM research_spaces s
        JOIN research_members m ON s.id=m.space WHERE m.thread=?""",
        (pid,),
    ).fetchone()
    return row[0] if row else ""


def install(app, connect, name_check):
    @app.get("/api/v1/projects/spaces/{sid}")
    def details(sid: str):
        with connect() as db:
            return read(db, sid)

    @app.post("/api/v1/projects/spaces")
    def create(body: Space):
        sid = uuid4().hex
        with connect(True) as db:
            db.execute(
                "INSERT INTO research_spaces VALUES(?,?,?)",
                (sid, name_check(body.name), body.background.strip()),
            )
        return {"id": sid}

    @app.post("/api/v1/projects/spaces/{sid}")
    def update(sid: str, body: UpdateSpace):
        with connect(True) as db:
            read(db, sid)
            if body.action == "delete":
                # Cascades to membership only, never to conversations or files.
                db.execute("DELETE FROM research_spaces WHERE id=?", (sid,))
            else:
                db.execute(
                    "UPDATE research_spaces SET name=?,background=? WHERE id=?",
                    (name_check(body.name), body.background.strip(), sid),
                )
        return {"id": sid}
