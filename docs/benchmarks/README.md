# 论文检索和原表定位

先运行[实验表格定位评测](evidence.md)，再使用同一批已校验的 PDF 测试网页检索路径。两项都不需要模型密钥。

```bash
python scripts/benchmark_evidence.py --download
python scripts/benchmark_search.py
```

## 单篇检索基准

[本次测量](search-run.json)使用 Intel Core i7-13620H、Python 3.12.3、SQLite 3.45.1。脚本把 5 篇论文的 842 个片段放入同一个临时 FTS5 数据库，按[标注](glue-tables.json)组合方法、GLUE、数据划分和表头。每题指定一篇论文，返回最多 6 条结果。脚本逐题检查三组的片段和顺序，出现差异立即停止。

| 计划 | P50（毫秒） | P95（毫秒） |
| --- | ---: | ---: |
| 原查询，按论文 ID 过滤 | 0.7053 | 0.9339 |
| 限制 FTS5 行号范围，未命中应用缓存 | 0.5733 | 0.7686 |
| 同一查询立即重复 | 0.0615 | 0.0918 |

60 条查询各执行 10 轮，每种条件 600 次。每题先清空应用层排序缓存，交替安排原查询与新查询的先后次序。两者共用当前的去重和选页逻辑。重复组紧跟范围检索，衡量应用缓存命中的耗时。未清理操作系统文件缓存，未包含 PDF 解析、索引构建、HTTP 或生成模型。两种查询计划都在 60 道题的前 6 条中找到了标注页。

原表评测中的 BM25 对照使用内存关键词检索。它另外检查截断后的证据文本是否包含目标数字。两个基准使用同一批论文，测量的路径和指标不同。多篇论文之间的候选覆盖、缓存隔离和索引替换由 `tests/test_search.py` 单独验证。

## Context Engine 本地基准

```bash
mkdir -p artifacts
python scripts/benchmark_context.py > artifacts/context-benchmark.json
```

两个固定场景：长对话，以及附带大工具返回值的长对话。两种实现分别为固定轮数 Memory 与 ContextMemory。
不需要模型 Key，不发起模型请求；输入是显式合成的测试负载。

| 输出字段 | 含义 |
| --- | --- |
| estimated_prompt_tokens | 同一 UTF-8 保守估算器测得的活动上下文开销 |
| key_retention | 指定测试信息是否出现在当前上下文；0/1，不是通用信息保留率 |
| archived_key_recoverable | 是否能经档案查询恢复指定信息 |
| elapsed_ms | 本地一次运行耗时，包含初始化与 SQLite 操作 |
| live_model_task_success | null；没有测量真实模型任务成功率 |

正式实验应记录 commit、Python/依赖版本、机器、配置、采样次数与波动，并单独进行真实任务评价。
新的输出默认写入忽略提交的 `artifacts/`，避免将临时结果混入已审阅基准。
