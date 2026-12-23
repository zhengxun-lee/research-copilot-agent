import { fetchJson } from "./api.js";
import { route, draftSpace } from "./project-routes.js";

export const draftKey = (id, space = "") =>
  "research.draft." + id + (id === "new" && space ? "." + space : "");

export async function createThread(title, docs = [], transferDraft = false) {
  const origin = location.hash;
  const space = transferDraft ? draftSpace(origin) : "";
  const name =
    title
      .replace(/\.pdf$/i, "")
      .trim()
      .slice(0, 80) || "新研究";
  const result = await fetchJson("/api/v1/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      docs,
      auto_title: true,
      space_id: space || undefined,
    }),
  });
  if (transferDraft) {
    try {
      const draft = sessionStorage.getItem(draftKey("new", space));
      if (draft) sessionStorage.setItem(draftKey(result.id), draft);
      sessionStorage.removeItem(draftKey("new", space));
    } catch {}
  }
  if (location.hash === origin) location.hash = route(result.id, "home");
  else document.dispatchEvent(new CustomEvent("research:threads"));
  return result.id;
}
