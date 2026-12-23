# Research Copilot

## Project background

A literature review often starts with a spreadsheet. You copy a score from one paper, find the same model in another, and notice a small discrepancy. **Which number belongs in your comparison?**

Take BERT LARGE on CoLA. The [BERT paper, Table 1](https://arxiv.org/pdf/1810.04805#page=6) reports **60.5** on the test set. The [RoBERTa paper, Table 5](https://arxiv.org/pdf/1907.11692#page=8) lists **60.6** for the same model on the development set. Without the split and the source row, that difference is easy to mistake for a performance gain.

Research Copilot keeps the evidence beside the comparison. Upload papers to a conversation, look up a metric, and click a score to highlight its cell in the original PDF. You can check the row, column and experiment notes before using the result in your own work.

[简体中文](README.zh-CN.md) · [Quick start](#quick-start) · [Try it with BERT](#check-a-result) · [Benchmarks](#benchmarks) · [Architecture](docs/architecture.md)

![Research Copilot home page with its animated orbital mark](docs/screenshots/home.gif)

## Quick start

Run the web app locally with Python 3.12. The frontend is prebuilt, and **the example below needs no API key**. The interface is in Chinese and accepts English commands.

```bash
git clone https://github.com/zhengxun-lee/research-copilot-agent.git
cd research-copilot-agent
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python web_app.py
```

<details>
<summary>Windows PowerShell</summary>

```powershell
git clone https://github.com/zhengxun-lee/research-copilot-agent.git
Set-Location research-copilot-agent
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe web_app.py
```

</details>

Open [127.0.0.1:7860](http://127.0.0.1:7860). Keep the server on localhost. It is designed for one user and has no sign-in or access controls.

## Check a result

**How far apart are BERT BASE and BERT LARGE on the CoLA test set?**

1. Download the [BERT paper](https://arxiv.org/pdf/1810.04805). Open **深度研究** (Deep Research) and use **+** to upload the PDF.
2. Once the paper is ready, send `/lookup CoLA`. Click **52.1** to open Table 1 on page 6. The reader highlights the cell in the BERT BASE row.
3. Select **BERT BASE** first and **BERT LARGE** second. Verify the split, metric, units and setup in the paper, then confirm the comparison. The difference is **+8.4** on the reported scale, from 52.1 to 60.5.

![BERT BASE and BERT LARGE selected on the left, with 52.1 highlighted in the source PDF on the right](docs/screenshots/compare.png)

To reproduce the mismatch above, add the [RoBERTa PDF](https://arxiv.org/pdf/1907.11692) to the same conversation and run `/lookup CoLA` again. Select **60.5** and **60.6**. The app flags the different splits and skips the subtraction. You can still export both source rows as CSV.

## Work with your own papers

### Deep Research

Each conversation has its own PDFs, search index, messages and tasks. Group related conversations in a project to share research background while keeping their papers separate.

| In the chat | What you get |
| --- | --- |
| `/lookup CoLA BERT` | Rows in the CoLA column filtered by method name, with links to the PDF. |
| `/compare` | A table of methods, datasets and results. Edit the columns and export to CSV, Markdown or LaTeX. |
| `/report Pretraining objectives and evaluation splits` | A report on the selected papers with numbered references and Markdown export. |

Without a model, the workspace shows matching excerpts. For generated answers and reports, add an OpenAI-compatible model under **设置 → 对话模型** (Settings → Chat models). You can then ask questions with or without attachments.

If you use a **remote model**, the provider may receive your questions, relevant excerpts, project background and recent conversation history. Check [model settings and storage](docs/configuration.md) before using private documents.

### Paper Reader

Open **论文阅读器** to read from a separate library. Select a passage to attach a note, ask about the open paper, or translate between English and Chinese. Translation runs on the device. It requires a compatible browser and may prompt you to download a language pack.

![A note attached to a highlighted passage in the BERT abstract](docs/screenshots/reader.png)

## Benchmarks

**Finding the page and finding the score are different tasks.** On 60 GLUE lookups across five papers, keyword search returned the right page every time. The retrieved excerpts contained the target number in only 12 cases. The table extractor uses the positions of headers, row labels and values in the PDF to locate candidates.

| Table lookup outcome | Cases |
| --- | ---: |
| One candidate with the correct page, table and value | 56 |
| Multiple candidates, including the labelled result | 4 |
| No match or a single incorrect match | 0 |

All four ambiguous cases came from DeBERTa. The authors reported the same scores in Table 1 and again in Table 12 of the appendix. Both locations appear in the results. This small development set covers text-based PDFs. Scans, merged headers and tables split across pages still need manual review.

[Evaluation method](docs/benchmarks/evidence.md) · [Labels](docs/benchmarks/glue-tables.json) · [All 60 results](docs/benchmarks/evidence-run.json)

<details>
<summary><strong>Retrieval latency and reproduction steps</strong></summary>

We indexed 842 passages in SQLite FTS5 and ran 60 single-paper queries ten times per configuration. All three returned the same top six passages in the same order for every query.

| Retrieval plan | Median | P95 |
| --- | ---: | ---: |
| BM25 with document ID filter | 0.705 ms | 0.934 ms |
| BM25 limited to the paper’s index range, cache miss | 0.573 ms | 0.769 ms |
| Immediate repeat, cache hit | 0.062 ms | 0.092 ms |

These timings cover local retrieval only. PDF parsing, indexing, HTTP and model inference are excluded.

```bash
python scripts/benchmark_evidence.py --download
python scripts/benchmark_search.py
```

The first command downloads and verifies five public PDFs. Both scripts write to `artifacts/` outside the paper library. Neither calls a model.

[Environment and methodology](docs/benchmarks/README.md) · [Timing data](docs/benchmarks/search-run.json)

</details>

## Development

The Python server loads the bundled UI from [web/](web/). The React and TypeScript sources for both workspaces live in [frontend/projects/](frontend/projects/). To rebuild and test, use a [supported Node.js version](package.json) and run the following in the activated Python environment.

```bash
python -m pip install -e ".[dev]"
npm ci
make build-web
npm run check
npm test
python -m pytest -q
```

[Development guide](docs/development.md) · [Architecture](docs/architecture.md) · [Retrieval and routing](docs/methods.md) · [Configuration](docs/configuration.md)
