import { serverMessage as diagnosticText } from "./i18n";
import { dateFormatter } from "./locale";
import { Skeleton } from "./ui/skeleton";
import { t as translate } from "./i18n";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Activity,
  LayoutDashboard,
  Users,
  RefreshCw,
  Clock,
  ShieldCheck,
  Search,
  Store,
  ChevronRight,
  ChevronLeft,
  Menu,
} from "@/icons";
import {
  Button,
  Card,
  Heading,
  Text,
  Badge,
  Field,
  Input,
} from "./ui/primitives";
import { MetricCard } from "./ui/metric-card";
import { Segments } from "./ui/segments";
import { api, ApiError } from "./api";
import {
  adminDemo,
  demoClient,
  type AdminData,
  type AdminClient,
  type AdminConnection,
  type ClientDetail,
} from "./admin-data";
import { t, useLanguage } from "./i18n";
import { getLocale } from "./locale";
import { LanguageSelect } from "./header-actions";
import "./admin.css";

type Section = "overview" | "clients" | "jobs" | "journal";
const sections = [
  { id: "overview", label: "Обзор платформы", icon: LayoutDashboard },
  { id: "clients", label: "Клиенты", icon: Users },
  { id: "jobs", label: "Загрузки", icon: RefreshCw },
  { id: "journal", label: "Журнал действий", icon: Clock },
] as const;
function readRoute() {
  const value = location.pathname.split("/")[2] || "overview";
  return {
    section: (sections.some((s) => s.id === value)
      ? value
      : "overview") as Section,
    client: new URLSearchParams(location.search).get("client"),
  };
}
function date(value: string | null) {
  if (!value) return "—";
  const d = new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(value) ? value : value + "Z");
  return Number.isNaN(d.getTime())
    ? "—"
    : dateFormatter( {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Tashkent",
      }).format(d);
}
function Status({ state }: { state: string }) {
  const status: Record<
    string,
    [string, "neutral" | "success" | "warning" | "danger" | "info"]
  > = {
    ready: ["Обновлено", "success"],
    done: ["Завершено", "success"],
    error: ["Ошибка", "danger"],
    waiting: ["Ожидание Uzum", "warning"],
    running: ["Загружается", "info"],
    pending: ["В очереди", "neutral"],
    disabled: ["Отключено", "neutral"],
    empty: ["Нет подключения", "neutral"],
  };
  const [label, tone] = status[state] || [state, "neutral"];
  return <Badge tone={tone}>{t(label)}</Badge>;
}
function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="admin-empty">
      <Activity aria-hidden="true" />
      <Text tone="muted">{children}</Text>
    </div>
  );
}
function clientState(c: AdminClient) {
  return c.errors
    ? "error"
    : c.waiting
      ? "waiting"
      : c.running
        ? "running"
        : !c.connections
          ? "empty"
          : c.last_success
            ? "ready"
            : "pending";
}
const actionName = (action: string) =>
  action.startsWith("admin.sync.retry:")
    ? t("Повторная загрузка из админки")
    : t(
        (
          {
            "uzum.connection.created": "Подключён Uzum",
            "uzum.sync.requested": "Запрошена загрузка",
          } as Record<string, string>
        )[action] || action,
      );

export default function AdminApp() {
  useLanguage();
  const preview = new URLSearchParams(location.search).get("demo") === "1";
  const [route, setRoute] = useState(readRoute);
  const [data, setData] = useState<AdminData | null>(() =>
    preview ? adminDemo() : null,
  );
  const [detail, setDetail] = useState<ClientDetail | null>(null);
  const [busy, setBusy] = useState(!preview);
  const [error, setError] = useState("");
  const [access, setAccess] = useState(0);
  const [detailError, setDetailError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "attention">("all");
  const [page, setPage] = useState(0);
  const [compact, setCompact] = useState(false);
  const [retrying, setRetrying] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef(0);
  const refresh = useCallback(async () => {
    if (preview) return;
    const id = ++request.current;
    setBusy(true);
    setError("");
    try {
      const next = await api<AdminData>("/api/admin/overview");
      if (id === request.current) {
        setData(next);
        setAccess(0);
      }
    } catch (e) {
      if (id === request.current) {
        setError((e as Error).message);
        if (e instanceof ApiError && [401, 403].includes(e.status)) {
          setAccess(e.status);
          setData(null);
          setDetail(null);
        }
      }
    } finally {
      if (id === request.current) setBusy(false);
    }
  }, [preview]);
  useEffect(() => {
    void refresh();
    return () => {
      request.current++;
    };
  }, [refresh]);
  useEffect(() => {
    const fn = () => {
      setRoute(readRoute());
      setPage(0);
      setSearch("");
    };
    addEventListener("popstate", fn);
    return () => removeEventListener("popstate", fn);
  }, []);
  useEffect(() => {
    document.title = `${t("Администрирование")} · Birla`;
  }, []);
  useEffect(() => {
    let active = true;
    setDetail(null);
    setDetailError("");
    if (!route.client || !data) return;
    if (preview) {
      if (data.clients.some((c) => c.id === route.client))
        setDetail(demoClient(data, route.client));
      else setDetailError(t("Клиент не найден"));
      return;
    }
    api<ClientDetail>(`/api/admin/clients/${encodeURIComponent(route.client)}`)
      .then((d) => {
        if (active) setDetail(d);
      })
      .catch((e) => {
        if (active) setDetailError(e.message);
      });
    return () => {
      active = false;
    };
  }, [route.client, preview, data]);
  function navigate(section: Section, client?: string) {
    const params = new URLSearchParams();
    if (preview) params.set("demo", "1");
    if (client) params.set("client", client);
    history.pushState(
      null,
      "",
      `/admin/${section}${params.size ? "?" + params : ""}`,
    );
    setRoute({ section, client: client || null });
    setSearch("");
    setFilter("all");
    setPage(0);
    setNotice("");
  }
  async function retry(c: AdminConnection) {
    setRetrying(c.id);
    setNotice("");
    try {
      await api(`/api/admin/connections/${encodeURIComponent(c.id)}/retry`, {
        method: "POST",
      });
      setNotice(
        t(
          "Повторная загрузка запрошена. Обновите данные, чтобы проверить результат.",
        ),
      );
      await refresh();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setRetrying("");
    }
  }
  const title = route.client
    ? t("Карточка клиента")
    : t(sections.find((s) => s.id === route.section)!.label);
  const openClient = (id: string) => navigate("clients", id);
  const clients = (data?.clients || []).filter(
    (c) =>
      `${c.name} ${c.email || ""} ${c.id}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (filter === "all" || c.errors || c.waiting),
  );
  const pages = Math.max(1, Math.ceil(clients.length / 10));
  const currentPage = Math.min(page, pages - 1);
  const clientsTable = (rows: AdminClient[]) => (
    <div className="admin-table-wrap">
      <table>
        <thead>
          <tr>
            <th>{t("Клиент")}</th>
            <th>{t("Магазины")}</th>
            <th>{t("Подключение")}</th>
            <th>{t("Последнее обновление")}</th>
            <th>
              <span className="sr-only">{t("Открыть")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td>
                <Button
                  variant="text"
                  className="admin-client-link"
                  onClick={() => openClient(c.id)}
                >
                  {c.name}
                </Button>
                <Text tone="muted" size="caption">
                  {c.email || "—"}
                </Text>
              </td>
              <td>{c.stores}</td>
              <td>
                <Status state={clientState(c)} />
              </td>
              <td>{date(c.last_success)}</td>
              <td>
                <Button
                  variant="text"
                  size="sm"
                  aria-label={`${t("Открыть")}: ${c.name}`}
                  onClick={() => openClient(c.id)}
                >
                  <ChevronRight />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <Empty>{t("Клиенты не найдены")}</Empty>}
    </div>
  );
  const retryButton = (c: AdminConnection) => (
    <Button
      variant="outline"
      size="sm"
      disabled={preview || !!retrying || c.retry_until * 1000 > Date.now()}
      loading={retrying === c.id}
      title={
        preview
          ? t("Недоступно в демо-режиме")
          : c.retry_until * 1000 > Date.now()
            ? t("Дождитесь окончания паузы Uzum")
            : undefined
      }
      onClick={() => retry(c)}
    >
      <RefreshCw />
      {t("Повторить")}
    </Button>
  );

  return (
    <div
      className="finance-app admin-app"
      data-menu={compact ? "compact" : "expanded"}
    >
      <a className="skip-link" href="#admin-main">
        {t("Перейти к содержимому")}
      </a>
      <aside className="sidebar">
        <div className="sidebar-content">
          <div className="brand">
            <Button
              className="sidebar-toggle icon-button"
              aria-label={t(compact ? "Развернуть меню" : "Свернуть меню")}
              onClick={() => setCompact(!compact)}
            >
              <Menu />
            </Button>
            <img src="/brand/birla-black.svg" alt="Birla" />
          </div>
          <div className="admin-nav-caption">{t("Управление платформой")}</div>
          <nav aria-label={t("Администрирование")}>
            {sections.map((s) => (
              <Button
                key={s.id}
                className={route.section === s.id ? "selected" : ""}
                aria-current={route.section === s.id ? "page" : undefined}
                title={t(s.label)}
                onClick={() => navigate(s.id)}
              >
                <s.icon animate="hover" />
                <span className="nav-label">{t(s.label)}</span>
              </Button>
            ))}
          </nav>
        </div>
        <div className="nav-foot">
          <a href="/overview">{t("Открыть платформу")} ↗</a>
          <small>Birla · {t("Администрирование")}</small>
        </div>
      </aside>
      <main id="admin-main" tabIndex={-1}>
        <header className="topbar">
          <span className="breadcrumb">
            {t("Администрирование")}
            <ChevronRight />
            <b>{title}</b>
          </span>
          <div className="admin-top-actions">
            <LanguageSelect />
            <Badge tone="info">
              <ShieldCheck />
              {t("Владелец")}
            </Badge>
          </div>
        </header>
        <nav className="admin-mobile-nav" aria-label={t("Разделы админки")}>
          {sections.map((s) => (
            <Button
              key={s.id}
              variant={route.section === s.id ? "primary" : "secondary"}
              onClick={() => navigate(s.id)}
            >
              <s.icon />
              {t(s.label)}
            </Button>
          ))}
        </nav>
        <div className="ui-page">
          {preview && (
            <div className="admin-preview">
              <span>{t("Демо-просмотр · вымышленные клиенты и данные")}</span>
              <a href="/admin">{t("Открыть реальные данные")} ↗</a>
            </div>
          )}
          <Card className="admin-heading">
            <div>
              <Heading level={1}>{title}</Heading>
              <Text tone="muted">
                {t(
                  route.client
                    ? "Магазины, подключения и участники рабочего пространства"
                    : route.section === "overview"
                      ? "Что происходит с платформой и где нужна ваша помощь"
                      : route.section === "clients"
                        ? "Рабочие пространства и состояние их подключений"
                        : route.section === "jobs"
                          ? "Последние 100 загрузок данных из Uzum"
                          : "Последние 100 событий платформы",
                )}
              </Text>
            </div>
            <div className="admin-heading-actions">
              {data && (
                <Text tone="muted" size="caption">
                  {t("Обновлено")} {date(data.generated_at)}
                </Text>
              )}
              <Button
                variant="secondary"
                disabled={preview}
                loading={busy}
                onClick={refresh}
              >
                <RefreshCw />
                {t("Обновить")}
              </Button>
            </div>
          </Card>
          {error && (
            <Card>
              <Text role="alert">{diagnosticText(error)}</Text>
              {access === 401 ? (
                <AdminLogin onLogin={refresh} />
              ) : (
                <div className="admin-inline">
                  <Button variant="outline" onClick={refresh}>
                    {t("Повторить")}
                  </Button>
                  {access === 403 && (
                    <a href="/settings">{t("Проверить аккаунт")}</a>
                  )}
                  <a href="/admin?demo=1">{t("Посмотреть демо")}</a>
                </div>
              )}
            </Card>
          )}
          {notice && (
            <Card>
              <Text role="status">{notice}</Text>
            </Card>
          )}
          {!data && busy && (
            <Card>
              <Skeleton />
            </Card>
          )}
          {data &&
            (route.client ? (
              <>
                <div>
                  <Button variant="text" onClick={() => navigate("clients")}>
                    <ChevronLeft />
                    {t("Все клиенты")}
                  </Button>
                </div>
                {detailError ? (
                  <Card>
                    <Text role="alert">{diagnosticText(detailError)}</Text>
                  </Card>
                ) : !detail ? (
                  <Card>
                    <Skeleton />
                  </Card>
                ) : (
                  <>
                    <Card className="admin-client-summary">
                      <div>
                        <Heading>{detail.name}</Heading>
                        <Text tone="muted" size="caption">
                          {t("Рабочее пространство")} ·{" "}
                          <span className="ui-sku">{detail.id}</span>
                        </Text>
                      </div>
                      <Text tone="muted">
                        {t("Создано")} {date(detail.created_at)}
                      </Text>
                    </Card>
                    <div className="admin-detail-grid">
                      <Card className="admin-section">
                        <Heading>{t("Подключения Uzum")}</Heading>
                        {detail.connections.length ? (
                          detail.connections.map((c) => (
                            <article className="admin-connection" key={c.id}>
                              <div className="admin-section-head">
                                <Heading level={3}>{c.name}</Heading>
                                <Status state={c.state} />
                              </div>
                              <Text tone="muted" size="label">
                                {t("Последнее обновление")}:{" "}
                                {date(c.last_success)}
                              </Text>
                              {c.error && <Text size="label">{diagnosticText(c.error)}</Text>}
                              {c.retry_until * 1000 > Date.now() && (
                                <Text tone="muted" size="caption">
                                  {t("Следующая попытка после")}{" "}
                                  {date(
                                    new Date(
                                      c.retry_until * 1000,
                                    ).toISOString(),
                                  )}
                                </Text>
                              )}
                              {["error", "waiting"].includes(c.state) && (
                                <div>{retryButton(c)}</div>
                              )}
                            </article>
                          ))
                        ) : (
                          <Empty>{t("Нет подключений")}</Empty>
                        )}
                      </Card>
                      <Card className="admin-section">
                        <Heading>{t("Магазины")}</Heading>
                        {detail.stores.length ? (
                          detail.stores.map((s) => (
                            <div className="admin-store" key={s.id}>
                              <Store />
                              <div>
                                <Text>{s.name}</Text>
                                <Text size="caption" tone="muted">
                                  ID <span className="ui-sku">{s.id}</span>
                                </Text>
                                <Text size="caption" tone="muted">
                                  {detail.connections.find(
                                    (c) => c.id === s.connection_id,
                                  )?.name || t("Без подключения")}
                                </Text>
                              </div>
                            </div>
                          ))
                        ) : (
                          <Empty>{t("Нет магазинов")}</Empty>
                        )}
                      </Card>
                    </div>
                    <Card className="admin-section">
                      <Heading>{t("Участники")}</Heading>
                      <div className="admin-table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>{t("Имя")}</th>
                              <th>Email</th>
                              <th>{t("Роль")}</th>
                              <th>ID</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.members.map((m) => (
                              <tr key={m.id}>
                                <td>{m.name}</td>
                                <td>{m.email}</td>
                                <td>
                                  {t(
                                    (
                                      {
                                        owner: "Владелец",
                                        editor: "Редактор",
                                        viewer: "Наблюдатель",
                                      } as Record<string, string>
                                    )[m.role] || m.role,
                                  )}
                                </td>
                                <td className="ui-sku">{m.id}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </Card>
                  </>
                )}
              </>
            ) : route.section === "overview" ? (
              <>
                <div className="ui-metric-grid admin-metrics">
                  <MetricCard
                    name={translate("Клиенты")}
                    value={String(data.counts.clients)}
                    note={`${data.counts.users} ${t("пользователей платформы")}`}
                    icon={<Users />}
                  />
                  <MetricCard
                    name={translate("Магазины")}
                    value={String(data.counts.stores)}
                    note={`${data.counts.connections} ${t("подключений Uzum")}`}
                    icon={<Store />}
                  />
                  <MetricCard
                    name={translate("Загружаются")}
                    value={String(data.counts.running)}
                    note={translate("Подключения с активной загрузкой")}
                    icon={<RefreshCw />}
                  />
                  <MetricCard
                    name={translate("Ошибки загрузки")}
                    value={String(data.counts.errors)}
                    note={translate("Подключения, требующие проверки")}
                    icon={<Activity />}
                  />
                </div>
                <Card className="admin-section">
                  <div className="admin-section-head">
                    <div>
                      <Heading>{t("Требует внимания")}</Heading>
                      <Text tone="muted" size="label">
                        {t("Ошибки подключений и паузы на стороне Uzum")}
                      </Text>
                    </div>
                    <Badge tone={data.issues.length ? "warning" : "success"}>
                      {data.issues.length
                        ? `${data.issues.length} ${t("подключений")}`
                        : t("Нет проблем с подключениями")}
                    </Badge>
                  </div>
                  {data.issues.length ? (
                    data.issues.slice(0, 4).map((issue) => (
                      <div className="admin-issue" key={issue.id}>
                        <div className="admin-issue-icon">
                          <Activity />
                        </div>
                        <div>
                          <Button
                            variant="text"
                            className="admin-client-link"
                            onClick={() => openClient(issue.tenant_id)}
                          >
                            {issue.client}
                          </Button>
                          <Text tone="muted" size="label">
                            {diagnosticText(issue.error || "Проверьте подключение")}
                          </Text>
                        </div>
                        <Status state={issue.state} />
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openClient(issue.tenant_id)}
                        >
                          {t("Разобраться")}
                          <ChevronRight />
                        </Button>
                      </div>
                    ))
                  ) : (
                    <Empty>{t("Подключения не сообщают об ошибках")}</Empty>
                  )}
                  {data.issues.length > 4 && (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        navigate("clients");
                        setFilter("attention");
                      }}
                    >
                      {t("Все проблемные подключения")} →
                    </Button>
                  )}
                </Card>
                <Card className="admin-section">
                  <div className="admin-section-head">
                    <Heading>{t("Последние клиенты")}</Heading>
                    <Button variant="ghost" onClick={() => navigate("clients")}>
                      {t("Все клиенты")} →
                    </Button>
                  </div>
                  {clientsTable(data.clients.slice(0, 5))}
                </Card>
              </>
            ) : route.section === "clients" ? (
              <Card className="admin-section">
                <div className="admin-section-head">
                  <label className="admin-search">
                    <Search />
                    <Input
                      aria-label={t("Поиск клиентов")}
                      placeholder={t("Название, email или ID")}
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(0);
                      }}
                    />
                  </label>
                  <Segments
                    label={translate("Фильтр клиентов")}
                    value={filter}
                    items={[
                      ["all", "Все клиенты"],
                      ["attention", "Требует внимания"],
                    ]}
                    onChange={(v) => {
                      setFilter(v);
                      setPage(0);
                    }}
                  />
                </div>
                {clientsTable(
                  clients.slice(currentPage * 10, currentPage * 10 + 10),
                )}
                <div className="admin-section-head">
                  <Text size="caption" tone="muted">
                    {t("Найдено")}: {clients.length}
                    {data.counts.clients > data.clients.length
                      ? ` · ${t("Показаны последние 200 клиентов")}`
                      : ""}
                  </Text>
                  <div className="admin-inline">
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={t("Предыдущая страница")}
                      disabled={!currentPage}
                      onClick={() => setPage(currentPage - 1)}
                    >
                      <ChevronLeft />
                    </Button>
                    <span>
                      {currentPage + 1} / {pages}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={t("Следующая страница")}
                      disabled={currentPage + 1 >= pages}
                      onClick={() => setPage(currentPage + 1)}
                    >
                      <ChevronRight />
                    </Button>
                  </div>
                </div>
              </Card>
            ) : route.section === "jobs" ? (
              <Card className="admin-section">
                <div className="admin-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{t("Клиент")}</th>
                        <th>{t("Состояние")}</th>
                        <th>{t("Начало")}</th>
                        <th>{t("Завершение")}</th>
                        <th>{t("Результат")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.jobs.map((j) => (
                        <tr key={j.id}>
                          <td>
                            <Button
                              variant="text"
                              className="admin-client-link"
                              onClick={() => openClient(j.tenant_id)}
                            >
                              {j.client}
                            </Button>
                            <Text size="caption" tone="muted">
                              {j.connection || "—"}
                            </Text>
                          </td>
                          <td>
                            <Status state={j.state} />
                          </td>
                          <td>{date(j.started_at)}</td>
                          <td>{date(j.finished_at)}</td>
                          <td className="admin-message">{t(j.message) || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!data.jobs.length && <Empty>{t("Загрузок пока нет")}</Empty>}
                </div>
              </Card>
            ) : (
              <Card className="admin-section">
                <div className="admin-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{t("Время")}</th>
                        <th>{t("Событие")}</th>
                        <th>{t("Клиент")}</th>
                        <th>{t("Кто выполнил")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.events.map((e) => (
                        <tr key={e.id}>
                          <td>{date(e.at)}</td>
                          <td>{actionName(e.action)}</td>
                          <td>
                            <Button
                              variant="text"
                              className="admin-client-link"
                              onClick={() => openClient(e.tenant_id)}
                            >
                              {e.client}
                            </Button>
                          </td>
                          <td>{e.actor}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!data.events.length && (
                    <Empty>{t("Событий пока нет")}</Empty>
                  )}
                </div>
              </Card>
            ))}
        </div>
        <footer className="admin-footer">
          <span>Birla · {t("Управление платформой")}</span>
          <span>
            {preview
              ? t("Демонстрационные данные")
              : data?.owner.email || t("Доступ только для владельца")}
          </span>
        </footer>
      </main>
    </div>
  );
}
function AdminLogin({ onLogin }: { onLogin: () => Promise<void> }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <form
      className="admin-login"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        try {
          await api("/api/auth/login", {
            method: "POST",
            body: { email: form.get("email"), password: form.get("password") },
          });
          await onLogin();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        required
      />
      <Field
        label={translate("Пароль")}
        name="password"
        type="password"
        autoComplete="current-password"
        required
      />
      {error && <Text role="alert">{diagnosticText(error)}</Text>}
      <Button type="submit" variant="primary" loading={busy}>
        {t("Войти в админку")}
      </Button>
      <a href="/admin?demo=1">{t("Посмотреть демо")}</a>
    </form>
  );
}
