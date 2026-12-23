"""Independent PDF copies and text indexes for the reader and each conversation."""

from contextlib import contextmanager, ExitStack
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
import threading
from uuid import uuid4

from fastapi import HTTPException
from ingest.builder import save_knowledge_base
from project_evidence import catalog, managed_pdf
from research import search


class PaperStore:
    def __init__(self, root, legacy):
        self.root = Path(root).absolute()
        self.legacy = legacy
        self._ready = False
        self.lock = threading.RLock()

    def path(self, pid):
        if pid == "library":
            folder = self.root / "reader"
        elif re.fullmatch("[0-9a-f]{32}", pid):
            folder = self.root / "threads" / pid
        else:
            raise HTTPException(404, "对话不存在")
        index = folder / "index.json"
        for part in (
            self.root,
            folder.parent,
            folder,
            folder / "uploads",
            index,
            folder / "search.sqlite3",
        ):
            if part.is_symlink():
                raise ValueError("论文目录不能使用符号链接")
        return index

    def initialize(self, db, legacy_threads):
        # Bootstrap before the first read. After migration never refill an
        # emptied folder from the old global KB, even after a restart.
        if self._ready:
            return
        with self.lock:
            if self._ready:
                return
            with self.edit() as files, db:
                db.execute("BEGIN IMMEDIATE")
                db.execute(
                    "CREATE TABLE IF NOT EXISTS paper_migrations (version INTEGER PRIMARY KEY)"
                )
                if not db.execute(
                    "SELECT 1 FROM paper_migrations WHERE version=1"
                ).fetchone():
                    if legacy_threads or not self.path("library").exists():
                        old = self.legacy()
                        library = catalog(old)
                        files.copy(old, "library", library, list(library))
                    if legacy_threads:
                        for pid, raw in db.execute(
                            "SELECT id,data FROM projects WHERE id != 'library'"
                        ):
                            ids = [
                                key for key in json.loads(raw)["docs"] if key in library
                            ]
                            if ids:
                                files.copy(old, pid, library, ids)
                    db.execute("INSERT INTO paper_migrations VALUES (1)")
                # Upgrade old folders and repair a missing or interrupted index.
                for (pid,) in db.execute("SELECT id FROM projects"):
                    index = self.path(pid)
                    if index.is_file() and not search.current(
                        index.with_name("search.sqlite3"), search.signature(index)
                    ):
                        files.index_search(index, catalog(index))
            self._ready = True

    @contextmanager
    def edit(self):
        # Wrap the DB transaction as well: if SQLite rejects the commit, put
        # the original index and PDF files back before releasing the writer.
        with self.lock, ExitStack() as cleanup, ExitStack() as undo:
            self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
            yield PaperEdit(self, cleanup, undo)
            undo.pop_all()


class PaperEdit:
    def __init__(self, store, cleanup, undo):
        self.store = store
        self.cleanup = cleanup
        self.undo = undo

    def ensure_folder(self, pid):
        folder = self.store.path(pid).parent
        if not folder.exists():
            folder.mkdir(mode=0o700, parents=True)
            self.undo.callback(shutil.rmtree, folder, ignore_errors=True)

    def _backup(self, path):
        if path.exists():
            folder = self.cleanup.enter_context(
                tempfile.TemporaryDirectory(dir=self.store.root)
            )
            original = Path(folder) / path.name
            os.replace(path, original)
            self.undo.callback(os.replace, original, path)

    def index_search(self, index, docs, previous_version=None):
        target = index.with_name("search.sqlite3")
        previous = target if search.current(target, previous_version) else None
        staging = self.cleanup.enter_context(
            tempfile.TemporaryDirectory(dir=self.store.root)
        )
        tmp = Path(staging) / target.name
        if not search.build(tmp, docs, search.signature(index), previous):
            return
        self._backup(target)
        os.replace(tmp, target)
        self.undo.callback(target.unlink, missing_ok=True)

    def _save(self, index, docs, *, append=False):
        previous = search.signature(index) if append else None
        # Keep the old index readable until save_knowledge_base atomically
        # replaces it. The rollback copy is private to this write.
        if index.exists():
            folder = self.cleanup.enter_context(
                tempfile.TemporaryDirectory(dir=self.store.root)
            )
            original = Path(folder) / index.name
            shutil.copyfile(index, original)
            self.undo.callback(os.replace, original, index)
        else:
            self.undo.callback(index.unlink, missing_ok=True)
        save_knowledge_base([item for group in docs.values() for item in group], index)
        self.index_search(index, docs, previous)

    def copy(self, source, pid, docs, ids):
        """Copy only explicitly selected records. Never link to a source PDF."""
        if not set(ids) <= docs.keys():
            raise HTTPException(404, "论文不存在")
        index = self.store.path(pid)
        target = catalog(index)
        additions = list(dict.fromkeys(key for key in ids if key not in target))
        if not additions and index.exists():
            return False
        self.ensure_folder(pid)
        for key in additions:
            items = docs[key]
            pdf = managed_pdf(source, key, items)
            location = ""
            if pdf:
                uploads = index.parent / "uploads"
                uploads.mkdir(mode=0o700, exist_ok=True)
                destination = uploads / pdf.name
                if destination.is_symlink():
                    raise ValueError("PDF 路径无效")
                tmp = uploads / (".copy-" + uuid4().hex)
                self.cleanup.callback(tmp.unlink, missing_ok=True)
                shutil.copyfile(pdf, tmp)
                tmp.chmod(0o600)
                self._backup(destination)
                os.replace(tmp, destination)
                self.undo.callback(destination.unlink, missing_ok=True)
                location = str(destination)
            target[key] = [
                dict(item, doc_id=key, source_path=location) for item in items
            ]
        self._save(index, target, append=True)
        return bool(additions)

    def remove(self, pid, ids):
        index = self.store.path(pid)
        docs = catalog(index)
        for key in ids:
            path = managed_pdf(index, key, docs.pop(key, None))
            if path:
                self._backup(path)
        self._save(index, docs)

    def delete_thread(self, pid):
        if pid == "library":
            raise HTTPException(400, "无法删除阅读器")
        self._backup(self.store.path(pid).parent)
