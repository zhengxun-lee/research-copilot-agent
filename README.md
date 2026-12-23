# Research Copilot

## Project background

Comparing papers means keeping track of how each study defined its task, split its data and measured its results. By the time you start writing, a score in a spreadsheet or a sentence in your notes can be hard to trace back to the original evidence.

Research Copilot brings literature review and close reading into one browser workspace. Use **Deep Research** to ask questions across papers, organize results and draft reports with citations. Open **Paper Reader** to highlight a passage, write a note, translate it or ask a follow-up question.

[简体中文](README.zh-CN.md) · [Features](#features) · [Quick start](#quick-start) · [Verify results](#verify-results) · [Benchmarks](#benchmarks)

![Research Copilot home page with its animated orbital mark](docs/screenshots/home.gif)

## Features

### Deep Research

Use **+** to upload PDFs to a conversation. Follow-up questions use the same collection. You can narrow the selection below the input box or click a citation to open the source page beside the answer.

| Task | Try this in the chat | What happens |
| --- | --- | --- |
| Explore a difference | `Compare these papers` | Follow the citations and ask about differences in assumptions, methods or limitations. |
| Build a comparison table | `/compare` | Review methods, datasets and results in the same thread. Add your own columns, edit individual cells and export to CSV, Markdown or LaTeX. |
| Check a reported score | `/lookup <column>` | Inspect matching rows, scores and dataset splits. Click a value to locate the original cell or select two rows to check whether they can be compared. |
| Draft a report | `/report <topic>` | Gather evidence from the selected papers and export a cited report with the source excerpts as Markdown. |

**Organize conversations by project.** Conversations in a project share background information and research priorities. Each conversation keeps its own PDFs, index and messages. Standalone conversations work too.

**A model is optional.** Without one, answers, table cells and reports show retrieved excerpts, which may lack context. Connect a model for synthesis or to ask questions without attaching papers. Table lookup always runs locally.

### Paper Reader

Open a PDF in **论文阅读器** and select a passage.

- **Highlight and annotate.** Write a note beside the text and press `Ctrl + Enter` or `⌘ + Enter` to save. Click the highlight to revisit or edit the note.
- **Ask about a passage.** Choose **提问** to include the selection in your question. The conversation stays focused on the open paper.
- **Translate locally.** Choose **翻译** to translate between English and Chinese. You can save the translation as a note. This requires a compatible browser and may prompt a language pack download.

![A note attached to a highlighted passage in the PDF](docs/screenshots/reader.png)

To take several papers into a new conversation, select them in the library and click **用选中论文新建研究**. The conversation gets its own copies. Deleting it leaves the library originals and annotations intact.

## Quick start

Run the web app locally with Python 3.12. The frontend is prebuilt. **Reading, notes, local search and table lookup require no API key.** The interface is in Chinese and accepts English commands.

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

Open [127.0.0.1:7860](http://127.0.0.1:7860). For generated answers and reports, configure an OpenAI-compatible endpoint under **设置 → 对话模型** (Settings → Chat models).

**Privacy and deployment.** Keep this single-user server on localhost. It has no sign-in or access controls. Remote model providers may receive questions, relevant excerpts, project background and recent conversation history. See [model settings and storage](docs/configuration.md).

## Verify results

Upload a text-based PDF in **Deep Research** and type `/lookup` followed by a column heading from the paper. The results show matching rows, values and sources. Click a value to highlight its cell in the side-by-side PDF view, where you can check the row label, heading and table notes.

![Experimental results alongside the highlighted source cell in the PDF](docs/screenshots/compare.png)

Select two rows to check for differences in column headings, dataset splits and units. The app explains any mismatch it detects. Once you have checked the experimental setup and confirmed that the results are comparable, you can view the difference. You can also export the source rows as CSV.

## Benchmarks

We evaluated table lookup on 60 GLUE results from five public papers. Keyword search returned the target page in all 60 cases. The retrieved excerpts contained the target number in only 12 cases. The table extractor uses the positions of headers, row labels and values in the PDF to locate candidates.

| Table lookup outcome | Cases |
| --- | ---: |
| One candidate with the correct page, table and value | 56 |
| Multiple candidates, including the labelled result | 4 |
| No match or a single incorrect match | 0 |

In all four ambiguous cases, the same scores appeared in the main text and the appendix. Both locations appear in the results. This small development set covers text-based PDFs. Scans, merged headers and tables split across pages still need manual review.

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
