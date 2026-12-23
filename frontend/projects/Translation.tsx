import { useEffect, useRef, useState } from "react";
import { Copy, Languages, NotebookPen, X } from "lucide-react";
import type { AnnotationActions, Passage } from "./annotations";
import {
  localAvailability,
  localTranslation,
  preferredLanguage,
} from "./local-translation";

type Props = {
  save: AnnotationActions["save"];
  passage: Passage;
};
export function Translation({
  close,
  ...props
}: Props & { close: () => void }) {
  const { passage } = props;
  const [target, setTarget] = useState(() => preferredLanguage(passage.text));
  return (
    <aside className="rp-margin" aria-label="选段翻译">
      <div className="rp-line">
        <strong>选段翻译</strong>
        <button onClick={close} aria-label="关闭侧栏">
          <X />
        </button>
      </div>
      <div className="rp-line">
        <small>原文 · 第 {passage.page} 页</small>
        <div className="rp-languages" role="group" aria-label="翻译成">
          <Languages />
          {["zh", "en"].map((t) => (
            <button
              key={t}
              aria-pressed={t === target}
              onClick={() => setTarget(t)}
            >
              {t === "zh" ? "中文" : "英文"}
            </button>
          ))}
        </div>
      </div>
      <blockquote>{passage.text}</blockquote>
      <TranslationResult {...props} target={target} key={target} />
    </aside>
  );
}

function TranslationResult({
  passage,
  save,
  target,
}: Props & { target: string }) {
  const [availability, setAvailability] =
    useState<Awaited<ReturnType<typeof localAvailability>>>();
  const [attempt, recheck] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [saved, setSaved] = useState(false),
    [copied, setCopied] = useState(false);
  const controller = useRef<AbortController | null>(null);

  async function runLocal() {
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setProgress(undefined);
    setError("");
    try {
      const text = await localTranslation(
        passage.text,
        target,
        request.signal,
        setProgress,
      );
      if (!request.signal.aborted) setResult(text);
    } catch {
      if (!request.signal.aborted)
        setError("本地翻译失败，请检查语言包和浏览器设置。");
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    setAvailability(undefined);
    void localAvailability(target).then((value) => {
      if (!active) return;
      setAvailability(value);
      if (value === "available") void runLocal();
    });
    return () => {
      active = false;
      controller.current?.abort();
    };
  }, [target, passage.text, attempt]);

  if (!availability) return <p role="status">正在检查本地翻译支持…</p>;
  if (busy)
    return (
      <p role="status">
        {progress !== undefined && progress < 100
          ? "正在下载语言包 " + progress + "%"
          : "正在本地翻译…"}
        <button
          onClick={() => {
            controller.current?.abort();
            setBusy(false);
          }}
        >
          取消
        </button>
      </p>
    );
  return (
    <div className="rp-translation-result">
      {error && <p role="alert">{error}</p>}
      {result ? (
        <>
          <small>本地译文</small>
          <p className="rp-translation">{result}</p>
          <div className="rp-controls">
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(result);
                  setCopied(true);
                } catch {
                  setError("复制失败，请手动选择译文。");
                }
              }}
            >
              <Copy />
              {copied ? "已复制" : "复制译文"}
            </button>
            <button
              disabled={saved}
              onClick={async () => {
                try {
                  await save(passage, result);
                  setSaved(true);
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              <NotebookPen />
              {saved ? "已保存" : "保存为批注"}
            </button>
          </div>
        </>
      ) : availability === "timeout" || availability === "unavailable" ? (
        <div>
          <p role="status">
            {availability === "timeout"
              ? "检查本地语言包超时，请重试。"
              : "当前浏览器无法使用本地中英翻译。请使用支持内置翻译的浏览器，并检查语言包设置。"}
          </p>
          <button onClick={() => recheck((n) => n + 1)}>重新检查</button>
        </div>
      ) : (
        <div>
          {availability !== "available" && (
            <p>首次使用需下载中英语言包。选中的文字只在本机翻译。</p>
          )}
          <button className="rp-primary" onClick={runLocal}>
            {availability === "available" || error
              ? "重试本地翻译"
              : availability === "downloading"
                ? "继续下载并翻译"
                : "下载语言包并翻译"}
          </button>
        </div>
      )}
    </div>
  );
}
