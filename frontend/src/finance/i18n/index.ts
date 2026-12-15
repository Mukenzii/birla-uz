import { useSyncExternalStore } from "react";
import en from "./en.json";
import uz from "./uz.json";

import { subscribe, getLanguage, type Language } from "../locale";
export { getLanguage, getLocale, setLanguage, type Language } from "../locale";
export const useLanguage = () => useSyncExternalStore(subscribe, getLanguage, () => "ru" as Language);
const dictionaries: Record<string, Record<string, string>> = { en, uz };
/** Numbers as the server writes them: "7", "11 274", "12.5". */
const NUMBER = /\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?/g;
/** Text with counts in it ("13 заказ(ов)") matches its template entry ("{0} заказ(ов)"). */
function templated(key: string, dictionary: Record<string, string>): string | undefined {
  const numbers: string[] = [];
  const template = key.replace(NUMBER, (n) => `{${numbers.push(n) - 1}}`);
  const result = numbers.length ? dictionary[template] : undefined;
  return result?.replace(/\{(\d+)\}/g, (_, i: string) => numbers[Number(i)] ?? "");
}
/** Translate presentation text only; IDs, filter values and server data stay unchanged. */
export function t<T>(value: T): T {
  if (getLanguage() === "ru" || typeof value !== "string") return value;
  const dictionary = dictionaries[getLanguage()];
  const key = value.trim().replace(/\s+/g, " ");
  let result = dictionary[key];
  if (result === undefined) result = templated(key, dictionary);
  if (result === undefined) return value;
  return (value.match(/^\s*/)?.[0] + result + value.match(/\s*$/)?.[0]) as T;
}
/** Explicit message templates avoid mistaking product names for interface messages. */
export function formatMessage(key: string, ...values: unknown[]): string {
  return t(key).replace(/\{(\d+)\}/g, (_, index) => String(t(values[Number(index)])));
}
