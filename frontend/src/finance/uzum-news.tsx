import { useEffect, useState } from "react";
import { ExternalLink } from "@/icons";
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
} from "./ui/primitives";
import "./uzum-news.css";

const path = "/api/birla/uzum-news";
const topics = [
  ["rules", "Правила и оферта"],
  ["fees", "Комиссии"],
  ["logistics", "Логистика"],
  ["other", "Другие новости"],
] as const;
type Copy = { title: string; body: string };
type Item = {
  id: string;
  published?: boolean;
  date: string;
  topic: (typeof topics)[number][0];
  source: string;
  content: Record<Language, Copy>;
};
type Feed = { items: Item[] };
const empty: Feed = { items: [] };

export default function UzumNewsPage() {
  const lang = useLanguage();
  const { mode } = useSession();
  const [feed, setFeed] = useState(empty);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (mode !== "live") {
      setFeed(empty);
      setLoaded(true);
      return;
    }
    let active = true;
    const load = () =>
      api<Feed>(path)
        .then((data) => {
          if (active) {
            // Older servers may still include unpublished items during an upgrade.
            setFeed({
              items: data.items.filter((item) => item.published !== false),
            });
            setFailed(false);
            setLoaded(true);
          }
        })
        .catch(() => {
          if (active) {
            setFailed(true);
            setFeed(empty);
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
  }, [mode, reload]);
  const { items } = feed;
  return (
    <div className="ui-page news-page">
      <Card className="page-heading">
        <div>
          <Heading level={1}>{t("Новости Uzum")}</Heading>
          <Text tone="muted" size="label">
            {t("Изменения правил, комиссий и условий работы для продавцов")}
          </Text>
        </div>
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
            <Text tone="muted">{t("Пока нет опубликованных новостей.")}</Text>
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
          </div>
          <Heading lang={lang}>{item.content[lang].title}</Heading>
          <Text className="news-copy" lang={lang}>
            {item.content[lang].body}
          </Text>
          <div className="news-line">
            <Source item={item} />
          </div>
        </Card>
      ))}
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
