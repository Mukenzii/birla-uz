import { useSyncExternalStore } from "react";
import en from "./en.json";

import { subscribe, getLanguage, type Language } from "../locale";
export { getLanguage, getLocale, setLanguage, type Language } from "../locale";
export const useLanguage = () => useSyncExternalStore(subscribe, getLanguage, () => "ru" as Language);
const dictionary: Record<string, string> = en;
/** Translate presentation text only; IDs, filter values and server data stay unchanged. */
export function t<T>(value: T): T {
  if (getLanguage() !== "en" || typeof value !== "string") return value;
  const key = value.trim().replace(/\s+/g, " ");
  const result = dictionary[key];
  if (result === undefined) return value;
  return (value.match(/^\s*/)?.[0] + result + value.match(/\s*$/)?.[0]) as T;
}
/** Explicit message templates avoid mistaking product names for interface messages. */
export function formatMessage(key: string, ...values: unknown[]): string {
  return t(key).replace(/\{(\d+)\}/g, (_, index) => String(t(values[Number(index)])));
}
