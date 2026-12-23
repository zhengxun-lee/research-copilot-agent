import type { Note } from "./data";

export type Passage = { text: string; page: number; offset?: number };
export type AnnotationActions = {
  save: (passage: Passage, text: string, key?: string) => Promise<void>;
  discard: (key: string) => Promise<void>;
};

export type SelectionTarget = {
  passage: Passage;
  existing?: Note;
  range?: Range;
};

export function selectionIn(
  frame: HTMLElement,
  page: number,
): SelectionTarget | undefined {
  const document = frame.ownerDocument;
  const selection = document.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const layer = frame.querySelector(".textLayer,.rp-textpage p");
  const range = selection.getRangeAt(0);
  if (!layer?.contains(range.commonAncestorContainer)) return;
  const text = selection.toString().trim();
  if (!text) return;
  // Keep the range when the user moves focus from the PDF into the comment.
  const prior = document.createRange();
  prior.selectNodeContents(layer);
  prior.setEnd(range.startContainer, range.startOffset);
  const offset = prior.toString().replace(/\s/g, "").length;
  return { passage: { text, page, offset }, range: range.cloneRange() };
}

// Offsets use non-whitespace characters, since PDF.js may split words across spans.
export function indexPassages(node: Element) {
  const document = node.ownerDocument;
  const walker = document.createTreeWalker(
    node,
    document.defaultView!.NodeFilter.SHOW_TEXT,
  );
  const offsets: [Node, number][] = [];
  let body = "";
  for (let part = walker.nextNode(); part; part = walker.nextNode()) {
    const value = part.textContent || "";
    for (let i = 0; i < value.length; i++)
      if (!/\s/.test(value[i])) {
        body += value[i];
        offsets.push([part, i]);
      }
  }
  return function find(value: string, offset?: number) {
    const target = value.replace(/\s/g, "").replace(/…$/, "");
    if (!target) return;
    const start =
      offset !== undefined && body.startsWith(target, offset)
        ? offset
        : body.indexOf(target);
    if (start < 0) return;
    const range = document.createRange();
    range.setStart(...offsets[start]);
    const [last, end] = offsets[start + target.length - 1];
    range.setEnd(last, end + 1);
    return range;
  };
}
