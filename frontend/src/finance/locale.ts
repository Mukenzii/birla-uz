export type Language = "ru" | "en";
const KEY = "birla.language";
let language: Language = "ru";
try { if (localStorage.getItem(KEY) === "en") language = "en"; } catch {}
export const listeners = new Set<() => void>();
export const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getLanguage = () => language;
export const getLocale = () => language === "en" ? "en-US" : "ru-RU";
export function setLanguage(next: Language) {
  if (next === language) return;
  language = next;
  if (typeof document !== "undefined") document.documentElement.lang = next;
  try { localStorage.setItem(KEY, next); } catch {}
  listeners.forEach(listener => listener());
}
if (typeof document !== "undefined") document.documentElement.lang = language;
