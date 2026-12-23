"""Bounded single-writer queue for the local PDF index."""

from concurrent.futures import ThreadPoolExecutor
import logging
from pathlib import Path
import tempfile
from threading import BoundedSemaphore, Lock
from uuid import uuid4

from ingest.web_import import ImportBusy, import_staged, stage_pdf

logger = logging.getLogger(__name__)


class ImportQueue:
    def __init__(self, capacity=8):
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="pdf-import")
        self._slots = BoundedSemaphore(capacity)
        self._lock = Lock()
        self._jobs = {}

    def status(self, key):
        with self._lock:
            return self._jobs.get(key, {}).copy()

    def _update(self, key, **values):
        with self._lock:
            self._jobs[key].update(values)
            if len(self._jobs) > 128:
                for old, job in self._jobs.items():
                    if old != key and job["status"] in ("done", "failed"):
                        del self._jobs[old]
                        break

    def enqueue(self, stream, length, filename, root, project, publish):
        if not self._slots.acquire(blocking=False):
            raise ImportBusy("导入队列已满，请稍后重试。")
        key = uuid4().hex
        stage = None
        try:
            stage = tempfile.TemporaryDirectory(prefix=".incoming-", dir=root)
            staged = stage_pdf(stream, length, Path(stage.name) / "index.json")
            job = {"id": key, "status": "queued", "project": project, "name": filename}
            with self._lock:
                self._jobs[key] = job.copy()
            self._pool.submit(self._run, key, staged, filename, stage, publish)
            return job
        except BaseException:
            self._slots.release()
            with self._lock:
                self._jobs.pop(key, None)
            if stage:
                stage.cleanup()
            raise

    def _run(self, key, staged, filename, stage, publish):
        def progress(status, page, pages):
            self._update(key, status=status, page=page, pages=pages)

        try:
            with stage as folder:
                output = Path(folder) / "index.json"
                result = import_staged(staged, filename, output, progress, wait=True)
                result["deduplicated"] = not publish(output, result["document"])
            self._update(key, status="done", result=result)
        except ValueError as exc:
            self._update(key, status="failed", error=str(exc))
        except Exception:
            logger.exception("PDF import failed")
            self._update(key, status="failed", error="导入失败，请检查本地存储后重试。")
        finally:
            self._slots.release()
