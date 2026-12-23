import {
  route,
  readRoute,
  newThreadLink,
  draftSpace,
} from "./project-routes.js";
import { fetchJson } from "./api.js";

const titles = {
  home: "深度研究",
  papers: "论文阅读器",
  read: "论文阅读器",
};
const storageKey = "research.currentProject";
const isThread = (id) => /^[a-f0-9]{32}$/.test(id);

export function projectNavigation() {
  const el = (id) => document.getElementById(id);
  const links = document.querySelectorAll("[data-project-tab]");
  let research = "new",
    readerPath = route("library", "papers"),
    studyPath = "",
    current = "",
    projects = [],
    section = "";
  try {
    const saved = localStorage.getItem(storageKey);
    if (isThread(saved)) research = saved;
  } catch {}
  const switcher = document.querySelector(".mode-switch");
  switcher.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const link = links[event.key === "ArrowLeft" ? 0 : 1];
    link.focus();
    link.click();
  });
  document.addEventListener("keydown", (event) => {
    if (
      !event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.repeat ||
      event.isComposing ||
      event.defaultPrevented ||
      !section ||
      document.querySelector("dialog[open]")
    )
      return;
    if (event.code !== "Digit1" && event.code !== "Digit2") return;
    event.preventDefault();
    links[event.code === "Digit1" ? 0 : 1].click();
  });
  function update() {
    for (const link of links) {
      const deep = link.dataset.projectTab === "home";
      link.href = deep ? studyPath || route(research, "home") : readerPath;
      const active = !!section && deep === (section === "home");
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    const threads = projects.filter((p) => p.id !== "library").reverse();
    el("threadLabel").hidden = !threads.length;
    const list = el("threadList");
    const items = threads.map((p) => {
      const a = document.createElement("a");
      a.href = route(p.id, "home");
      a.title = p.name;
      a.textContent = p.name;
      if (current === p.id && section === "home")
        a.setAttribute("aria-current", "page");
      return a;
    });
    list.replaceChildren(...items);
  }
  document.addEventListener("research:study-link", () => {
    if (section === "home") {
      studyPath = location.hash;
      update();
    }
  });
  document.addEventListener("research:project", ({ detail }) => {
    if (detail.id !== current) return;
    projects = detail.projects;
    const lastReader = readRoute(readerPath);
    if (
      lastReader.id !== "library" &&
      !projects.some((p) => p.id === lastReader.id)
    )
      readerPath = route("library", "papers");
    update();
  });
  el("createProject").addEventListener("click", () => {
    if (location.hash === route("new", "home"))
      document.dispatchEvent(new window.CustomEvent("research:reset-draft"));
  });
  async function loadThreads() {
    try {
      const data = await fetchJson("/api/v1/projects?project=new");
      if (!current && data.projects) {
        projects = data.projects;
        update();
      }
    } catch {}
  }
  document.addEventListener("research:threads", loadThreads);
  function resolve(hash) {
    if (hash === "workspace" || hash === "projects")
      window.history.replaceState(null, "", route(research, "home"));
    if (hash === "knowledge")
      window.history.replaceState(null, "", route("library", "papers"));
    const inProject = location.hash.startsWith("#projects/");
    section = "";
    current = "";
    if (inProject) {
      const target = readRoute();
      current = target.id;
      section = target.tab;
      if (section === "notes" && (isThread(current) || current === "library")) {
        section = "papers";
        window.history.replaceState(null, "", route(current, section));
      }
      if (current === "new") {
        section = "home";
        const link = newThreadLink(draftSpace());
        if (link !== location.hash) window.history.replaceState(null, "", link);
      } else if (
        !Object.hasOwn(titles, section) ||
        (!isThread(current) && current !== "library")
      ) {
        current = isThread(current) ? current : "new";
        section = "home";
        window.history.replaceState(null, "", route(current, "home"));
      } else if (section === "home") {
        const mode = ["matrix", "report"].includes(target.mode)
          ? target.mode
          : "ask";
        const doc =
          mode === "ask" && target.mode === "ask"
            ? target.doc
            : mode === "matrix" && target.doc === "tables"
              ? "tables"
              : "";
        if (current === "library" && mode === "ask" && !doc) current = "new";
        const link = route(current, mode, doc);
        if (location.hash !== link) window.history.replaceState(null, "", link);
      }
      if (section === "home" && current !== "library") {
        research = current;
        try {
          localStorage.setItem(storageKey, research);
        } catch {}
      }
      if (section === "home") studyPath = location.hash;
      else readerPath = location.hash;
      el("projectSpace").dataset.project = current;
    } else if (!projects.length && (hash === "chat" || hash === "settings"))
      void loadThreads();
    document.body.classList.toggle(
      "reader-mode",
      inProject && section !== "home",
    );
    document.body.classList.toggle("project-mode", inProject);
    el("projectActions").hidden = !inProject;
    update();
    return inProject ? titles[section] : null;
  }
  return { resolve };
}
