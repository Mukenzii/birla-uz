// Same-origin API client. Vite (dev and preview) proxies /api to the Falaq Analytics backend.
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: init.method || "GET",
      credentials: "same-origin",
      headers: {
        "x-falaq-request": "1",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Сервер недоступен");
  }
  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const detail = data?.detail;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? "Проверьте поля формы"
          : response.status >= 500 || response.status === 0
            ? "Сервер недоступен"
            : "Ошибка " + response.status;
    throw new ApiError(response.status, message);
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
