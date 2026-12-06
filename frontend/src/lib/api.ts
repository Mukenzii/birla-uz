export async function api(path: string, body?: any) {
  const r = await fetch("/api" + path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Falaq-Request": "1" },
    ...(body !== undefined
      ? { method: "POST", body: JSON.stringify(body) }
      : {}),
  });
  const data = await r.json();
  if (!r.ok)
    throw new Error(
      typeof data.detail === "string" ? data.detail : "Ma’lumotni tekshiring.",
    );
  return data;
}
export const num = (v: any) =>
  v === null || v === undefined
    ? "—"
    : new Intl.NumberFormat("uz-UZ").format(v);
export const money = (v: any) =>
  v === null || v === undefined ? "—" : num(Math.round(v)) + " so‘m";
export const short = (v: number) =>
  v >= 1e6
    ? (v / 1e6).toFixed(1) + " mln"
    : v >= 1000
      ? (v / 1000).toFixed(0) + " ming"
      : String(v);
export const when = (v: any) =>
  v
    ? new Date(v).toLocaleString("uz-UZ", {
        timeZone: "Asia/Tashkent",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
