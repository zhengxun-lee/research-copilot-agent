import { mountModelSettings } from "./components/model-settings.js";
import { mountDebugger } from "./components/debugger.js";
import { mountContextPanel } from "./components/context-panel.js";
import { fetchJson } from "./lib/api.js";
import { mountSelect } from "./lib/select-menu.js";
import { projectNavigation } from "./lib/project-navigation.js";
import { escapeHtml as esc } from "./lib/markdown.js";
import { hydrateIcons, icon } from "./components/icons.js";
import { mountGraph } from "./components/graph.js";
import { RuntimeStore } from "./lib/runtime-store.js";
import { mountEffects } from "./lib/effects.js";
import { mountResearchField } from "./components/research-field.js";
import {
  updateExecutionTimeline,
  executionEventNames,
} from "./lib/execution-timeline.js";

const $ = (id) => document.getElementById(id);
const viewNames = {
  projects: "研究项目",
  chat: "通用对话",
  settings: "设置",
  overview: "首页",
};
const date = (value) =>
  new Date(value * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
export function mountWorkspace(bridge) {
  mountModelSettings();
  mountContextPanel();
  mountDebugger();
  hydrateIcons();
  mountEffects();
  mountResearchField();
  const runtime = new RuntimeStore();
  let retrievalConfig = null;
  let selectedRetrieval = $("composerRetrieval").value;
  let currentView = "overview";
  const projectNav = projectNavigation();
  const graph = mountGraph($("executionGraph"), {
    onSelect: (id) => setInspector(id === "tools" ? "retrieval" : "runtime"),
  });
  document.addEventListener("click", (event) => {
    const selected = event.target.closest(".study-options button");
    if (!selected) return;
    for (const row of selected.parentElement.querySelectorAll("button")) {
      row.setAttribute("aria-pressed", String(row === selected));
      $(row.getAttribute("aria-controls")).hidden = row !== selected;
    }
  });
  graph({ state: "idle", running: false });
  const navigate = (view) => {
    location.hash = view;
  };
  const siteNav = document.querySelector(".site-nav");
  const landing = document.querySelector(".landing-view");
  function scrollOverview(hash) {
    landing.scrollTop =
      hash === "architecture"
        ? $("architecture").offsetTop - siteNav.offsetHeight
        : 0;
  }
  landing.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (link && link.hash === location.hash && link.hash)
      scrollOverview(link.hash.slice(1));
  });
  let focusNewChat = false;
  function route() {
    let hash = location.hash.slice(1);
    if (["playground", "retrieval", "traces"].includes(hash)) {
      window.history.replaceState(null, "", "#chat");
      hash = "chat";
    }
    if (hash.startsWith("settings/")) hash = "settings";
    const projectTitle = projectNav.resolve(hash);
    if (projectTitle) {
      hash = "projects";
      import("./vendor/projects/index.js")
        .then(({ mount }) => mount($("projectSpace")))
        .catch(() => {
          $("projectSpace").textContent =
            "项目模块加载失败，请刷新页面或执行 npm run build:projects。";
        });
    }
    currentView = Object.hasOwn(viewNames, hash) ? hash : "overview";
    for (const section of document.querySelectorAll("[data-view]"))
      section.hidden = section.dataset.view !== currentView;
    for (const link of document.querySelectorAll("[data-view-link]")) {
      const active = link.dataset.viewLink === currentView;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    document.body.classList.toggle("landing-mode", currentView === "overview");
    if (currentView === "overview") {
      scrollOverview(hash);
    }
    $("toggleInspector").hidden = currentView !== "chat";
    document.querySelector(".sessions-section").hidden = currentView !== "chat";
    document.querySelector(".general-chat").hidden = currentView !== "chat";
    document.querySelector(".research-threads").hidden = currentView === "chat";
    const title = projectTitle || viewNames[currentView];
    $("viewTitle").textContent = title;
    document.title = title + " · Research Copilot";
    if (currentView !== "overview") {
      bridge.setSidebarOpen(!document.body.classList.contains("nav-collapsed"));
    }
    if (currentView === "chat" && focusNewChat) $("messageInput").focus();
    focusNewChat = false;
  }
  addEventListener("hashchange", route);
  route();
  document
    .querySelectorAll("[data-inspector-tab]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        setInspector(button.dataset.inspectorTab),
      ),
    );
  function setInspector(tab) {
    document.querySelectorAll("[data-inspector-tab]").forEach((button) => {
      const active = button.dataset.inspectorTab === tab;
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
    });
    document
      .querySelectorAll("[data-inspector-panel]")
      .forEach(
        (panel) => (panel.hidden = panel.dataset.inspectorPanel !== tab),
      );
  }
  setInspector("trace");
  document
    .querySelector(".inspector-tabs")
    .addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const tabs = [...document.querySelectorAll("[data-inspector-tab]")];
      const index = tabs.indexOf(document.activeElement);
      const next =
        tabs[
          (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) %
            tabs.length
        ];
      next.click();
      next.focus();
    });
  $("toggleInspector").addEventListener("click", () => {
    const details = [...document.querySelectorAll(".answer-execution")].at(-1);
    if (details) {
      details.open = !details.open;
      $("toggleInspector").setAttribute("aria-expanded", String(details.open));
      details.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    }
  });
  function sessionChanged() {
    const session = bridge.getSession();
    $("toggleInspector").disabled = !session.messages.length;
    $("activeSessionTitle").textContent = session.messages.length
      ? session.title
      : "新对话";
  }
  document.addEventListener("research:session", sessionChanged);
  sessionChanged();
  function openNewChat() {
    bridge.newSession();
    focusNewChat = currentView !== "chat";
    navigate("chat");
  }
  $("newChatButton").addEventListener("click", openNewChat);
  const retrievalNotice = $("retrievalNotice");
  const showRetrievalNotice = (message) => {
    $("retrievalNoticeText").textContent = message;
    if (!retrievalNotice.open) retrievalNotice.showModal();
  };
  $("closeRetrievalNotice").onclick = () => retrievalNotice.close();
  retrievalNotice.addEventListener("close", () =>
    retrievalMenu.trigger.focus(),
  );
  $("composerRetrieval").addEventListener("change", (event) => {
    const selector = event.target;
    if (selector.value === "hybrid" && !retrievalConfig?.hybrid_available) {
      selector.value = selectedRetrieval;
      showRetrievalNotice(
        retrievalConfig?.hybrid_unavailable_reason ||
          "正在读取检索配置，请稍后重试",
      );
      return;
    }
    selectedRetrieval = selector.value;
    selector.dataset.initialized = "true";
  });
  const retrievalMenu = mountSelect($("composerRetrieval"), "retrieval");
  function syncRetrievalMode(mode) {
    const selector = $("composerRetrieval");
    if (!selector.dataset.initialized) {
      if (
        mode !== "hybrid" &&
        [...selector.options].some((option) => option.value === mode)
      )
        selector.value = mode;
      retrievalMenu.sync();
      selectedRetrieval = selector.value;
      selector.dataset.initialized = "true";
    }
    $("footerMode").textContent = `${mode || "—"} retrieval`;
  }
  document.addEventListener("research:runtime", (event) => {
    const { status, session } = event.detail;
    const run = runtime.ingest(status, session);
    sessionChanged();
    graph(status, run?.events || []);
    $("runtimeState").dataset.state = status.state;
    $("flowStatus").textContent = status.running
      ? "Executing"
      : status.state === "idle"
        ? "Awaiting task"
        : status.state;
    $("footerTask").textContent = status.run_id
      ? `${status.state} · ${status.run_id.slice(0, 10)}`
      : "No active task";
    if (run) {
      $("eventCount").textContent =
        `${run.events.filter((e) => executionEventNames.has(e.name)).length} 个步骤`;
      $("traceEmpty").hidden = true;
      renderTimeline(run);
      renderRetrieval(run);
      renderMeters(status.budget);
    } else {
      $("runtimeEvents").replaceChildren();
      $("traceEmpty").hidden = false;
      $("eventCount").textContent = "0 events";
    }
  });
  function renderTimeline(run) {
    updateExecutionTimeline($("runtimeEvents"), run.events);
  }
  function renderRetrieval(run) {
    const calls = run.events.filter(
      (e) => e.name === "tool.completed" && e.data.name === "search_knowledge",
    );
    $("retrievalInspector").classList.remove("inspector-empty");
    $("retrievalInspector").innerHTML = calls.length
      ? calls
          .slice(-3)
          .map(
            (e) =>
              `<article class="result-card"><header>search_knowledge · ${date(e.timestamp)}</header><h3>Tool observation</h3><p>${esc(e.data.result || "无返回文本")}</p></article>`,
          )
          .join("")
      : `<div class="inspector-empty">${icon("search")}<strong>暂无检索记录</strong></div>`;
  }
  function renderMeters(budget) {
    if (!budget) return;
    $("runtimeMeters").innerHTML = [
      "steps",
      "llm_calls",
      "tool_calls",
      "tokens",
      "seconds",
      "cost",
    ]
      .filter((key) => budget.limits["max_" + key] != null)
      .map((key) => {
        const limit = budget.limits["max_" + key],
          value = budget.used[key] || 0;
        return `<div class="budget-meter"><div><span>${key}</span><span>${typeof value === "number" ? Number(value.toFixed(4)) : value} / ${limit}</span></div><meter min="0" max="${Math.max(1, limit)}" value="${Math.min(limit, value)}" aria-label="${key} budget"></meter></div>`;
      })
      .join("");
  }
  const budgetForm = $("budgetForm");
  try {
    const saved = JSON.parse(localStorage.getItem("research-budget") || "null");
    if (saved) {
      for (const input of budgetForm.querySelectorAll("[name]"))
        if (Object.hasOwn(saved, input.name)) input.value = saved[input.name];
      $("confirmSearch").checked = saved.confirmSearch === true;
      $("budgetPrices").open = !!saved.max_cost;
    }
  } catch {}
  function rememberBudget() {
    for (const input of budgetForm.querySelectorAll("[name]"))
      input.defaultValue = input.value;
    $("confirmSearch").defaultChecked = $("confirmSearch").checked;
  }
  rememberBudget();
  window.addEventListener("hashchange", () => {
    if (
      location.hash !== "#settings" &&
      !location.hash.startsWith("#settings/")
    ) {
      budgetForm.reset();
      $("budgetPrices").open = !!budgetForm.elements.max_cost.value;
    }
  });
  budgetForm.elements.max_cost.oninput = () => {
    if (budgetForm.elements.max_cost.value) $("budgetPrices").open = true;
  };
  budgetForm.onsubmit = (event) => {
    event.preventDefault();
    if (!budgetForm.reportValidity()) return;
    const values = Object.fromEntries(new FormData(budgetForm));
    if (
      values.max_cost !== "" &&
      (!(Number(values.input_price_per_million) > 0) ||
        !(Number(values.output_price_per_million) > 0))
    ) {
      $("budgetPrices").open = true;
      bridge.toast("设置费用上限时，请填写正数输入和输出单价");
      return;
    }
    try {
      values.confirmSearch = $("confirmSearch").checked;
      localStorage.setItem("research-budget", JSON.stringify(values));
      rememberBudget();
      bridge.toast("预算偏好已保存，下次启动任务生效");
    } catch {
      bridge.toast("浏览器无法保存偏好");
    }
  };
  async function loadConfig() {
    try {
      const config = await fetchJson("/api/config/public");
      retrievalConfig = config.retrieval;
      syncRetrievalMode(retrievalConfig?.mode);
      document.dispatchEvent(
        new CustomEvent("research:retrieval-config", {
          detail: retrievalConfig,
        }),
      );
      $("composerRouting").hidden = !config.agent?.router_enabled;
      if (
        $("composerRetrieval").value === "hybrid" &&
        !retrievalConfig?.hybrid_available
      ) {
        $("composerRetrieval").value = "keyword";
        retrievalMenu.sync();
        selectedRetrieval = "keyword";
        showRetrievalNotice(
          retrievalConfig?.hybrid_unavailable_reason || "混合检索尚未配置",
        );
      }
      $("footerConnection").classList.add("connected");
      $("footerStatus").textContent = "Connected to local runtime";
    } catch (error) {
      document.dispatchEvent(
        new CustomEvent("research:retrieval-config", { detail: null }),
      );
      $("footerStatus").textContent = "Local runtime unavailable";
    }
  }
  document.addEventListener("research:models-saved", loadConfig);
  loadConfig();
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
      event.preventDefault();
      openNewChat();
    }
  });
}
