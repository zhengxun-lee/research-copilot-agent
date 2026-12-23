import { useState } from "react";
import { ArrowUpRight, Download } from "lucide-react";
import { type State, type Jump, type Paper, paperTitle } from "./data";
import { type ResultRow, useJob } from "./Jobs";
import { compareScores } from "./comparison";
import { saveFile, csv } from "./export";

type Props = { state: State; papers: Paper[]; jump: Jump; jobId?: string };
type Hit = ResultRow & { doc: string; key: string };

function Results({
  rows,
  state,
  jump,
  jobId,
}: {
  rows: Hit[];
  state: State;
  jump: Jump;
  jobId: string;
}) {
  const selection = "research.compare." + jobId;
  const [keys, setKeys] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(selection) || "[]");
      return Array.isArray(saved)
        ? saved.slice(0, 2).filter((k) => rows.some((r) => r.key === k))
        : [];
    } catch {
      return [];
    }
  });
  const [confirmed, confirm] = useState(false);
  const selected = keys
    .map((k) => rows.find((r) => r.key === k))
    .filter((r): r is Hit => !!r);
  const pair =
    selected.length === 2 ? compareScores(selected[0], selected[1]) : null;
  const source = (r: Hit) =>
    (r.table ? "表 " + r.table + " · " : "") + "p." + r.page;
  const open = (r: Hit) =>
    jump(
      r.doc,
      r.page,
      [r.caption, r.group, r.header + " · " + r.method + " = " + r.value, r.row]
        .filter(Boolean)
        .join("\n"),
      undefined,
      r.box,
    );
  function select(next: string[]) {
    setKeys(next);
    confirm(false);
    try {
      sessionStorage.setItem(selection, JSON.stringify(next));
    } catch {}
  }
  function download() {
    const data = [
      [
        "论文",
        "方法",
        "表头",
        "原始值",
        "数据划分提示",
        "来源",
        "原表分组",
        "表题片段",
        "原始行",
        "相对坐标",
      ],
      ...rows.map((r) => [
        paperTitle(state, r.doc),
        r.method,
        r.header,
        r.value,
        r.split,
        source(r),
        r.group,
        r.caption,
        r.row,
        r.box.join(" "),
      ]),
    ];
    saveFile(
      "原表证据.csv",
      "\uFEFF" + data.map((line) => line.map(csv).join(",")).join("\r\n"),
    );
  }
  return (
    <>
      <div className="rp-line rp-result-header">
        <strong>{rows.length} 条候选结果</strong>
        <button onClick={download}>
          <Download />
          导出证据
        </button>
      </div>
      {selected.length > 0 && (
        <div className="rp-pair">
          <div className="rp-line">
            <strong>
              {selected.map((r) => r.method + " " + r.value).join(" → ")}
            </strong>
            <button onClick={() => select([])}>清除</button>
          </div>
          {!pair ? (
            "再选一项进行比较"
          ) : pair.reason ? (
            "暂不比较 · " + pair.reason
          ) : (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => confirm(e.target.checked)}
                />
                我已核对原文，确认两项的数据集、指标、单位和实验设置一致
              </label>
              {confirmed && <strong>第二项减第一项为 {pair.difference}</strong>}
            </>
          )}
        </div>
      )}
      <div className="rp-table-scroll rp-hits">
        <table>
          <thead>
            <tr>
              <th>方法</th>
              <th>原始值</th>
              <th>数据划分</th>
              <th>来源与分组</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <th>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={"选择 " + r.method + " " + r.value}
                      checked={keys.includes(r.key)}
                      disabled={keys.length >= 2 && !keys.includes(r.key)}
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...keys, r.key]
                            : keys.filter((k) => k !== r.key),
                        )
                      }
                    />
                    {r.method}
                  </label>
                </th>
                <td>
                  <button className="rp-score" onClick={() => open(r)}>
                    {r.value}
                    <ArrowUpRight />
                  </button>
                </td>
                <td>{r.split || "待确认"}</td>
                <td>
                  <button className="rp-origin" onClick={() => open(r)}>
                    {paperTitle(state, r.doc)} · {source(r)}
                  </button>
                  <details>
                    <summary>{r.group || r.caption || "查看原始行"}</summary>
                    {r.group && <p>{r.caption}</p>}
                    <p>{r.row}</p>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function TableLookup({ papers, state, jump, jobId }: Props) {
  const { job, controls } = useJob(state, "tables", undefined, jobId);
  const scope = papers.filter((p) => p.pdf);
  const scopeIds = new Set(scope.map((p) => p.id));
  const results = (job?.results || []).filter((p) => scopeIds.has(p.doc));
  const pending = scope.filter((p) => !job?.docs.includes(p.id));
  const rows = results.flatMap((p) =>
    (p.rows || []).map((r, i) => ({ ...r, doc: p.doc, key: p.doc + ":" + i })),
  );
  return (
    <section className="rp-lookup">
      {papers.length > scope.length && (
        <small>{papers.length - scope.length} 篇缺少 PDF 原件，已跳过</small>
      )}
      {controls}
      {job && (
        <section key={job.id}>
          <div className="rp-lookup-title">
            <strong>
              {job.query}
              {job.method ? " · " + job.method : ""}
            </strong>
            <small>
              {pending.length
                ? "当前范围有 " + pending.length + " 篇尚未查找，请重新查找数值"
                : "数据划分从表题或分组推断，请回到原文核对"}
            </small>
          </div>
          {results.map((p) =>
            p.rows?.length && !p.truncated ? null : (
              <p key={p.doc}>
                {paperTitle(state, p.doc)} ·{" "}
                {p.reason || (p.truncated ? "只展示前 100 条" : "未匹配到数值")}
              </p>
            ),
          )}
          {!!rows.length && (
            <Results
              key={JSON.stringify([...scopeIds])}
              {...{ rows, state, jump }}
              jobId={job.id}
            />
          )}
        </section>
      )}
    </section>
  );
}
