import { icon } from "./icons.js?v=model-icon-2";
import { fetchJson } from "../lib/api.js";
import { escapeHtml as esc } from "../lib/markdown.js";
const roles = {
  default: "默认模型",
  simple: "快速模型",
  complex: "深度模型",
  embedding: "向量模型",
};
export function mountModelSettings() {
  const host = document.getElementById("modelSettings");
  let current = null,
    saving = false,
    activeRole = null,
    retrieval;
  const byId = (id) => document.getElementById(id);
  const paneFor = (role) => (role === "embedding" ? "retrieval" : "models");
  const sectionFromHash = () => {
    const key = location.hash.split("/")[1];
    return ["retrieval", "budget", "appearance"].includes(key) ? key : "models";
  };
  let section = sectionFromHash();
  function showPane(next) {
    section = next;
    for (const link of document.querySelectorAll("[data-preference]")) {
      if (link.dataset.preference === section)
        link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    for (const [id, shown] of Object.entries({
      modelPane: ["models", "retrieval"].includes(section),
      chatSettings: section === "models",
      retrievalSettings: section === "retrieval",
      modelBudgetPanel: section === "budget",
      appearancePanel: section === "appearance",
    })) {
      const node = byId(id);
      if (node) node.hidden = !shown;
    }
  }
  function showRetrieval() {
    const node = byId("retrievalRuntime");
    if (!node || retrieval === undefined) return;
    if (!retrieval) {
      node.textContent = "暂时无法读取服务端配置，请刷新重试。";
      return;
    }
    node.textContent = retrieval.hybrid_available
      ? "混合检索已启用"
      : !retrieval.embedding_enabled
        ? "要在通用对话中使用混合检索，请配置独立密钥，在本地配置中开启 retrieval.enable_embedding 并重启服务。"
        : "填写向量模型的独立密钥并重启服务后，可在通用对话中选择混合检索。";
  }
  document.addEventListener("research:retrieval-config", (event) => {
    retrieval = event.detail;
    showRetrieval();
  });
  showPane(section);
  let exitEditor = () => {};
  function switchSection(next) {
    exitEditor(false);
    showPane(next);
    const page = host.closest('[data-view="settings"]');
    if (page) page.scrollTop = 0;
    status("");
  }
  document.addEventListener("research:edit-budget", () => {
    switchSection("budget");
    byId("budgetPrices")?.setAttribute("open", "");
  });
  const headers = {
    "Content-Type": "application/json",
    "X-Requested-With": "research-copilot",
  };
  let revealEpoch = 0;
  const maskKeys = (clearAll = false) => {
    revealEpoch++;
    host.querySelectorAll("[name=api_key]").forEach((input) => {
      input.type = "password";
      const field = input.closest("fieldset");
      if (clearAll || field.querySelector("[name=key_action]").value !== "set")
        input.value = "";
      delete input.dataset.savedMask;
      if (
        !clearAll &&
        field.querySelector("[name=key_action]").value === "keep"
      ) {
        const preview =
          current?.profiles[field.dataset.profile]?.key_preview || "";
        if (preview) {
          input.value = preview;
          input.type = "text";
          input.dataset.savedMask = "true";
        }
      }
      const button = field.querySelector("[data-toggle-key]");
      if (button) {
        button.innerHTML = icon("eye");
        button.setAttribute("aria-label", "显示 API 密钥");
        button.setAttribute("aria-pressed", "false");
      }
    });
  };
  const passwordClear = () => maskKeys(true);
  const caretToEnd = (input) => {
    const end = input.value.length;
    input.setSelectionRange(end, end);
    input.scrollLeft = input.scrollWidth;
  };
  function render(data) {
    if (
      !data?.profiles ||
      Object.keys(roles).some((role) => !data.profiles[role])
    )
      throw new Error("模型配置格式无效，请刷新页面");
    const editable = data.can_edit;
    current = data;
    passwordClear();
    activeRole = null;
    const roleHints = {
      default:
        "关闭自动选择时，所有对话都使用这个模型。开启后，其他模型可以共用它的密钥。",
      simple: "通用对话中的简短问题通常会交给快速模型。",
      complex: "用于推导、跨论文综合和其他复杂任务。",
      embedding:
        "仅供通用对话的混合检索使用，需要独立的 API 密钥。重启服务后生效。",
    };
    function connectionRow(role) {
      const label = roles[role];
      return `<article class="model-row" data-connection="${role}">
        <strong>${label}</strong>
        <div class="model-address"><span data-model-caption="${role}"></span><span data-model-url="${role}"></span></div>
        <span class="credential-state" data-key-preview="${role}"></span>
        <button class="pref-edit" type="button" id="profile-tab-${role}" data-model-tab="${role}" aria-controls="profile-panel-${role}" aria-label="${editable ? "编辑" : "查看"}${label}">${editable ? "编辑" : "查看"}</button>
      </article>`;
    }
    function profileEditor([role, label]) {
      const p = data.profiles[role];
      return `<section id="profile-panel-${role}" aria-label="${label}配置" hidden>
        <p class="pref-note">${roleHints[role]}</p>
        <fieldset data-profile="${role}" ${!editable ? "disabled" : ""}>
          <label>模型名称<div class="model-input-frame"><input name="model_name" aria-label="${label}名称" required maxlength="200" value="${esc(p.model_name)}" autocomplete="off" spellcheck="false"></div></label>
          <label>接口地址<div class="model-input-frame"><input name="base_url" aria-label="${label} API Base URL" type="text" inputmode="url" maxlength="2048" required value="${esc(p.base_url)}" autocomplete="off" spellcheck="false"></div></label>
          ${
            ["simple", "complex"].includes(role)
              ? `<label class="key-source"><input data-key-action="inherit" type="checkbox">使用默认模型的 API 密钥</label>
          <div class="shared-key-info" hidden><span></span><button type="button" data-model-tab="default">编辑默认连接</button></div>`
              : ""
          }
          <div class="private-key">
            <label for="key-${role}">API 密钥</label>
            <div class="model-input-frame"><input name="api_key" id="key-${role}" type="password" maxlength="4096" aria-label="${label} API Key" autocomplete="new-password" spellcheck="false" placeholder="${esc(p.key_preview || (p.key_configured ? "********" : "粘贴 API 密钥"))}"><button class="model-key-toggle" type="button" data-toggle-key aria-label="显示 API 密钥" aria-pressed="false">${icon("eye")}</button></div>
            <div class="credential-tools">
              <span data-key-hint></span>
              <button type="button" data-key-action="clear">移除密钥</button>
            </div>
          </div>
          <input name="key_action" type="hidden" value="keep">
        </fieldset>
      </section>`;
    }
    host.innerHTML = `<form id="modelSettingsForm">
      ${editable ? "" : '<p class="pref-note">此环境只支持查看模型，请在本地配置文件中修改。</p>'}
      <div id="modelConnectionList">
        <section id="chatSettings" aria-labelledby="chatSettingsTitle">
          <header class="pref-intro">
            <h2 id="chatSettingsTitle">默认连接</h2>
            <p id="defaultHelp"></p>
          </header>
          <div class="model-rows">${connectionRow("default")}</div>
          <label class="pref-switch">
            <span>自动选择模型<small id="modelRoutingPath"></small></span>
            <span class="model-toggle"><input id="modelRouterEnabled" role="switch" type="checkbox" aria-label="自动选择快速或深度模型" aria-describedby="modelRoutingPath" ${data.router_enabled ? "checked" : ""} ${!editable ? "disabled" : ""}><span aria-hidden="true"></span></span>
          </label>
          <div id="routingProfiles" class="model-rows">${connectionRow("simple")}${connectionRow("complex")}</div>
          <div class="paper-model-summary"><h3>论文问答</h3><p id="paperModelPath"></p></div>
        </section>
        <section id="retrievalSettings" aria-labelledby="retrievalSettingsTitle" hidden>
          <header class="pref-intro">
            <h2 id="retrievalSettingsTitle">向量模型</h2>
            <p>仅混合检索需要此连接。BM25 和本地语义检索无需密钥。</p>
          </header>
          <div class="model-rows">${connectionRow("embedding")}</div>
          <div class="paper-model-summary">
            <h3>混合检索</h3>
            <p id="retrievalRuntime">正在读取服务端的检索配置…</p>
          </div>
          <div class="paper-model-summary"><h3>论文问答</h3><p>上传后自动加入当前对话。需要引用论文时才查阅原文，通用对话的检索设置不影响这里。</p></div>
        </section>
      </div>
      <div id="modelConnectionEditor" hidden>
        <header class="pref-editor-head"><button type="button" id="backToModels" aria-label="返回模型列表">${icon("arrow")}</button><h2 id="modelEditorTitle"></h2></header>
        <div class="model-fields">${Object.entries(roles).map(profileEditor).join("")}</div>
      </div>
      <footer id="modelSettingActions" class="pref-actions" hidden>
        <span id="modelDraftStatus" role="status"></span>
        <button type="button" id="resetModels">放弃更改</button>
        <button id="saveModels" class="primary-button" type="submit" disabled>保存配置</button>
      </footer>
    </form>`;
    showPane(section);
    showRetrieval();
    const list = byId("modelConnectionList");
    const editor = byId("modelConnectionEditor");
    const form = byId("modelSettingsForm");
    const toggle = byId("modelRouterEnabled");
    const fieldFor = (role) =>
      host.querySelector('[data-profile="' + role + '"]');
    const read = (role, name) =>
      fieldFor(role)
        .querySelector('[name="' + name + '"]')
        .value.trim();
    function activate(role, focus = true) {
      maskKeys();
      activeRole = role;
      list.hidden = true;
      editor.hidden = false;
      byId("modelEditorTitle").textContent =
        (editable ? "编辑" : "查看") + roles[role];
      for (const key of Object.keys(roles))
        byId("profile-panel-" + key).hidden = key !== role;
      if (focus) fieldFor(role).querySelector("[name=model_name]").focus();
    }
    exitEditor = (focus = true) => {
      maskKeys();
      editor.hidden = true;
      list.hidden = false;
      if (activeRole) {
        byId("profile-panel-" + activeRole).hidden = true;
        if (focus) byId("profile-tab-" + activeRole).focus();
      }
      activeRole = null;
    };
    byId("backToModels").onclick = () => exitEditor();
    byId("resetModels").onclick = () => {
      render(current);
      status("");
    };
    editor.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !saving) {
        event.preventDefault();
        exitEditor();
      }
    });
    host.querySelectorAll("[data-model-tab]").forEach((button) => {
      button.onclick = () => activate(button.dataset.modelTab);
    });
    function keyMode(role) {
      const action = read(role, "key_action");
      return action === "keep" ? data.profiles[role].key_mode : action;
    }
    function hasKey(role) {
      if (role !== "default" && keyMode(role) === "inherit")
        return hasKey("default");
      if (read(role, "key_action") === "keep")
        return data.profiles[role].key_configured;
      return keyMode(role) === "set" && !!read(role, "api_key");
    }
    function updateSummary() {
      const automatic = toggle.checked;
      const inherited = ["simple", "complex"].filter(
        (r) => keyMode(r) === "inherit",
      );
      const shared = inherited.map((r) => roles[r]).join("和");
      byId("defaultHelp").textContent = !automatic
        ? "通用对话和论文问答都使用默认模型。"
        : shared
          ? hasKey("default")
            ? shared + "使用这里的 API 密钥。"
            : "在这里填一次 API 密钥，" + shared + "就能共用。"
          : "关闭自动选择后，所有对话都会使用默认模型。";
      byId("modelRoutingPath").textContent = automatic
        ? "通用对话根据任务复杂度，在快速模型和深度模型之间选择。"
        : "通用对话固定使用默认模型。";
      byId("routingProfiles").hidden = !automatic;
      for (const role of Object.keys(roles)) {
        const action = read(role, "key_action");
        const model = read(role, "model_name");
        const url = read(role, "base_url");
        const row = host.querySelector('[data-connection="' + role + '"]');
        row.querySelector("[data-model-caption]").textContent =
          model || "未填写模型名称";
        const address = row.querySelector("[data-model-url]");
        address.textContent = url;
        address.title = url;
        const info = row.querySelector("[data-key-preview]");
        const inherited =
          ["simple", "complex"].includes(role) && keyMode(role) === "inherit";
        const configured = hasKey(role);
        info.textContent = inherited
          ? configured
            ? "使用默认密钥"
            : "默认密钥未设置"
          : configured
            ? "已设置密钥"
            : "未设置密钥";
        if (action !== "keep")
          info.textContent = {
            set: "待保存新密钥",
            clear:
              data.profiles[role].key_mode === "inherit"
                ? "已取消共用，请填写独立密钥"
                : "待移除密钥",
            inherit: "待使用默认密钥",
          }[action];
        const field = fieldFor(role);
        const hint = field.querySelector("[data-key-hint]");
        hint.textContent =
          action === "keep"
            ? configured
              ? "留空保留已保存的密钥。"
              : "尚未设置 API 密钥。"
            : info.textContent;
        const remove = field.querySelector('[data-key-action="clear"]');
        remove.hidden = !configured;
        const inherit = field.querySelector('[data-key-action="inherit"]');
        if (inherit) {
          inherit.checked = inherited;
          field.querySelector(".private-key").hidden = inherited;
          const sharedKey = field.querySelector(".shared-key-info");
          sharedKey.hidden = !inherited;
          let source = hasKey("default")
            ? "已设置默认密钥。"
            : "默认密钥还未设置。";
          if (inherited) {
            try {
              const dest = new URL(url);
              if (dest.origin !== new URL(read("default", "base_url")).origin)
                source += "此连接会将默认密钥发送至 " + dest.origin + "。";
            } catch {
              /* The URL field reports invalid addresses. */
            }
          }
          sharedKey.querySelector("span").textContent = source;
        }
      }
      const available = (automatic ? ["simple", "complex"] : []).filter(hasKey);
      if (!available.length && hasKey("default")) available.push("default");
      const names = available.map(
        (role) => roles[role] + " " + read(role, "model_name"),
      );
      byId("paperModelPath").textContent =
        names.length === 2
          ? "日常提问使用" + names[0] + "，复杂分析使用" + names[1] + "。"
          : names.length
            ? "使用" + names[0] + "。"
            : "未配置可用密钥，当前仅显示匹配的原文摘录。";
    }
    function dirty() {
      updateSummary();
      const rolesChanged = Object.keys(roles).filter((role) => {
        const p = data.profiles[role];
        return (
          read(role, "key_action") !== "keep" ||
          read(role, "model_name") !== p.model_name ||
          read(role, "base_url") !== p.base_url
        );
      });
      const changed =
        rolesChanged.length > 0 || toggle.checked !== data.router_enabled;
      byId("modelSettingActions").hidden = !changed;
      const changes = rolesChanged.map((role) => roles[role]);
      if (toggle.checked !== data.router_enabled) changes.push("自动选择");
      byId("modelDraftStatus").textContent = changed
        ? changes.join("、") + "尚未保存"
        : "";
      byId("saveModels").disabled = !changed || !editable || saving;
      status("");
    }
    updateSummary();
    form.addEventListener("input", (event) => {
      if (!event.target.matches("[data-key-action]")) dirty();
    });
    form.addEventListener("change", dirty);
    form.addEventListener(
      "invalid",
      (event) => {
        const field = event.target.closest("[data-profile]");
        if (!field) return;
        const role = field.dataset.profile;
        if (section !== paneFor(role)) {
          window.history.replaceState(
            null,
            "",
            role === "embedding" ? "#settings/retrieval" : "#settings",
          );
          showPane(paneFor(role));
        }
        activate(role, false);
      },
      true,
    );

    host.querySelectorAll(".model-input-frame input").forEach((input) => {
      if (input.name === "base_url") {
        const validateUrl = () => {
          let valid = true;
          try {
            const url = new URL(input.value);
            valid = ["https:", "http:"].includes(url.protocol);
          } catch {
            valid = false;
          }
          input.setCustomValidity(
            input.value && !valid ? "请输入完整的 HTTP(S) 接口地址" : "",
          );
        };
        input.addEventListener("input", validateUrl);
        validateUrl();
      }
    });
    host.querySelectorAll("[data-profile]").forEach((field) => {
      const input = field.querySelector("[name=api_key]");
      const action = field.querySelector("[name=key_action]");
      const updateKey = (value) => {
        action.value = value;
        input.placeholder =
          value === "clear"
            ? "未设置密钥"
            : value === "inherit"
              ? "使用默认密钥"
              : data.profiles[field.dataset.profile].key_preview ||
                (data.profiles[field.dataset.profile].key_configured
                  ? "********"
                  : "粘贴 API 密钥");
        dirty();
      };
      input.oninput = () => {
        revealEpoch++;
        delete input.dataset.savedMask;
        updateKey(
          input.value
            ? "set"
            : data.profiles[field.dataset.profile].key_mode === "inherit"
              ? "clear"
              : "keep",
        );
      };
      // Saved stars are display characters, never a replacement credential.
      // Typing/pasting replaces the saved key; the eye enables editing its value.
      input.addEventListener("beforeinput", () => {
        if (!input.dataset.savedMask) return;
        delete input.dataset.savedMask;
        input.value = "";
        input.type = "password";
      });
      const eye = field.querySelector("[data-toggle-key]");
      eye.onclick = async () => {
        if (input.type === "text" && !input.dataset.savedMask) {
          maskKeys();
          input.focus();
          return;
        }
        const epoch = ++revealEpoch;
        eye.disabled = true;
        eye.setAttribute("aria-busy", "true");
        try {
          let value = input.value;
          if (action.value === "keep") {
            if (!data.profiles[field.dataset.profile].key_configured)
              value = "";
            else {
              const grant = await fetchJson("/api/settings/models/unlock", {
                method: "POST",
                headers,
                body: "{}",
              });
              if (epoch !== revealEpoch || saving || !input.isConnected) return;
              const result = await fetchJson("/api/settings/models/reveal", {
                method: "POST",
                headers: { ...headers, "X-Config-Token": grant.edit_token },
                body: JSON.stringify({
                  role: field.dataset.profile,
                  revision: current.revision,
                }),
              });
              value = result.api_key;
            }
          }
          if (epoch !== revealEpoch || saving || !input.isConnected) return;
          if (typeof value !== "string") throw new Error("无效密钥响应");
          delete input.dataset.savedMask;
          input.value = value;
          input.type = "text";
          eye.innerHTML = icon("eyeOff");
          eye.setAttribute("aria-label", "隐藏 API 密钥");
          eye.setAttribute("aria-pressed", "true");
          input.focus();
          caretToEnd(input);
        } catch {
          if (epoch === revealEpoch && input.isConnected)
            status("密钥暂时无法显示，请重试", true);
        } finally {
          if (eye.isConnected) {
            eye.disabled = saving || !editable;
            eye.removeAttribute("aria-busy");
          }
        }
      };
      const original = data.profiles[field.dataset.profile].key_mode;
      const inherit = field.querySelector('[data-key-action="inherit"]');
      if (inherit)
        inherit.onchange = () => {
          maskKeys();
          input.value = "";
          const next = inherit.checked
            ? original === "inherit"
              ? "keep"
              : "inherit"
            : original === "inherit"
              ? "clear"
              : "keep";
          updateKey(next);
          maskKeys();
          if (!inherit.checked) input.focus();
        };
      field.querySelector('[data-key-action="clear"]').onclick = () => {
        maskKeys();
        input.value = "";
        updateKey("clear");
      };
    });
    maskKeys();
    document.getElementById("modelSettingsForm").onsubmit = async (event) => {
      event.preventDefault();
      if (saving || !editable || byId("saveModels").disabled) return;
      maskKeys();
      saving = true;
      const button = document.getElementById("saveModels");
      button.disabled = true;
      button.textContent = "保存中…";
      form.setAttribute("aria-busy", "true");
      const profiles = {};
      for (const field of host.querySelectorAll("[data-profile]")) {
        const profile = {
          model_name: field.querySelector("[name=model_name]").value.trim(),
          base_url: field.querySelector("[name=base_url]").value.trim(),
          key_action: field.querySelector("[name=key_action]").value,
        };
        if (profile.key_action === "set")
          profile.api_key = field.querySelector("[name=api_key]").value;
        profiles[field.dataset.profile] = profile;
      }
      if (
        Object.values(profiles).some(
          (p) => p.key_action === "set" && !p.api_key,
        )
      ) {
        saving = false;
        button.disabled = false;
        button.textContent = "保存配置";
        form.removeAttribute("aria-busy");
        status("请重新输入要替换的密钥", true);
        return;
      }
      const payload = {
        profiles,
        router_enabled: document.getElementById("modelRouterEnabled").checked,
        revision: current.revision,
      };
      form
        .querySelectorAll("input, select, button, fieldset")
        .forEach((node) => {
          node.disabled = true;
        });
      try {
        // Obtain the same-origin write nonce at save time; no user approval step.
        const grant = await fetchJson("/api/settings/models/unlock", {
          method: "POST",
          headers,
          body: "{}",
        });
        const result = await fetchJson("/api/settings/models", {
          method: "POST",
          headers: { ...headers, "X-Config-Token": grant.edit_token },
          body: JSON.stringify(payload),
        });
        passwordClear();
        render(result);
        status(
          profiles.embedding.key_action !== "keep" ||
            profiles.embedding.model_name !==
              data.profiles.embedding.model_name ||
            profiles.embedding.base_url !== data.profiles.embedding.base_url
            ? "已保存，向量模型将在服务重启后生效。"
            : "已保存，下次新任务生效。",
        );
        document.dispatchEvent(new CustomEvent("research:models-saved"));
      } catch (error) {
        passwordClear();
        status(error.message, true);
        if (form.isConnected) {
          form
            .querySelectorAll("input, select, button, fieldset")
            .forEach((node) => {
              node.disabled = false;
            });
          button.textContent = "重新保存";
        }
      } finally {
        saving = false;
        form.removeAttribute("aria-busy");
      }
    };
  }
  function status(text, error = false) {
    const node = document.getElementById("modelSettingsStatus");
    node.textContent = text;
    node.classList.toggle("settings-error", error);
  }
  fetchJson("/api/settings/models")
    .then((data) => render(data))
    .catch((error) => {
      host.textContent = "模型配置暂不可用";
      status(error.message, true);
    });
  const lock = () => {
    passwordClear();
    if (current) render(current);
  };
  addEventListener("hashchange", (event) => {
    if (
      location.hash === "#settings" ||
      location.hash.startsWith("#settings/")
    ) {
      switchSection(sectionFromHash());
    } else if (
      !event.oldURL ||
      new URL(event.oldURL).hash.startsWith("#settings")
    ) {
      lock();
      status("");
    }
  });
  addEventListener("pagehide", lock);
}
