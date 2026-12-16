import { useEffect, useState } from "react";
import { ExternalLink, Pencil, Plus } from "@/icons";
import { api } from "./api";
import { t, useLanguage, type Language } from "./i18n";
import { dateFormatter } from "./locale";
import { useSession } from "./session";
import {
  ActionLink,
  Badge,
  Button,
  Card,
  Heading,
  Text,
  Field,
  TextareaField,
} from "./ui/primitives";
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
  content: Partial<Record<Language, Copy>>;
  published: boolean;
  editable: boolean;
  scope: "workspace" | "platform";
  revision: number;
};
type Feed = { items: Item[]; owner: boolean; admin: boolean };
const empty: Feed = { items: [], owner: false, admin: false };

function official(lang: Language): Item[] {
  const base = {
    scope: "platform",
    published: true,
    editable: false,
    revision: 0,
  } as const;
  return [
    {
      ...base,
      id: "agreement-2026-12-16",
      date: "2026-12-16",
      topic: "rules",
      source: "https://seller.uzum.uz/seller/agreement/",
      content: {
        [lang]: {
          title: t("Оферта для продавцов от 16 декабря"),
          body: t(
            "Uzum опубликовал редакцию договора от 16 декабря 2026 года. В разделе 12 описано, как площадка сообщает об изменениях. Проверяйте уведомления в кабинете продавца и на почте, указанной при регистрации.",
          ),
        },
      },
    },
    {
      ...base,
      id: "fees-201",
      date: "2026-09-23",
      topic: "fees",
      source: "https://seller.uzum.uz/news/201",
      content: {
        [lang]: {
          title: t("Комиссии по категориям и приёмка FBO"),
          body: t(
            "С 14 октября 2026 года Uzum изменил комиссии в отдельных категориях для FBO, FBS и DBS. С 19 октября обновились условия приёмки FBO, включая перенос поставок и штрафы за опоздание. Сверьте ставку для своей категории и сроки отгрузки.",
          ),
        },
      },
    },
  ];
}

export default function UzumNewsPage() {
  const lang = useLanguage();
  const { mode } = useSession();
  const [feed, setFeed] = useState(empty);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [drafts, setDrafts] = useState(false);
  const [editor, setEditor] = useState<Item | null>(null);
  useEffect(() => {
    let active = true;
    if (mode === "live")
      api<Feed>(path)
        .then((data) => {
          if (active) {
            setFeed(data);
            setFailed(false);
          }
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    return () => {
      active = false;
    };
  }, [mode, reload]);
  const items = [...feed.items, ...official(lang)]
    .filter((item) => item.published !== drafts)
    .sort((a, b) => b.date.localeCompare(a.date));
  const canWrite = feed.owner || feed.admin;
  return (
    <div className="ui-page news-page">
      <Card className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{t("Новости Uzum")}</Heading>
            <Text tone="muted" size="label">
              {t("Изменения правил, комиссий и условий работы для продавцов")}
            </Text>
          </div>
          {canWrite && (
            <Button
              variant="primary"
              onClick={() =>
                setEditor({
                  id: "",
                  scope: feed.owner ? "workspace" : "platform",
                  topic: "rules",
                  date: "",
                  published: false,
                  editable: true,
                  source: "",
                  content: {},
                  revision: 0,
                })
              }
            >
              <Plus />
              {t("Написать новость")}
            </Button>
          )}
        </div>
        {canWrite && (
          <Segments
            label={t("Статус новости")}
            value={drafts ? "drafts" : "published"}
            onChange={(v) => setDrafts(v === "drafts")}
            items={[
              ["published", "Опубликованные"],
              ["drafts", "Черновики"],
            ]}
          />
        )}
      </Card>
      {failed && (
        <Card className="news-line">
          <Text role="alert">
            {t("Не удалось загрузить дополнительные новости.")}
          </Text>
          <Button variant="outline" onClick={() => setReload((x) => x + 1)}>
            {t("Повторить")}
          </Button>
        </Card>
      )}
      {!items.length && (
        <Card>
          <Text tone="muted">{t("Черновиков пока нет.")}</Text>
        </Card>
      )}
      {items.map((item) => {
        const original = Object.keys(item.content)[0] as Language;
        const chosen = item.content[lang] ? lang : original;
        const copy = item.content[chosen]!;
        return (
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
              {item.scope === "workspace" && <Badge>{t("Для команды")}</Badge>}
              {chosen !== lang && <Badge>{chosen.toUpperCase()}</Badge>}
            </div>
            <Heading lang={chosen}>{copy.title}</Heading>
            <Text className="news-copy" lang={chosen}>
              {copy.body}
            </Text>
            <div className="news-line">
              <ActionLink
                href={item.source}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("Источник на Uzum")}
                <ExternalLink aria-hidden="true" />
              </ActionLink>
              {item.editable && (
                <Button
                  size="sm"
                  variant="text"
                  onClick={() => setEditor(item)}
                >
                  <Pencil />
                  {t("Редактировать")}
                </Button>
              )}
            </div>
          </Card>
        );
      })}
      {editor && (
        <NewsEditor
          item={editor}
          feed={feed}
          close={() => setEditor(null)}
          save={(saved) => {
            setFeed((old) => ({
              ...old,
              items: [saved, ...old.items.filter((i) => i.id !== saved.id)],
            }));
            setDrafts(!saved.published);
            setEditor(null);
          }}
        />
      )}
    </div>
  );
}

function NewsEditor({
  item,
  feed,
  close,
  save,
}: {
  item: Item;
  feed: Feed;
  close: () => void;
  save: (item: Item) => void;
}) {
  const lang = useLanguage();
  const [writing, setWriting] = useState<Language>(
    item.content[lang] || !item.id
      ? lang
      : (Object.keys(item.content)[0] as Language),
  );
  const [content, setContent] = useState(item.content);
  const [topic, setTopic] = useState(item.topic);
  const [source, setSource] = useState(item.source);
  const [scope, setScope] = useState(item.scope);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const copy = content[writing] ?? { title: "", body: "" };
  function change(next: Partial<Copy>) {
    setContent({ ...content, [writing]: { ...copy, ...next } });
    setError("");
  }
  async function submit(published: boolean) {
    const versions = Object.entries(content).filter(
      ([, v]) => v.title.trim() || v.body.trim(),
    );
    const incomplete = versions.find(
      ([, v]) => !v.title.trim() || !v.body.trim(),
    );
    if (incomplete || !versions.length) {
      if (incomplete) setWriting(incomplete[0] as Language);
      setError(t("Заполните заголовок и текст новости."));
      return;
    }
    if (
      !/^https:\/\/(?:[a-z0-9-]+\.)*uzum\.uz(?:\/[^\s\\]*)?$/.test(
        source.trim(),
      )
    ) {
      setError(t("Укажите ссылку на сайт Uzum, начинающуюся с https://"));
      return;
    }
    setSaving(true);
    try {
      save(
        await api<Item>(item.id ? path + "/" + item.id : path, {
          method: item.id ? "PUT" : "POST",
          body: {
            topic,
            source: source.trim(),
            scope,
            content: Object.fromEntries(versions),
            published,
            revision: item.revision,
          },
        }),
      );
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      title={t(item.id ? "Редактировать новость" : "Написать новость")}
      onClose={() => {
        if (!saving) close();
      }}
    >
      <div className="ui-page news-editor">
        {feed.admin && feed.owner && !item.id && (
          <Segments<Item["scope"]>
            label={t("Аудитория")}
            value={scope}
            onChange={setScope}
            items={[
              ["workspace", "Для команды"],
              ["platform", "Для всех пользователей"],
            ]}
          />
        )}
        <Text tone="muted" size="label">
          {t(
            scope === "workspace"
              ? "После публикации новость увидит только ваша команда."
              : "После публикации новость увидят все пользователи Birla.",
          )}
        </Text>
        <Segments<Item["topic"]>
          label={t("Тема новости")}
          items={topics}
          value={topic}
          onChange={setTopic}
        />
        <Field
          label={t("Ссылка на источник Uzum")}
          type="url"
          maxLength={1500}
          value={source}
          placeholder="https://seller.uzum.uz/…"
          onChange={(e) => {
            setSource(e.target.value);
            setError("");
          }}
        />
        <Segments<Language>
          label={t("Язык новости")}
          items={languages}
          value={writing}
          onChange={setWriting}
        />
        <Field
          label={t("Заголовок новости")}
          lang={writing}
          maxLength={160}
          value={copy.title}
          onChange={(e) => change({ title: e.target.value })}
        />
        <TextareaField
          label={t("Текст новости")}
          lang={writing}
          rows={6}
          maxLength={8000}
          value={copy.body}
          onChange={(e) => change({ body: e.target.value })}
          hint={t(
            "Можно добавить переводы. Если перевода нет, читатель увидит оригинал.",
          )}
        />
        {error && (
          <Text role="alert" className="form-error">
            {error}
          </Text>
        )}
        <div className="news-line">
          <Button
            variant="primary"
            disabled={saving}
            onClick={() => submit(true)}
          >
            {t(item.published ? "Обновить публикацию" : "Опубликовать")}
          </Button>
          <Button
            variant="outline"
            disabled={saving}
            onClick={() => submit(false)}
          >
            {t(item.published ? "Вернуть в черновики" : "Сохранить черновик")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
