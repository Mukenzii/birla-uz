import { serverMessage as diagnosticText } from "./i18n";
import { t as uiText } from "./i18n";
import { Select } from "./ui/select";
import { useState } from "react";
import { api } from "./api";
import { useSession } from "./session";
import { Button, Card, Heading, Input } from "./ui/primitives";
import { ToolState, useToolData, Pager, exportTable } from "./tools-shared";
import WorkspaceTotals from "./workspace-totals";
import ResearchDetail from "./research-detail";
import WorkspaceEditor from "./workspace-editor";
import { Entry, Kind, config, blank, statuses } from "./workspace-model";
import { t } from "./i18n";
import { getLocale } from "./locale";
import "./workspace.css";
export default function WorkspaceList({ kind }: { kind: Kind }) {
  const state = useToolData<{ rows: Entry[] }>(
    `/api/birla/growth/entries/${kind}`,
  );
  const { user, mode } = useSession();
  const writable = mode !== "demo" && user?.role !== "analyst";
  const [edit, setEdit] = useState<Entry | null>(null),
    [q, setQ] = useState(""),
    [month, setMonth] = useState(""),
    [detail, setDetail] = useState(""),
    [status, setStatus] = useState("all"),
    [page, setPage] = useState(0),
    [error, setError] = useState(""),
    [confirm, setConfirm] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const rows = (state.data?.rows || [])
    .filter(
      (r) =>
        (status === "all" || r.status === status) &&
        (!month ||
          (!!(r.start || r.end) &&
            (r.start || r.end || "").slice(0, 7) <= month &&
            (r.end || r.start || "").slice(0, 7) >= month)) &&
        `${r.title} ${r.note} ${Object.values(r.fields).join(" ")}`
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999"));
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 20) - 1));
  async function remove(id: string) {
    setBusy(true);
    try {
      await api("/api/birla/growth/entries/" + id, { method: "DELETE" });
      state.reload();
      setConfirm("");
      setNotice("Запись удалена");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function download() {
    try {
      exportTable(
        kind,
        [
          "Название",
          "Статус",
          "Начало",
          "Окончание",
          ...config[kind].fields.map((f) => f.label),
          "Заметки",
          "Расчёты",
        ],
        rows.map((r) => [
          r.title,
          t(statuses[r.status]),
          r.start,
          r.end,
          ...config[kind].fields.map((f) => r.fields[f.key] ?? null),
          r.note,
          Object.entries(r.metrics || {})
            .map(([k, v]) => `${t(k)}: ${v ?? "—"}`)
            .join("; "),
        ]),
        t(config[kind].title),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <Card>
        <Heading level={2}>{t(config[kind].title)}</Heading>
        <p>{t(config[kind].description)}</p>
        <div className="tool-toolbar">
          <Button
            variant="primary"
            disabled={!writable}
            onClick={() => {
              setEdit(blank(kind));
              setNotice("");
            }}
          >
            {t("Добавить запись")}
          </Button>
          <Input
            aria-label={uiText("Найти запись")}
            placeholder={uiText("Найти запись")}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
          />
          <Select
            label={t("Статус записи")}
            className="work-select"
            value={status}
            options={[
              { value: "all", label: t("Все статусы") },
              ...Object.entries(statuses).map(([value, label]) => ({ value, label: t(label) })),
            ]}
            onChange={(next) => {
              setStatus(next);
              setPage(0);
            }}
          />
          {!["favorite", "comparison"].includes(kind) && (
            <label className="work-month">
              {t("Месяц")}
              <Input
                type="month"
                aria-label={uiText("Месяц")}
                value={month}
                onInput={(e) => {
                  setMonth(e.currentTarget.value);
                  setPage(0);
                }}
                onChange={(e) => {
                  setMonth(e.target.value);
                  setPage(0);
                }}
              />
            </label>
          )}
          {month && (
            <Button onClick={() => setMonth("")}>{t("Все даты")}</Button>
          )}
          <Button disabled={!rows.length} onClick={download}>
            {t("Скачать Excel")}
          </Button>
        </div>
        <WorkspaceTotals rows={rows} />
      </Card>
      <ToolState {...state} />
      {error && <p role="alert">{diagnosticText(error)}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      {detail && (
        <ResearchDetail
          id={detail}
          onClose={() => setDetail("")}
          writable={writable}
        />
      )}
      {edit && (
        <WorkspaceEditor
          key={edit.id || "new"}
          initial={edit}
          readOnly={!writable}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            state.reload();
            setNotice("Сохранено");
          }}
        />
      )}
      {state.data && (
        <Card>
          {!rows.length ? (
            <p className="tool-empty">
              {t(
                "Записей пока нет. Добавьте первую запись или измените фильтр.",
              )}
            </p>
          ) : (
            <div className="work-list">
              {rows.slice(current * 20, current * 20 + 20).map((r) => (
                <article key={r.id} className="work-row">
                  <div>
                    <strong>{r.title}</strong>
                    <p className="tool-muted">
                      {t(statuses[r.status])} · {r.start || "Без даты"}
                      {r.end ? " → " + r.end : ""}
                    </p>
                    <p>{r.note}</p>
                    <div className="work-metrics">
                      {Object.entries(r.metrics || {}).map(([k, v]) => (
                        <div key={k}>
                          <span>{t(k)}</span>
                          <strong>
                            {v == null
                              ? "—"
                              : new Intl.NumberFormat(getLocale(), {
                                  maximumFractionDigits: 2,
                                }).format(v)}
                          </strong>
                        </div>
                      ))}
                    </div>
                    {r.kind === "favorite" && (
                      <p className="tool-muted">{r.fields.ref}</p>
                    )}
                  </div>
                  <div className="work-actions">
                    <Button onClick={() => setEdit(r)}>{t("Открыть")}</Button>
                    {kind === "favorite" &&
                      ["hits", "pricing"].includes(String(r.fields.type)) && (
                        <Button onClick={() => setDetail(String(r.fields.ref))}>
                          {t("История товара")}
                        </Button>
                      )}
                    {confirm === r.id ? (
                      <>
                        <span>{t("Удалить запись?")}</span>
                        <Button
                          variant="danger"
                          loading={busy}
                          onClick={() => remove(r.id!)}
                        >
                          {t("Удалить")}
                        </Button>
                        <Button onClick={() => setConfirm("")}>
                          {t("Отмена")}
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="ghost"
                        disabled={!writable}
                        onClick={() => setConfirm(r.id!)}
                      >
                        {t("Удалить")}
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          <Pager page={current} total={rows.length} onChange={setPage} />
        </Card>
      )}
    </>
  );
}
