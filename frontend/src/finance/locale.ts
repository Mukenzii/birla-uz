export type Language = "ru" | "en" | "uz";
const KEY = "birla.language";
let language: Language = "ru";
try {
  const saved = (typeof location === "undefined" ? null : new URLSearchParams(location.search).get("lang")) || localStorage.getItem(KEY);
  if (saved === "en" || saved === "uz" || saved === "ru") {
    language = saved;
    localStorage.setItem(KEY, language);
  }
  const adminPreview = location.pathname === "/admin" || location.pathname.startsWith("/admin/");
  if (!adminPreview && new URLSearchParams(location.search).has("demo")) sessionStorage.setItem("birla.mode","demo");
  if (location.pathname.startsWith("/check") || new URLSearchParams(location.search).has("login")) sessionStorage.removeItem("birla.mode");
  const url = new URL(location.href);
  for (const key of ["lang", "login", ...(adminPreview ? [] : ["demo"])]) url.searchParams.delete(key);
  if (url.href !== location.href) history.replaceState(history.state, "", url);
} catch {}
export const listeners = new Set<() => void>();
export const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getLanguage = () => language;
export const getLocale = () => language === "en" ? "en-US" : language === "uz" ? "uz-UZ" : "ru-RU";
export function setLanguage(next: Language) {
  if (!["ru", "en", "uz"].includes(next) || next === language) return;
  language = next;
  if (typeof document !== "undefined") document.documentElement.lang = next;
  try { localStorage.setItem(KEY, next); } catch {}
  listeners.forEach(listener => listener());
}
if (typeof document !== "undefined") document.documentElement.lang = language;

// Some browser builds lack Uzbek month/weekday data and emit placeholders such
// as "M12". Use the stable English calendar structure with explicit Uzbek names.
export function dateFormatter(options: Intl.DateTimeFormatOptions = {}) {
  if (language !== "uz") return new Intl.DateTimeFormat(getLocale(), options);
  const formatter = new Intl.DateTimeFormat("en-GB", options);
  const months = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
  const shortMonths = ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"];
  const englishMonths = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const days = ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"];
  const englishDays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  return { format(value: Date | number) {
    return formatter.formatToParts(value).map(part => {
      if (part.type === "month") {
        const index = englishMonths.indexOf(part.value.slice(0, 3).toLowerCase());
        if (index >= 0) return (options.month === "long" || ["long", "full"].includes(options.dateStyle || "") ? months : shortMonths)[index];
      }
      if (part.type === "weekday") {
        const index = englishDays.indexOf(part.value.slice(0, 3).toLowerCase());
        if (index >= 0) return options.weekday === "short" ? days[index].slice(0, 3) : days[index];
      }
      return part.value;
    }).join("");
  }};
}
