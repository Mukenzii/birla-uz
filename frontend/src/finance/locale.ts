export type Language = "ru" | "en" | "uz";
const KEY = "birla.language";
let language: Language = "ru";
try {
  const saved = new URLSearchParams(location.search).get("lang") || localStorage.getItem(KEY);
  if (saved === "en" || saved === "uz" || saved === "ru") {
    language = saved;
    localStorage.setItem(KEY, language);
  }
  if (new URLSearchParams(location.search).has("demo")) sessionStorage.setItem("birla.mode","demo");
  if (location.pathname.startsWith("/check") || new URLSearchParams(location.search).has("login")) sessionStorage.removeItem("birla.mode");
  const url = new URL(location.href);
  for (const key of ["lang", "login", "demo"]) url.searchParams.delete(key);
  if (url.href !== location.href) history.replaceState(history.state, "", url);
} catch {}
export const listeners = new Set<() => void>();
export const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getLanguage = () => language;
export const getLocale = () => language === "en" ? "en-US" : language === "uz" ? "uz-UZ" : "ru-RU";
export function setLanguage(next: Language) {
  if (next === language) return;
  language = next;
  if (typeof document !== "undefined") document.documentElement.lang = next;
  try { localStorage.setItem(KEY, next); } catch {}
  listeners.forEach(listener => listener());
}
if (typeof document !== "undefined") document.documentElement.lang = language;
