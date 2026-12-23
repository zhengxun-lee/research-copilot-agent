import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import katex from "katex";
import { renderAnswer } from "../../frontend/projects/answer-markdown.ts";

const answer = (source) => JSDOM.fragment(renderAnswer(source, 2, katex));

test("research answers typeset dollar and backslash math with Markdown", () => {
  const root = answer(String.raw`## 定理

圆内接四边形 \(ABCD\) 满足

\[
AC \cdot BD = AB \cdot CD + BC \cdot AD
\]

| 项目 | 数值 |
| --- | --- |
| **面积** | $a^2$ |

$$
x=\frac{a}{b}
$$`);
  assert.equal(root.querySelectorAll(".katex").length, 4);
  assert.equal(root.querySelectorAll(".katex-display").length, 2);
  assert.equal(root.querySelector("table strong").textContent, "面积");
  assert.equal(root.querySelector("h2").textContent, "定理");
});

test("citations act only on valid numbers outside code, links and formulas", () => {
  const root = answer(
    "事实 [1][2] [17] `[1] $x$` $[1]$ [2](https://example.org)\n\n```py\nprint('[1]')\n```",
  );
  assert.deepEqual(
    [...root.querySelectorAll("button")].map((b) => b.dataset.ref),
    ["1", "2"],
  );
  assert.equal(
    root.querySelector("a").getAttribute("rel"),
    "noopener noreferrer nofollow",
  );
  assert.equal(
    root.querySelector("pre code").textContent.trim(),
    "print('[1]')",
  );
  assert.match(root.textContent, /\[17\]/);
});

test("untrusted Markdown, remote images and unsupported math stay inert", () => {
  const root = answer(
    '<img src=x onerror="alert(1)"> ![remote](https://example.org/x) [js](javascript:alert) $\\unknown{<script>}$',
  );
  assert.equal(
    root.querySelectorAll("img,script,[onerror],a[href^='javascript:']").length,
    0,
  );
  assert.ok(root.querySelector(".rp-math-source"));
});
