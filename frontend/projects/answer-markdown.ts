import MarkdownIt from "markdown-it";

type MathRenderer = Pick<typeof import("katex"), "renderToString">;
const md = new MarkdownIt({ html: false, breaks: true, maxNesting: 32 });
// No remote resources or app navigation from untrusted paper/model content.
md.disable("image");
md.validateLink = (url) => /^https?:\/\//i.test(url);
md.renderer.rules.link_open = (tokens, i, options, _env, renderer) => {
  tokens[i].attrSet("rel", "noopener noreferrer nofollow");
  tokens[i].attrSet("target", "_blank");
  return renderer.renderToken(tokens, i, options);
};

// Parse within the Markdown token stream so code, links and escaped delimiters
// survive verbatim. The shell already loads a local copy of KaTeX and its fonts.
const delimiters: Record<string, string> = {
  $$: "$$",
  "\\[": "\\]",
  "\\(": "\\)",
  $: "$",
};
md.inline.ruler.before("escape", "formula", (state, silent) => {
  const { src, pos, posMax } = state;
  const pair = src.slice(pos, pos + 2);
  const start = delimiters[pair] ? pair : src[pos];
  const end = delimiters[start];
  if (!end) return false;
  const from = pos + start.length;
  if (start === "$" && /\s/.test(src[from] || "")) return false;
  let close = src.indexOf(end, from);
  while (close >= from && close < posMax && src[close - 1] === "\\") {
    close = src.indexOf(end, close + end.length);
  }
  if (close < from || close + end.length > posMax) return false;
  const body = src.slice(from, close);
  if (!body.trim() || body.length > 8000) return false;
  if (start === "$" && (/\n|\s$/.test(body) || /\d/.test(src[close + 1] || "")))
    return false;
  if (!silent) {
    const token = state.push("formula", "math", 0);
    token.content = body.trim();
    token.markup = start;
  }
  state.pos = close + end.length;
  return true;
});
md.renderer.rules.formula = (tokens, i, _options, env) => {
  const { markup, content } = tokens[i];
  const displayMode = markup === "$$" || markup === "\\[";
  const renderer = env?.math as MathRenderer | undefined;
  if (renderer) {
    try {
      return renderer.renderToString(content, {
        displayMode,
        trust: false,
        throwOnError: true,
        strict: "ignore",
        maxExpand: 500,
        maxSize: 12,
      });
    } catch {
      /* An unsupported command must not break the answer. */
    }
  }
  return (
    '<code class="rp-math-source">' + md.utils.escapeHtml(content) + "</code>"
  );
};

md.inline.ruler.before("link", "paper_ref", (state, silent) => {
  if (state.src[state.pos] !== "[" || state.linkLevel || silent) return false;
  const match = /^\[([1-9]\d{0,3})\](?!\()/.exec(state.src.slice(state.pos));
  if (
    !match ||
    Number(match[1]) > Number(state.env.count) ||
    state.pos + match[0].length > state.posMax
  )
    return false;
  state.push("paper_ref", "button", 0).content = match[1];
  state.pos += match[0].length;
  return true;
});
md.renderer.rules.paper_ref = (tokens, i) => {
  const n = Number(tokens[i].content);
  return (
    '<button type="button" class="rp-cite" data-ref="' +
    n +
    '" aria-label="查看引用 ' +
    n +
    '">' +
    n +
    "</button>"
  );
};

export function renderAnswer(text: string, count = 0, math?: MathRenderer) {
  return md.render(text, { count, math });
}
