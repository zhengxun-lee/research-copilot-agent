import { ArrowUpRight, Download } from "lucide-react";
import { paperTitle, type State, type Jump, type Paper } from "./data";
import { useJob } from "./Jobs";
import { Markdown } from "./Markdown";
import { saveFile } from "./export";

export function Report({
  state,
  papers,
  jump,
  jobId,
}: {
  state: State;
  papers: Paper[];
  jump: Jump;
  jobId?: string;
}) {
  const run = useJob(state, "report", undefined, jobId);
  const job = run.job;
  const synthesis = job?.results.find((p) => !p.doc);
  const refs =
    job?.results.filter((p) => p.doc).flatMap((p) => p.refs || []) || [];
  const modelText =
    synthesis && synthesis.mode !== "excerpt" ? synthesis.text : "";
  function download() {
    if (!job) return;
    const quote = (s: string) =>
      s.replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/\n/g, "\n> ");
    const rows = refs.map(
      (r, i) =>
        "[" +
        (i + 1) +
        "] " +
        quote(paperTitle(state, r.doc)) +
        " · p." +
        r.page +
        "\n\n> " +
        quote(r.text),
    );
    const missed = job.results
      .filter((p) => p.doc && !p.refs?.length)
      .map((p) => quote(paperTitle(state, p.doc)));
    saveFile(
      "研究报告.md",
      [
        "# " + quote(job.query),
        modelText
          ? modelText.replaceAll("<", "&lt;")
          : "本地检索摘录，未生成模型结论。",
        synthesis?.checks?.some((c) =>
          ["missing", "uncited"].includes(c.status),
        )
          ? "**存在待核对的引用或数值。**"
          : "",
        "## 原文证据",
        ...rows,
        missed.length ? "未找到匹配证据：" + missed.join("、") : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    );
  }
  return (
    <section className="rp-report">
      {run.controls}
      {job && (
        <div className="rp-report-body">
          <div className="rp-line">
            <strong>{job.query}</strong>
            {job.status === "done" && (
              <button onClick={download}>
                <Download />
                导出 Markdown
              </button>
            )}
          </div>
          {(job.docs.length !== papers.length ||
            papers.some((p) => !job.docs.includes(p.id))) && (
            <small>
              此报告使用了另一组论文（{job.docs.length}{" "}
              篇）。重新生成可使用当前选择。
            </small>
          )}
          {modelText ? (
            <Markdown
              text={modelText}
              refs={refs}
              open={(r) => jump(r.doc, r.page, r.text)}
            />
          ) : (
            job.status === "done" && <p>仅整理原文证据，未生成模型结论。</p>
          )}
          {job.results
            .filter((p) => p.doc && !p.refs?.length)
            .map((p) => (
              <p key={p.doc}>{paperTitle(state, p.doc)} · 未找到匹配证据</p>
            ))}
          {refs.length > 0 && (
            <details key={job.id} open={!modelText}>
              <summary>原文证据 · {refs.length} 条</summary>
              {refs.map((r, i) => (
                <div key={i}>
                  <button onClick={() => jump(r.doc, r.page, r.text)}>
                    [{i + 1}] {paperTitle(state, r.doc)} · p.{r.page}
                    <ArrowUpRight />
                  </button>
                  <p>{r.text}</p>
                </div>
              ))}
            </details>
          )}
        </div>
      )}
    </section>
  );
}
