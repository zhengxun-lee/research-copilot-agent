"""Stream PDFs to private staging files, then atomically publish indexed documents."""

import hashlib
import io
import os
from pathlib import Path
import re
import tempfile
import threading

from ingest.builder import build_chunks_from_pdf, save_knowledge_base
from ingest.pdf_parser import _extract_page_text
from retrievers.loader import load_knowledge_base


def _limit(name, default):
    value = int(os.environ.get(name, default))
    if value < 1:
        raise ValueError(f"{name} must be a positive integer")
    return value


MAX_PDF_MIB = _limit("RESEARCH_COPILOT_PDF_MAX_MIB", 100)
MAX_PDF_BYTES = MAX_PDF_MIB * 1024 * 1024
MAX_PDF_PAGES = _limit("RESEARCH_COPILOT_PDF_MAX_PAGES", 1000)
SIZE_ERROR = f"PDF 大小须为 1 字节至 {MAX_PDF_MIB} MiB。"
_IMPORT_LOCK = threading.Lock()


class ImportBusy(Exception):
    pass


def stage_pdf(stream, length, output):
    if not 0 < length <= MAX_PDF_BYTES:
        raise ValueError(SIZE_ERROR)
    directory = Path(output).parent / "uploads"
    directory.mkdir(parents=True, exist_ok=True)
    md5, sha = hashlib.md5(), hashlib.sha256()
    fd, path = tempfile.mkstemp(suffix=".pdf", prefix=".pending-", dir=directory)
    tmp = Path(path)
    try:
        with os.fdopen(fd, "wb") as file:
            remaining = length
            while remaining:
                block = stream.read(min(1024 * 1024, remaining))
                if not block:
                    raise ValueError("上传未完成，请重试。")
                if remaining == length and not block.startswith(b"%PDF-"):
                    raise ValueError("文件不是有效 PDF。")
                file.write(block)
                md5.update(block)
                sha.update(block)
                remaining -= len(block)
        return tmp, md5.hexdigest(), sha.hexdigest()
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def import_uploaded_pdf(data, filename, output_path):
    staged = stage_pdf(io.BytesIO(data), len(data), output_path)
    return import_staged(staged, filename, output_path)


def _parse(tmp, source_hash, progress):
    from pypdf import PdfReader

    with tmp.open("rb") as file:
        reader = PdfReader(file)
        if reader.is_encrypted:
            raise ValueError("请先解密 PDF，再上传。")
        count = len(reader.pages)
        if count > MAX_PDF_PAGES:
            raise ValueError(f"单个 PDF 最多支持 {MAX_PDF_PAGES} 页，请拆分后上传。")
        progress("parsing", 0, count)

        def pages():
            for index, page in enumerate(reader.pages, 1):
                yield index, _extract_page_text(page)
                progress("parsing", index, count)

        chunks = build_chunks_from_pdf(tmp, pages=pages(), source_hash=source_hash)
        if not chunks:
            raise ValueError("PDF 中没有可提取的文字，扫描件需要先进行 OCR。")
        return chunks, count


def import_staged(
    staged, filename, output_path, progress=lambda *_: None, *, wait=False
):
    tmp, source_hash, digest = staged
    acquired = _IMPORT_LOCK.acquire(blocking=wait)
    try:
        if not acquired:
            raise ImportBusy("已有文档正在入库，请稍后重试。")
        output = Path(output_path)
        existing = load_knowledge_base(output) if output.exists() else []
        duplicate = next(
            (item for item in existing if item.get("source_hash") == source_hash), None
        )
        if duplicate:
            return {
                "document": duplicate["doc_id"],
                "title": duplicate.get("title"),
                "deduplicated": True,
                "chunks": sum(
                    item.get("doc_id") == duplicate["doc_id"] for item in existing
                ),
            }
        title = Path(filename.replace("\\", "/")).stem
        title = (
            re.sub(r"[^\w\- .]", "-", title, flags=re.UNICODE).strip(" .")[:100]
            or "document"
        )
        try:
            chunks, count = _parse(tmp, source_hash, progress)
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError("PDF 解析失败，请确认文件未损坏。") from exc

        progress("indexing", count, count)
        destination = tmp.parent / (digest + ".pdf")
        doc_id = "upload-" + digest[:20]
        for i, item in enumerate(chunks):
            item.update(
                doc_id=doc_id,
                title=title,
                source_path=str(destination),
                source_rel_path=filename[:200],
                chunk_id=f"{doc_id}::chunk-{i:05d}",
                prev_chunk_id=f"{doc_id}::chunk-{i-1:05d}" if i else None,
                next_chunk_id=(
                    f"{doc_id}::chunk-{i+1:05d}" if i + 1 < len(chunks) else None
                ),
            )
        os.replace(tmp, destination)
        try:
            save_knowledge_base(existing + chunks, output)
        except BaseException:
            destination.unlink(missing_ok=True)
            raise
        return {
            "document": doc_id,
            "title": title,
            "chunks": len(chunks),
            "pages": count,
            "deduplicated": False,
        }
    finally:
        if acquired:
            _IMPORT_LOCK.release()
        tmp.unlink(missing_ok=True)


def delete_document(doc_id, output_path):
    """Remove indexed chunks and only the managed upload copy, under the import lock."""
    if not isinstance(doc_id, str) or not doc_id or len(doc_id) > 500:
        raise ValueError("无效的文档 ID。")
    if not _IMPORT_LOCK.acquire(blocking=False):
        raise ImportBusy("知识库正在更新，请稍后重试。")
    try:
        output = Path(output_path)
        existing = load_knowledge_base(output) if output.exists() else []
        removed = [item for item in existing if item.get("doc_id") == doc_id]
        if not removed:
            raise FileNotFoundError("文档已不存在。")
        remaining = [item for item in existing if item.get("doc_id") != doc_id]
        save_knowledge_base(remaining, output)
        from retrievers.loader import clear_knowledge_base_cache

        clear_knowledge_base_cache()
        # Never follow arbitrary source paths or delete external originals.
        uploads = output.parent / "uploads"
        referenced = {item.get("source_path") for item in remaining}
        cleanup_pending = False
        for source in {item.get("source_path") for item in removed} - referenced:
            if not source:
                continue
            path = Path(source)
            if (
                path.parent.absolute() == uploads.absolute()
                and re.fullmatch(r"[a-f0-9]{64}\.pdf", path.name)
                and not uploads.is_symlink()
            ):
                try:
                    path.unlink(missing_ok=True)
                except OSError:
                    cleanup_pending = True
        return {
            "document": doc_id,
            "deleted_chunks": len(removed),
            "file_cleanup_pending": cleanup_pending,
        }
    finally:
        _IMPORT_LOCK.release()
