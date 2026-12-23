import type { TaskKind } from "./data";

export type Intent = { kind: TaskKind | "ask"; query: string; method: string };

function lookup(args: string): Intent {
  const [query = "", ...method] = args.trim().split(/\s+/);
  return { kind: "tables", query, method: method.join(" ") };
}

function report(topic: string): Intent {
  return {
    kind: "report",
    query: topic.trim() || "研究方法、主要实验结果与局限",
    method: "",
  };
}

// Only route explicit requests for an artifact. Questions about an artifact
// should not silently launch a batch of model calls.
export function parseIntent(input: string): Intent {
  const text = input.trim();
  const ask = (query: string): Intent => ({ kind: "ask", query, method: "" });
  const matrix: Intent = { kind: "matrix", query: "", method: "" };
  const command = text.match(
    /^\/(问答|对比|报告|查数|ask|compare|report|lookup)(?:\s+([\s\S]*))?$/i,
  );
  if (command) {
    const args = command[2] || "";
    switch (command[1].toLowerCase()) {
      case "对比":
      case "compare":
        return matrix;
      case "查数":
      case "lookup":
        return lookup(args);
      case "报告":
      case "report":
        return report(args);
      default:
        return ask(args);
    }
  }
  const request = text
    .replace(/^(?:请|麻烦|帮我|帮忙|给我|能否|可以|please\s+|\s)+/i, "")
    .replace(/[。！!?？吗吧\s]+$/u, "");
  if (
    /^对比学习|不要|无需|不用|不想|请勿|别(?:再|生成|对比|写)|怎么|如何|是否|为什么|哪些|什么|哪篇|区别在|能不能|可不可以/.test(
      request,
    )
  )
    return ask(text);
  const column = request.match(
    /^(?:(?:在|从)?(?:原表|表格|原文表格|表)(?:里|中)?(?:查找|查一下|查|提取|搜索)|(?:查找|查一下|查|提取|搜索)(?:原表|表格|原文表格)(?:中|里)?(?:的)?|查数|lookup\s+)\s*[：:]?\s*([^\s，。]+?)?\s*(?:这一列|列|的数值|的分数|的结果)?$/i,
  );
  if (column) return lookup(column[1] || "");
  const title =
    request.includes("报告") &&
    request.match(
      /^(?:(?:根据|基于|结合|针对|围绕|关于)(.+?)[，, ]*)?(?:生成|写|撰写|整理|输出|做|给出)(?:一[篇份个])?(.*?)(?:研究|分析|综述|调研)?报告(?:[：:，, ]+(.+))?$/,
    );
  if (title) {
    const topic = [title[1], title[2], title[3]]
      .filter(Boolean)
      .join(" ")
      .replace(/^(?:这[几些两]篇?论文|所选论文|这些文献)?\s*(?:关于)?/, "")
      .replace(/的$/, "")
      .trim();
    return report(topic);
  }
  const english = request.match(
    /^(?:write|generate|draft|create) (?:a )?(?:research )?report(?: (?:on|about) (.+))?$/i,
  );
  if (english) return report(english[1] || "");
  // A conversational comparison should stay in chat. Only an explicit table
  // or experiment comparison starts a batch extraction.
  if (
    /^(?:实验对比|实验比较|对比表|实验对比表|(?:生成|做|进行|整理)(?:一[下个份次])?实验对比|(?:对比|比较|横向对比|对照)(?:一下)?.*实验(?:结果|设置|效果|数据|设计|表现|结论)?|(?:生成|制作|做|整理|列出|输出|创建).*(?:对比|比较)(?:表格?|矩阵)|compare (?:the |these |all )?(?:experiments|experimental results))$/i.test(
      request,
    )
  )
    return matrix;
  if (request === "研究报告") return report("");
  return ask(text);
}
