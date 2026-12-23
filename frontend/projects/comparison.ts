import type { ResultRow } from "./Jobs";

export function compareScores(a: ResultRow, b: ResultRow) {
  const split = (s: string) =>
    s === "development" ? "dev" : s === "training" ? "train" : s;
  if (a.header.toLowerCase() !== b.header.toLowerCase())
    return { reason: "列名不同" };
  if (!a.split || !b.split) return { reason: "至少一项未识别出数据划分" };
  if (split(a.split) !== split(b.split)) return { reason: "数据划分不同" };
  if (a.group && b.group && a.group.toLowerCase() !== b.group.toLowerCase())
    return { reason: "原表分组不同" };
  const numbers = [a.value, b.value].map((v) =>
    v.replace("−", "-").replace(/%$/, ""),
  );
  if (a.value.endsWith("%") !== b.value.endsWith("%"))
    return { reason: "单位不同" };
  const delta = Number(numbers[1]) - Number(numbers[0]);
  if (!Number.isFinite(delta)) return { reason: "数值格式无法识别" };
  const digits = Math.min(
    10,
    Math.max(...numbers.map((v) => v.split(".")[1]?.length || 0)),
  );
  return {
    difference:
      (delta > 0 ? "+" : "") +
      delta.toFixed(digits) +
      (a.value.endsWith("%") ? " 个百分点" : ""),
  };
}
