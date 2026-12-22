import { serverMessage } from "./i18n";
// Same-origin API client. Vite (dev and preview) proxies /api to the Birla backend.
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfter = 0,
  ) {
    super(serverMessage(message));
  }
}

export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const method = init.method || "GET";
  const send = () =>
    fetch(path, {
      method,
      credentials: "same-origin",
      headers: {
        "x-birla-request": "1",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  // While the backend restarts (a few seconds) the proxy answers 502-504 or the connection fails.
  // Reading is safe to repeat, so GET requests wait and try again before showing an error.
  const waits = method === "GET" ? [1000, 2000, 3000, 4000] : [];
  let response: Response | null = null;
  for (let attempt = 0; ; attempt++) {
    try {
      response = await send();
      if (![502, 503, 504].includes(response.status) || attempt >= waits.length) break;
    } catch {
      if (attempt >= waits.length) throw new ApiError(0, "Сервер недоступен");
    }
    await new Promise((r) => setTimeout(r, waits[attempt]));
  }
  if (!response) throw new ApiError(0, "Сервер недоступен");
  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    if (response.status === 402 && typeof window !== "undefined")
      window.dispatchEvent(new Event("birla:subscription-required"));
    const detail = data?.detail;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? "Проверьте поля формы"
          : response.status >= 500 || response.status === 0
            ? "Сервер недоступен"
            : "Ошибка " + response.status;
    throw new ApiError(response.status, message, Number(response.headers.get("Retry-After")) || 0);
  }
  return data as T;
}

export type Connection = {
  id: string;
  name: string;
  state: string;
  last_success: string | null;
  error: string | null;
  retry_until?: number;
  progress?: SyncProgress | null;
};
export type SyncProgress = {
  stage: "shops" | "products" | "orders" | "expenses" | "fbs" | "saving";
  shop: number;
  shops: number;
  done: number;
  total: number | null;
  percent: number;
  /** full: first load of a connection; recheck: daily two-week pass; quick: days since the last sync. */
  mode?: "full" | "recheck" | "quick";
  at: string;
};

export function canSyncConnection(c: { state: string; retry_until?: number }) {
  return c.state !== "running" && c.state !== "disabled" && (c.retry_until ?? 0) * 1000 <= Date.now();
}
