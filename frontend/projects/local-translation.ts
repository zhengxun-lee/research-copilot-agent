type Pair = { sourceLanguage: string; targetLanguage: string };
type Translator = {
  translate: (
    text: string,
    options: { signal: AbortSignal },
  ) => Promise<string>;
  destroy: () => void;
};
type Availability =
  "available" | "downloadable" | "downloading" | "unavailable";
type BrowserTranslator = {
  availability: (pair: Pair) => Promise<Availability>;
  create: (
    config: Pair & {
      signal: AbortSignal;
      monitor: (monitor: {
        addEventListener: (
          event: string,
          fn: (e: { loaded: number }) => void,
        ) => void;
      }) => void;
    },
  ) => Promise<Translator>;
};
function browserTranslator() {
  return (globalThis as typeof globalThis & { Translator?: BrowserTranslator })
    .Translator;
}
export function preferredLanguage(text: string) {
  const han = text.match(/\p{Script=Han}/gu)?.length || 0;
  const latin = text.match(/[a-z]/gi)?.length || 0;
  return han > latin / 2 ? "en" : "zh";
}
const pair = (target: string) => ({
  sourceLanguage: target === "zh" ? "en" : "zh",
  targetLanguage: target,
});

export async function localAvailability(
  target: string,
  timeoutMs = 4000,
): Promise<Availability | "timeout"> {
  const api = browserTranslator();
  if (!api) return "unavailable";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      api.availability(pair(target)),
      new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), timeoutMs);
      }),
    ]);
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timer);
  }
}

export async function localTranslation(
  text: string,
  target: string,
  signal: AbortSignal,
  onProgress: (n: number) => void,
) {
  const api = browserTranslator();
  if (!api) throw new Error("当前浏览器不支持本地翻译。");
  const translator = await api.create({
    ...pair(target),
    signal,
    monitor(m) {
      m.addEventListener("downloadprogress", (e) => {
        if (!signal.aborted) onProgress(Math.round(e.loaded * 100));
      });
    },
  });
  try {
    signal.throwIfAborted();
    const result = (await translator.translate(text, { signal })).trim();
    if (!result) throw new Error("未得到译文");
    return result;
  } finally {
    translator.destroy();
  }
}
