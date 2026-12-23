# Research Copilot

## Project background

A literature review often starts with a spreadsheet. You copy a score from one paper, find the same model in another, and notice a small discrepancy. **Which number belongs in your comparison?**

Take BERT LARGE on CoLA. The [BERT paper, Table 1](https://arxiv.org/pdf/1810.04805#page=6) reports **60.5** on the test set. The [RoBERTa paper, Table 5](https://arxiv.org/pdf/1907.11692#page=8) lists **60.6** for the same model on the development set. Without the split and the source row, that difference is easy to mistake for a performance gain.

Research Copilot runs in your desktop browser. Use **Deep Research** to ask questions across papers and follow citations back to the PDF. Switch to **Paper Reader** to highlight a passage, add a note or translate it as you read.

[简体中文](README.zh-CN.md) · [Features](#features) · [Quick start](#quick-start) · [Try it with BERT](#check-a-result) · [Benchmarks](#benchmarks)

![Research Copilot home page with its animated orbital mark](docs/screenshots/home.gif)

## Features

### Deep Research

Use **+** to upload PDFs to a conversation. Follow-up questions use the same collection. You can narrow the selection below the input box or click a citation to open the source page beside the answer.

| Task | Try this in the chat | What happens |
| --- | --- | --- |
| Explore a difference | `Compare these papers` | Get a conversational answer with sources. Follow up with a question such as “Which paper includes an ablation study?” |
| Build a comparison table | `/compare` | Review methods, datasets and results in the same thread. Add a column for training cost, edit individual cells and export to CSV, Markdown or LaTeX. |
| Check a reported score | `/lookup CoLA` | Inspect matching rows, scores and dataset splits. Click a value to locate the original cell or select two rows to check whether they can be compared. |
| Draft a report | `/report Pretraining objectives and evaluation splits` | Gather evidence from the selected papers and export a cited report with the source excerpts as Markdown. |

**Organize conversations by project.** A project can share background instructions such as “Focus on low-resource experiments and keep development and test results separate.” Each conversation keeps its own PDFs, index and messages. Standalone conversations work too.

**A model is optional.** Without one, answers, table cells and reports show retrieved excerpts, which may lack context. Connect a model for synthesis or to ask questions without attaching papers. Table lookup always runs locally.

### Paper Reader

Open a PDF in **论文阅读器** and select a passage.

- **Highlight and annotate.** Write a note beside the text and press `Ctrl + Enter` or `⌘ + Enter` to save. Click the highlight to revisit or edit the note.
- **Ask about a passage.** Choose **提问** to include the selection in your question. The conversation stays focused on the open paper.
- **Translate locally.** Choose **翻译** to translate between English and Chinese. You can save the translation as a note. This requires a compatible browser and may prompt a language pack download.

![A note attached to a highlighted passage in the BERT abstract](docs/screenshots/reader.png)

To take several papers into a new conversation, select them in the library and click **用选中论文新建研究**. The conversation gets its own copies. Deleting it leaves the library originals and annotations intact.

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

Open [127.0.0.1:7860](http://127.0.0.1:7860). For generated answers and reports, configure an OpenAI-compatible endpoint under **设置 → 对话模型** (Settings → Chat models).

**Privacy and deployment.** Keep this single-user server on localhost. It has no sign-in or access controls. Remote model providers may receive questions, relevant excerpts, project background and recent conversation history. See [model settings and storage](docs/configuration.md).

## Check a result

**How far apart are BERT BASE and BERT LARGE on the CoLA test set?**

1. Download the [BERT paper](https://arxiv.org/pdf/1810.04805). Open **深度研究** (Deep Research) and use **+** to upload the PDF.
2. Once the paper is ready, send `/lookup CoLA`. Click **52.1** to open Table 1 on page 6. The reader highlights the cell in the BERT BASE row.
3. Select **BERT BASE** first and **BERT LARGE** second. Verify the split, metric, units and setup in the paper, then confirm the comparison. The difference is **+8.4** on the reported scale, from 52.1 to 60.5.

![BERT BASE and BERT LARGE selected on the left, with 52.1 highlighted in the source PDF on the right](docs/screenshots/compare.png)

To reproduce the mismatch above, add the [RoBERTa PDF](https://arxiv.org/pdf/1907.11692) to the same conversation and run `/lookup CoLA` again. Select **60.5** and **60.6**. The app flags the different splits and skips the subtraction. You can still export both source rows as CSV.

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
