import io
import json
from http.client import HTTPConnection
from urllib.parse import urlparse

import pytest
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject

import web_app
from ingest.web_import import import_uploaded_pdf, MAX_PDF_BYTES
from test_web_app import _get
from retrievers.loader import load_knowledge_base


def pdf_bytes(text="Research evidence on attention and retrieval."):
    writer = PdfWriter()
    page = writer.add_blank_page(width=612, height=792)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    page[NameObject("/Resources")] = DictionaryObject(
        {
            NameObject("/Font"): DictionaryObject(
                {NameObject("/F1"): writer._add_object(font)}
            )
        }
    )
    stream = DecodedStreamObject()
    stream.set_data(("BT /F1 12 Tf 30 700 Td (" + text + ") Tj ET").encode())
    page[NameObject("/Contents")] = writer._add_object(stream)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def test_real_pdf_import_preserves_pages_and_deduplicates(tmp_path):
    path = tmp_path / "kb.json"
    result = import_uploaded_pdf(pdf_bytes(), "../../paper.pdf", path)
    items = load_knowledge_base(path)
    assert result["pages"] == 1 and result["chunks"] > 0
    assert items[0]["page_number"] == 1
    assert "attention" in items[0]["content"]
    assert (tmp_path / "uploads") in __import__("pathlib").Path(
        items[0]["source_path"]
    ).parents
    assert import_uploaded_pdf(pdf_bytes(), "renamed.pdf", path)["deduplicated"]
    assert len(load_knowledge_base(path)) == len(items)


def test_bad_pdf_and_blank_scan_preserve_existing_kb(tmp_path):
    path = tmp_path / "kb.json"
    import_uploaded_pdf(pdf_bytes(), "paper.pdf", path)
    before = path.read_bytes()
    writer = PdfWriter()
    writer.add_blank_page(width=100, height=100)
    blank = io.BytesIO()
    writer.write(blank)
    for data in [b"not PDF", b"%PDF-corrupt", blank.getvalue()]:
        with pytest.raises(ValueError):
            import_uploaded_pdf(data, "bad.pdf", path)
    assert path.read_bytes() == before
    assert len(list((tmp_path / "uploads").glob("*.pdf"))) == 1


def test_http_upload_then_document_preview(http_server, monkeypatch, tmp_path):
    monkeypatch.setattr(web_app, "KNOWLEDGE_BASE_PATH", tmp_path / "kb.json")
    from retrievers import loader

    monkeypatch.setattr(loader, "KNOWLEDGE_BASE_PATH", tmp_path / "kb.json")
    url = urlparse(http_server)
    conn = HTTPConnection(url.hostname, url.port, timeout=5)
    conn.request(
        "POST",
        "/api/kb/import?filename=paper.pdf",
        body=pdf_bytes(),
        headers={"Content-Type": "application/pdf"},
    )
    response = conn.getresponse()
    result = json.loads(response.read())
    assert response.status == 201
    _, preview = _get(http_server, "/api/kb/document/" + result["document"])
    assert preview["exists"] and preview["chunks"][0]["page_number"] == 1
    conn.close()


def test_http_rejects_cross_origin_and_oversized_upload(http_server):
    url = urlparse(http_server)
    for headers, expected in [
        ({"Content-Type": "application/pdf", "Origin": "http://evil.invalid"}, 403),
        (
            {
                "Content-Type": "application/pdf",
                "Content-Length": str(MAX_PDF_BYTES + 1),
            },
            413,
        ),
        ({"Content-Type": "text/plain"}, 415),
    ]:
        conn = HTTPConnection(url.hostname, url.port, timeout=5)
        conn.request("POST", "/api/kb/import", body=b"", headers=headers)
        response = conn.getresponse()
        response.read()
        assert response.status == expected
        conn.close()


def test_delete_document_removes_upload_and_refreshes_index(tmp_path):
    from pathlib import Path
    from ingest.web_import import delete_document

    path = tmp_path / "kb.json"
    first = import_uploaded_pdf(
        pdf_bytes("First paper unique evidence."), "first.pdf", path
    )
    second = import_uploaded_pdf(pdf_bytes("Second paper remains."), "second.pdf", path)
    source = Path(load_knowledge_base(path)[0]["source_path"])
    result = delete_document(first["document"], path)
    assert result["deleted_chunks"] > 0
    assert not source.exists()
    assert {item["doc_id"] for item in load_knowledge_base(path)} == {
        second["document"]
    }
    with pytest.raises(FileNotFoundError):
        delete_document(first["document"], path)
    delete_document(second["document"], path)
    assert load_knowledge_base(path) == []
    assert not import_uploaded_pdf(
        pdf_bytes("First paper unique evidence."), "again.pdf", path
    )["deduplicated"]


def test_delete_document_preserves_external_sources_and_failed_write(
    tmp_path, monkeypatch
):
    import ingest.web_import as module
    from ingest.builder import save_knowledge_base

    original = tmp_path / "original.pdf"
    original.write_bytes(b"original")
    path = tmp_path / "kb.json"
    save_knowledge_base([{"doc_id": "legacy", "source_path": str(original)}], path)
    before = path.read_bytes()
    with monkeypatch.context() as patch:

        def fail(*args):
            raise OSError("disk full")

        patch.setattr(module, "save_knowledge_base", fail)
        with pytest.raises(OSError):
            module.delete_document("legacy", path)
    assert path.read_bytes() == before and original.exists()
    module.delete_document("legacy", path)
    assert original.exists()


def test_http_delete_updates_browse_and_rejects_cross_origin(
    http_server, tmp_path, monkeypatch
):
    path = tmp_path / "kb.json"
    monkeypatch.setattr(web_app, "KNOWLEDGE_BASE_PATH", str(path))
    result = import_uploaded_pdf(pdf_bytes(), "paper.pdf", path)
    url = urlparse(http_server)
    for origin, expected in [
        ("http://evil.invalid", 403),
        (http_server, 200),
        (http_server, 404),
    ]:
        conn = HTTPConnection(url.hostname, url.port, timeout=5)
        conn.request(
            "POST",
            "/api/kb/delete",
            body=json.dumps({"doc_id": result["document"]}),
            headers={"Content-Type": "application/json", "Origin": origin},
        )
        response = conn.getresponse()
        response.read()
        assert response.status == expected
        conn.close()
    assert load_knowledge_base(path) == []


def test_async_import_progress_and_project_attachment(
    http_server, monkeypatch, tmp_path
):
    from threading import Event
    from time import monotonic, sleep

    from ingest import web_import
    from ingest.import_jobs import ImportQueue
    from project_api import create_api
    from test_web_app import _post_json

    path = tmp_path / "kb.json"
    monkeypatch.setattr(web_app, "KNOWLEDGE_BASE_PATH", path)
    monkeypatch.setattr(web_app, "IMPORT_QUEUE", ImportQueue(capacity=1))
    api = create_api(
        tmp_path / "projects.sqlite3", lambda: path, web_app.MODEL_SETTINGS
    )
    monkeypatch.setattr(web_app, "PROJECT_API", api)
    _, project = _post_json(
        http_server, "/api/v1/projects", {"name": "Selected papers"}
    )
    _, limits = _get(http_server, "/api/kb/imports")
    assert limits == {"maxBytes": MAX_PDF_BYTES, "maxPages": web_import.MAX_PDF_PAGES}

    started, release = Event(), Event()
    extract = web_import._extract_page_text

    def pause(page):
        started.set()
        assert release.wait(10)
        return extract(page)

    monkeypatch.setattr(web_import, "_extract_page_text", pause)
    url = urlparse(http_server)

    def submit():
        conn = HTTPConnection(url.hostname, url.port, timeout=3)
        try:
            conn.request(
                "POST",
                "/api/kb/imports?filename=study.pdf&project=" + project["id"],
                body=pdf_bytes(),
                headers={"Content-Type": "application/pdf"},
            )
            response = conn.getresponse()
            return response.status, json.loads(response.read())
        finally:
            conn.close()

    try:
        status, job = submit()
        assert status == 202 and started.wait(3)
        endpoint = "/api/kb/imports/" + job["id"]
        _, snapshot = _get(http_server, endpoint)
        assert snapshot["status"] == "parsing" and snapshot["page"] == 0
        assert _get(http_server, "/api/health")[1]["ok"]
        assert submit()[0] == 409
    finally:
        release.set()
    deadline = monotonic() + 5
    while monotonic() < deadline:
        _, snapshot = _get(http_server, endpoint)
        if snapshot["status"] in ("done", "failed"):
            break
        sleep(0.02)
    assert snapshot["status"] == "done"
    assert snapshot["pages"] == snapshot["page"] == 1
    _, state = _get(http_server, "/api/v1/projects?project=" + project["id"])
    assert state["docs"] == [snapshot["result"]["document"]]
    doc = state["docs"][0]
    assert not path.exists()
    assert not _get(http_server, "/api/v1/projects?project=library")[1]["docs"]
    private = api.state.papers.path(project["id"])
    assert private.parent.name == project["id"]
    assert load_knowledge_base(private)[0]["doc_id"] == doc
    assert api.state.pdf(project["id"], doc).read_bytes() == pdf_bytes()
    assert api.state.pdf("library", doc) is None
    for pid, expected in [(project["id"], 200), ("library", 404), ("0" * 32, 404)]:
        conn = HTTPConnection(url.hostname, url.port, timeout=3)
        conn.request("GET", "/api/v1/pdf?doc=" + doc + "&project=" + pid)
        response = conn.getresponse()
        assert response.status == expected
        response.read()
        conn.close()
    assert not list((tmp_path / "uploads").glob(".pending-*"))


def test_configured_limits_reject_excess_pages_and_truncated_uploads(
    tmp_path, monkeypatch
):
    from ingest import web_import

    path = tmp_path / "kb.json"
    monkeypatch.setattr(web_import, "MAX_PDF_PAGES", 1)
    writer = PdfWriter()
    for _ in range(2):
        writer.add_blank_page(width=100, height=100)
    buffer = io.BytesIO()
    writer.write(buffer)
    with pytest.raises(ValueError, match="1 页"):
        import_uploaded_pdf(buffer.getvalue(), "too-many.pdf", path)
    with pytest.raises(ValueError, match="上传未完成"):
        web_import.stage_pdf(io.BytesIO(b"%PDF-1.7"), 100, path)
    assert not path.exists()
    assert not list((tmp_path / "uploads").iterdir())
