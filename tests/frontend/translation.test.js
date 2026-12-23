import test from "node:test";
import assert from "node:assert/strict";
import {
  localAvailability,
  localTranslation,
  preferredLanguage,
} from "../../frontend/projects/local-translation.ts";

test("local translation chooses a Chinese-English pair and disposes the translator", async (t) => {
  const calls = [],
    progress = [];
  const controller = new AbortController();
  const prior = globalThis.Translator;
  t.after(() => {
    if (prior) globalThis.Translator = prior;
    else delete globalThis.Translator;
  });
  assert.equal(preferredLanguage("Table 1: impact of sample size."), "zh");
  assert.equal(preferredLanguage("实验结果说明 BERT 编码器的有效性。"), "en");
  globalThis.Translator = {
    async availability(pair) {
      calls.push(pair);
      return "downloadable";
    },
    async create({ sourceLanguage, targetLanguage, monitor }) {
      calls.push({ sourceLanguage, targetLanguage });
      monitor({
        addEventListener: (name, cb) => {
          assert.equal(name, "downloadprogress");
          cb({ loaded: 0.62 });
        },
      });
      return {
        translate: async (text, opts) => {
          assert.equal(opts.signal, controller.signal);
          assert.equal(text, "Result");
          return "  结果  ";
        },
        destroy: () => calls.push("destroy"),
      };
    },
  };
  assert.equal(await localAvailability("zh"), "downloadable");
  assert.equal(
    await localTranslation("Result", "zh", controller.signal, (n) =>
      progress.push(n),
    ),
    "结果",
  );
  assert.deepEqual(progress, [62]);
  const pair = { sourceLanguage: "en", targetLanguage: "zh" };
  assert.deepEqual(calls, [pair, pair, "destroy"]);
});

test("a failed local model never calls the configured API", async (t) => {
  const prev = globalThis.Translator;
  t.after(() => {
    if (prev) globalThis.Translator = prev;
    else delete globalThis.Translator;
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("unexpected provider request");
  });
  let disposed = false;
  globalThis.Translator = {
    availability: async () => {
      throw new Error("not enabled");
    },
    create: async () => ({
      translate: async () => {
        throw new Error("language pack not installed");
      },
      destroy: () => {
        disposed = true;
      },
    }),
  };
  assert.equal(await localAvailability("en"), "unavailable");
  await assert.rejects(
    localTranslation("结果", "en", new AbortController().signal, () => {}),
    /not installed/,
  );
  assert.equal(disposed, true);
  assert.equal(fetch.mock.callCount(), 0);
});

test("an unresponsive browser cannot block the reader", async (t) => {
  const prev = globalThis.Translator;
  t.after(() => {
    if (prev) globalThis.Translator = prev;
    else delete globalThis.Translator;
  });
  globalThis.Translator = { availability: () => new Promise(() => {}) };
  assert.equal(await localAvailability("zh", 10), "timeout");
});
