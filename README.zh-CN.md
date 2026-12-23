# Research Copilot

## 项目背景

做文献调研时，我们常常要把多篇论文的实验结果整理到同一张表里。可同一个模型在同一个任务上，两篇论文给出的分数却不同。**对比表里该填哪一个？**

拿 BERT LARGE 在 CoLA 上的表现来说，[BERT 原论文的表 1](https://arxiv.org/pdf/1810.04805#page=6) 写的是 **60.5**，[RoBERTa 论文的表 5](https://arxiv.org/pdf/1907.11692#page=8) 里却是 **60.6**。查看表头和分组就会发现，前者来自测试集，后者来自开发集。如果只摘录模型名和分数，很容易把这 0.1 分误读为性能提升。

Research Copilot 把实验对比表和 PDF 原文放在同一个窗口。你可以在对话里查找多篇论文中的某项指标，点击分数，直接查看它在原表中的位置。写综述或整理实验基线时，随时都能回头核对行名、表头和实验条件。

[English](README.md) · [快速开始](#快速开始) · [核对实验结果](#核对实验结果) · [评测结果](#评测结果) · [系统架构](docs/architecture.md)

![Research Copilot 首页实录与轨道动画](docs/screenshots/home.gif)

## 快速开始

建议使用 Python 3.12。仓库已包含编译好的网页资源，无需安装 Node.js。**下面的查表和核验示例不需要模型密钥。**

```bash
git clone https://github.com/zhengxun-lee/research-copilot-agent.git
cd research-copilot-agent
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python web_app.py
```

<details>
<summary>Windows PowerShell 启动命令</summary>

```powershell
git clone https://github.com/zhengxun-lee/research-copilot-agent.git
Set-Location research-copilot-agent
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe web_app.py
```

</details>

在桌面浏览器打开 [127.0.0.1:7860](http://127.0.0.1:7860)。当前版本面向本机单用户，未提供账号鉴权，请保留默认的本机监听地址。

## 核对实验结果

**同一张表里，BERT LARGE 比 BERT BASE 高多少分？**

1. 下载 [BERT 论文](https://arxiv.org/pdf/1810.04805)，进入「深度研究」，点击输入框里的 **＋** 上传 PDF。
2. 导入完成后，发送 `查原表 CoLA`。点击 **52.1**，右侧会打开第 6 页，标出表 1 中 BERT BASE 对应的单元格。
3. 依次勾选 **BERT BASE** 和 **BERT LARGE**。核对数据划分、指标、单位和实验设置后，确认比较。按原表的计分方式，60.5 减去 52.1，差值为 **+8.4**。

![左侧勾选 BERT BASE 和 BERT LARGE，右侧高亮原表中的 52.1](docs/screenshots/compare.png)

**再试试开头提到的 60.5 和 60.6。** 把 [RoBERTa 论文](https://arxiv.org/pdf/1907.11692) 加入同一对话，再发一次 `查原表 CoLA`。勾选这两个分数，界面会提示「数据划分不同」，跳过差值计算。两条记录及其出处仍可导出为 CSV。

## 研究与阅读

### 深度研究

每个对话单独保存 PDF、检索索引、消息和任务。研究同一个课题时，可以把多个对话归入一个项目，共用研究背景。各对话的论文仍然分开管理。

| 在对话框中输入 | 可以得到什么 |
| --- | --- |
| `/查数 CoLA BERT` | 查找 CoLA 列中方法名含 BERT 的行，点击数值回到原表。 |
| `/对比` | 生成实验对比表，按论文列出方法、数据集、指标和结果。可自定义列，导出 CSV、Markdown 或 LaTeX。 |
| `/报告 预训练目标与评测设置` | 围绕指定主题整理带编号引用的研究报告，可导出 Markdown。 |

未配置模型时，问答和报告以原文摘录为主。在「设置 → 对话模型」中接入兼容 OpenAI 接口的模型后，即可生成回答和报告，也可以不上传论文直接提问。

**使用远程模型时**，问题、相关原文、项目背景和近期对话可能发送给服务商。处理未公开的论文前，请先查看[模型配置与数据存储](docs/configuration.md)。

### 论文阅读器

阅读器有独立的论文库。选中一段原文，就能在旁边写批注、围绕当前论文提问，或进行中英互译。翻译只在本机运行，需要浏览器支持，首次使用可能需要下载语言包。

![选中 BERT 摘要中的一段原文，在旁边写下批注](docs/screenshots/reader.png)

## 评测结果

**检索到了正确的页面，返回的片段里就一定有目标分数吗？** 在 5 篇论文的 60 个 GLUE 查数任务中，关键词检索每次都找到了目标页，但只有 12 次返回的原文片段包含目标数字。为此，查表功能会读取 PDF 中表头、行名和数字的位置，找出对应的候选单元格。

| 原表定位结果 | 任务数 |
| --- | ---: |
| 只有一个候选，页码、表号和数值均正确 | 56 |
| 有多个候选，其中包含标注结果 | 4 |
| 没有候选，或唯一候选错误 | 0 |

4 个多候选案例都来自 DeBERTa。论文正文表 1 和附录表 12 重复报告了同一组分数，系统保留了两个来源。这组评测使用的是带文字层的 PDF，样本量有限。扫描件、合并表头和跨页表格仍需人工核对。

[评测方法](docs/benchmarks/evidence.md) · [原始标注](docs/benchmarks/glue-tables.json) · [60 条逐题结果](docs/benchmarks/evidence-run.json)

<details>
<summary><strong>检索耗时与复现步骤</strong></summary>

将 842 个文本片段写入同一个 SQLite FTS5 索引，每次指定一篇论文检索。60 条查询在每种条件下各执行 10 轮，三组返回的前 6 条结果及顺序完全一致。

| 检索方式 | 中位耗时 | P95 |
| --- | ---: | ---: |
| BM25 按论文 ID 过滤 | 0.705 毫秒 | 0.934 毫秒 |
| BM25 限定论文索引范围，缓存未命中 | 0.573 毫秒 | 0.769 毫秒 |
| 立即重复相同查询，缓存命中 | 0.062 毫秒 | 0.092 毫秒 |

计时仅覆盖本地检索，不含 PDF 解析、建索引、HTTP 或模型生成。

```bash
python scripts/benchmark_evidence.py --download
python scripts/benchmark_search.py
```

第一条命令下载并校验 5 篇公开论文。两项评测都在 `artifacts/` 下生成结果，不调用模型，也不会写入个人论文库。

[测试环境与方法](docs/benchmarks/README.md) · [耗时记录](docs/benchmarks/search-run.json)

</details>

## 参与开发

Python 服务从 [web/](web/) 加载网页资源。深度研究和阅读器的 React、TypeScript 源码位于 [frontend/projects/](frontend/projects/)。如需修改前端，请安装[项目支持的 Node.js 版本](package.json)，激活 Python 虚拟环境后执行以下命令。

```bash
python -m pip install -e ".[dev]"
npm ci
make build-web
npm run check
npm test
python -m pytest -q
```

[开发指南](docs/development.md) · [系统架构](docs/architecture.md) · [检索与路由](docs/methods.md) · [配置说明](docs/configuration.md)
