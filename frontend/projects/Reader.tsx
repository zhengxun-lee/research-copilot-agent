import { useCallback, useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import { fetchJson } from "../../web/lib/api.js";
import { AnnotationCard } from "./AnnotationCard";
import { Translation } from "./Translation";
import {
  indexPassages,
  selectionIn,
  type SelectionTarget,
  type Passage,
  type AnnotationActions,
} from "./annotations";
import {
  type Note,
  type Box,
  type Paper,
  type Jump,
  progress,
  lastPage,
} from "./data";

pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/projects/pdf.worker.min.mjs";
const options = {
  cMapUrl: "/vendor/projects/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/vendor/projects/standard_fonts/",
  wasmUrl: "/vendor/projects/wasm/",
};
type Props = AnnotationActions & {
  notes: Note[];
  assistant: boolean;
  closeAssistant: () => void;
  active: boolean;
  source: string;
  box?: Box;
  paper: Paper;
  id: string;
  page: number;
  jump: Jump;
  ask: (quote: string, page: number) => void;
};
export default function Reader({
  paper,
  active,
  source,
  box,
  id,
  page: requested,
  jump,
  ask,
  ...extra
}: Props) {
  const [total, setTotal] = useState(paper.pages),
    [zoom, setZoom] = useState(1),
    [width, setWidth] = useState(640);
  const [text, setText] = useState("");
  const [fallback, setFallback] = useState(!paper.pdf);
  const [translation, setTranslation] = useState<Passage>();
  const [target, setTarget] = useState<SelectionTarget>();
  const [ranges, setRanges] = useState(new Map<string, Range>());
  const anchor = target?.existing
    ? ranges.get(target.existing.id)
    : target?.range;
  function openAnnotation(n: Note) {
    setTarget({
      existing: n,
      passage: { text: n.quote, page: n.page, offset: n.offset },
    });
  }
  function closeAnnotation() {
    setTarget((current) => (current === target ? undefined : current));
    if (frame.current?.contains(window.getSelection()?.anchorNode ?? null))
      window.getSelection()?.removeAllRanges();
  }
  useEffect(() => {
    if (extra.assistant) setTranslation(undefined);
  }, [extra.assistant]);
  const [rendered, setRendered] = useState(0);
  const onTextReady = useCallback(() => setRendered((v) => v + 1), []);
  const frame = useRef<HTMLDivElement>(null);
  const page = Math.max(
    1,
    Math.min(requested || lastPage(id, paper.id), total),
  );
  const go = (n: number) => jump(paper.id, Math.min(total, Math.max(1, n)));
  useEffect(() => {
    const node = frame.current!;
    const observer = new ResizeObserver(() => {
      if (node.clientWidth > 0)
        setWidth(Math.max(200, Math.min(920, node.clientWidth - 32)));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setTarget((t) => (t?.passage.page === page ? t : undefined));
    frame.current?.scrollTo(0, 0);
    localStorage.setItem(progress(id, paper.id), String(page));
    localStorage.setItem(
      "research.opened." + id + "." + paper.id,
      String(Date.now()),
    );
    let active = true;
    if (fallback) {
      setText("读取中…");
      fetchJson(
        "/api/v1/page?" +
          new URLSearchParams({
            project: id,
            doc: paper.id,
            page: String(page),
          }),
      )
        .then((result) => {
          if (active)
            setText(
              (result as { text: string }).text || "本页没有可提取的文字",
            );
        })
        .catch(() => {
          if (active) setText("无法读取此页");
        });
    }
    return () => {
      active = false;
    };
  }, [page, fallback, id, paper.id]);
  useEffect(() => {
    if (!active) return;
    const node = frame.current!;
    let dragging = false;
    function select() {
      if (dragging) return;
      const next = selectionIn(node, page);
      if (!next) return;
      const match = extra.notes.find(
        (n) =>
          n.page === page &&
          n.offset === next.passage.offset &&
          n.quote.replace(/\s/g, "") === next.passage.text.replace(/\s/g, ""),
      );
      if (match) openAnnotation(match);
      else setTarget(next);
    }
    function down(e: PointerEvent) {
      if ((e.target as Element).closest(".rp-annotation")) return;
      dragging = node.contains(e.target as Node);
      setTarget(undefined);
    }
    function up() {
      if (!dragging) return;
      dragging = false;
      select();
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.isComposing) {
        setTarget(undefined);
        if (node.contains(window.getSelection()?.anchorNode ?? null))
          window.getSelection()?.removeAllRanges();
      }
    }
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    document.addEventListener("selectionchange", select);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      document.removeEventListener("selectionchange", select);
      document.removeEventListener("keydown", escape);
    };
  }, [active, page, extra.notes]);
  useEffect(() => {
    if (!active) return;
    const node = frame.current?.querySelector(".textLayer,.rp-textpage p");
    const annotations = extra.notes.filter((n) => n.page === page && n.quote);
    if (box && !fallback)
      frame.current
        ?.querySelector(".rp-cell-highlight")
        ?.scrollIntoView({ block: "center", inline: "center" });
    const positions = new Map<string, Range>();
    if (!node || (!source && !annotations.length)) {
      setRanges(positions);
      return;
    }
    const find = indexPassages(node);
    for (const note of annotations) {
      const range = find(note.quote, note.offset);
      if (range) positions.set(note.id, range);
    }
    setRanges(positions);
    if (!CSS.highlights || typeof Highlight === "undefined") return;
    if (positions.size)
      CSS.highlights.set("paper-notes", new Highlight(...positions.values()));
    const range = !box && source ? find(source) : undefined;
    if (range) {
      CSS.highlights.set("paper-source", new Highlight(range));
      const rect = range.getBoundingClientRect(),
        bounds = frame.current!.getBoundingClientRect();
      if (rect.bottom > bounds.bottom - 40 || rect.top < bounds.top)
        frame.current!.scrollTop += rect.top - bounds.top - 65;
    }
    return () => {
      CSS.highlights.delete("paper-source");
      CSS.highlights.delete("paper-notes");
    };
  }, [
    active,
    extra.notes,
    source,
    rendered,
    text,
    page,
    width,
    zoom,
    box,
    fallback,
  ]);
  useEffect(() => {
    if (!target?.existing || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const bounds = frame.current!.getBoundingClientRect();
    if (rect.bottom > bounds.bottom - 40 || rect.top < bounds.top)
      frame.current!.scrollTop += rect.top - bounds.top - 65;
  }, [target, anchor]);
  return (
    <div className="rp-reader">
      <div className="rp-tools">
        <b className="rp-truncate" title={paper.title}>
          {paper.title}
        </b>
        <button
          aria-label="上一页"
          disabled={page <= 1}
          onClick={() => go(page - 1)}
        >
          <ChevronLeft />
        </button>
        <form
          key={page}
          onSubmit={(e) => {
            e.preventDefault();
            go(Number(new FormData(e.currentTarget).get("page")) || page);
          }}
        >
          <input
            aria-label="页码"
            name="page"
            type="number"
            min={1}
            max={total}
            defaultValue={page}
          />{" "}
          / {total}
        </form>
        <button
          aria-label="下一页"
          disabled={page >= total}
          onClick={() => go(page + 1)}
        >
          <ChevronRight />
        </button>
        <button
          aria-label="缩小"
          disabled={zoom <= 0.6}
          onClick={() => setZoom((z) => +(z - 0.2).toFixed(1))}
        >
          <Minus />
        </button>
        <button title="适合宽度" onClick={() => setZoom(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <button
          aria-label="放大"
          disabled={zoom >= 2}
          onClick={() => setZoom((z) => +(z + 0.2).toFixed(1))}
        >
          <Plus />
        </button>
      </div>
      {source && (
        <details className="rp-source">
          <summary>原文核验 · 第 {page} 页 · 展开引用片段</summary>
          <p>{source}</p>
        </details>
      )}
      <div className="rp-sheet">
        <div
          ref={frame}
          className="rp-pages"
          onClick={(e) => {
            if (!window.getSelection()?.isCollapsed) return;
            for (const n of extra.notes) {
              const range = ranges.get(n.id);
              if (
                range &&
                Array.from(range.getClientRects()).some(
                  (r) =>
                    e.clientX >= r.left &&
                    e.clientX <= r.right &&
                    e.clientY >= r.top &&
                    e.clientY <= r.bottom,
                )
              ) {
                openAnnotation(n);
                break;
              }
            }
          }}
        >
          {fallback ? (
            <article className="rp-textpage" style={{ fontSize: 16 * zoom }}>
              <small>索引文本 · 第 {page} 页</small>
              <p>{text}</p>
            </article>
          ) : (
            <Document
              suspense={false}
              file={
                "/api/v1/pdf?" +
                new URLSearchParams({ project: id, doc: paper.id })
              }
              options={options}
              loading="正在打开 PDF…"
              error="PDF 无法加载"
              onLoadError={() => setFallback(true)}
              onLoadSuccess={(pdf) => setTotal(pdf.numPages)}
              onItemClick={({ pageNumber }) => go(pageNumber)}
              externalLinkTarget="_blank"
              externalLinkRel="noopener noreferrer"
            >
              <Page
                onRenderTextLayerSuccess={onTextReady}
                pageNumber={page}
                width={width * zoom}
                loading="正在渲染…"
                onRenderError={() => setFallback(true)}
              >
                {box && (
                  <div
                    className="rp-cell-highlight"
                    aria-label="原表数值"
                    style={{
                      left: box[0] * 100 + "%",
                      top: box[1] * 100 + "%",
                      width: (box[2] - box[0]) * 100 + "%",
                      height: (box[3] - box[1]) * 100 + "%",
                    }}
                  />
                )}
              </Page>
            </Document>
          )}
        </div>
        {translation && (
          <Translation
            key={JSON.stringify(translation)}
            passage={translation}
            save={extra.save}
            close={() => setTranslation(undefined)}
          />
        )}
        {active && target && target.passage.page === page && frame.current && (
          <AnnotationCard
            key={target.existing?.id ?? JSON.stringify(target.passage)}
            frame={frame.current}
            target={target}
            anchor={anchor}
            close={closeAnnotation}
            save={extra.save}
            discard={extra.discard}
            ask={() => {
              closeAnnotation();
              ask(target.passage.text, page);
            }}
            translate={() => {
              closeAnnotation();
              extra.closeAssistant();
              setTranslation(target.passage);
            }}
          />
        )}
      </div>
    </div>
  );
}
