# Research Copilot

[English](README.md) · [快速启动](#快速启动) · [实测结果](#实测结果) · [开发指南](docs/development.md)

一款在本机运行的桌面网页工具，帮你读论文、对比实验结果、回到 PDF 核对原文。上传几篇论文，在同一段对话里提问和整理数据，点一下分数就能看到它在原表中的位置。

![浏览器实录，Research Copilot 首页轨道动画](docs/screenshots/home.gif)

## 从一个分数回到原表

BERT BASE 在 CoLA 上的 **52.1** 是开发集还是测试集结果？它和 BERT LARGE 的 **60.5** 能直接相减吗？

输入 `查原表 CoLA`，勾选两行，点击 **52.1**。右侧会打开 [BERT 论文第 6 页](https://arxiv.org/pdf/1810.04805#page=6)，高亮表 1 的对应单元格。核对数据划分、指标、单位和实验设置后，可以计算差值，也可以把证据导出为 CSV。

![左侧选择 BERT BASE 和 BERT LARGE，右侧 PDF 高亮原表中的 52.1](docs/screenshots/compare.png)

**深度研究**　每个对话有独立的论文、索引、消息和任务。在输入框点击 **＋** 上传 PDF，接着提问、生成实验对比表或整理带引用的报告。也可以建立项目，为多个对话设置共同的研究背景。

**论文阅读器**　阅读器有独立的论文库。选中原文就能就地写批注、翻译，或只围绕当前论文提问。中英翻译在支持该功能的浏览器本机完成，首次使用可能需要下载语言包，不支持时不会转发到云端。

![在 BERT 摘要中划选原文并就地记录批注](docs/screenshots/reader.png)

## 快速启动

建议使用 Python 3.12。仓库已包含编译好的网页资源，直接运行无需安装 Node.js。

```bash
git clone https://github.com/zhengxun-lee/research-copilot-agent.git
cd research-copilot-agent
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python web_app.py
```

打开 [127.0.0.1:7860](http://127.0.0.1:7860)。

1. 进入「深度研究」，点击 **＋** 上传带文字层的 PDF。可以直接用 [BERT 论文](https://arxiv.org/pdf/1810.04805) 试一遍。
2. 等待导入完成，发送 `查原表 CoLA`，点击 **52.1**。阅读、批注、检索和原表查数都无需模型密钥。
3. 在「设置 → 对话模型」配置兼容 OpenAI 接口的服务，即可生成回答和报告。没有上传论文时也能直接提问。

使用远程模型时，问题、相关原文和对话上下文可能发送给服务商。处理私有材料前请查看[配置与数据存储](docs/configuration.md)。当前版本面向本机单用户，未提供账号鉴权，请保留默认的本机监听地址。

## 实测结果

在 5 篇公开论文的 60 个 GLUE 表格定位任务中，**56 项唯一定位正确，4 项有多个候选**，全部候选集合均包含标注单元格。测试未调用模型。这是一个小型开发集，扫描件、合并表头和跨页表格仍需人工核验。

另一组测试将 842 个文本片段写入同一个 SQLite FTS5 索引，每次指定其中一篇论文检索。60 条查询在三种条件下的前 6 条结果和顺序完全一致，均包含目标页。

| 本地检索，每种条件各 600 次 | 中位耗时 | P95 |
| --- | ---: | ---: |
| 原 BM25，按论文 ID 过滤 | 0.705 毫秒 | 0.934 毫秒 |
| 限定论文行号范围，缓存未命中 | 0.573 毫秒 | 0.769 毫秒 |
| 立即重复相同查询，缓存命中 | 0.062 毫秒 | 0.092 毫秒 |

计时不含 PDF 解析、建索引、HTTP 和模型生成。[测试方法与环境](docs/benchmarks/README.md) · [检索结果](docs/benchmarks/search-run.json) · [逐题查数记录](docs/benchmarks/evidence-run.json)

```bash
python scripts/benchmark_evidence.py --download
python scripts/benchmark_search.py
```

第一条命令下载并校验 5 篇论文，保存到 `artifacts/papers/`。两项评测都在 `artifacts/` 下生成结果，不会写入个人论文库。

## 参与开发

Python 服务直接加载 `web/` 下的网页资源，深度研究和阅读器的 React、TypeScript 源码在 `frontend/projects/`。重新构建可使用 Node.js 24.15 及以上的 24.x 版本。

```bash
python -m pip install -e ".[dev]"
npm ci
make build-web
npm run check
npm test
python -m pytest -q
```

[系统架构](docs/architecture.md) · [检索与路由](docs/methods.md) · [评测细节](docs/benchmarks/evidence.md) · [开发与维护](docs/development.md)
