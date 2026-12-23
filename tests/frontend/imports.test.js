import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { mountImports } from "../../web/lib/imports.js";

test("per-file validation, upload progress and retry retain the original project", async (t) => {
  const { window: w } = new JSDOM(readFileSync("web/index.html", "utf8"), {
    url: "http://localhost/#workspace",
  });
  t.after(() => w.close());
  for (const key of ["window", "document", "location", "sessionStorage"])
    globalThis[key] = w[key];
  const byId = (id) => document.getElementById(id);
  document.body.classList.remove("landing-mode");
  const project = "ab".repeat(16);
  const job = "12".repeat(16);
  const requests = [];
  const tick = () => new Promise((r) => setImmediate(r));
  globalThis.fetch = async (url) => {
    if (url === "/api/kb/imports")
      return Response.json({ maxBytes: 1048576, maxPages: 50 });
    assert.equal(url, "/api/kb/imports/" + job);
    return Response.json({ status: "done", result: { document: "d" } });
  };
  globalThis.XMLHttpRequest = class {
    upload = {};
    open(method, url) {
      this.url = new URL(url, w.location.href);
    }
    setRequestHeader() {}
    send(file) {
      this.file = file;
      requests.push(this);
    }
  };
  const imported = [];
  document.addEventListener("research:imported", (event) => imported.push(event.detail));
  mountImports();
  await tick();
  assert.match(byId("uploadLimits").textContent, /1 MiB、50 页/);
  const dialog = byId("pdfImportDialog");
  dialog.dataset.project = project;
  const picker = byId("pdfUpload");
  const small = { name: "small.pdf", size: 10 };
  Object.defineProperty(picker, "files", {
    value: [small, { name: "large.pdf", size: 1048577 }],
  });
  picker.dispatchEvent(new w.Event("change"));
  const list = byId("importResults");
  assert.equal(requests.length, 1);
  assert.match(list.textContent, /超过 1 MiB/);
  requests[0].upload.onprogress({ loaded: 5 });
  assert.equal(list.querySelector("progress").value, 50);
  requests[0].onerror();
  await tick();
  dialog.dataset.project = "library";
  list.querySelector("button:not([hidden])").click();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].url.searchParams.get("project"), project);
  assert.equal(requests[1].file, small);
  Object.assign(requests[1], { status: 202, response: { id: job } }).onload();
  await tick();
  assert.deepEqual(imported, [{ project, doc: "d" }]);
  assert.match(list.textContent, /已导入/);
  assert.equal(w.sessionStorage.length, 0);
  assert.equal(byId("transferStatus").textContent, "1 篇未完成");
  byId("dismissTransfers").click();
  assert.ok(byId("transferPanel").hidden);
});

test("the first PDF batch creates one isolated thread and carries its draft", async (t) => {
  const { window: w } = new JSDOM(readFileSync("web/index.html", "utf8"), {
    url: "http://localhost/#projects/new/home",
  });
  t.after(() => w.close());
  for (const key of ["window", "document", "location", "sessionStorage"])
    globalThis[key] = w[key];
  document.body.classList.remove("landing-mode");
  const id = "69".repeat(16);
  const creates = [],
    projects = [];
  const previousFetch = globalThis.fetch,
    previousXHR = globalThis.XMLHttpRequest;
  t.after(() => {
    globalThis.fetch = previousFetch;
    globalThis.XMLHttpRequest = previousXHR;
  });
  globalThis.fetch = async (url, opts) => {
    if (url === "/api/kb/imports")
      return Response.json({ maxBytes: 1048576, maxPages: 50 });
    if (url === "/api/v1/projects") {
      creates.push(JSON.parse(opts.body));
      return Response.json({ id });
    }
    return Response.json({ status: "done", result: { document: "paper" } });
  };
  globalThis.XMLHttpRequest = class {
    upload = {};
    open(method, url) {
      projects.push(new URL(url, w.location.href).searchParams.get("project"));
    }
    setRequestHeader() {}
    send() {
      this.status = 202;
      this.response = { id: "12".repeat(16) };
      this.onload();
    }
  };
  mountImports();
  sessionStorage.setItem("research.draft.new", "比较实验");
  document.getElementById("pdfImportDialog").dataset.project = "new";
  const picker = document.getElementById("pdfUpload");
  Object.defineProperty(picker, "files", {
    value: [
      { name: "Study.pdf", size: 10 },
      { name: "Other.pdf", size: 12 },
    ],
  });
  picker.dispatchEvent(new w.Event("change"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(creates, [{ name: "Study", docs: [], auto_title: true }]);
  assert.deepEqual(projects, [id, id]);
  assert.equal(location.hash, "#projects/" + id + "/home");
  assert.equal(sessionStorage.getItem("research.draft.new"), null);
  assert.equal(sessionStorage.getItem("research.draft." + id), "比较实验");
  document.getElementById("dismissTransfers").click();
});
