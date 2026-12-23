"""One SQLite database per conversation, alongside its PDFs and search index."""

from contextlib import closing, contextmanager
from functools import lru_cache
import json
import os
import re
from pathlib import Path
import sqlite3
import tempfile

from fastapi import HTTPException

from research import jobs, spaces


@lru_cache(maxsize=1024)
def _title(path, pid, generation):
    # The sidebar only needs a name. Never decode every conversation's history.
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        row = db.execute("SELECT name FROM conversation WHERE id=?", (pid,)).fetchone()
        if row is None:
            raise ValueError("对话文件与目录不匹配")
        return row[0]


class Conversations:
    def __init__(self, database, papers, initial):
        self.database = Path(database).absolute()
        self.papers = papers
        self.initial = initial
        self.ready = False

    def path(self, pid):
        path = self.papers.path(pid).with_name("conversation.sqlite3")
        if path.is_symlink():
            raise ValueError("对话数据库不能使用符号链接")
        return path

    def _publish(self, files, pid, name, raw, runs=()):
        # Build and commit one file at a time, even with more than SQLite's
        # maximum number of attached databases. Publish before retiring legacy rows.
        path = self.path(pid)
        files.ensure_folder(pid)
        with tempfile.TemporaryDirectory(dir=self.papers.root) as stage:
            temp = Path(stage) / path.name
            with closing(sqlite3.connect(temp)) as local, local:
                local.execute("""CREATE TABLE conversation (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL
                )""")
                local.execute("INSERT INTO conversation VALUES(?,?,?)", (pid, name, raw))
                jobs.setup(local)
                local.executemany("INSERT INTO research_jobs VALUES(?,?,?,?,?)", runs)
            temp.chmod(0o600)
            if path.exists():
                # A crash after publishing, before committing the old database,
                # leaves a complete copy. Never overwrite newer local content.
                with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as old:
                    same = old.execute("SELECT * FROM conversation").fetchall() == [(pid, name, raw)]
                    saved = old.execute("SELECT * FROM research_jobs ORDER BY rowid").fetchall()
                    if not same or saved != list(map(tuple, runs)):
                        raise ValueError("目录中已有不同的对话数据，已停止迁移")
                return
            os.replace(temp, path)
            files.undo.callback(path.unlink, missing_ok=True)

    def _migrate(self, db):
        with self.papers.edit() as files, db:
            db.execute("BEGIN IMMEDIATE")
            jobs.setup(db)
            db.execute(
                "INSERT OR IGNORE INTO projects VALUES ('library','全部论文',?)",
                (json.dumps(self.initial(), ensure_ascii=False),),
            )
            if db.execute("SELECT 1 FROM research_jobs WHERE project NOT IN (SELECT id FROM projects)").fetchone():
                raise ValueError("存在未关联对话的任务，已停止迁移")
            for pid, name, raw in db.execute("SELECT id,name,data FROM projects ORDER BY rowid"):
                runs = db.execute(
                    "SELECT id,project,kind,status,payload FROM research_jobs WHERE project=? ORDER BY rowid",
                    (pid,),
                ).fetchall()
                self._publish(files, pid, name, raw, runs)
            # Keep only the ordered IDs for sidebar membership. No global
            # copy of the title (often the first question), messages or jobs.
            db.execute("DROP TABLE research_jobs")
            db.execute("ALTER TABLE projects DROP COLUMN data")
            db.execute("ALTER TABLE projects DROP COLUMN name")

    def _register_folders(self, db):
        # A folder restored from backup also works without its old sidebar DB.
        known = {r[0] for r in db.execute("SELECT id FROM projects")}
        candidates = ["library"]
        threads = self.papers.root / "threads"
        if threads.is_dir() and not threads.is_symlink():
            candidates.extend(
                sorted(p.name for p in threads.iterdir() if re.fullmatch("[0-9a-f]{32}", p.name) and not p.is_symlink())
            )
        with self.papers.edit() as files, db:
            for pid in candidates:
                if pid in known:
                    continue
                path = self.path(pid)
                if path.is_file():
                    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as local:
                        if not local.execute("SELECT 1 FROM conversation WHERE id=?", (pid,)).fetchone():
                            raise ValueError("对话文件与目录不匹配")
                elif pid == "library":
                    self._publish(
                        files,
                        pid,
                        "全部论文",
                        json.dumps(self.initial(), ensure_ascii=False),
                    )
                else:
                    continue
                db.execute("INSERT INTO projects(id) VALUES(?)", (pid,))

    def initialize(self, db):
        if self.ready:
            return
        db.execute("PRAGMA secure_delete=ON")
        db.execute("CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY)")
        spaces.setup(db)
        legacy = "data" in {r[1] for r in db.execute("PRAGMA table_info(projects)")}
        if not legacy:
            self._register_folders(db)
        self.papers.initialize(db, legacy)
        if legacy:
            self._migrate(db)
        # An interrupted task stays paused until an explicit resume request.
        for (pid,) in db.execute("SELECT id FROM projects"):
            path = self.path(pid)
            if not path.is_file():
                continue
            with (
                closing(sqlite3.connect(path.as_uri() + "?mode=rw", uri=True)) as local,
                local,
            ):
                local.execute("""UPDATE research_jobs SET status='paused'
                    WHERE status IN ('running','pausing')""")
        self.ready = True

    @contextmanager
    def connect(self, write=False, pid=None):
        self.database.parent.mkdir(parents=True, exist_ok=True)
        # Share the file edit lock so a worker never opens a folder mid-delete.
        # All model calls and document parsing happen outside this context.
        with (
            self.papers.lock,
            closing(sqlite3.connect(self.database, timeout=8, uri=True)) as db,
        ):
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            self.initialize(db)
            if pid is not None:
                self.attach(db, pid)
            with db:
                if write:
                    db.execute("BEGIN IMMEDIATE")
                yield db

    def attach(self, db, pid):
        path = self.path(pid)
        if not db.execute("SELECT 1 FROM projects WHERE id=?", (pid,)).fetchone():
            raise HTTPException(404, "对话不存在")
        if not path.is_file():
            raise HTTPException(409, "对话文件缺失，请从备份恢复")
        # mode=rw prevents stale callbacks from recreating a deleted database.
        db.execute("ATTACH DATABASE ? AS local", (path.as_uri() + "?mode=rw",))
        if not db.execute("SELECT 1 FROM local.conversation WHERE id=?", (pid,)).fetchone():
            raise HTTPException(409, "对话文件与目录不匹配")

    def create(self, db, files, pid, name, data, space_id):
        db.execute("INSERT INTO projects(id) VALUES(?)", (pid,))
        spaces.assign(db, pid, space_id)
        self._publish(files, pid, name, json.dumps(data, ensure_ascii=False))

    def listing(self, db):
        rows = []
        query = "SELECT p.id,m.space FROM projects p " "LEFT JOIN research_members m ON p.id=m.thread ORDER BY p.rowid"
        for pid, space in db.execute(query):
            path = self.path(pid)
            if not path.is_file():
                continue
            stat = path.stat()
            name = _title(path, pid, (stat.st_ino, stat.st_mtime_ns, stat.st_size))
            rows.append(dict(id=pid, name=name, space_id=space))
        return rows
