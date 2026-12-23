import { icon } from "./icons.js";
import { graphState } from "../lib/runtime-store.js";
export const nodes = [
  ["query", "User query", "Input received", "message"],
  ["router", "Model router", "Simple / Complex", "route"],
  ["llm", "Model request", "ReAct execution", "cpu"],
  ["tools", "Tool invocation", "Retrieval · Calculation", "tool"],
  ["answer", "Final response", "Source-backed output", "check"],
];
export function mountGraph(
  root,
  { onSelect = () => {} } = {},
) {
  root.replaceChildren();
  for (const [index, [id, title, label, glyph]] of nodes.entries()) {
    if (index) {
      const edge = document.createElement("div");
      edge.className = "flow-edge";
      edge.dataset.edge = id;
      edge.setAttribute("aria-hidden", "true");
      root.append(edge);
    }
    const node = document.createElement("button");
    node.className = "flow-node";
    node.dataset.node = id;
    node.innerHTML = `${icon(glyph)}<span>${title}<small>${label}</small></span><span class="node-status">—</span>`;
    node.type = "button";
    node.addEventListener("click", () => onSelect(id));
    root.append(node);
  }
  return (status, events = []) => {
    const state = graphState(status, events);
    root.querySelectorAll("[data-node]").forEach((el) => {
      const id = el.dataset.node;
      el.classList.toggle("visited", state.visited.has(id));
      el.classList.toggle("active", id === state.active && state.running);
      el.classList.toggle("failed", state.failed && id === state.active);
      el.querySelector(".node-status").textContent =
        id === state.active && state.running
          ? "active"
          : state.visited.has(id)
            ? "seen"
            : "—";
    });
    root
      .querySelectorAll("[data-edge]")
      .forEach((el) =>
        el.classList.toggle(
          "active",
          state.running && el.dataset.edge === state.active,
        ),
      );
  };
}
