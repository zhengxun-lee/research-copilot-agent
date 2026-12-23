import { useMemo } from "react";
import { renderAnswer } from "./answer-markdown";
import type { Ref } from "./data";
import "./markdown.css";

export function Markdown({
  text,
  refs = [],
  open,
}: {
  text: string;
  refs?: Ref[];
  open?: (ref: Ref) => void;
}) {
  const count = open ? refs.length : 0;
  const html = useMemo(
    () =>
      renderAnswer(
        text,
        count,
        (window as Window & { katex?: typeof import("katex") }).katex,
      ),
    [text, count],
  );
  return (
    <div
      className="rp-markdown"
      onClick={(event) => {
        const button = (event.target as Element).closest<HTMLButtonElement>(
          "button[data-ref]",
        );
        if (!button) return;
        const ref = refs[Number(button.dataset.ref) - 1];
        if (ref) open?.(ref);
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
