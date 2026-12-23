import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { mountSelect } from "../../web/lib/select-menu.js";

function setup(t, options) {
  const dom = new JSDOM('<select aria-label="选择">' + options + "</select>");
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  t.after(() => dom.window.close());
  return document.querySelector("select");
}

function press(key) {
  document.activeElement.dispatchEvent(
    new window.KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
    }),
  );
}

test("keyboard navigation previews options without changing the selection until confirmed", (t) => {
  const select = setup(
    t,
    '<option value="a">Atlas</option><option value="b">Boreal</option>',
  );
  const { trigger, destroy } = mountSelect(select, "project");
  trigger.focus();
  press("ArrowDown");
  assert.equal(document.activeElement.getAttribute("aria-selected"), "true");
  press("ArrowDown");
  assert.equal(document.activeElement.textContent, "Boreal");
  press("Escape");
  assert.equal(document.activeElement, trigger);
  assert.equal(select.value, "a");
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  trigger.click();
  press("b");
  press("Enter");
  assert.equal(select.value, "b");
  assert.equal(trigger.textContent, "Boreal");
  trigger.click();
  document.body.dispatchEvent(
    new window.Event("pointerdown", { bubbles: true }),
  );
  assert.equal(document.querySelector(".rc-menu"), null);
  trigger.click();
  destroy();
  assert.equal(document.querySelector(".rc-menu"), null);
  assert.equal(select.hidden, false);
});

test("retrieval reflects the actual value when a change handler rejects hybrid mode", (t) => {
  const select = setup(
    t,
    '<option value="keyword">BM25</option><option value="hybrid">混合检索</option>',
  );
  select.onchange = () => {
    select.value = "keyword";
  };
  const { trigger } = mountSelect(select, "retrieval");
  trigger.click();
  press("End");
  press("Enter");
  assert.equal(trigger.textContent, "BM25");
  assert.equal(document.querySelector(".rc-menu"), null);
});

test("export omits the placeholder and allows the same format twice", (t) => {
  const select = setup(
    t,
    '<option disabled value="">选择格式</option><option value="csv">CSV</option>',
  );
  const downloads = [];
  select.onchange = () => downloads.push(select.value);
  const { trigger } = mountSelect(select, "export");
  for (let i = 0; i < 2; i++) {
    trigger.click();
    assert.equal(document.querySelectorAll('[role="menuitem"]').length, 1);
    press("Enter");
  }
  assert.deepEqual(downloads, ["csv", "csv"]);
  assert.equal(trigger.textContent, "导出");
});
