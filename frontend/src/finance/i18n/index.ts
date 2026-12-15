import { useSyncExternalStore } from "react";
import uz from "./uz.json";
import en from "./en.json";
import serverAliases from "./server-aliases.json";

import { subscribe, getLanguage, type Language } from "../locale";
export { getLanguage, getLocale, setLanguage, type Language } from "../locale";
export const useLanguage = () => useSyncExternalStore(subscribe, getLanguage, () => "ru" as Language);
const dictionary = (): Record<string, string> => getLanguage() === "uz" ? uz : en;
/** Numbers as the server writes them: "7", "11 274", "12.5". */
const NUMBER = /\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?/g;
/** Text with counts in it ("13 заказ(ов)") matches its template entry ("{0} заказ(ов)"). */
function templated(key: string): string | undefined {
  const numbers: string[] = [];
  const template = key.replace(NUMBER, (n) => `{${numbers.push(n) - 1}}`);
  const result = numbers.length ? dictionary()[template] : undefined;
  return result?.replace(/\{(\d+)\}/g, (_, i: string) => numbers[Number(i)] ?? "");
}
/** Translate presentation text only; IDs, filter values and server data stay unchanged. */
export function t<T>(value: T): T {
  if (getLanguage() === "ru" || typeof value !== "string") return value;
  const key = value.trim().replace(/\s+/g, " ");
  const entries = dictionary();
  let result = Object.prototype.hasOwnProperty.call(entries, key) ? entries[key] : undefined;
  if (result === undefined) result = templated(key);
  if (result === undefined) return value;
  return (value.match(/^\s*/)?.[0] + result + value.match(/\s*$/)?.[0]) as T;
}
/** Explicit message templates avoid mistaking product names for interface messages. */
export function formatMessage(key: string, ...values: unknown[]): string {
  return t(key).replace(/\{(\d+)\}/g, (_, index) => String(t(values[Number(index)])));
}

/** Only split structured API diagnostics, never arbitrary product names or reviews. */
export function serverMessage(message: string): string {
  const aliases: Record<string, string> = serverAliases;
  message = Object.prototype.hasOwnProperty.call(aliases, message) ? aliases[message] : message;
  // An error may already be displayed when the user changes language.
  // Recover only known API diagnostics, never arbitrary seller data.
  for (const source of Object.values(aliases)) {
    if ((en as Record<string, string>)[source] === message || (uz as Record<string, string>)[source] === message) {
      message = source;
      break;
    }
  }
  if (getLanguage() === "ru") return t(message);
  const translated = t(message);
  if (translated !== message) return translated;
  const keywords = "Слова из названия конкурента, которых нет у вас:";
  if (message.startsWith(keywords)) return t(keywords) + message.slice(keywords.length);
  return message.split(": ").map(part => {
    const suffix = ": " + part;
    if (t(suffix) !== suffix) return t(suffix).slice(2);
    const prefix = part + ":";
    if (t(prefix) !== prefix) return t(prefix).slice(0, -1);
    return part.split(", ").map(t).join(", ");
  }).join(": ");
}

/** Localize generated recommendations while keeping marketplace values intact. */
export function reportDetail(detail: string) {
  if (getLanguage() === "ru") return detail;
  const keywords = "Проверьте уместность ключевых слов:";
  return detail.split("; ").map(part => {
    if (part.startsWith(keywords)) return t(keywords) + part.slice(keywords.length);
    const stock = /^Категория: (.+)\. Остаток: (.+)\.$/.exec(part);
    if (stock) return t("Категория:") + " " + stock[1] + t(". Остаток:") + " " + t(stock[2]) + ".";
    const reviews = /^([\d →-]+: [\d →]+) отзывов\. Источник: (.+)\.$/.exec(part);
    if (reviews) return reviews[1] + " " + t("отзывов. Источник:") + " " + t(reviews[2]) + ".";
    return t(part);
  }).join("; ");
}
