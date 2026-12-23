import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { projectNavigation } from "../../web/lib/project-navigation.js";

const html = readFileSync("web/index.html", "utf8");
const id = "ab".repeat(16);

function setup(t) {
  const dom = new JSDOM(html, { url: "http://localhost/" });
  const w = dom.window;
  for (const key of ["window", "document", "location", "localStorage"])
    globalThis[key] = w[key];
  t.after(() => w.close());
  localStorage.setItem("research.currentProject", id);
  const nav = projectNavigation();
  return (hash) => {
    w.history.replaceState(null, "", "#" + hash);
    return nav.resolve(hash);
  };
}

test("project links follow the current space and the reader keeps the library active", (t) => {
  const visit = setup(t);
  assert.equal(visit("workspace"), "深度研究");
  assert.equal(location.hash, "#projects/" + id + "/home");
  const projects = [
    { id: "library", name: "全部论文" },
    { id, name: "实验复核" },
  ];
  const notify = (detail) =>
    document.dispatchEvent(
      new window.CustomEvent("research:project", { detail }),
    );
  notify({ id, projects });
  assert.equal(document.querySelector(".context-root, .context-divider"), null);
  assert.equal(document.querySelector("#threadList a").hash, location.hash);
  assert.equal(
    document.querySelector('[data-project-tab="home"]').hash,
    location.hash,
  );
  assert.equal(
    document.querySelector('[data-project-tab="papers"]').hash,
    "#projects/library/papers",
  );
  assert.equal(document.querySelector("#threadList a").textContent, "实验复核");
  assert.equal(visit("projects/" + id + "/read/doc/5"), "论文阅读器");
  assert.equal(
    document.querySelector("[data-project-tab][aria-current]").dataset
      .projectTab,
    "papers",
  );
  assert.equal(visit("chat"), null);
  assert.equal(document.getElementById("projectActions").hidden, true);
  assert.equal(
    document.querySelector("[data-project-tab][aria-current]"),
    null,
  );
  assert.equal(visit("knowledge"), "论文阅读器");
  assert.equal(location.hash, "#projects/library/papers");
  notify({ id, projects: [] }); // Delayed response from the old project.
  assert.equal(document.querySelector("#threadList a").textContent, "实验复核");
  assert.equal(
    document.querySelector('[data-project-tab="home"]').hash,
    "#projects/" + id + "/home",
  );
  assert.equal(visit("projects/new/home"), "深度研究");
  assert.equal(document.getElementById("projectSpace").dataset.project, "new");
  assert.equal(visit("projects/library/home"), "深度研究");
  assert.equal(location.hash, "#projects/new/home");
});

test("legacy routes and bad project links always have a valid destination", (t) => {
  const visit = setup(t);
  assert.equal(visit("projects"), "深度研究");
  assert.equal(location.hash, "#projects/" + id + "/home");
  for (const space of ["library", id]) {
    assert.equal(visit("projects/" + space + "/notes"), "论文阅读器");
    assert.equal(location.hash, "#projects/" + space + "/papers");
  }
  assert.equal(visit("projects/" + id + "/unknown"), "深度研究");
  assert.equal(location.hash, "#projects/" + id + "/home");
  assert.equal(visit("projects/invalid/ask"), "深度研究");
  assert.equal(location.hash, "#projects/new/home");
  assert.equal(document.getElementById("projectSpace").dataset.project, "new");
});

test("paper questions, comparisons and reports share the workspace navigation", (t) => {
  const visit = setup(t);
  const root = "projects/" + id + "/";
  for (const [input, target] of [
    ["ask", "home"],
    ["ask/answer1", "home/ask/answer1"],
    ["matrix", "home/matrix"],
    ["matrix/tables", "home/matrix/tables"],
    ["report", "home/report"],
    ["home/matrix", "home/matrix"],
    ["home/unknown", "home"],
  ]) {
    assert.equal(visit(root + input), "深度研究");
    assert.equal(location.hash, "#" + root + target);
    assert.equal(
      document.querySelector("[data-project-tab][aria-current]").dataset
        .projectTab,
      "home",
    );
  }
});

test("mode switch remembers independent routes and skips deleted reader scopes", (t) => {
  const visit = setup(t);
  const home = document.querySelector(".topbar [data-project-tab=home]");
  const reader = document.querySelector(".topbar [data-project-tab=papers]");
  const question = "projects/" + id + "/home/ask/answer1";
  const paper = "projects/library/read/hello%20paper/8";
  visit(question);
  visit(paper);
  assert.equal(home.hash, "#" + question);
  visit(question);
  assert.equal(reader.hash, "#" + paper);
  const clicks = [];
  for (const link of [home, reader])
    link.addEventListener("click", (event) => {
      event.preventDefault();
      clicks.push(link.dataset.projectTab);
    });
  const shortcut = (code) =>
    document.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        altKey: true,
        code,
        bubbles: true,
        cancelable: true,
      }),
    );
  shortcut("Digit2");
  shortcut("Digit1");
  reader.dispatchEvent(
    new window.KeyboardEvent("keydown", {
      key: "ArrowLeft",
      bubbles: true,
      cancelable: true,
    }),
  );
  assert.deepEqual(clicks, ["papers", "home", "home"]);
  assert.equal(document.activeElement, home);
  document.querySelector("dialog").setAttribute("open", "");
  shortcut("Digit2");
  assert.equal(clicks.length, 3);
  visit("projects/" + id + "/read/old/7");
  visit("projects/new/home");
  document.dispatchEvent(
    new window.CustomEvent("research:project", {
      detail: {
        id: "new",
        projects: [{ id: "library", name: "paper library" }],
      },
    }),
  );
  assert.equal(reader.hash, "#projects/library/papers");
});

test("project drafts keep a distinct route across reader switches", (t) => {
  const visit = setup(t);
  const link = "projects/new/home/project/" + id;
  assert.equal(visit(link), "深度研究");
  assert.equal(location.hash, "#" + link);
  visit("knowledge");
  assert.equal(
    document.querySelector("[data-project-tab=home]").hash,
    "#" + link,
  );
  visit("projects/new/home/project/bad");
  assert.equal(location.hash, "#projects/new/home");
});

test("attaching papers transfers only the selected project draft", async (t) => {
  const visit = setup(t);
  const { createThread, draftKey } =
    await import("../../web/lib/research-thread.js");
  const savedFetch = globalThis.fetch;
  globalThis.sessionStorage = window.sessionStorage;
  t.after(() => {
    globalThis.fetch = savedFetch;
    delete globalThis.sessionStorage;
  });
  visit("projects/new/home/project/" + id);
  const thread = "cd".repeat(16);
  sessionStorage.setItem(draftKey("new"), "independent");
  sessionStorage.setItem(draftKey("new", id), "in project");
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/v1/projects");
    assert.deepEqual(JSON.parse(options.body), {
      name: "Paper",
      docs: ["a"],
      auto_title: true,
      space_id: id,
    });
    return new Response(JSON.stringify({ id: thread }));
  };
  await createThread("Paper.pdf", ["a"], true);
  assert.equal(sessionStorage.getItem(draftKey(thread)), "in project");
  assert.equal(sessionStorage.getItem(draftKey("new", id)), null);
  assert.equal(sessionStorage.getItem(draftKey("new")), "independent");
});
