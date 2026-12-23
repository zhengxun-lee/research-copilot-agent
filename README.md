# Research Copilot

[简体中文](README.zh-CN.md) · [Quick start](#quick-start) · [Benchmarks](#what-we-measured) · [Development](docs/development.md)

A desktop web app for reading papers and checking experimental results. Ask a question across PDFs, compare reported scores, then click a number to see the original table cell.

![Research Copilot's animated home page, recorded in a desktop browser](docs/screenshots/home.gif)

## From a score to its source

BERT BASE scored **52.1** on CoLA. Which split was it? Was **60.5** reported under the same conditions? Open the two rows side by side with the source. The reader highlights the selected number on page 6 of the [BERT paper](https://arxiv.org/pdf/1810.04805#page=6). Check the experimental settings before calculating a difference, or export the evidence as CSV.

![CoLA results alongside Table 1 in the BERT PDF, with 52.1 highlighted](docs/screenshots/compare.png)

**Deep Research** keeps a separate collection for each conversation. Upload papers with **+**, ask follow-ups, build a comparison table or draft a cited report in the same thread. Optional projects share background instructions across conversations. Each thread keeps its own PDFs, index, messages and jobs.

**Paper Reader** keeps an independent library. Select a passage to save a note, translate it locally between English and Chinese, or ask a question about the open paper. Translation requires browser support and may need a one-time language pack download. There is no cloud translation fallback.

![A selected BERT passage with a note beside it](docs/screenshots/reader.png)

## Quick start

Run from a source checkout with Python 3.12. The built web assets are included.

```bash
git clone https://github.com/zhengxun-lee/research-copilot-agent.git
cd research-copilot-agent
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python web_app.py
```

Open [127.0.0.1:7860](http://127.0.0.1:7860). The interface is in Chinese.

1. Open **深度研究** and upload a text-based PDF with **+**. Try [BERT](https://arxiv.org/pdf/1810.04805).
2. Send `查原表 CoLA` and click **52.1**. PDF reading, notes, local search and table lookup work without a model key.
3. For generated answers and reports, configure an OpenAI-compatible endpoint in **设置 → 对话模型**. You can also ask general questions without attaching a PDF.

When using a remote model, relevant excerpts, questions and conversation context can leave your machine. Review [configuration and storage](docs/configuration.md) before working with private documents. Keep the server on localhost. This is a single-user application without account-based access control.

## What we measured

Five public papers, 60 labelled GLUE table lookups, no model calls. The table extractor returned **56 unique correct matches** and **4 ambiguous matches**. All 60 candidate lists included the labelled cell. Scan-only PDFs, merged headers and complex layouts can require manual checks. These measurements cover a small development set.

The separate search benchmark used 842 chunks in one SQLite FTS5 index. Each query targeted one paper. All 60 queries returned the same ordered top six passages across plans, including the labelled page.

| Local retrieval, 600 calls per plan | Median | P95 |
| --- | ---: | ---: |
| Original BM25 with document filter | 0.705 ms | 0.934 ms |
| BM25 restricted to the paper's row range, cache miss | 0.573 ms | 0.769 ms |
| Immediate repeat, cache hit | 0.062 ms | 0.092 ms |

Timings exclude PDF parsing, indexing, HTTP and model inference. [Method and environment](docs/benchmarks/README.md) · [Search results](docs/benchmarks/search-run.json) · [Per-case table results](docs/benchmarks/evidence-run.json)

```bash
python scripts/benchmark_evidence.py --download
python scripts/benchmark_search.py
```

The first command downloads five PDFs into `artifacts/papers/` and verifies their hashes. Both scripts write under `artifacts/`, outside your library.

## Development

The Python server serves the desktop UI from `web/`. React and TypeScript sources for research and reading live in `frontend/projects/`. Use Node.js 24.15+ on the 24.x line to rebuild them.

```bash
python -m pip install -e ".[dev]"
npm ci
make build-web
npm run check
npm test
python -m pytest -q
```

[Architecture](docs/architecture.md) · [Retrieval and routing](docs/methods.md) · [Benchmark details](docs/benchmarks/evidence.md) · [Contribution notes](docs/development.md)
