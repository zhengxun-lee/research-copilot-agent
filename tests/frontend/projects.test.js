import test from "node:test";
import assert from "node:assert/strict";
import { formatTable } from "../../frontend/projects/export.ts";

const papers = [{ id: "a", title: '=Test "A" | A_B' }];
const state = {
  columns: [{ id: "accuracy", name: "Result & metric" }],
  cells: {
    a: {
      accuracy: {
        mode: "model",
        text: "Accuracy 91.5% [2]\nAda",
        refs: [{ page: 1 }, { page: 5 }],
      },
    },
  },
};

test("CSV prevents formula interpretation and quotes embedded separators", () => {
  const output = formatTable(state, papers, "csv");
  assert.ok(output.startsWith("\uFEFF"));
  assert.ok(output.includes('"\'=Test ""A"" | A_B"'));
  assert.ok(output.includes("91.5% [2]\nAda ([2] p.5)"));
  assert.ok(!output.includes("p.1"));
});

test("Markdown and LaTeX escape table content and retain cited pages", () => {
  const md = formatTable(state, papers, "md");
  assert.ok(md.includes("\\| A_B"));
  assert.ok(md.includes("<br>Ada ([2] p.5)"));
  const tex = formatTable(state, papers, "tex");
  assert.ok(tex.includes("Result \\& metric"));
  assert.ok(tex.includes("A\\_B"));
  assert.ok(tex.includes("91.5\\% [2] Ada ([2] p.5)"));
  assert.ok(tex.endsWith("\\end{tabular}"));
});

import { compareScores } from "../../frontend/projects/comparison.ts";

test("compare only compatible splits, groups and units and preserve precision", () => {
  const a = { header: "RTE", value: "52.1", split: "dev", group: "single" };
  assert.equal(
    compareScores(a, { ...a, value: "60.5", split: "development" }).difference,
    "+8.4",
  );
  for (const other of [
    { header: "F1" },
    { value: "60.5%" },
    { group: "ensemble" },
    { split: "test" },
    { split: "" },
  ])
    assert.ok(compareScores(a, { ...a, ...other }).reason);
  assert.equal(
    compareScores({ ...a, value: "52.1%" }, { ...a, value: "51.9%" })
      .difference,
    "-0.2 个百分点",
  );
});

import { parseIntent } from "../../frontend/projects/intent.ts";

test("paper chat distinguishes requests for outputs from questions about them", () => {
  for (const text of [
    "对比这几篇论文的实验结果",
    "请生成实验对比表",
    "做一次实验对比表",
    "比较各模型的实验设置",
  ]) {
    assert.equal(parseIntent(text).kind, "matrix", text);
  }
  for (const text of [
    "帮我对比一下这两篇论文",
    "compare these papers",
    "这份报告的证据充分吗？",
    "不要生成报告",
    "论文中如何对比实验结果？",
    "对比学习有哪些局限？",
    "不要对比这几篇论文",
    "/问答 生成研究报告",
  ]) {
    assert.equal(parseIntent(text).kind, "ask", text);
  }
  for (const text of [
    "生成研究报告",
    "整理一份研究报告",
    "请帮我写一篇研究报告",
    "generate a report",
  ]) {
    assert.equal(parseIntent(text).kind, "report", text);
    assert.ok(parseIntent(text).query);
  }
  assert.equal(
    parseIntent("基于这些论文写一份关于推理成本的研究报告").query,
    "推理成本",
  );
  assert.equal(parseIntent("生成研究报告：GLUE").query, "GLUE");
  assert.equal(parseIntent("/问答 生成报告").query, "生成报告");
});

test("table lookup uses a single heading and supports optional method filters", () => {
  for (const text of [
    "查原表 CoLA",
    "查找原表中的 CoLA",
    "从表格中提取 CoLA 的数值",
    "lookup CoLA",
  ]) {
    assert.deepEqual(parseIntent(text), {
      kind: "tables",
      query: "CoLA",
      method: "",
    });
  }
  assert.deepEqual(parseIntent("/查数 RTE BERT BASE"), {
    kind: "tables",
    query: "RTE",
    method: "BERT BASE",
  });
  assert.equal(parseIntent("CoLA 在原表中是多少？").kind, "ask");
});
