// Question permalinks and table lookups live inside the same project workspace.
export function route(id, tab = "papers", doc = "", page = 0) {
  const root = "#projects/" + encodeURIComponent(id) + "/";
  const path =
    tab === "ask"
      ? doc
        ? "home/ask"
        : "home"
      : ["matrix", "report"].includes(tab)
        ? "home/" + tab
        : tab;
  return (
    root +
    path +
    (doc ? "/" + encodeURIComponent(doc) : "") +
    (page ? "/" + page : "")
  );
}

export function readRoute(hash = location.hash) {
  const [, id, section, ...parts] = hash.split("/");
  const legacy = ["ask", "matrix", "report"].includes(section);
  const tab = legacy ? "home" : section || "papers";
  const mode = legacy ? section : tab === "home" ? parts.shift() || "ask" : "";
  let doc = "";
  try {
    doc = decodeURIComponent(parts[0] || "");
  } catch {}
  return { id: id || "library", tab, mode, doc, page: Number(parts[1]) || 0 };
}

// Keep empty project drafts out of the permanent conversation history.
export function newThreadLink(space = "") {
  return (
    route("new", "home") +
    (space ? "/project/" + encodeURIComponent(space) : "")
  );
}

export function draftSpace(hash = location.hash) {
  const { id, tab, mode, doc } = readRoute(hash);
  return id === "new" &&
    tab === "home" &&
    mode === "project" &&
    /^[a-f0-9]{32}$/.test(doc)
    ? doc
    : "";
}
