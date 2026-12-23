import { useEffect, useRef, useState } from "react";
import { BookOpenText, ChevronDown } from "lucide-react";
import type { Paper } from "./data";

export function PaperScope({
  papers,
  ids,
  onChange,
}: {
  papers: Paper[];
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(e: Event) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);
  const label =
    ids.length === papers.length
      ? "全部 " + ids.length + " 篇"
      : ids.length === 1
        ? papers.find((p) => p.id === ids[0])?.title
        : ids.length
          ? "已选 " + ids.length + " 篇"
          : "不使用论文";
  return (
    <div
      className="rp-scope-wrap"
      ref={root}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          root.current?.querySelector("button")?.focus();
        }
      }}
    >
      <button
        className="rp-scope"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title="选择论文范围"
      >
        <BookOpenText />
        <span className="rp-truncate">{label}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className="rp-picker" role="group" aria-label="选择论文范围">
          <div className="rp-line">
            <small aria-live="polite">
              已选 {ids.length} 篇
              {papers.length > 12 ? " · 报告最多 12 篇" : ""}
            </small>
            <div>
              {ids.length > 0 && (
                <button
                  onClick={() => {
                    onChange([]);
                    setOpen(false);
                  }}
                >
                  不使用论文
                </button>
              )}
              {ids.length !== Math.min(12, papers.length) && (
                <button
                  onClick={() => onChange(papers.slice(0, 12).map((p) => p.id))}
                >
                  {papers.length > 12 ? "前 12 篇" : "全选"}
                </button>
              )}
              {papers.length > 12 && ids.length !== papers.length && (
                <button onClick={() => onChange(papers.map((p) => p.id))}>
                  全部
                </button>
              )}
            </div>
          </div>
          {papers.map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={ids.includes(p.id)}
                onChange={(e) => {
                  onChange(
                    e.target.checked
                      ? [...ids, p.id]
                      : ids.filter((k) => k !== p.id),
                  );
                  if (papers.length === 1) setOpen(false);
                }}
              />
              <span>{p.title}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
