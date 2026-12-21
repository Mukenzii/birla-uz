import { t as translate } from "./i18n";
import { useSyncExternalStore } from "react";
import { Segments } from "./ui/segments";

type Theme = "light" | "dark" | "system";
const key = "birla.theme";
const system = matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();
function readTheme(): Theme {
  try {
    const value = localStorage.getItem(key);
    if (value === "light" || value === "dark") return value;
  } catch {}
  return "system";
}
let theme = readTheme();

function apply() {
  const root = document.documentElement;
  const dark = theme === "system" ? system.matches : theme === "dark";
  root.dataset.theme = dark ? "dark" : "light";
  root.classList.toggle("dark", dark);
  root.style.removeProperty("background-color");
  const canvas = getComputedStyle(root).getPropertyValue("--color-canvas").trim();
  if (canvas) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", canvas);
  listeners.forEach(notify => notify());
}
function choose(value: Theme) {
  theme = value;
  try { localStorage.setItem(key, value); } catch {}
  apply();
}
function sync(event: StorageEvent) {
  if (event.key !== key && event.key !== null) return;
  theme = readTheme();
  apply();
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}
apply();
system.addEventListener("change", apply);
window.addEventListener("storage", sync);
import.meta.hot?.dispose(() => {
  system.removeEventListener("change", apply);
  window.removeEventListener("storage", sync);
});

export function ThemePicker() {
  const mode = useSyncExternalStore(subscribe, () => theme);
  return <Segments<Theme> label={translate("Тема")} value={mode} onChange={choose}
    items={[["light", "Светлая"], ["dark", "Тёмная"], ["system", "Системная"]]} />;
}

export function useLoginTheme() {
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === "dark");
  return { dark, toggle: () => choose(dark ? "light" : "dark") };
}
