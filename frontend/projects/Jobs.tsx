import { useEffect, useRef, useState } from "react";
import { fetchJson } from "../../web/lib/api.js";
import { post, type State, type Cell, type Box, type TaskKind } from "./data";

export type ResultRow = {
  method: string;
  header: string;
  value: string;
  row: string;
  page: number;
  box: Box;
  table: string;
  split: string;
  group: string;
  caption: string;
};
type Run = {
  id: string;
  status: string;
  query: string;
  created: number;
};
type Job = Run & {
  method: string;
  docs: string[];
  steps: { doc: string; name?: string }[];
  trace: { outcome: string; ms: number }[];
  results: (Partial<Cell> & {
    doc: string;
    rows?: ResultRow[];
    reason?: string;
    truncated?: boolean;
  })[];
};
const statusText: Record<string, string> = {
  running: "执行中",
  paused: "已暂停",
  pausing: "正在暂停",
  done: "已完成",
  failed: "执行失败，可从此步重试",
  cancelled: "已取消",
};
const active = (s?: string) => !!s && !["done", "cancelled"].includes(s);

export function useJob(
  state: State,
  kind: TaskKind,
  refresh?: () => Promise<void>,
  pinned?: string,
) {
  const [job, setJob] = useState<Job | null>(null);
  const [history, setHistory] = useState<Run[]>([]);
  const storageKey = "research.task." + state.id + "." + kind;
  const [key, setKey] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) || "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    try {
      if (pinned) return;
      if (key) sessionStorage.setItem(storageKey, key);
      else sessionStorage.removeItem(storageKey);
    } catch {}
  }, [storageKey, key, pinned]);
  const [revision, update] = useState(0);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const path = "/" + state.id + "/jobs";
  useEffect(() => {
    let disposed = false,
      timer: number;
    let last = "";
    async function load() {
      try {
        const url =
          "/api/v1/projects" +
          path +
          "?kind=" +
          kind +
          "&key=" +
          encodeURIComponent(pinned || key);
        const data = (await fetchJson(url)) as {
          job: Job | null;
          history: Run[];
        };
        if (disposed) return;
        if (!pinned && key && (!data.job || active(data.history[0]?.status))) {
          setKey("");
          return;
        }
        setJob(data.job);
        setHistory(data.history);
        setLoading(false);
        const j = data.job;
        if (j && ["running", "pausing"].includes(j.status))
          timer = window.setTimeout(load, 900);
        if (j && kind === "matrix" && last !== j.id + ":" + j.trace.length) {
          last = j.id + ":" + j.trace.length;
          await refreshRef.current?.();
        }
      } catch (e) {
        if (!disposed) {
          setLoading(false);
          setError((e as Error).message);
        }
      }
    }
    void load();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [path, kind, key, revision, pinned]);
  async function request(suffix: string, body: object) {
    if (sending) return;
    setSending(true);
    setError("");
    try {
      await post(path + suffix, body);
      setLoading(true);
      setKey("");
      update((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  const command = (action: string) => request("/" + job!.id, { action });
  const start = (docs: string[], query = "", method = "") =>
    request("", { kind, docs, query, method });
  const busy = sending || loading || active(history[0]?.status);
  const controls = (
    <>
      {error && (
        <div role="alert" className="rp-alert">
          {error}
          <button
            onClick={() => {
              setError("");
              update((n) => n + 1);
            }}
          >
            刷新
          </button>
        </div>
      )}
      {loading && !job && <small role="status">正在读取结果…</small>}
      {!loading && !job && !error && kind !== "matrix" && (
        <small>
          {pinned
            ? "该结果已不可用"
            : "在下方输入「" +
              (kind === "report" ? "生成研究报告" : "查原表 CoLA") +
              "」开始。"}
        </small>
      )}
      {job && job.steps.length > 0 && (
        <div className="rp-run">
          {job.status !== "done" && (
            <span role="status">
              {statusText[job.status]} · {job.trace.length} / {job.steps.length}
            </span>
          )}
          {job.status === "running" && (
            <button disabled={sending} onClick={() => command("pause")}>
              暂停
            </button>
          )}
          {["paused", "failed"].includes(job.status) && (
            <button disabled={sending} onClick={() => command("resume")}>
              继续
            </button>
          )}
          {active(job.status) && (
            <button disabled={sending} onClick={() => command("cancel")}>
              取消任务
            </button>
          )}
          {!pinned && kind !== "matrix" && history.length > 1 && !busy && (
            <details className="rp-run-history">
              <summary>最近任务</summary>
              {history.map((h) => (
                <button
                  key={h.id}
                  onClick={() => {
                    setLoading(true);
                    setKey(h.id);
                  }}
                >
                  {new Date(h.created * 1000).toLocaleString()} · {h.query} ·{" "}
                  {statusText[h.status]}
                </button>
              ))}
            </details>
          )}
        </div>
      )}
    </>
  );
  return { start, job, controls, busy };
}
