"""Compare document-filtered BM25 plans on the same local FTS5 database."""

import argparse
from contextlib import closing
import json
from math import ceil
from pathlib import Path
import platform
import sqlite3
from statistics import median
from tempfile import TemporaryDirectory
from time import perf_counter_ns

from benchmark_evidence import ROOT, source, build_chunks_from_pdf
from research import search


class Baseline(search.Catalog):
    """Previous unbounded rowid plan with the original top-80 candidate window."""

    def ranked(self, ids, query, budget):
        words = tuple(dict.fromkeys(search.tokens(query)))[:48]
        phrase = " OR ".join('"' + w.replace('"', '""') + '"' for w in words)
        if self.index.is_symlink() or not self.index.is_file():
            raise RuntimeError("missing index")
        with closing(sqlite3.connect(self.index.as_uri() + "?mode=ro", uri=True)) as db:
            if db.execute("SELECT version FROM metadata").fetchone() != (self.version,):
                raise RuntimeError("stale index")
            rows = db.execute(
                """SELECT doc,pos FROM passages WHERE passages MATCH ? AND doc IN (?)
                ORDER BY bm25(passages,0,0,1,0.35), rowid LIMIT ?""",
                (phrase, *ids, max(80, budget * 12)),
            )
            return [(doc, self[doc][pos]) for doc, pos in rows]


def compare(docs, cases, rounds):
    baseline = Baseline(docs.index, docs.version)
    baseline.update(docs)
    timings = {"baseline": [], "scoped": [], "repeat": []}
    hits = 0
    for turn in range(rounds):
        for doc, query, page in cases:
            search._positions.cache_clear()
            order = ["baseline", "scoped", "repeat"]
            if turn % 2:
                order = ["scoped", "repeat", "baseline"]
            results = {}
            for key in order:
                corpus = baseline if key == "baseline" else docs
                start = perf_counter_ns()
                found = search.retrieve(corpus, [doc], query, 6)
                timings[key].append((perf_counter_ns() - start) / 1e6)
                results[key] = found
            if not results["baseline"] == results["scoped"] == results["repeat"]:
                raise RuntimeError(f"Top 6 changed for {doc} / {query}")
            if turn == 0:
                hits += any(
                    item.get("page_number", item.get("page")) == page
                    for _, item in found
                )
    return {
        "papers": len(docs),
        "chunks": sum(map(len, docs.values())),
        "queries": len(cases),
        "rounds": rounds,
        "top6_identical": True,
        "page_hits_at_6": hits,
        "python": platform.python_version(),
        "sqlite": sqlite3.sqlite_version,
        "milliseconds": {
            name: {
                "p50": round(median(values), 4),
                "p95": round(sorted(values)[ceil(0.95 * len(values)) - 1], 4),
            }
            for name, values in timings.items()
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf-dir", type=Path, default=ROOT / "artifacts/papers")
    parser.add_argument("--download", action="store_true")
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts/search.json")
    args = parser.parse_args()
    with TemporaryDirectory() as tmp:
        docs = search.Catalog(Path(tmp) / "index.json", "benchmark")
        cases = []
        for paper in json.loads(
            (ROOT / "docs/benchmarks/glue-tables.json").read_text()
        ):
            doc = paper["name"]
            docs[doc] = build_chunks_from_pdf(
                source(paper, args.pdf_dir, args.download)
            )
            for row in paper["rows"]:
                for header in row["values"]:
                    query = f'{row["method"]} GLUE {row["split"]} {header}'
                    cases.append((doc, query, paper["page"]))
        if not search.build(docs.index, docs, docs.version):
            raise SystemExit("This benchmark requires SQLite FTS5")
        report = compare(docs, cases, rounds=10)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
