// Set the canvas before the application bundle loads.
(() => {
  let mode;
  try { mode = localStorage.getItem("birla.theme"); } catch {}
  const dark = mode === "dark" || (mode !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? "dark" : "light";
  root.style.backgroundColor = dark ? "#1e1e1e" : "#f5f6f8";
})();
