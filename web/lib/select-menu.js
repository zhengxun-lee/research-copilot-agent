import { icon } from "../components/icons.js";

const retrieval = {
  keyword: ["search", "按关键词和术语匹配"],
  semantic: ["layers", "在本机查找含义相近的段落"],
  hybrid: ["route", "综合关键词与向量检索结果"],
};

function position(menu, trigger, alignEnd) {
  const rect = trigger.getBoundingClientRect();
  const gap = 6;
  const edge = 10;
  const below = window.innerHeight - rect.bottom - gap - edge;
  const above = rect.top - gap - edge;
  const up = menu.offsetHeight > below && above > below;
  const left = alignEnd ? rect.right - menu.offsetWidth : rect.left;
  menu.dataset.side = up ? "top" : "bottom";
  menu.style.maxHeight = Math.min(360, Math.max(0, up ? above : below)) + "px";
  menu.style.left =
    Math.max(
      edge,
      Math.min(left, window.innerWidth - menu.offsetWidth - edge),
    ) + "px";
  menu.style.top =
    (up ? rect.top - gap - menu.offsetHeight : rect.bottom + gap) + "px";
}

// The original select remains the source of truth for forms and change handlers.
export function mountSelect(select, kind) {
  const action = kind === "export";
  const label = select.getAttribute("aria-label");
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "rc-trigger rc-" + kind;
  trigger.setAttribute("aria-haspopup", action ? "menu" : "listbox");
  trigger.setAttribute("aria-expanded", "false");
  const glyph = { project: "folder", history: "history", export: "download" }[
    kind
  ];
  trigger.innerHTML =
    (glyph ? icon(glyph) : "") + "<span></span>" + icon("chevron");
  select.hidden = true;
  select.after(trigger);
  let menu, events;
  function sync() {
    const text = action ? "导出" : select.selectedOptions[0]?.label || label;
    trigger.querySelector("span").textContent = text;
    trigger.disabled = select.disabled;
    trigger.setAttribute(
      "aria-label",
      action || label === text ? label : label + "，" + text,
    );
    trigger.title = action ? label : text;
  }
  function close(focus = false) {
    if (!menu) return;
    events.abort();
    menu.remove();
    menu = null;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-controls");
    if (focus) trigger.focus({ preventScroll: true });
  }
  function open(last = false) {
    const options = Array.from(select.options).filter(
      (o) => !o.disabled && !o.hidden,
    );
    if (!options.length) return;
    menu = document.createElement("div");
    menu.id = "rc-menu-" + kind;
    menu.className = "rc-menu";
    menu.dataset.kind = kind;
    menu.setAttribute("role", action ? "menu" : "listbox");
    menu.setAttribute("aria-label", label);
    const rows = options.map((option) => {
      const row = document.createElement("div");
      row.tabIndex = -1;
      row.className = "rc-option";
      row.setAttribute("role", action ? "menuitem" : "option");
      if (!action) row.setAttribute("aria-selected", String(option.selected));
      const [symbol, hint] =
        kind === "retrieval"
          ? retrieval[option.value]
          : kind === "project"
            ? [option.value === "library" ? "library" : "folder"]
            : kind === "export"
              ? [option.value === "csv" ? "table" : "file"]
              : [];
      if (symbol) row.innerHTML = icon(symbol);
      const copy = document.createElement("span");
      copy.textContent = option.label;
      row.append(copy);
      if (hint) {
        const detail = document.createElement("small");
        detail.textContent = hint;
        copy.append(detail);
      }
      if (action) {
        const ext = document.createElement("small");
        ext.textContent = "." + option.value;
        row.append(ext);
      } else if (option.selected)
        row.insertAdjacentHTML("beforeend", icon("check"));
      if (kind === "history" || kind === "project") row.title = option.label;
      row.onclick = () => {
        close(true);
        select.value = option.value;
        select.dispatchEvent(new window.Event("change", { bubbles: true }));
        if (action) select.value = "";
        sync();
      };
      menu.append(row);
      return row;
    });
    document.body.append(menu);
    position(menu, trigger, kind === "history" || action);
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", menu.id);
    let index = last
      ? rows.length - 1
      : Math.max(
          0,
          options.findIndex((o) => o.selected),
        );
    function move(next) {
      index = (next + rows.length) % rows.length;
      rows[index].focus({ preventScroll: true });
      rows[index].scrollIntoView?.({ block: "nearest" });
    }
    menu.toggleAttribute("data-keyboard", trigger.matches(":focus-visible"));
    menu.onpointermove = () => menu.removeAttribute("data-keyboard");
    move(index);
    let prefix = "",
      typedAt = 0;
    menu.onkeydown = (event) => {
      menu.setAttribute("data-keyboard", "");
      const key = event.key;
      if (key === "Tab") return close(true);
      if (event.ctrlKey || event.metaKey || event.isComposing) return;
      if (key === "Escape") close(true);
      else if (key === "ArrowDown") move(index + 1);
      else if (key === "ArrowUp") move(index - 1);
      else if (key === "Home") move(0);
      else if (key === "End") move(rows.length - 1);
      else if (key === "Enter" || key === " ") rows[index].click();
      else if (key.length === 1) {
        const now = Date.now();
        prefix = (now - typedAt < 600 ? prefix : "") + key.toLowerCase();
        typedAt = now;
        const match = options.findIndex((o) =>
          o.label.toLowerCase().startsWith(prefix),
        );
        if (match >= 0) move(match);
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    events = new window.AbortController();
    const opts = { signal: events.signal, capture: true };
    const outside = (event) => {
      if (!menu.contains(event.target) && !trigger.contains(event.target))
        close();
    };
    document.addEventListener("pointerdown", outside, opts);
    document.addEventListener("focusin", outside, opts);
    document.addEventListener("scroll", outside, opts);
    window.addEventListener("hashchange", () => close(), opts);
    window.addEventListener("resize", () => close(), opts);
  }
  trigger.onclick = () => (menu ? close(true) : open());
  trigger.onkeydown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!menu) open(event.key === "ArrowUp");
    }
  };
  select.addEventListener("change", sync);
  sync();
  return {
    trigger,
    sync,
    destroy() {
      close();
      select.removeEventListener("change", sync);
      trigger.remove();
      select.hidden = false;
    },
  };
}
