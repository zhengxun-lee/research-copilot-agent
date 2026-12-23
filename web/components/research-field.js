import { icon } from "./icons.js";

const tau = Math.PI * 2;
const { sin, cos } = Math;

// The original folded orbit, plotted as translucent ink on a light surface.
// Each strand shares the same closed curve with a different phase.
function drawField(ctx, size, time, pointer) {
  const scale = size * 0.387;
  ctx.clearRect(-size / 2, -size / 2, size, size);
  const ink = ctx.createLinearGradient(
    -scale,
    -scale * 0.6,
    scale,
    scale * 0.65,
  );
  ink.addColorStop(0, "#172c40");
  ink.addColorStop(0.46, "#334c64");
  ink.addColorStop(0.7, "#302e34");
  ink.addColorStop(1, "#8e422b");
  const tilt = pointer.x * 0.13 + 0.11 * sin(time * 0.42);
  const pulse = 0.15 * sin(time * 0.7) + pointer.y * 0.12;
  const compact = size < 120;
  const steps = compact ? 80 : size > 480 ? 208 : 144;
  const strands = compact ? 24 : size > 480 ? 136 : 92;
  for (let i = 0; i < strands; i++) {
    const v = (i / strands - 0.5) * 2;
    const phase = v * 2.7 + time * 0.36;
    const twist = 0.33 * sin(v * 2.9 + time * 0.53) + tilt;
    ctx.beginPath();
    for (let j = 0; j < steps; j++) {
      const u = (j * tau) / steps;
      const ripple = sin(3 * u - phase + pulse);
      const radius =
        scale *
        (0.73 +
          0.115 * v +
          0.17 * ripple +
          0.12 * cos(2 * u + phase + 0.6) +
          0.05 * sin(5 * u + 2 * v - time * 0.28));
      const angle = u + twist + 0.12 * cos(2 * u + phase);
      const x = radius * cos(angle) + scale * 0.12 * sin(u + phase);
      const y = radius * sin(angle) + scale * 0.13 * cos(2 * u - v + pulse);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    const accent =
      i === 0 || i === strands - 1 || i === Math.floor(strands * 0.6);
    ctx.strokeStyle = accent ? "#b84622" : ink;
    ctx.globalAlpha = accent ? 0.89 : 0.48 + 0.14 * cos(phase * 3 + time);
    ctx.lineWidth = compact ? 0.66 : accent ? 1.15 : Math.max(0.5, size / 1090);
    ctx.stroke();
  }
}

export function mountResearchField() {
  animateOrbit(
    document.querySelector(".research-field"),
    document.getElementById("fieldToggle"),
  );
  animateOrbit(document.querySelector(".assistant-orb"));
}

function animateOrbit(canvas, toggle) {
  const ctx = canvas.getContext("2d");
  const preference = document.getElementById("motionEnabled");
  if (!ctx) {
    if (toggle) toggle.hidden = true;
    return;
  }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const pointer = { x: 0, y: 0 };
  const target = { x: 0, y: 0 };
  let visible = false;
  let paused = false;
  let frame = 0;
  let last = 0;
  let time = 0;
  let size = 0;
  function tick(now) {
    if (now - last >= 1000 / 30 - 1) {
      time += Math.min(64, now - last) / 1000;
      last = now;
      pointer.x += (target.x - pointer.x) * 0.07;
      pointer.y += (target.y - pointer.y) * 0.07;
      drawField(ctx, size, time, pointer);
    }
    frame = requestAnimationFrame(tick);
  }
  function update() {
    cancelAnimationFrame(frame);
    const still = reduced.matches || !preference.checked;
    if (toggle) toggle.hidden = still;
    if (!visible || document.hidden || !size) return;
    drawField(ctx, size, time, pointer);
    if (!paused && !still) frame = requestAnimationFrame(tick);
  }
  new ResizeObserver(([entry]) => {
    size = entry.contentRect.width;
    if (!size) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1, 1500 / size);
    canvas.width = Math.round(size * ratio);
    canvas.height = canvas.width;
    ctx.setTransform(ratio, 0, 0, ratio, canvas.width / 2, canvas.height / 2);
    update();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(canvas);
  canvas.parentElement.addEventListener("pointermove", (event) => {
    target.x = (2 * event.clientX) / window.innerWidth - 1;
    target.y = (2 * event.clientY) / window.innerHeight - 1;
  });
  canvas.parentElement.addEventListener("pointerleave", () => {
    target.x = target.y = 0;
  });
  toggle?.addEventListener("click", () => {
    paused = !paused;
    toggle.innerHTML = icon(paused ? "play" : "pause");
    toggle.title = paused ? "播放动画" : "暂停动画";
    toggle.setAttribute("aria-label", toggle.title);
    update();
  });
  preference.addEventListener("change", update);
  reduced.addEventListener("change", update);
  document.addEventListener("visibilitychange", update);
}
