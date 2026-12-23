import { createThread } from "./research-thread.js";
import { fetchJson } from "./api.js";

const endpoint = "/api/kb/imports";
const storageKey = "research.pendingImports";
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function upload(item, onProgress) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const params = new URLSearchParams({
      filename: item.name,
      project: item.project,
    });
    request.open("POST", endpoint + "?" + params);
    request.responseType = "json";
    request.setRequestHeader("Content-Type", "application/pdf");
    request.upload.onprogress = (e) =>
      onProgress(Math.floor((e.loaded / item.file.size) * 100));
    request.onerror = () => reject(new Error("连接中断，请重试。"));
    request.onload = () => {
      if (request.status === 202 && request.response?.id)
        resolve(request.response.id);
      else reject(new Error(request.response?.error || "上传失败，请重试。"));
    };
    request.send(item.file);
  });
}

export function mountImports() {
  const dialog = $("pdfImportDialog"),
    picker = $("pdfUpload"),
    space = $("projectSpace");
  const panel = $("transferPanel"),
    list = $("importResults");
  const items = [];
  let closeTimer;
  let limits,
    running = 0;
  async function readLimits() {
    try {
      const config = await fetchJson(endpoint);
      if (!config.maxBytes || !config.maxPages) return;
      limits = config;
      $("uploadLimits").textContent =
        "支持多篇，每篇最多 " +
        config.maxBytes / 1048576 +
        " MiB、" +
        config.maxPages +
        " 页";
    } catch {
      $("uploadLimits").textContent = "可选择多篇 PDF，服务端将检查大小和页数";
    }
  }
  void readLimits();
  function save() {
    try {
      const active = items
        .filter((i) => i.id && !i.finished)
        .map(({ id, name, project }) => ({ id, name, project }));
      if (active.length)
        sessionStorage.setItem(storageKey, JSON.stringify(active));
      else sessionStorage.removeItem(storageKey);
    } catch {}
  }
  function summary() {
    clearTimeout(closeTimer);
    const failed = items.filter((i) => i.error).length;
    const active = items.filter((i) => !i.finished).length;
    panel.hidden = !items.length;
    $("transferStatus").textContent = active
      ? "正在导入 " + (items.length - active) + " / " + items.length + " 篇"
      : failed
        ? failed + " 篇未完成"
        : "已处理 " + items.length + " 篇论文";
    $("dismissTransfers").hidden = !!active;
    if (items.length && !active && !failed) {
      closeTimer = window.setTimeout(() => {
        if (!panel.matches(":hover,:focus-within"))
          $("dismissTransfers").click();
      }, 5500);
    }
  }
  function showList(open) {
    list.hidden = !open;
    $("toggleTransfers").setAttribute("aria-expanded", String(open));
  }
  $("toggleTransfers").onclick = () => showList(list.hidden);
  $("dismissTransfers").onclick = () => {
    items.length = 0;
    list.replaceChildren();
    summary();
  };
  function addRow(item) {
    const row = document.createElement("li");
    row.innerHTML =
      '<div><strong></strong><span></span></div><progress max="100"></progress><button type="button" hidden>重试</button>';
    row.querySelector("strong").textContent = item.name;
    const progress = row.querySelector("progress");
    progress.setAttribute("aria-label", item.name);
    const retry = row.querySelector("button");
    retry.onclick = () => {
      item.error = false;
      item.finished = false;
      item.started = false;
      row.classList.remove("failed");
      retry.hidden = true;
      item.update("等待处理");
      summary();
      pump();
    };
    item.update = (label, value) => {
      row.querySelector("span").textContent = label;
      progress.hidden = item.finished || value === undefined;
      if (value !== undefined) progress.value = value;
      row.classList.toggle("failed", !!item.error);
      retry.hidden = !item.error || !(item.file || item.id);
    };
    item.update(item.id ? "正在读取进度" : "等待上传");
    list.append(row);
    items.push(item);
  }
  async function process(item) {
    try {
      if (!item.id) {
        const file = item.file;
        if (!file.size) throw new Error("文件为空，请重新选择。");
        if (limits && file.size > limits.maxBytes) {
          item.file = null;
          throw new Error(
            "文件超过 " + limits.maxBytes / 1048576 + " MiB，请拆分后上传。",
          );
        }
        item.update("正在上传", 0);
        item.id = await upload(item, (n) =>
          item.update("已上传 " + n + "%", n),
        );
        save();
      }
      let failures = 0;
      while (true) {
        let job;
        try {
          job = await fetchJson(endpoint + "/" + item.id, { timeoutMs: 10000 });
          failures = 0;
        } catch (error) {
          if (error.status === 404) item.id = null;
          if (!item.id || ++failures > 3) throw error;
          item.update("正在重新连接");
          await wait(1000 * failures);
          continue;
        }
        if (job.status === "done" || job.status === "failed") {
          item.id = null;
          if (job.result) {
            document.dispatchEvent(
              new window.CustomEvent("research:imported", {
                detail: { project: item.project, doc: job.result.document },
              }),
            );
          }
          if (job.status === "failed") throw new Error(job.error);
          item.finished = true;
          item.file = null;
          item.update(
            item.project !== "library"
              ? "已导入对话"
              : job.result.deduplicated
                ? "已在论文库中"
                : "已导入",
          );
          break;
        }
        if (job.status === "parsing" && job.pages)
          item.update(
            "解析 " + job.page + " / " + job.pages + " 页",
            (100 * job.page) / job.pages,
          );
        else
          item.update(job.status === "indexing" ? "正在写入索引" : "等待解析");
        await wait(550);
      }
    } catch (error) {
      item.finished = true;
      item.error = true;
      item.update(error.message);
      showList(true);
    } finally {
      save();
      summary();
      running--;
      pump();
    }
  }
  function pump() {
    // Bound simultaneous transfers. The server serializes index writes.
    while (running < 2) {
      const item = items.find((i) => !i.started);
      if (!item) return;
      item.started = true;
      running++;
      void process(item);
    }
  }
  let creating;
  async function enqueue(files, project) {
    if (!files.length) return;
    if (dialog.open) dialog.close();
    if (
      project === "new" &&
      files.some(
        (file) => file.size && (!limits || file.size <= limits.maxBytes),
      )
    ) {
      try {
        creating ??= createThread(files[0].name, [], true);
        project = await creating;
      } catch (error) {
        window.alert("无法创建研究对话：" + error.message);
        return;
      } finally {
        creating = undefined;
      }
    }
    if (items.every((i) => i.finished && !i.error))
      $("dismissTransfers").click();
    for (const file of files)
      addRow({ file, name: file.name, project: project || "library" });
    showList(true);
    summary();
    if (document.body.classList.contains("landing-mode"))
      location.hash = "projects/library/papers";
    pump();
  }
  for (const button of document.querySelectorAll("[data-import]")) {
    button.onclick = () => {
      dialog.dataset.project = "library";
      dialog.showModal();
    };
  }
  for (const id of ["closePdfImport", "cancelPdfImport"])
    $(id).onclick = () => dialog.close();
  // Browser File handles cannot survive a reload until the server accepts the job.
  window.addEventListener("beforeunload", (event) => {
    if (items.some((i) => !i.id && !i.finished)) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  picker.onchange = () => {
    enqueue([...picker.files], dialog.dataset.project);
    picker.value = "";
  };
  for (const target of [space, dialog]) {
    target.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      target.classList.add("dragging");
    });
    target.addEventListener("dragleave", (e) => {
      if (!target.contains(e.relatedTarget))
        target.classList.remove("dragging");
    });
    target.addEventListener("drop", (e) => {
      e.preventDefault();
      target.classList.remove("dragging");
      enqueue([...e.dataTransfer.files], target.dataset.project);
    });
  }
  try {
    const active = JSON.parse(sessionStorage.getItem(storageKey) || "[]");
    for (const job of active) {
      if (/^[a-f0-9]{32}$/.test(job.id))
        addRow({ id: job.id, project: job.project, name: job.name });
    }
    if (items.length) {
      summary();
      pump();
    }
  } catch {}
}
