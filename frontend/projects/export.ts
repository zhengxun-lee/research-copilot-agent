import type { State, Paper } from "./data";
const escapeTex = (s: string) =>
  s
    .replace(
      /[\\{}%#_&$~^]/g,
      (c) =>
        ({
          "\\": "\\textbackslash{}",
          "~": "\\textasciitilde{}",
          "^": "\\textasciicircum{}",
        })[c] || "\\" + c,
    )
    .replace(/\s+/g, " ");
export const csv = (s: string) =>
  '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"';
const md = (s: string) =>
  s.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replace(/\r?\n/g, "<br>");
export function formatTable(state: State, papers: Paper[], type: string) {
  const rows = [
    ["论文", ...state.columns.map((c) => c.name)],
    ...papers.map((p) => [
      p.title,
      ...state.columns.map((c) => {
        const cell = state.cells[p.id]?.[c.id];
        if (!cell) return "";
        const pages = cell.refs
          .map((r, i) =>
            cell.mode === "model" && !cell.text.includes("[" + (i + 1) + "]")
              ? ""
              : "[" + (i + 1) + "] p." + r.page,
          )
          .filter(Boolean);
        return cell.text + (pages.length ? " (" + pages.join(", ") + ")" : "");
      }),
    ]),
  ];
  if (type === "csv")
    return "\uFEFF" + rows.map((row) => row.map(csv).join(",")).join("\r\n");
  if (type === "tex")
    return [
      "\\begin{tabular}{" + rows[0].map(() => "l").join("") + "}",
      "\\hline",
      ...rows.map(
        (row, i) =>
          row.map(escapeTex).join(" & ") +
          " \\\\" +
          (i === 0 ? " \\hline" : ""),
      ),
      "\\hline",
      "\\end{tabular}",
    ].join("\n");
  return [rows[0], rows[0].map(() => "---"), ...rows.slice(1)]
    .map((row) => "| " + row.map(md).join(" | ") + " |")
    .join("\n");
}
export function download(state: State, papers: Paper[], type: string) {
  saveFile(
    (state.projects.find((p) => p.id === state.id)?.name || "研究项目") +
      "-对比表." +
      type,
    formatTable(state, papers, type),
  );
}
export function saveFile(filename: string, content: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([content], { type: "text/plain;charset=utf-8" }),
  );
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
