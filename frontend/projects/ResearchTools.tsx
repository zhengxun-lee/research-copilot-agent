import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderInput,
  Library,
  MessageSquare,
  Pencil,
  Plus,
  Settings2,
  SquarePen,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { fetchJson } from "../../web/lib/api.js";
import { draftKey } from "../../web/lib/research-thread.js";
import {
  newThreadLink,
  post,
  route,
  type Entry,
  type Jump,
  type Paper,
  type State,
  type Thread,
} from "./data";
import "./research.css";

type Action =
  | { type: "space"; space?: Entry; move?: Thread }
  | { type: "drop"; space: Entry }
  | { type: "rename" | "move" | "delete"; thread: Thread }
  | { type: "papers" }
  | { type: "remove"; paper?: Paper };
type Props = {
  state: State;
  spaceId: string;
  papers: Paper[];
  refresh: () => Promise<void>;
  jump: Jump;
  upload: () => void;
  choose: () => void;
};

function Menu({ label, children }: { label: string; children: ReactNode }) {
  const [pos, set] = useState<{ left: number; top: number }>();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const close = () => set(undefined);
    const outside = (e: Event) => {
      if (
        !panel.current?.contains(e.target as Node) &&
        !button.current?.contains(e.target as Node)
      )
        close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", close);
    document.addEventListener("scroll", close, true);
    panel.current?.querySelector("button")?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", close);
      document.removeEventListener("scroll", close, true);
    };
  }, [pos]);
  return (
    <>
      <button
        className="rt-more"
        ref={button}
        aria-label={label}
        title={label}
        aria-expanded={!!pos}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          set(
            pos
              ? undefined
              : {
                  left: Math.max(
                    8,
                    Math.min(window.innerWidth - 196, rect.right - 30),
                  ),
                  top: Math.max(
                    8,
                    Math.min(rect.bottom + 4, window.innerHeight - 212),
                  ),
                },
          );
        }}
      >
        <Ellipsis />
      </button>
      {pos &&
        createPortal(
          <div
            ref={panel}
            className="rt-menu"
            style={pos}
            onClick={() => set(undefined)}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}

function ProjectTree({
  state,
  spaceId,
  open,
  actions,
}: {
  state: State;
  spaceId: string;
  open: (action: Action) => void;
  actions: (thread: Thread) => ReactNode;
}) {
  const [folded, setFolded] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem("research.folded") || "[]");
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  });
  function toggle(id: string) {
    const next = folded.includes(id)
      ? folded.filter((s) => s !== id)
      : [...folded, id];
    setFolded(next);
    try {
      localStorage.setItem("research.folded", JSON.stringify(next));
    } catch {}
  }
  useEffect(() => {
    if (spaceId && folded.includes(spaceId)) toggle(spaceId);
  }, [spaceId, state.id]);
  const all = state.projects.filter((t) => t.id !== "library").reverse();
  const row = (t: Thread) => (
    <div className="rt-row rt-thread" key={t.id}>
      <a
        title={t.name}
        href={route(t.id, "home")}
        aria-current={state.id === t.id ? "page" : undefined}
      >
        <span>{t.name}</span>
      </a>
      {actions(t)}
    </div>
  );
  const loose = all.filter((t) => !t.space_id);
  return (
    <nav className="rt-tree" aria-label="项目与对话">
      <div className="rt-section">
        项目
        {!!state.spaces.length && (
          <button
            aria-label="新建项目"
            title="新建项目"
            onClick={() => open({ type: "space" })}
          >
            <FolderPlus />
          </button>
        )}
      </div>
      {!state.spaces.length && (
        <button className="rt-new" onClick={() => open({ type: "space" })}>
          <Plus />
          新建项目
        </button>
      )}
      {state.spaces.map((space) => {
        const items = all.filter((t) => t.space_id === space.id);
        const expanded = !folded.includes(space.id);
        return (
          <section key={space.id}>
            <div
              className="rt-row rt-folder"
              data-active={spaceId === space.id}
            >
              <button
                className="rt-title"
                title={space.name}
                aria-expanded={expanded}
                onClick={() => toggle(space.id)}
              >
                {expanded ? <FolderOpen /> : <Folder />}
                <span>{space.name}</span>
              </button>
              <Menu label={"项目选项 · " + space.name}>
                <button onClick={() => open({ type: "space", space })}>
                  <Settings2 />
                  项目设置
                </button>
                <button
                  className="rt-destructive"
                  onClick={() => open({ type: "drop", space })}
                >
                  <Trash2 />
                  删除项目
                </button>
              </Menu>
              <a
                className="rt-compose"
                title={"在「" + space.name + "」中新建对话"}
                aria-label={"在「" + space.name + "」中新建对话"}
                href={newThreadLink(space.id)}
              >
                <SquarePen />
              </a>
            </div>
            {expanded && (
              <div className="rt-branch">
                {items.map(row)}
                {!items.length && (
                  <a className="rt-first" href={newThreadLink(space.id)}>
                    新建对话
                  </a>
                )}
              </div>
            )}
          </section>
        );
      })}
      {loose.length > 0 && (
        <>
          <div className="rt-section">独立对话</div>
          {loose.map(row)}
        </>
      )}
    </nav>
  );
}

function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      className="rp-dialog rt-dialog"
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button aria-label="关闭" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function ResearchTools({
  state,
  spaceId,
  papers,
  refresh,
  jump,
  upload,
  choose,
}: Props) {
  const { id, spaces } = state;
  const current = state.projects.find((t) => t.id === id);
  const space = spaces.find((s) => s.id === spaceId);
  const [action, setAction] = useState<Action>();
  const [name, setName] = useState("");
  const [background, setBackground] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  function open(a?: Action) {
    const seq = ++request.current;
    setError("");
    setLoading(false);
    setAction(a);
    if (a?.type === "rename") setName(a.thread.name);
    if (a?.type === "space") {
      setName(a.space?.name || "");
      setBackground("");
      if (a.space) {
        setLoading(true);
        void fetchJson("/api/v1/projects/spaces/" + a.space.id)
          .then((data) => {
            if (seq === request.current) {
              setBackground((data as { background: string }).background);
              setLoading(false);
            }
          })
          .catch((e) => {
            if (seq === request.current) setError(e.message);
          });
      }
    }
  }
  const close = () => {
    if (!pending) open();
  };
  async function run(fn: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await fn();
      open();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  function start(sid: string, carry = false) {
    if (carry && sid !== spaceId) {
      try {
        const src = draftKey("new", spaceId),
          dest = draftKey("new", sid);
        const text = sessionStorage.getItem(src);
        if (text && !sessionStorage.getItem(dest)) {
          sessionStorage.setItem(dest, text);
          sessionStorage.removeItem(src);
        }
      } catch {}
    }
    location.hash = newThreadLink(sid);
  }
  const actions = (t: Thread, header = false) => (
    <Menu label={header ? "当前对话选项" : "对话选项 · " + t.name}>
      <button onClick={() => open({ type: "rename", thread: t })}>
        <Pencil />
        重命名对话
      </button>
      <button onClick={() => open({ type: "move", thread: t })}>
        <FolderInput />
        移动到项目
      </button>
      <button
        className="rt-destructive"
        onClick={() => open({ type: "delete", thread: t })}
      >
        <Trash2 />
        删除对话
      </button>
    </Menu>
  );
  async function change(tid: string, body: object) {
    await post("/" + tid + "/change", body);
    await refresh();
  }
  function dialog(a: Action) {
    const problem = error && <p role="alert">{error}</p>;
    function buttons(label: string, fn: () => Promise<void>, danger = false) {
      return (
        <>
          {problem}
          <footer>
            <button disabled={pending} type="button" onClick={close}>
              取消
            </button>
            <button
              type="button"
              className={danger ? "rt-danger" : "rp-primary"}
              disabled={pending || loading || (!danger && !name.trim())}
              onClick={() => void run(fn)}
            >
              {label}
            </button>
          </footer>
        </>
      );
    }
    if (a.type === "space" || a.type === "rename") {
      const project = a.type === "space";
      const title = project
        ? a.space
          ? "项目设置"
          : "新建项目"
        : "重命名对话";
      const save = async () => {
        if (!project) {
          await change(a.thread.id, { action: "rename", text: name.trim() });
          return;
        }
        const saved = await post(
          "/spaces" + (a.space ? "/" + a.space.id : ""),
          { name: name.trim(), background },
        );
        if (a.move && a.move.id !== "new") {
          await change(a.move.id, { action: "move", key: saved.id });
        } else {
          await refresh();
          if (!a.space) start(saved.id, id === "new");
        }
      };
      return (
        <Modal title={title} close={close}>
          <label>
            {project ? "项目名称" : "对话名称"}
            <input
              autoFocus
              placeholder={project ? "例如，长上下文评测" : "对话名称"}
              maxLength={80}
              value={name}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.nativeEvent.isComposing &&
                  name.trim() &&
                  !loading
                )
                  void run(save);
              }}
            />
          </label>
          {project && (
            <label>
              项目背景 <small>可选</small>
              <textarea
                aria-label="项目背景"
                disabled={loading}
                maxLength={4000}
                placeholder={
                  loading ? "正在读取…" : "研究目标、关注的指标、回答偏好…"
                }
                value={background}
                onChange={(e) => setBackground(e.target.value)}
              />
              <small>
                项目内的对话共用这段背景。调用模型时会随问题发送，论文和聊天记录各自独立。
              </small>
            </label>
          )}
          {buttons(
            project && !a.space
              ? a.move && a.move.id !== "new"
                ? "创建并移动"
                : "创建项目"
              : "保存",
            save,
          )}
        </Modal>
      );
    }
    if (a.type === "move") {
      const selected =
        a.thread.id === "new" ? spaceId : a.thread.space_id || "";
      return (
        <Modal
          title={a.thread.id === "new" ? "选择项目" : "移动到项目"}
          close={close}
        >
          <div className="rt-options">
            {[{ id: "", name: "独立对话" }, ...spaces].map((item) => (
              <button
                key={item.id}
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    if (a.thread.id === "new") start(item.id, true);
                    else if (item.id !== selected)
                      await change(a.thread.id, {
                        action: "move",
                        key: item.id,
                      });
                  })
                }
              >
                {item.id ? <Folder /> : <MessageSquare />}
                <span>{item.name}</span>
                {selected === item.id && <Check />}
              </button>
            ))}
          </div>
          <button
            disabled={pending}
            onClick={() => open({ type: "space", move: a.thread })}
          >
            <FolderPlus />
            新建项目
          </button>
          {problem}
        </Modal>
      );
    }
    if (a.type === "papers")
      return (
        <Modal title="对话论文" close={close}>
          <div className="rt-options">
            {papers.map((p) => (
              <div key={p.id} className="rt-doc">
                <button
                  onClick={() => {
                    close();
                    jump(p.id);
                  }}
                  title={p.title}
                >
                  <FileText />
                  <span>{p.title}</span>
                  <ChevronRight />
                </button>
                <button
                  aria-label={"移除 " + p.title}
                  title="从对话移除"
                  onClick={() => open({ type: "remove", paper: p })}
                >
                  <X />
                </button>
              </div>
            ))}
          </div>
          {!papers.length && <p>还没有添加论文。</p>}
          <footer>
            <button
              onClick={() => {
                close();
                choose();
              }}
            >
              <Library />
              从论文库选择
            </button>
            <button
              onClick={() => {
                close();
                upload();
              }}
            >
              <Upload />
              上传 PDF
            </button>
            {!!papers.length && (
              <button
                className="rt-destructive"
                onClick={() => open({ type: "remove" })}
              >
                清空论文
              </button>
            )}
          </footer>
        </Modal>
      );
    if (a.type === "remove") {
      const title = a.paper ? "移除论文" : "清空论文";
      const affected = state.messages.filter((m) =>
        a.paper ? m.docs.includes(a.paper.id) : m.docs.length,
      ).length;
      return (
        <Modal title={title} close={close}>
          <p>
            将从本对话移除
            {a.paper
              ? "《" + a.paper.title + "》"
              : "全部 " + papers.length + " 篇论文"}
            ，同时清除关联的 {affected} 条问答、批注、分析结果和本对话的 PDF
            副本。阅读器和其他对话不受影响。
          </p>
          {buttons(
            title,
            async () => {
              await change(
                id,
                a.paper
                  ? { action: "remove", doc: a.paper.id }
                  : { action: "clear_papers" },
              );
              if (location.hash !== route(id, "home"))
                location.hash = route(id, "home");
            },
            true,
          )}
        </Modal>
      );
    }
    if (a.type === "drop")
      return (
        <Modal title="删除项目" close={close}>
          <p>
            删除「{a.space.name}
            」及其背景？其中的对话会移到「独立对话」，论文和历史记录都会保留。
          </p>
          {buttons(
            "删除项目",
            async () => {
              await post("/spaces/" + a.space.id, {
                action: "delete",
                name: a.space.name,
              });
              await refresh();
              if (id === "new" && a.space.id === spaceId) start("", true);
            },
            true,
          )}
        </Modal>
      );
    return (
      <Modal title="删除对话" close={close}>
        <p>
          永久删除「{a.thread.name}
          」及其 PDF、问答、批注与分析结果？阅读器和其他对话不受影响。
        </p>
        {buttons(
          "删除对话",
          async () => {
            await post("/" + a.thread.id + "/change", { action: "delete" });
            try {
              sessionStorage.removeItem(draftKey(a.thread.id));
              sessionStorage.removeItem("research.selection." + a.thread.id);
            } catch {}
            if (id === a.thread.id) start(spaceId);
            else await refresh();
          },
          true,
        )}
      </Modal>
    );
  }
  return (
    <>
      {createPortal(
        <ProjectTree
          state={state}
          spaceId={spaceId}
          open={open}
          actions={actions}
        />,
        document.getElementById("researchTree")!,
      )}
      {current &&
        createPortal(
          <>
            <button
              className="rt-files"
              title="管理对话论文"
              onClick={() => open({ type: "papers" })}
            >
              <Library />
              对话论文 · {papers.length}
            </button>
            {actions(current, true)}
          </>,
          document.getElementById("projectActions")!,
        )}
      <div className="rt-context">
        <button
          title={space ? "切换项目" : "选择项目"}
          onClick={() =>
            open({ type: "move", thread: current || { id, name: "" } })
          }
        >
          {space ? <Folder /> : <MessageSquare />}
          <span>{space?.name || "独立对话"}</span>
          <ChevronDown />
        </button>
        {space && (
          <button
            title="项目设置"
            aria-label="项目设置"
            onClick={() => open({ type: "space", space })}
          >
            <Settings2 />
          </button>
        )}
      </div>
      {action && dialog(action)}
    </>
  );
}
