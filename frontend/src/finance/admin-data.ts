export type AdminClient = {
  id: string;
  name: string;
  email: string | null;
  created_at: string;
  members: number;
  stores: number;
  connections: number;
  errors: number;
  waiting: number;
  running: number;
  last_success: string | null;
};
export type AdminConnection = {
  id: string;
  name: string;
  state: string;
  last_success: string | null;
  error: string | null;
  retry_until: number;
};
export type AdminIssue = AdminConnection & {
  tenant_id: string;
  client: string;
};
export type AdminJob = {
  id: string;
  tenant_id: string;
  client: string;
  connection: string | null;
  state: string;
  started_at: string;
  finished_at: string | null;
  message: string | null;
};
export type AdminEvent = {
  id: number;
  actor: string;
  action: string;
  at: string;
  client: string;
  tenant_id: string;
};
export type AdminData = {
  generated_at: string;
  owner: { name: string; email: string };
  counts: {
    users: number;
    clients: number;
    stores: number;
    connections: number;
    errors: number;
    running: number;
  };
  clients: AdminClient[];
  issues: AdminIssue[];
  jobs: AdminJob[];
  events: AdminEvent[];
};
export type ClientDetail = {
  id: string;
  name: string;
  created_at: string;
  members: { id: string; name: string; email: string; role: string }[];
  stores: { id: string; name: string; connection_id: string | null }[];
  connections: AdminConnection[];
};
// Explicitly synthetic preview. Never used as a fallback for API failures.
export function adminDemo(): AdminData {
  const ago = (minutes: number) =>
    new Date(Date.now() - minutes * 60000).toISOString();
  const clients = [
    "Atlas Books",
    "Linen Studio",
    "Forma Home",
    "Kitob Market",
    "Daily Goods",
    "Mono Store",
  ].map((name, i): AdminClient => ({
    id: `demo-client-${i + 1}`,
    name,
    email: `owner${i + 1}@example.test`,
    created_at: ago(1440 * (3 + i * 3)),
    members: 1,
    stores: i === 5 ? 0 : 1,
    connections: i === 5 ? 0 : 1,
    errors: i === 1 ? 1 : 0,
    waiting: i === 3 ? 1 : 0,
    running: i === 2 ? 1 : 0,
    last_success: i === 5 ? null : ago(i === 1 ? 450 : 12 + i * 10),
  }));
  return {
    generated_at: ago(0),
    owner: { name: "Владелец платформы", email: "owner@example.test" },
    counts: {
      users: 6,
      clients: 6,
      stores: 5,
      connections: 5,
      errors: 1,
      running: 1,
    },
    clients,
    issues: [1, 3].map((i) => ({
      id: `demo-connection-${i + 1}`,
      tenant_id: clients[i].id,
      client: clients[i].name,
      name: "Uzum Seller",
      state: i === 1 ? "error" : "waiting",
      last_success: clients[i].last_success,
      error:
        i === 1
          ? "Uzum отклонил ключ подключения. Проверьте его срок действия."
          : "Uzum ограничил частоту запросов. Загрузка продолжится после паузы.",
      retry_until: i === 3 ? Date.now() / 1000 + 1800 : 0,
    })),
    jobs: clients
      .slice(0, 5)
      .map((c, i) => ({
        id: `demo-job-${i + 1}`,
        tenant_id: c.id,
        client: c.name,
        connection: "Uzum Seller",
        state: ["done", "error", "running", "waiting", "done"][i],
        started_at: ago(15 + i * 20),
        finished_at: i === 2 ? null : ago(12 + i * 20),
        message:
          i === 1
            ? "Ключ подключения отклонён"
            : i === 2
              ? "Загрузка заказов"
              : i === 3
                ? "Ожидание после ограничения Uzum"
                : "Товары и заказы обновлены",
      })),
    events: clients
      .slice(0, 4)
      .map((c, i) => ({
        id: i + 1,
        actor: c.email!,
        action: "uzum.connection.created",
        at: ago(45 + i * 60),
        client: c.name,
        tenant_id: c.id,
      })),
  };
}
export function demoClient(data: AdminData, id: string): ClientDetail {
  const c = data.clients.find((c) => c.id === id)!;
  const index = data.clients.indexOf(c);
  const connection = data.issues.find((x) => x.tenant_id === id) || {
    id: `demo-connection-${index + 1}`,
    name: "Uzum Seller",
    state: index === 2 ? "running" : "ready",
    last_success: c.last_success,
    error: null,
    retry_until: 0,
  };
  return {
    id,
    name: c.name,
    created_at: c.created_at,
    members: [
      {
        id: `demo-user-${index + 1}`,
        name: "Владелец магазина",
        email: c.email!,
        role: "owner",
      },
    ],
    stores: c.stores
      ? [
          {
            id: `demo-store-${index + 1}`,
            name: c.name,
            connection_id: connection.id,
          },
        ]
      : [],
    connections: c.connections ? [connection] : [],
  };
}
