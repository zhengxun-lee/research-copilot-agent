import { ApiError } from "../../web/lib/api.js";
import { parseIntent } from "./intent";
import { AddPapers } from "./Home";
import { draftKey } from "../../web/lib/research-thread.js";
import { Markdown } from "./Markdown";
import MenuSelect from "./MenuSelect";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  FileText,
  ChevronDown,
  Table2,
  ArrowUp,
  MessageSquare,
  X,
  Trash2,
} from "lucide-react";
import {
  route,
  type State,
  type Paper,
  type Jump,
  type TaskKind,
  paperTitle,
  post,
} from "./data";

export type QuestionPassage = { doc: string; quote: string; page: number };
type Props = {
  spaceId?: string;
  researchTools?: ReactNode;
  scopeControl?: ReactNode;
  fullPage?: boolean;
  activeId?: string;
  legacyKind?: TaskKind;
  renderTask: (
    kind: TaskKind,
    papers: Paper[],
    jump: Jump,
    jobId?: string,
  ) => ReactNode;
  scopeIds: string[];
  state: State;
  papers: Paper[];
  jump: Jump;
  passage?: QuestionPassage;
  clearPassage: () => void;
  readerPage?: number;
  close: () => void;
  refresh: () => Promise<void>;
  clear: (docs: string[]) => Promise<void>;
  error: (s: string) => void;
};
const titles = { matrix: "实验对比表", report: "研究报告", tables: "原表数值" };
export default function Copilot({
  fullPage,
  spaceId = "",
  researchTools,
  scopeControl,
  activeId,
  legacyKind: linkedKind,
  renderTask,
  scopeIds,
  state,
  papers,
  jump,
  passage,
  clearPassage,
  readerPage,
  close,
  refresh,
  clear,
  error,
}: Props) {
  const quote = passage?.quote || "";
  const [query, setQuery] = useState(() => {
    try {
      return fullPage
        ? sessionStorage.getItem(draftKey(state.id, spaceId)) || ""
        : "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    if (!fullPage) return;
    try {
      if (query) sessionStorage.setItem(draftKey(state.id, spaceId), query);
      else sessionStorage.removeItem(draftKey(state.id, spaceId));
    } catch {}
  }, [query, state.id, spaceId, fullPage]);
  useEffect(() => {
    if (!fullPage || state.id !== "new") return;
    const reset = () => {
      setQuery("");
      input.current?.focus();
    };
    document.addEventListener("research:reset-draft", reset);
    return () => document.removeEventListener("research:reset-draft", reset);
  }, [fullPage, state.id]);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (passage) input.current?.focus();
  }, [passage]);
  const valid = passage ? [passage.doc] : scopeIds;
  const selected = papers.filter((p) => valid.includes(p.id));
  const history =
    fullPage && state.id !== "library"
      ? state.messages
      : state.messages.filter(
          (m) =>
            m.docs.length === valid.length &&
            m.docs.every((id) => valid.includes(id)),
        );
  const discussion = valid.length === 0;
  const examples = discussion
    ? ["帮我梳理一个研究问题", "如何设计消融实验？", "解释一下置信区间"]
    : [
        valid.length > 1
          ? "这几篇论文分别讲了什么？"
          : "这篇论文主要讲了什么？",
        valid.length === 1 ? "实验用了哪些指标？" : "对比实验结果",
        "写一份研究报告",
        "查原表 CoLA",
      ];
  const scopeKey = JSON.stringify(valid);
  const [conflict, setConflict] = useState<TaskKind>();
  useEffect(() => setConflict(undefined), [activeId, linkedKind, scopeKey]);
  const legacyKind = conflict || linkedKind;
  const initial = fullPage && !history.length && !busy && !legacyKind;

  const latest = history.at(-1);
  const target = activeId || latest?.id;
  const [expanded, setExpanded] = useState<string>();
  useEffect(() => {
    setExpanded(undefined);
  }, [target, scopeKey, busy, legacyKind]);
  const visible = expanded ?? (legacyKind ? undefined : target);
  const result = history.find(
    (m) =>
      m.id === visible &&
      m.docs.length === valid.length &&
      m.docs.every((id) => valid.includes(id)),
  );
  useEffect(() => {
    const node = list.current;
    if (!node) return;
    if (busy) {
      node.scrollTop = node.scrollHeight;
      return;
    }
    const item =
      legacyKind && !expanded
        ? node.lastElementChild
        : node.querySelector("#answer-" + visible);
    if (!item) return;
    // Results grow as each paper finishes. Keep the start of the reply in
    // view until it fits or the reader takes over scrolling.
    const observer = new ResizeObserver(() => {
      item.scrollIntoView({ block: "start" });
      if (item.clientHeight >= node.clientHeight) observer.disconnect();
    });
    observer.observe(item);
    const stop = () => observer.disconnect();
    const events = ["wheel", "touchstart", "pointerdown", "keydown"];
    events.forEach((evt) => node.addEventListener(evt, stop));
    return () => {
      stop();
      events.forEach((evt) => node.removeEventListener(evt, stop));
    };
  }, [visible, scopeKey, busy, legacyKind]);
  const canUpload = fullPage && state.id !== "library";
  const intent =
    discussion || quote
      ? { kind: "ask" as const, query: query.trim(), method: "" }
      : parseIntent(query);
  const blanks = selected.reduce(
    (n, p) =>
      n + state.columns.filter((c) => !state.cells[p.id]?.[c.id]).length,
    0,
  );
  const warning =
    intent.kind !== "ask" &&
    valid.length > (intent.kind === "matrix" ? 100 : 12)
      ? intent.kind === "matrix"
        ? "每次最多对比 100 篇"
        : "此操作最多支持 12 篇，请缩小范围"
      : intent.kind === "matrix" && blanks > 500
        ? "每次最多填充 500 格，请减少论文数量"
        : intent.kind === "report" && intent.query.length > 600
          ? "请将报告主题缩短至 600 字以内"
          : intent.kind === "tables" &&
              (!intent.query ||
                intent.query.length > 64 ||
                intent.method.length > 80)
            ? "请提供单个表头，例如「查原表 CoLA」"
            : intent.kind === "tables" && !selected.some((p) => p.pdf)
              ? "请先选择有 PDF 原件的论文"
              : "";
  const preview =
    intent.kind === "matrix"
      ? !blanks
        ? "打开对比表"
        : "生成实验对比表"
      : intent.kind === "tables"
        ? "查找原表 · " +
          [intent.query, intent.method].filter(Boolean).join(" · ")
        : intent.kind === "report"
          ? "生成研究报告"
          : "";
  const disabled =
    (discussion && !state.model) ||
    !!warning ||
    busy ||
    !query.trim() ||
    query.trim() === "/" ||
    (intent.kind === "ask" && !intent.query);
  function suggest(text: string) {
    setQuery(text);
    input.current?.focus();
    if (text.endsWith("CoLA"))
      requestAnimationFrame(() =>
        input.current?.setSelectionRange(text.length - 4, text.length),
      );
  }
  const [attached, setAttached] = useState<boolean>();
  useEffect(() => {
    setAttached(undefined);
  }, [visible, scopeKey]);
  const hasMatrix = selected.some((p) =>
    state.columns.some((c) => state.cells[p.id]?.[c.id]?.text),
  );
  const attachment =
    intent.kind === "ask" && !quote
      ? result?.kind || (hasMatrix ? "matrix" : undefined)
      : undefined;
  const include = attached ?? false;
  let context = quote;
  if (attachment === "matrix" && include)
    context = selected
      .flatMap((p) =>
        state.columns
          .filter((c) => state.cells[p.id]?.[c.id]?.text)
          .map((c) =>
            [p.title, c.name, state.cells[p.id]?.[c.id]?.text]
              .filter(Boolean)
              .join(" · "),
          ),
      )
      .join("\n");
  const page = passage?.page ?? readerPage;
  async function send() {
    if (disabled) return;
    const origin = location.hash;
    setBusy(true);
    try {
      if (discussion) {
        const saved = await post("/" + state.id + "/discuss", {
          question: query.trim(),
          space_id: state.id === "new" ? spaceId : undefined,
        });
        if (state.id === "new") {
          try {
            sessionStorage.removeItem(draftKey(state.id, spaceId));
          } catch {}
          if (location.hash === origin) location.hash = route(saved.id, "home");
          else document.dispatchEvent(new CustomEvent("research:threads"));
          return;
        }
      } else if (intent.kind !== "ask") {
        await post("/" + state.id + "/jobs", {
          ...intent,
          docs: valid,
          prompt: query.trim(),
        });
      } else
        await post("/" + state.id + "/ask", {
          docs:
            canUpload && !passage && valid.length === papers.length
              ? undefined
              : valid,
          question: intent.query,
          followup:
            include && attachment && attachment !== "matrix"
              ? result?.id
              : undefined,
          context: context.slice(0, 4000),
          page,
        });
      if (fullPage && location.hash === origin && (activeId || legacyKind))
        location.hash = route(state.id, "home");
      setConflict(undefined);
      setQuery("");
      setAttached(undefined);
      clearPassage();
      await refresh();
    } catch (e) {
      if (intent.kind !== "ask" && e instanceof ApiError && e.status === 409) {
        setConflict(intent.kind);
      } else error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside
      className={"rp-copilot" + (initial ? " rp-fresh" : "")}
      aria-label="项目助手"
    >
      {(!fullPage || state.messages.length > 0) && (
        <div className="rp-tools">
          {!fullPage && (
            <>
              <MessageSquare />
              <strong>论文问答</strong>
              <span style={{ flex: 1 }} />
            </>
          )}
          {!fullPage && (
            <button
              title="清除本文问答"
              disabled={busy || !history.length}
              onClick={() => {
                if (confirm("清空这篇论文的问答？批注和其他论文的问答会保留。"))
                  void clear(valid).catch((e) => error(e.message));
              }}
            >
              <Trash2 />
            </button>
          )}
          {fullPage && state.messages.length > 0 && (
            <MenuSelect
              kind="history"
              aria-label="历史问题"
              value={activeId || ""}
              onChange={(e) =>
                (location.hash = route(state.id, "ask", e.target.value))
              }
            >
              <option value="" hidden={!activeId}>
                {activeId ? "返回最新问题" : "历史问题"}
              </option>
              {state.messages
                .slice()
                .reverse()
                .map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.question}
                  </option>
                ))}
            </MenuSelect>
          )}
          {!fullPage && (
            <button aria-label="关闭助手" onClick={close}>
              <X />
            </button>
          )}
        </div>
      )}
      {!initial && (
        <div className="rp-log" ref={list}>
          {!history.length && !busy && !legacyKind && (
            <div className="rp-prompts">
              <strong>{quote ? "对选中内容提问" : "向这篇论文提问"}</strong>
              <p>
                {state.model ? (
                  quote ? (
                    "回答会结合这段原文和所在页。"
                  ) : (
                    "也可以选中原文后提问。"
                  )
                ) : (
                  <>
                    当前显示原文摘录。<a href="#settings">连接模型</a>
                    后可生成带引用的回答。
                  </>
                )}
              </p>
              {(quote
                ? [
                    "这句话是什么意思？",
                    "这里的结论依据是什么？",
                    "结合上下文解释这段话。",
                  ]
                : [
                    "核心方法解决了什么问题？",
                    "实验使用了哪些数据集和指标？",
                    "有哪些局限或未验证的假设？",
                  ]
              ).map((t) => (
                <button key={t} onClick={() => setQuery(t)}>
                  {t}
                </button>
              ))}
            </div>
          )}
          {history.map((m) => (
            <article
              key={m.id}
              id={"answer-" + m.id}
              data-current={activeId === m.id}
            >
              <p className="rp-question">{m.question}</p>
              {fullPage &&
                m.docs.length > 0 &&
                (m.docs.length !== valid.length ||
                  !m.docs.every((id) => valid.includes(id))) && (
                  <a
                    className="rp-scope-link"
                    href={route(state.id, "ask", m.id)}
                  >
                    当时使用了 {m.docs.length} 篇论文 · 恢复范围
                  </a>
                )}
              {m.kind ? (
                <div className="rp-task">
                  {visible === m.id ? (
                    renderTask(
                      m.kind,
                      papers.filter((p) => m.docs.includes(p.id)),
                      (doc, page, text, _, box) =>
                        jump(doc, page, text, m.id, box),
                      m.id,
                    )
                  ) : (
                    <button
                      className="rp-expand"
                      onClick={() => setExpanded(m.id)}
                    >
                      查看{titles[m.kind]}
                      <ChevronDown />
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <Markdown
                    text={m.text}
                    refs={m.refs}
                    open={(r) => jump(r.doc, r.page, r.text, m.id)}
                  />
                  {m.mode === "empty" && fullPage && !m.context && (
                    <button
                      className="rp-expand"
                      disabled={busy}
                      onClick={() => {
                        if (
                          m.docs.length !== valid.length ||
                          m.docs.some((d) => !valid.includes(d))
                        )
                          location.hash = route(state.id, "ask", m.id);
                        suggest(m.question);
                      }}
                    >
                      重新提问
                    </button>
                  )}
                  {m.refs.length > 0 && (
                    <details className="rp-sources" open={m.mode === "excerpt"}>
                      <summary>
                        <FileText /> 来源 ·{" "}
                        {new Set(m.refs.map((r) => r.doc)).size} 篇论文
                        <ChevronDown />
                      </summary>
                      {m.refs.map((r, i) => (
                        <div className="rp-source" key={i}>
                          <button
                            onClick={() => jump(r.doc, r.page, r.text, m.id)}
                          >
                            <span>{i + 1}</span>
                            <span className="rp-truncate">
                              {paperTitle(state, r.doc)}
                            </span>
                            <span>第 {r.page} 页</span>
                          </button>
                          <p>{r.text}</p>
                        </div>
                      ))}
                    </details>
                  )}
                </>
              )}
            </article>
          ))}
          {legacyKind && (
            <div key={legacyKind} className="rp-task">
              {conflict && (
                <div className="rp-line">
                  <small role="status">
                    上一项任务尚未结束，可在此处理后重新发送。
                  </small>
                  <button
                    aria-label="收起上次任务"
                    onClick={() => setConflict(undefined)}
                  >
                    <X />
                  </button>
                </div>
              )}
              {renderTask(legacyKind, selected, jump)}
            </div>
          )}
          {busy && (
            <>
              <p className="rp-question">{query}</p>
              <p role="status" className="rp-breathe">
                正在思考…
              </p>
            </>
          )}
        </div>
      )}
      {initial && (
        <div className="rp-greeting">
          <img src="/assets/orbit.svg" className="orbit-mark" alt="" />
          <h2>{papers.length ? "想从哪里开始？" : "今天想研究什么？"}</h2>
        </div>
      )}
      <div className="rp-composer">
        {initial && selected.length > 0 && (
          <div className="rp-attachments">
            {selected.slice(0, 4).map((p) => (
              <button
                key={p.id}
                title={"阅读 " + p.title}
                onClick={() => jump(p.id)}
              >
                <FileText />
                <span className="rp-truncate">{p.title}</span>
              </button>
            ))}
            {selected.length > 4 && (
              <a href={route(state.id, "papers")}>
                另 {selected.length - 4} 篇
              </a>
            )}
          </div>
        )}
        {query.trim() === "/" && (
          <div className="rp-examples">
            {examples.map((t) => (
              <button key={t} onClick={() => suggest(t)}>
                {t}
              </button>
            ))}
          </div>
        )}
        {quote && intent.kind === "ask" ? (
          <div className="rp-line">
            <small className="rp-truncate">“{quote}”</small>
            <button onClick={clearPassage} title="移除选段">
              <X />
            </button>
          </div>
        ) : null}
        <textarea
          ref={input}
          aria-label="论文问题"
          maxLength={3000}
          placeholder={
            quote
              ? "询问选中的内容…"
              : discussion
                ? !papers.length && initial
                  ? "直接提问，或用 ＋ 添加论文…"
                  : "直接提问，不引用论文…"
                : initial
                  ? "提问、对比实验，或整理研究报告…"
                  : "继续对话…"
          }
          value={query}
          disabled={busy}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <div className="rp-line">
          {canUpload && <AddPapers id={state.id} />}
          {!passage && scopeControl}
          <small aria-live="polite">
            {warning ||
              preview ||
              (discussion
                ? !state.model && <a href="#settings">连接模型后可直接提问</a>
                : fullPage
                  ? !state.model && (
                      <>
                        <span className="rp-model-prefix">原文摘录 · </span>
                        <a href="#settings">连接模型</a>
                      </>
                    )
                  : "第 " + page + " 页")}
          </small>
          {attachment && (
            <button
              className="rp-include-matrix"
              aria-pressed={include}
              disabled={busy}
              onClick={() => setAttached(!include)}
            >
              {attachment === "matrix" && <Table2 />}
              {include ? "已附" : "附上"}
              {
                { matrix: "对比表", report: "报告", tables: "查数结果" }[
                  attachment
                ]
              }
            </button>
          )}
          <button
            aria-label="发送问题"
            className="rp-primary"
            disabled={disabled}
            onClick={send}
          >
            <ArrowUp />
          </button>
        </div>
      </div>
      {researchTools}
      {initial && selected.length > 0 && (
        <>
          <div className="rp-suggestions">
            {examples.slice(0, 3).map((t) => (
              <button key={t} onClick={() => suggest(t)}>
                {t}
              </button>
            ))}
          </div>
        </>
      )}
    </aside>
  );
}
