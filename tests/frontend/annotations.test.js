import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  indexPassages,
  selectionIn,
} from "../../frontend/projects/annotations.ts";

test("the selected occurrence survives focus changes and PDF text layer reflow", (t) => {
  const dom = new JSDOM(
    '<main><div class="textLayer"><span>Result 42</span> <span>Res</span><span>ult 42</span></div></main><textarea></textarea>',
  );
  t.after(() => dom.window.close());
  const doc = dom.window.document;
  const frame = doc.querySelector("main");
  const layer = frame.firstElementChild;
  const spans = layer.children;
  const selection = doc.getSelection();
  selection.setBaseAndExtent(spans[2].firstChild, 6, spans[1].firstChild, 0);
  const target = selectionIn(frame, 4);
  selection.removeAllRanges();
  doc.querySelector("textarea").focus();
  assert.equal(target.range.toString(), "Result 42");
  assert.deepEqual(target.passage, { text: "Result 42", offset: 8, page: 4 });
  layer.innerHTML =
    "<span>Result 42</span><span>Result</span>\n<span>42</span>";
  const find = indexPassages(layer);
  const match = find(target.passage.text, target.passage.offset);
  assert.equal(match.startContainer, layer.children[1].firstChild);
  assert.equal(match.endContainer, layer.children[2].firstChild);
  assert.equal(find("Result 42").startContainer, layer.firstChild.firstChild);
  assert.equal(find("missing"), undefined);
});

test("ignore empty selections and selections spanning the PDF and surrounding controls", (t) => {
  const dom = new JSDOM(
    '<main><div class="rp-textpage"><p>Reading text</p></div></main><button>Translate</button>',
  );
  t.after(() => dom.window.close());
  const doc = dom.window.document;
  const frame = doc.querySelector("main");
  const paragraph = doc.querySelector("p").firstChild;
  const selection = doc.getSelection();
  selection.collapse(paragraph, 1);
  assert.equal(selectionIn(frame, 1), undefined);
  selection.setBaseAndExtent(
    paragraph,
    1,
    doc.querySelector("button").firstChild,
    2,
  );
  assert.equal(selectionIn(frame, 1), undefined);
  selection.setBaseAndExtent(paragraph, 8, paragraph, 12);
  assert.deepEqual(selectionIn(frame, 1).passage, {
    text: "text",
    offset: 7,
    page: 1,
  });
});
