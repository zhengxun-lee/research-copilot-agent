import MenuSelect from "./MenuSelect";
import { useState } from "react";
import { useJob } from "./Jobs";
import { Markdown } from "./Markdown";
import { Plus, X, TableCellsMerge, PenLine, RefreshCw } from "lucide-react";
import {
  modes,
  post,
  type State,
  type Jump,
  type Paper,
  type Cell,
  type Entry,
} from "./data";
import { download } from "./export";

function Sources({ cell, jump }: { cell: Cell; jump: Jump }) {
  return (
    <div className="rp-sources">
      {cell.refs.map((r, i) => (
        <button
          key={i}
          title={r.text}
          onClick={() =>
            jump(r.doc, r.page, cell.mode === "excerpt" ? cell.text : r.text)
          }
        >
          [{i + 1}] p.{r.page}
        </button>
      ))}
    </div>
  );
}
type Props = {
  state: State;
  papers: Paper[];
  jump: Jump;
  change: (body: object) => Promise<void>;
  refresh: () => Promise<void>;
  error: (s: string) => void;
  edit: (
    title: string,
    initial: string,
    save: (value: string) => Promise<void>,
    long?: boolean,
  ) => void;
};
export function Matrix({
  state,
  papers,
  jump,
  change,
  refresh,
  error,
  edit,
}: Props) {
  const [single, setSingle] = useState(false);
  const run = useJob(state, "matrix", refresh);
  const busy = single || run.busy;

  async function extract(doc: string, column: string, previous: string) {
    if (busy) return;
    setSingle(true);
    try {
      await post("/" + state.id + "/ask", { docs: [doc], column, previous });
      await refresh();
    } catch (e) {
      error((e as Error).message);
    } finally {
      setSingle(false);
    }
  }
  const tasks = papers.flatMap((p) =>
    state.columns
      .filter((c) => !state.cells[p.id]?.[c.id])
      .map((c) => [p, c] as [Paper, Entry]),
  );
  return (
    <div className="rp-matrix">
      <div className="rp-line">
        <strong>实验对比 · {papers.length} 篇</strong>
        <div className="rp-controls">
          <button
            onClick={() =>
              edit("添加对比列", "", (text) =>
                change({ action: "column", text }),
              )
            }
          >
            <Plus />
            添加列
          </button>
          <MenuSelect
            kind="export"
            aria-label="导出对比表"
            value=""
            onChange={(e) => {
              if (e.target.value) download(state, papers, e.target.value);
            }}
          >
            <option value="" disabled>
              选择格式
            </option>
            <option value="csv">CSV</option>
            <option value="md">Markdown</option>
            <option value="tex">LaTeX</option>
          </MenuSelect>
          {tasks.length > 0 && (
            <button
              title={
                state.model
                  ? "最多 " + tasks.length + " 次模型请求"
                  : "本地原文摘录"
              }
              className="rp-primary"
              disabled={busy || !tasks.length}
              onClick={() => run.start(papers.map((p) => p.id))}
            >
              <TableCellsMerge />
              填充 {tasks.length} 个空白格
            </button>
          )}
        </div>
      </div>
      {(!run.job ||
        run.job.status !== "done" ||
        (run.job.docs.length === papers.length &&
          papers.every((p) => run.job?.docs.includes(p.id)))) &&
        run.controls}
      <div className="rp-table-scroll">
        <table>
          <thead>
            <tr>
              <th>论文 · {papers.length}</th>
              {state.columns.map((c) => (
                <th key={c.id}>
                  <div>
                    {c.name}
                    <button
                      aria-label={"删除列 " + c.name}
                      onClick={() => {
                        if (confirm("删除整列及其内容？"))
                          void change({ action: "drop", key: c.id }).catch(
                            (e) => error(e.message),
                          );
                      }}
                    >
                      <X />
                    </button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {papers.map((p) => (
              <tr key={p.id}>
                <th>
                  <button onClick={() => jump(p.id)}>{p.title}</button>
                </th>
                {state.columns.map((c) => {
                  const cell = state.cells[p.id]?.[c.id];
                  return (
                    <td key={c.id}>
                      <div className="rp-cell">
                        <small>{cell ? modes[cell.mode] : "待提取"}</small>
                        <button
                          aria-label={"编辑 " + p.title + " " + c.name}
                          onClick={() =>
                            edit(
                              c.name,
                              cell?.text || "",
                              (text) =>
                                change({
                                  action: "edit",
                                  doc: p.id,
                                  key: c.id,
                                  text,
                                }),
                              true,
                            )
                          }
                        >
                          <PenLine />
                        </button>
                        <button
                          title="提取此项"
                          disabled={!!busy}
                          onClick={() => {
                            if (!cell || confirm("重新提取将覆盖此格，继续？"))
                              void extract(p.id, c.id, cell?.id || "");
                          }}
                        >
                          <RefreshCw />
                        </button>
                      </div>
                      {cell && (
                        <>
                          <Markdown
                            text={cell.text}
                            refs={cell.refs}
                            open={(r) => jump(r.doc, r.page, r.text)}
                          />
                          <Sources jump={jump} cell={cell} />
                        </>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
