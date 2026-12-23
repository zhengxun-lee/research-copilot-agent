import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ResearchTools } from "./ResearchTools";
import { AttachDialog } from "./Home";
import { PaperScope } from "./PaperScope";
import { createThread } from "../../web/lib/research-thread.js";
import { createRoot } from "react-dom/client";
import {
  ArrowDown,
  ArrowUp,
  Library,
  ChevronRight,
  FileText,
  Plus,
  Search,
  MessageSquare,
  Maximize2,
  ArrowLeft,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  readRoute,
  route,
  post,
  getState,
  lastPage,
  type State,
  type Paper,
  type Jump,
  type TaskKind,
  type Box,
} from "./data";
import { Matrix } from "./Matrix";
import { Report } from "./Report";
import { TableLookup } from "./TableLookup";
import Copilot, { type QuestionPassage } from "./Copilot";
import "./style.css";
import "react-pdf/dist/Page/TextLayer.css";
import "react-pdf/dist/Page/AnnotationLayer.css";
const Reader = lazy(() => import("./Reader"));

type Editor = {
  title: string;
  initial: string;
  save: (s: string) => Promise<void>;
  long?: boolean;
};
function EditorDialog({
  editor,
  close,
}: {
  editor: Editor;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(editor.initial),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="rp-dialog" onCancel={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          try {
            await editor.save(value.trim());
            close();
          } catch (e) {
            setError((e as Error).message);
            setSaving(false);
          }
        }}
      >
        <h2>{editor.title}</h2>
        {editor.long ? (
          <textarea
            autoFocus
            aria-label={editor.title}
            value={value}
            maxLength={6000}
            onChange={(e) => setValue(e.target.value)}
            placeholder="写下你的想法…"
          />
        ) : (
          <input
            autoFocus
            required
            aria-label={editor.title}
            value={value}
            maxLength={80}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
        {error && <p role="alert">{error}</p>}
        <div className="rp-controls">
          <button type="button" onClick={close}>
            取消
          </button>
          <button className="rp-primary" disabled={saving}>
            保存
          </button>
        </div>
      </form>
    </dialog>
  );
}

type ReaderContext = {
  id: string;
  returnTo: { link: string; title: string };
  source?: { box?: Box; doc: string; page: number; text: string };
};
type ProjectProps = {
  id: string;
  active: boolean;
  reader: boolean;
  context?: ReaderContext;
  setContext: (value: ReaderContext) => void;
};
function Project({ id, active, reader, context, setContext }: ProjectProps) {
  const [state, setState] = useState<State>(),
    [error, setError] = useState("");
  const [editor, setEditor] = useState<Editor>(),
    [attach, setAttach] = useState(false);
  // null follows all attached papers. An explicit [] means chat without papers.
  const selectionKey =
    (reader ? "research.reader.selection." : "research.selection.") + id;
  const [sort, setSort] = useState<{
    key: "title" | "pages" | "opened" | "notes";
    reverse: boolean;
  }>();
  function readSelection() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(selectionKey) || "null");
      if (Array.isArray(saved))
        return [...new Set(saved.filter((v) => typeof v === "string"))];
    } catch {}
    return null;
  }
  const [filter, setFilter] = useState(""),
    [selection, setSelection] = useState<string[] | null>(readSelection);
  const checked = selection || [];
  const setChecked = (ids: string[]) => setSelection(ids.length ? ids : null);
  useEffect(() => {
    try {
      if (selection)
        sessionStorage.setItem(selectionKey, JSON.stringify(selection));
      else sessionStorage.removeItem(selectionKey);
    } catch {}
  }, [selectionKey, selection]);
  const [where, setWhere] = useState(readRoute),
    [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<{
    doc: string;
    page: number;
    text?: string;
    box?: Box;
    answerId?: string;
  }>();
  const [passage, setPassage] = useState<QuestionPassage>();
  const generation = useRef(0);
  const returnTo =
    context?.id === id
      ? context.returnTo
      : { link: route(id, "papers"), title: "论文库" };
  const source = context?.id === id ? context.source : undefined;
  useEffect(() => {
    if (active && state)
      document.dispatchEvent(
        new CustomEvent("research:project", {
          detail: { id, projects: state.projects },
        }),
      );
  }, [active, id, state]);
  async function refresh() {
    const seq = ++generation.current;
    const data = await getState(id);
    if (seq !== generation.current) return;
    if (data.id !== id) {
      if (location.hash.startsWith("#projects/") && readRoute().id === id)
        location.hash = route("new", "home");
      return;
    }
    if (
      id === "new" &&
      readRoute().mode === "project" &&
      !data.spaces.some((s) => s.id === readRoute().doc)
    )
      location.hash = route("new", "home");
    setPreview((old) => (old && data.docs.includes(old.doc) ? old : undefined));
    setPassage((old) => (old && data.docs.includes(old.doc) ? old : undefined));
    setState(data);
    setSelection((prev) => {
      if (prev === null) return null;
      return prev.filter((k) => data.docs.includes(k));
    });
  }
  const report = (e: Error) => setError(e.message);
  useEffect(() => {
    if (!active) return;
    setSelection(readSelection());
    setWhere(readRoute());
    void refresh().catch(report);
  }, [active, id]);
  useEffect(() => {
    function load() {
      void refresh().catch(report);
    }
    function navigate(event: HashChangeEvent) {
      if (!location.hash.startsWith("#projects")) return;
      const next = readRoute();
      if (next.id === id && reader === (next.tab !== "home")) {
        setWhere(next);
        setAttach(false);
        if (next.tab === "home") setOpen(false);
        if (!new URL(event.oldURL).hash.startsWith("#projects")) load();
      }
    }
    function imported(e: Event) {
      const { project, doc } = (e as CustomEvent).detail;
      if (id !== project) return;
      if (id !== "library")
        setSelection((prev) =>
          prev && !prev.includes(doc) ? [...prev, doc] : prev,
        );
      load();
    }
    document.addEventListener("research:imported", imported);
    document.addEventListener("research:threads", load);
    window.addEventListener("hashchange", navigate);
    return () => {
      generation.current++;
      document.removeEventListener("research:imported", imported);
      document.removeEventListener("research:threads", load);
      window.removeEventListener("hashchange", navigate);
    };
  }, [id, reader]);
  const papers = state?.papers.filter((p) => state.docs.includes(p.id)) || [];
  const current =
    where.tab === "read" ? papers.find((p) => p.id === where.doc) : undefined;
  const tab =
    where.tab === "read" && current
      ? "read"
      : where.tab === "home"
        ? where.tab
        : "papers";
  const thread =
    tab === "home" && where.mode === "ask"
      ? state?.messages.find((m) => m.id === where.doc)
      : undefined;
  useEffect(() => {
    if (thread) setSelection(thread.docs);
  }, [thread?.id]);
  const selectedIds = thread?.docs ?? selection;
  const selected =
    selectedIds === null
      ? papers
      : papers.filter((p) => selectedIds.includes(p.id));
  function chooseScope(ids: string[]) {
    setPassage(undefined);
    if (thread || where.mode === "matrix" || where.mode === "report") {
      window.history.replaceState(null, "", route(id, "home"));
      setWhere(readRoute());
      document.dispatchEvent(new CustomEvent("research:study-link"));
    }
    setSelection(ids.length === papers.length ? null : ids);
  }
  useEffect(() => {
    if (!reader) return;
    setPassage((old) => (old?.doc === current?.id ? old : undefined));
    if (!current) setOpen(false);
  }, [reader, current?.id]);
  if (!state)
    return (
      <div className="rp-empty">
        {error || "正在打开研究项目…"}
        {error && <button onClick={() => refresh().catch(report)}>重试</button>}
      </div>
    );
  const library = id === "library",
    draft = id === "new";
  const spaceId = draft
    ? where.mode === "project" && state.spaces.some((s) => s.id === where.doc)
      ? where.doc
      : ""
    : state.projects.find((t) => t.id === id)?.space_id || "";
  async function change(body: object) {
    await post("/" + id + "/change", body);
    await refresh();
  }
  function edit(
    title: string,
    initial: string,
    save: Editor["save"],
    long = false,
  ) {
    setEditor({ title, initial, save, long });
  }
  const previewPaper = preview && papers.find((p) => p.id === preview.doc);
  const jump: Jump = (doc, page, text, answerId, box) => {
    if (tab === "home" && !library) {
      setPreview({ doc, page: page || lastPage(id, doc), text, box, answerId });
    } else openReader(doc, page, text, answerId, box);
  };
  function openReader(
    doc: string,
    page?: number,
    passage?: string,
    answerId?: string,
    box?: Box,
  ) {
    // A citation can belong to a different selection than the library checkboxes.
    if (tab === "home" && where.mode === "ask" && answerId) {
      window.history.replaceState(null, "", route(id, "ask", answerId));
      document.dispatchEvent(new CustomEvent("research:study-link"));
    }
    setContext({
      id,
      returnTo:
        tab === "read"
          ? returnTo
          : {
              link: location.hash,
              title: tab === "home" ? "深度研究" : "论文库",
            },
      source: passage && page ? { doc, page, text: passage, box } : undefined,
    });
    if (reader && matchMedia("(max-width: 1100px)").matches) closeAssistant();
    location.hash = route(id, "read", doc, page || lastPage(id, doc));
  }
  function closeAssistant() {
    setOpen(false);
    setPassage(undefined);
  }
  function ask(doc: string, quote: string, page: number) {
    if (tab === "home") {
      chooseScope([doc]);
      if (matchMedia("(max-width: 1100px)").matches) setPreview(undefined);
    } else setOpen(true);
    setPassage({ doc, quote, page });
  }
  function renderPaper(
    current: Paper,
    pageNumber: number,
    source?: ReaderContext["source"],
  ) {
    return (
      <Suspense fallback={<div className="rp-empty">正在加载阅读器…</div>}>
        <Reader
          key={current.id}
          paper={current}
          id={id}
          page={pageNumber}
          box={
            source?.doc === current.id && source.page === pageNumber
              ? source.box
              : undefined
          }
          source={
            source?.doc === current.id && source.page === pageNumber
              ? source.text
              : ""
          }
          active={active}
          jump={jump}
          notes={state!.notes.filter((n) => n.doc === current.id)}
          assistant={open}
          closeAssistant={closeAssistant}
          save={(passage, text, key) =>
            change({
              action: "note",
              key,
              doc: current.id,
              page: passage.page,
              offset: passage.offset,
              quote: passage.text,
              text,
            })
          }
          discard={(key) => change({ action: "discard", key })}
          ask={(quote, page) => ask(current.id, quote, page)}
        />
      </Suspense>
    );
  }
  function upload() {
    const dialog = document.getElementById(
      "pdfImportDialog",
    ) as HTMLDialogElement;
    dialog.dataset.project = id;
    dialog.showModal();
  }
  async function deletePaper(doc: string, title: string) {
    if (
      !confirm(
        "从阅读器删除《" +
          title +
          "》？将删除阅读器中的 PDF、索引和相关记录，研究对话中的副本不受影响。",
      )
    )
      return;
    try {
      await change({ action: "remove", doc });
    } catch (e) {
      report(e as Error);
    }
  }
  const filtered = papers.filter((p) =>
    p.title.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const opened = (p: Paper) =>
    Number(localStorage.getItem("research.opened." + id + "." + p.id) || 0);
  const counts = new Map<string, number>();
  for (const n of state.notes) counts.set(n.doc, (counts.get(n.doc) || 0) + 1);
  const noteCount = (p: Paper) => counts.get(p.id) || 0;
  const recent = papers.slice().sort((a, b) => opened(b) - opened(a));
  if (sort) {
    const delta = {
      title: (a: Paper, b: Paper) => a.title.localeCompare(b.title),
      pages: (a: Paper, b: Paper) => a.pages - b.pages,
      notes: (a: Paper, b: Paper) => noteCount(a) - noteCount(b),
      opened: (a: Paper, b: Paper) => opened(a) - opened(b),
    }[sort.key];
    filtered.sort((a, b) => delta(a, b) * (sort.reverse ? -1 : 1));
  }
  const imports = (
    <>
      {!library && (
        <button onClick={() => setAttach(!attach)}>
          <Plus />
          从论文库添加
        </button>
      )}
      <button className="rp-primary" onClick={upload}>
        <Upload />
        导入 PDF
      </button>
    </>
  );
  const addButtons = <div className="rp-controls">{imports}</div>;
  async function startResearch(list: Paper[]) {
    if (!list.length) return;
    await createThread(
      list[0].title,
      list.map((p) => p.id),
      draft,
    );
  }
  const attachList = attach && (
    <AttachDialog
      exclude={state.docs}
      close={() => setAttach(false)}
      add={async (items) => {
        if (draft) {
          await startResearch(items);
          return;
        }
        await change({ action: "add", docs: items.map((p) => p.id) });
        chooseScope([
          ...new Set([...selected.map((p) => p.id), ...items.map((p) => p.id)]),
        ]);
      }}
    />
  );
  const controls = document.getElementById("projectActions")!;
  const qaProps = {
    state,
    papers,
    passage: reader && passage?.doc !== current?.id ? undefined : passage,
    clearPassage: () =>
      setPassage((old) => (old === passage ? undefined : old)),
    close: closeAssistant,
    jump,
    refresh,
    error: setError,
    clear: (docs: string[]) => change({ action: "clear", docs }),
    renderTask: (
      kind: TaskKind,
      papers: Paper[],
      jump: Jump,
      jobId?: string,
    ) => {
      const props = { state, papers, jump, jobId };
      if (kind === "report") return <Report {...props} />;
      if (kind === "tables") return <TableLookup {...props} />;
      return (
        <Matrix
          {...{ state, papers, jump, change, refresh, edit }}
          error={setError}
        />
      );
    },
  };
  return (
    <div className="rp-root">
      {active &&
        tab !== "home" &&
        createPortal(
          <>
            {!library && (
              <a href={route("library", "papers")}>
                <Library />
                全部论文
              </a>
            )}
            <a
              href={route(id, "papers")}
              aria-current={tab === "papers" ? "page" : undefined}
            >
              <Library />
              {library ? "我的论文" : "对话论文"}
              <small>{papers.length}</small>
            </a>
            {!!papers.length && (
              <>
                <div>快速打开</div>
                <nav aria-label="快速打开论文">
                  {recent.map((p) => (
                    <a
                      key={p.id}
                      href={route(id, "read", p.id, lastPage(id, p.id))}
                      title={p.title}
                      aria-current={p.id === current?.id ? "page" : undefined}
                    >
                      <FileText />
                      <span>{p.title}</span>
                    </a>
                  ))}
                </nav>
              </>
            )}
          </>,
          document.getElementById("readerShelf")!,
        )}
      {active &&
        createPortal(
          <>
            {tab === "read" && (
              <a
                className="return-link"
                aria-label={"返回" + returnTo.title}
                href={returnTo.link}
              >
                <ArrowLeft />
                {returnTo.title}
              </a>
            )}
            {tab === "papers" && !library && (
              <a className="rp-files" href={route(id, "home")}>
                <ArrowLeft />
                返回研究对话
              </a>
            )}
          </>,
          controls,
        )}
      {error && (
        <div role="alert" className="rp-alert">
          {error}
          <button onClick={() => setError("")}>
            <X />
          </button>
        </div>
      )}
      <div className="rp-body">
        <div
          key={tab}
          className={"rp-main " + (tab === "read" ? "rp-reading" : "")}
        >
          {tab === "home" ? (
            <div className="rp-home">
              {attachList}
              <div className="rp-stage rp-qa-page">
                <Copilot
                  {...qaProps}
                  key={draft ? spaceId : id}
                  fullPage
                  spaceId={spaceId}
                  researchTools={
                    active &&
                    !library && (
                      <ResearchTools
                        {...{ state, spaceId, papers, refresh, jump, upload }}
                        choose={() => setAttach(true)}
                      />
                    )
                  }
                  activeId={thread?.id}
                  legacyKind={
                    where.mode === "matrix"
                      ? where.doc === "tables"
                        ? "tables"
                        : "matrix"
                      : where.mode === "report"
                        ? "report"
                        : undefined
                  }
                  scopeIds={selected.map((p) => p.id)}
                  scopeControl={
                    papers.length > 0 ? (
                      <PaperScope
                        papers={papers}
                        ids={selected.map((p) => p.id)}
                        onChange={chooseScope}
                      />
                    ) : undefined
                  }
                />
              </div>
            </div>
          ) : !papers.length ? (
            <div className="rp-library">
              {attachList}
              <div className="rp-empty">
                <img className="orbit-mark" alt="" src="/assets/orbit.svg" />
                <h3>还没有论文</h3>
                <p>导入 PDF 后，可以打开论文并添加批注。</p>
                {addButtons}
              </div>
            </div>
          ) : tab === "papers" ? (
            <div className="rp-library">
              <div className="rp-line">
                <div className="rp-controls">
                  <h2>{library ? "我的论文" : "对话论文"}</h2>
                  <small>{papers.length} 篇</small>
                  <button
                    title="刷新论文库"
                    onClick={() => {
                      setFilter("");
                      void refresh().catch(report);
                    }}
                  >
                    <RefreshCw />
                  </button>
                </div>
                {addButtons}
              </div>
              {attachList}
              <>
                <div className="rp-line rp-filters">
                  <label>
                    <Search />
                    <input
                      aria-label="按标题筛选论文"
                      placeholder="筛选论文…"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                  </label>
                  <div className="rp-controls">
                    {!!checked.length && (
                      <button onClick={() => setChecked([])}>清除选择</button>
                    )}
                    {checked.length > 0 && (
                      <button
                        onClick={() => {
                          if (library)
                            void startResearch(
                              papers.filter((p) => checked.includes(p.id)),
                            ).catch(report);
                          else location.hash = route(id, "home");
                        }}
                      >
                        <MessageSquare />
                        {library ? "用选中论文新建研究" : "返回研究对话"}
                      </button>
                    )}
                  </div>
                </div>
                <div className="rp-papers">
                  <header className="rp-columns">
                    {(
                      [
                        ["title", "标题"],
                        ["pages", "页数"],
                        ["opened", "阅读进度"],
                        ["notes", "批注"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() =>
                          setSort({
                            key,
                            reverse:
                              sort?.key === key
                                ? !sort.reverse
                                : key !== "title",
                          })
                        }
                      >
                        {label}
                        {sort?.key === key &&
                          (sort.reverse ? <ArrowDown /> : <ArrowUp />)}
                      </button>
                    ))}
                  </header>
                  {filtered.map((p) => (
                    <article key={p.id}>
                      <input
                        type="checkbox"
                        aria-label={"选择 " + p.title}
                        checked={checked.includes(p.id)}
                        disabled={
                          checked.length >= 12 && !checked.includes(p.id)
                        }
                        onChange={(e) =>
                          setChecked(
                            e.target.checked
                              ? [...checked, p.id]
                              : checked.filter((i) => i !== p.id),
                          )
                        }
                      />
                      <button className="rp-paper" onClick={() => jump(p.id)}>
                        <span>
                          <FileText />
                        </span>
                        <div>
                          <strong>{p.title}</strong>
                          <small>
                            {p.pdf ? "PDF" : "索引文本"}　{p.pages} 页
                            {lastPage(id, p.id) > 1
                              ? "　上次读到 p." + lastPage(id, p.id)
                              : ""}
                          </small>
                        </div>
                      </button>
                      <small className="rp-metric">{p.pages}</small>
                      <small className="rp-metric rp-progress">
                        {opened(p) ? (
                          <>
                            第 {lastPage(id, p.id)} 页
                            <progress
                              value={lastPage(id, p.id)}
                              max={Math.max(1, p.pages)}
                            />
                          </>
                        ) : (
                          "未读"
                        )}
                      </small>
                      <small className="rp-metric">{noteCount(p) || "—"}</small>
                      <button
                        title={
                          library ? "用这篇论文新建研究" : "向这篇论文提问"
                        }
                        onClick={() => {
                          if (library) void startResearch([p]).catch(report);
                          else {
                            setSelection([p.id]);
                            location.hash = route(id, "home");
                          }
                        }}
                      >
                        <MessageSquare />
                      </button>
                      {library && (
                        <button
                          title="从论文库删除"
                          aria-label={"删除 " + p.title}
                          onClick={() => deletePaper(p.id, p.title)}
                        >
                          <Trash2 />
                        </button>
                      )}
                      {!library && (
                        <button
                          title="从对话移除"
                          onClick={() => {
                            if (
                              confirm(
                                "删除当前对话中的 PDF、索引及相关批注、问答和对比结果？阅读器和其他对话不受影响。",
                              )
                            )
                              void change({
                                action: "remove",
                                doc: p.id,
                              }).catch(report);
                          }}
                        >
                          <X />
                        </button>
                      )}
                      <button title="阅读原文" onClick={() => jump(p.id)}>
                        <ChevronRight />
                      </button>
                    </article>
                  ))}
                  {!filtered.length && <p>没有匹配的论文</p>}
                </div>
                {checked.length === 12 && (
                  <small>每次最多选择 12 篇论文。</small>
                )}
              </>
            </div>
          ) : (
            current && renderPaper(current, where.page, source)
          )}
        </div>
        {tab === "home" && preview && previewPaper && (
          <aside className="rt-preview" aria-label="对话内阅读">
            <header>
              <FileText />
              <strong className="rp-truncate" title={previewPaper.title}>
                {previewPaper.title}
              </strong>
              <button
                title="在论文阅读器中打开"
                aria-label="在论文阅读器中打开"
                onClick={() => {
                  setPreview(undefined);
                  openReader(
                    preview.doc,
                    preview.page,
                    preview.text,
                    preview.answerId,
                    preview.box,
                  );
                }}
              >
                <Maximize2 />
              </button>
              <button
                title="关闭预览"
                aria-label="关闭预览"
                onClick={() => setPreview(undefined)}
              >
                <X />
              </button>
            </header>
            {renderPaper(previewPaper, preview.page, {
              ...preview,
              text: preview.text || "",
            })}
          </aside>
        )}
        {open && current && (
          <Copilot
            {...qaProps}
            key={current.id}
            scopeIds={[current.id]}
            readerPage={where.page || lastPage(id, current.id)}
          />
        )}
      </div>
      {editor && (
        <EditorDialog editor={editor} close={() => setEditor(undefined)} />
      )}
    </div>
  );
}

// Keep one live pane per mode so changing modes does not tear down the PDF,
// its zoom and scroll position, or a conversation that is still running.
type Panes = { home?: string; reader?: string; current: "home" | "reader" };
function Workspace({ home, reader, current }: Panes) {
  const [context, setContext] = useState<ReaderContext>();
  return (
    <>
      {home && (
        <div className="rp-mode-pane" hidden={current !== "home"}>
          <Project
            key={home}
            id={home}
            reader={false}
            active={current === "home"}
            context={context}
            setContext={setContext}
          />
        </div>
      )}
      {reader && (
        <div className="rp-mode-pane" hidden={current !== "reader"}>
          <Project
            key={reader}
            id={reader}
            reader
            active={current === "reader"}
            context={context}
            setContext={setContext}
          />
        </div>
      )}
    </>
  );
}
let root: ReturnType<typeof createRoot>;
const panes: Panes = { current: "home" };
export function mount(node: HTMLElement) {
  if (node.hidden) return;
  root ??= createRoot(node);
  const { id, tab } = readRoute();
  panes.current = tab === "home" ? "home" : "reader";
  panes[panes.current] = id;
  root.render(<Workspace {...panes} />);
}
