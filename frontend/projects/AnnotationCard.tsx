import { useLayoutEffect, useRef, useState } from "react";
import {
  Check,
  Highlighter,
  Languages,
  MessageSquare,
  Trash2,
  X,
} from "lucide-react";
import type { AnnotationActions, SelectionTarget } from "./annotations";

type Props = AnnotationActions & {
  frame: HTMLElement;
  target: SelectionTarget;
  anchor?: Range;
  close: () => void;
  ask: () => void;
  translate: () => void;
};

export function AnnotationCard({
  frame,
  target,
  anchor,
  close,
  save,
  discard,
  ask,
  translate,
}: Props) {
  const { passage, existing } = target;
  const [value, setValue] = useState(existing?.text ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const dirty = value.trim() !== (existing?.text ?? "");

  const canSave = !busy && dirty && !!(passage.text || value.trim());
  useLayoutEffect(() => {
    const box = card.current!;
    function place() {
      const area = frame.getBoundingClientRect();
      const rect = anchor?.getBoundingClientRect();
      const gap = 9;
      box.style.width = Math.min(308, Math.max(0, area.width - 2 * gap)) + "px";
      const { offsetWidth: w, offsetHeight: h } = box;
      const center = rect?.width
        ? rect.left + rect.width / 2 - area.left
        : area.width / 2;
      const below = rect?.height ? rect.bottom - area.top + gap : gap;
      const above = rect ? rect.top - area.top - h - gap : gap;
      const top = below + h + gap <= area.height || above < gap ? below : above;
      box.style.left =
        Math.max(gap, Math.min(area.width - w - gap, center - w / 2)) + "px";
      box.style.top =
        Math.max(gap, Math.min(area.height - h - gap, top)) + "px";
    }
    const observer = new ResizeObserver(place);
    observer.observe(box);
    observer.observe(frame);
    place();
    frame.addEventListener("scroll", place);
    if (anchor && CSS.highlights && typeof Highlight !== "undefined")
      CSS.highlights.set("paper-editing", new Highlight(anchor));
    return () => {
      observer.disconnect();
      frame.removeEventListener("scroll", place);
      CSS.highlights?.delete("paper-editing");
    };
  }, [anchor, frame]);

  async function submit(remove = false) {
    if (busy) return;
    if (remove && !confirm("删除这条批注？")) return;
    setBusy(true);
    try {
      if (remove && existing) await discard(existing.id);
      else await save(passage, value.trim(), existing?.id);
      close();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const tooLong = passage.text.length > 3000;
  return (
    <div
      className="rp-annotation"
      ref={card}
      role="dialog"
      aria-label="原文批注"
      onMouseDown={(e) => {
        if ((e.target as Element).closest("button")) e.preventDefault();
      }}
    >
      <div className="rp-annotation-actions">
        {tooLong ? (
          <span>请将选段缩短至 3000 字以内</span>
        ) : (
          <>
            {existing ? (
              <button
                aria-label="删除批注"
                title="删除批注"
                disabled={busy}
                onClick={() => void submit(true)}
              >
                <Trash2 />
              </button>
            ) : (
              <button disabled={busy} onClick={() => void submit()}>
                <Highlighter />
                高亮
              </button>
            )}
            {passage.text && (
              <>
                <button onClick={ask}>
                  <MessageSquare />
                  提问
                </button>
                <button onClick={translate}>
                  <Languages />
                  翻译
                </button>
              </>
            )}
          </>
        )}
        <button aria-label="关闭批注" onClick={close}>
          <X />
        </button>
      </div>
      {!tooLong && (
        <div className="rp-annotation-input">
          <textarea
            aria-label="批注内容"
            placeholder="写下想法…"
            rows={2}
            maxLength={6000}
            value={value}
            disabled={busy}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                (e.ctrlKey || e.metaKey) &&
                !e.nativeEvent.isComposing &&
                canSave
              ) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <button
            aria-label="保存批注"
            title="保存批注 (Ctrl / ⌘ + Enter)"
            disabled={!canSave}
            onClick={() => void submit()}
          >
            <Check />
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
