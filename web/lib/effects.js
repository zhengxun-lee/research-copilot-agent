// Persist the workspace motion preference.
export function mountEffects() {
  const setting = document.getElementById("motionEnabled");
  try {
    setting.checked = localStorage.getItem("research-motion") !== "off";
  } catch {}
  const apply = () => {
    document.body.classList.toggle("motion-disabled", !setting.checked);
    try {
      localStorage.setItem("research-motion", setting.checked ? "on" : "off");
    } catch {}
  };
  setting.addEventListener("change", apply);
  apply();
}
