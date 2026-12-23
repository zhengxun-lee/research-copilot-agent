"""Score retrieval and table lookup on the same released papers, without model calls."""

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import pdfplumber
import pypdf
from ingest.builder import build_chunks_from_pdf
from ingest.web_import import import_uploaded_pdf
from project_evidence import evidence
from research.tables import lines, norm, page_results


def source(paper, folder, download):
    path = folder / (paper["arxiv"] + ".pdf")
    url = "https://arxiv.org/pdf/" + paper["arxiv"]
    if not path.exists() and download:
        with urlopen(url, timeout=60) as response:
            data = response.read()
    elif path.exists():
        data = path.read_bytes()
    else:
        raise SystemExit(f"Missing {path}. Use --download or provide {url}")
    if hashlib.sha256(data).hexdigest() != paper["sha256"]:
        raise SystemExit(
            f"Unexpected PDF version for {url}. Review labels before changing the digest."
        )
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return path


def measure(paper, path):
    doc = paper["name"]
    docs = {doc: build_chunks_from_pdf(path)}
    headings = {h for r in paper["rows"] for h in r["values"]}
    by_header = {h: [] for h in headings}
    with pdfplumber.open(path) as pdf:
        for i, page in enumerate(pdf.pages, 1):
            rows = lines(page)
            for heading in headings:
                by_header[heading].extend(page_results(page, i, heading, rows=rows))
            page.close()
    for row in paper["rows"]:
        for header, expected in row["values"].items():
            query = f'{row["method"]} GLUE {row["split"]} {header}'
            refs = evidence(docs, [doc], query)
            pages = [r for r in refs if r["page"] == paper["page"]]
            exact = re.compile(r"(?<![\d.])" + re.escape(str(expected)) + r"(?!\d)")
            matches = [
                r
                for r in by_header[header]
                if norm(r["method"]) == norm(row["method"])
                and {"development": "dev"}.get(r["split"], r["split"]) == row["split"]
            ]

            def correct(r):
                return (
                    r["page"] == paper["page"]
                    and r["table"] == paper["table"]
                    and float(r["value"].replace("−", "-").rstrip("%")) == expected
                )

            status = (
                "missing"
                if not matches
                else (
                    "ambiguous"
                    if len(matches) > 1
                    else "correct" if correct(matches[0]) else "wrong"
                )
            )
            yield dict(
                paper=doc,
                query=query,
                expected=expected,
                bm25_page_hit=bool(pages),
                bm25_page_and_number=any(exact.search(r["text"]) for r in pages),
                table_hit=any(map(correct, matches)),
                status=status,
                candidates=[
                    {"page": m["page"], "table": m["table"], "value": m["value"]}
                    for m in matches
                ],
            )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf-dir", type=Path, default=ROOT / "artifacts" / "papers")
    parser.add_argument("--download", action="store_true")
    parser.add_argument(
        "--output", type=Path, default=ROOT / "artifacts" / "evidence.json"
    )
    parser.add_argument(
        "--demo-kb", type=Path, help="Import the five PDFs into a NEW demo library"
    )
    args = parser.parse_args()
    if args.demo_kb and args.demo_kb.exists():
        raise SystemExit("Choose a new demo library file")
    papers = json.loads((ROOT / "docs/benchmarks/glue-tables.json").read_text())
    results = []
    for paper in papers:
        path = source(paper, args.pdf_dir, args.download)
        print("Evaluating", paper["name"], flush=True)
        results.extend(measure(paper, path))
        if args.demo_kb:
            import_uploaded_pdf(path.read_bytes(), paper["name"] + ".pdf", args.demo_kb)
    summary = {
        "n": len(results),
        "pdfplumber": pdfplumber.__version__,
        "pypdf": pypdf.__version__,
    }
    for key in ("bm25_page_hit", "bm25_page_and_number", "table_hit"):
        summary[key] = sum(r[key] for r in results)
    for key in ("correct", "missing", "ambiguous", "wrong"):
        summary[key] = sum(r["status"] == key for r in results)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(dict(summary=summary, cases=results), indent=2) + "\n"
    )
    print(summary)


if __name__ == "__main__":
    main()
