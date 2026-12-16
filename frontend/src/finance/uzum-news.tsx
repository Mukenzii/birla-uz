import { useEffect, useState } from "react";
import { ExternalLink, Pencil } from "@/icons";
import { api } from "./api";
import { formatMessage, t, useLanguage, type Language } from "./i18n";
import { dateFormatter } from "./locale";
import { useSession } from "./session";
import {
  ActionLink,
  Badge,
  Button,
  Card,
  Heading,
  Text,
  TextareaField,
} from "./ui/primitives";
import { Disclosure } from "./ui/disclosure";
import { Modal } from "./ui/dialog";
import { Segments } from "./ui/segments";
import "./uzum-news.css";

const path = "/api/birla/uzum-news";
const topics = [
  ["rules", "Правила и оферта"],
  ["fees", "Комиссии"],
  ["logistics", "Логистика"],
  ["other", "Другие новости"],
] as const;
const languages = [
  ["ru", "RU"],
  ["uz", "UZ"],
  ["en", "EN"],
] as const;
type Copy = { title: string; body: string };
type Item = {
  id: string;
  date: string;
  topic: (typeof topics)[number][0];
  source: string;
  content: Record<Language, Copy>;
  published: boolean;
  revision: number;
};
type Feed = {
  items: Item[];
  reviewer: boolean;
  sources?: { source: string; checked: string | null; failed: number }[];
  pending?: number;
  retrying?: number;
};
type Action = "save" | "publish" | "withdraw" | "dismiss";
const empty: Feed = { items: [], reviewer: false };
const names: Record<string, string> = {
  "https://seller.uzum.uz/#news": "Новости продавцов",
  "https://seller.uzum.uz/seller/agreement/": "Оферта для продавцов",
  "https://legal.uzum.uz/privacy-policy.html": "Политика конфиденциальности",
  "https://legal.uzum.uz/personal-data-processing-policy.html":
    "Обработка персональных данных",
};

function Monitor({ feed }: { feed: Feed }) {
  const issues = feed.sources?.some((s) => s.failed);
  return (
    <>
      <Disclosure
        label={t(
          issues
            ? "Ошибка проверки источника. Повторим автоматически."
            : "Проверка источников каждые 6 часов",
        )}
      >
        <div className="ui-page">
          {feed.sources?.map((s) => (
            <div className="news-line" key={s.source}>
              <ActionLink
                href={s.source}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t(names[s.source] ?? s.source)}{" "}
                <ExternalLink aria-hidden="true" />
              </ActionLink>
              {s.failed ? (
                <Badge tone="warning">{t("Повторная проверка")}</Badge>
              ) : s.checked ? (
                <Text size="label" tone="muted">
                  {dateFormatter({
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  }).format(new Date(s.checked))}
                </Text>
              ) : (
                <Text>{t("Ожидает проверки")}</Text>
              )}
            </div>
          ))}
          {!feed.sources?.length && <Text>{t("Ожидает проверки")}</Text>}
        </div>
      </Disclosure>
      {!!feed.pending && (
        <Text role="status">
          {feed.retrying
            ? t("Не удалось подготовить все переводы. Повторим автоматически.")
            : t("Готовим переводы…")}
        </Text>
      )}
    </>
  );
}

export default function UzumNewsPage() {
  const lang = useLanguage();
  const { mode } = useSession();
  const [feed, setFeed] = useState(empty);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const [view, setView] = useState<"review" | "published">("review");
  const [editor, setEditor] = useState<Item | null>(null);
  useEffect(() => {
    if (mode !== "live") {
      setFeed(empty);
      setLoaded(true);
      setEditor(null);
      return;
    }
    if (editor) return;
    let active = true;
    const load = () =>
      api<Feed>(path)
        .then((data) => {
          if (active) {
            setFeed(data);
            if (!data.reviewer) setEditor(null);
            setFailed(false);
            setLoaded(true);
          }
        })
        .catch(() => {
          if (active) {
            setFailed(true);
            setFeed(empty);
            setEditor(null);
          }
        });
    load();
    const timer = window.setInterval(() => {
      if (!document.hidden) load();
    }, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [mode, reload, editor]);
  const reviewing = feed.reviewer && view === "review";
  const items = feed.items.filter((item) => item.published !== reviewing);
  return (
    <div className="ui-page news-page">
      <Card className="page-heading">
        <div>
          <Heading level={1}>{t("Новости Uzum")}</Heading>
          <Text tone="muted" size="label">
            {t("Изменения правил, комиссий и условий работы для продавцов")}
          </Text>
        </div>
        {feed.reviewer && (
          <>
            <Segments<"review" | "published">
              label={t("Статус новости")}
              value={view}
              onChange={setView}
              items={[
                [
                  "review",
                  formatMessage(
                    "На проверке · {0}",
                    feed.items.filter((i) => !i.published).length,
                  ),
                ],
                ["published", "Опубликованные"],
              ]}
            />
            <Monitor feed={feed} />
          </>
        )}
      </Card>
      {failed ? (
        <Card className="news-line">
          <Text role="alert">{t("Не удалось загрузить новости.")}</Text>
          <Button variant="outline" onClick={() => setReload((x) => x + 1)}>
            {t("Повторить")}
          </Button>
        </Card>
      ) : (
        loaded &&
        !items.length && (
          <Card>
            <Text tone="muted">
              {t(
                reviewing
                  ? "Нет новостей для проверки."
                  : "Пока нет опубликованных новостей.",
              )}
            </Text>
          </Card>
        )
      )}
      {items.map((item) => (
        <Card as="article" key={item.id} className="ui-page">
          <div className="news-line">
            <Badge tone="info">
              {t(topics.find(([key]) => key === item.topic)![1])}
            </Badge>
            <Text as="span" size="label" tone="muted">
              <time dateTime={item.date}>
                {dateFormatter({
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                  timeZone: "UTC",
                }).format(new Date(item.date))}
              </time>
            </Text>
            {reviewing && <Badge>{t("Черновик ИИ")}</Badge>}
          </div>
          <Heading lang={lang}>{item.content[lang].title}</Heading>
          <Text className="news-copy" lang={lang}>
            {item.content[lang].body}
          </Text>
          <div className="news-line">
            <Source item={item} />
            {feed.reviewer && (
              <Button
                size="sm"
                variant={reviewing ? "primary" : "outline"}
                onClick={() => setEditor(item)}
              >
                {reviewing && <Pencil />}
                {t(reviewing ? "Проверить переводы" : "Вернуть в черновики")}
              </Button>
            )}
          </div>
        </Card>
      ))}
      {editor && feed.reviewer && (
        <NewsEditor
          item={editor}
          close={() => setEditor(null)}
          saved={(action) => {
            setView(action === "publish" ? "published" : "review");
            setFeed((old) => ({
              ...old,
              items: old.items.filter((i) => i.id !== editor.id),
            }));
            setLoaded(false);
            setEditor(null);
          }}
        />
      )}
    </div>
  );
}

function Source({ item }: { item: Item }) {
  return (
    <ActionLink href={item.source} target="_blank" rel="noopener noreferrer">
      {t("Источник на Uzum")} <ExternalLink aria-hidden="true" />
    </ActionLink>
  );
}

function NewsEditor({
  item,
  close,
  saved,
}: {
  item: Item;
  close: () => void;
  saved: (action: Action) => void;
}) {
  const lang = useLanguage();
  const [writing, setWriting] = useState<Language>(lang);
  const [content, setContent] = useState(item.content);
  const [topic, setTopic] = useState(item.topic);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [evidence, setEvidence] = useState<{
    before: string;
    after: string;
  } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const copy = content[writing];
  useEffect(() => {
    if (!item.published)
      api<{ before: string; after: string }>(path + "/" + item.id + "/evidence")
        .then(setEvidence)
        .catch(() => setUnavailable(true));
  }, [item]);
  function change(next: Partial<Copy>) {
    setContent({ ...content, [writing]: { ...copy, ...next } });
    setError("");
  }
  async function submit(action: Action) {
    const editing = action === "publish" || action === "save";
    const invalid = languages.find(
      ([key]) => !content[key].title.trim() || !content[key].body.trim(),
    );
    if (editing && invalid) {
      setWriting(invalid[0]);
      setError(t("Заполните заголовок и текст новости."));
      return;
    }
    setSaving(true);
    try {
      await api(path + "/" + item.id, {
        method: "PUT",
        body: {
          topic,
          content: editing ? content : item.content,
          action,
          revision: item.revision,
        },
      });
      saved(action);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      title={t(item.published ? "Вернуть в черновики" : "Проверить переводы")}
      onClose={() => {
        if (!saving) close();
      }}
    >
      <div className="ui-page news-editor">
        <Source item={item} />
        {item.published ? (
          <>
            <Heading>{item.content[lang].title}</Heading>
            <Text>
              {t("Новость исчезнет у читателей и вернётся на проверку.")}
            </Text>
            <Button
              variant="danger"
              disabled={saving}
              onClick={() => submit("withdraw")}
            >
              {t("Вернуть в черновики")}
            </Button>
          </>
        ) : confirm ? (
          <>
            <Text>{t("Убрать черновик из очереди без публикации?")}</Text>
            <div className="news-line">
              <Button
                variant="danger"
                disabled={saving}
                onClick={() => submit("dismiss")}
              >
                {t("Отклонить черновик")}
              </Button>
              <Button
                variant="outline"
                disabled={saving}
                onClick={() => setConfirm(false)}
              >
                {t("Отмена")}
              </Button>
            </div>
          </>
        ) : (
          <>
            {evidence && (
              <Disclosure
                label={t(
                  evidence.before
                    ? "Сравнить версии источника"
                    : "Прочитать оригинал",
                )}
              >
                {evidence.before && (
                  <>
                    <Heading level={3}>{t("Было")}</Heading>
                    <Text className="news-copy" lang="ru">
                      {evidence.before}
                    </Text>
                    <Heading level={3}>{t("Стало")}</Heading>
                  </>
                )}
                <Text className="news-copy" lang="ru">
                  {evidence.after || t("Текст удалён.")}
                </Text>
              </Disclosure>
            )}
            {unavailable && (
              <Text role="alert">
                {t("Откройте оригинал по ссылке на Uzum.")}
              </Text>
            )}
            <Segments<Item["topic"]>
              label={t("Тема новости")}
              items={topics}
              value={topic}
              onChange={setTopic}
            />
            <Segments<Language>
              label={t("Язык новости")}
              items={languages}
              value={writing}
              onChange={setWriting}
            />
            <TextareaField
              rows={3}
              label={t("Заголовок новости")}
              lang={writing}
              maxLength={160}
              value={copy.title}
              onChange={(e) => change({ title: e.target.value })}
            />
            <TextareaField
              label={t("Текст новости")}
              lang={writing}
              rows={8}
              maxLength={8000}
              value={copy.body}
              onChange={(e) => change({ body: e.target.value })}
            />
            <Text size="label" tone="muted">
              {t(
                "Проверьте все три версии. После публикации новость увидят все пользователи Birla.",
              )}
            </Text>
            <div className="news-line">
              <Button
                variant="primary"
                disabled={saving}
                onClick={() => submit("publish")}
              >
                {t("Одобрить и опубликовать")}
              </Button>
              <Button
                variant="outline"
                disabled={saving}
                onClick={() => submit("save")}
              >
                {t("Сохранить черновик")}
              </Button>
              <Button
                variant="text"
                disabled={saving}
                onClick={() => setConfirm(true)}
              >
                {t("Отклонить")}
              </Button>
            </div>
          </>
        )}
        {error && (
          <Text role="alert" className="form-error">
            {error}
          </Text>
        )}
      </div>
    </Modal>
  );
}
