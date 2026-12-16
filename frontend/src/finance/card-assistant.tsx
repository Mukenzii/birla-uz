import { ChevronRight, ExternalLink, Compare } from "@/icons";
import { Disclosure } from "./ui/disclosure";
import { Modal } from "./ui/dialog";
import { useRef, useState } from "react";
import { api } from "./api";
import { t, formatMessage, serverMessage } from "./i18n";
import { getLocale } from "./locale";
import {
  ActionLink,
  Badge,
  Button,
  Card,
  Field,
  Heading,
  Text,
} from "./ui/primitives";
import { cardGuidance, compareCard, type CardBenchmark } from "./card-guidance";
import type { Product } from "./listing-model";

export function CardAdvice({
  product,
  jump,
}: {
  product: Product;
  jump: (step: string, anchor: string) => void;
}) {
  const { checks, tips } = cardGuidance(product);
  const missing = checks.filter((x) => !x.done).slice(0, 3);
  return (
    <Card className="listing-stack">
      <Heading>{t("Советы по карточке")}</Heading>
      {missing.length ? (
        <>
          <Text size="label" tone="muted">
            {t("Сначала заполните")}
          </Text>
          <div className="ui-action-list">
            {missing.map((x) => (
              <Button
                variant="row"
                key={x.label}
                onClick={() => jump(x.step, x.anchor)}
              >
                <span>{t(x.label)}</span>
                <ChevronRight aria-hidden="true" />
              </Button>
            ))}
          </div>
        </>
      ) : (
        <Text size="label" tone="muted">
          {t(
            "Основные поля заполнены. Проверьте свойства категории перед отправкой.",
          )}
        </Text>
      )}
      {tips.slice(0, missing.length ? 1 : 3).map((x) => (
        <Button
          variant="row"
          key={x.text}
          onClick={() => jump(x.step, x.anchor)}
        >
          <Text as="span" size="label">{t(x.text)}</Text>
          <ChevronRight aria-hidden="true" />
        </Button>
      ))}
      <Text size="caption" tone="muted">
        {t("Советы Birla по содержанию. Это не требования модерации Uzum.")}
      </Text>
    </Card>
  );
}
const labels = {
  title: "Информативность названия",
  description: "Полнота описания",
  photos: "Количество фото",
};
export function CardComparisonResult({
  product,
  benchmark,
}: {
  product: Product;
  benchmark: CardBenchmark;
}) {
  const result = compareCard(product, benchmark);
  const verdict = {
    unknown: "Недостаточно данных для оценки",
    stronger: "Ваш контент полнее",
    weaker: "Контент конкурента полнее",
    similar: "Примерно на одном уровне",
  };
  const date = new Date(benchmark.observed_at);
  return (
    <div className="listing-stack">
      <Text>{benchmark.title}</Text>
      <ActionLink href={benchmark.url} target="_blank" rel="noreferrer">
        <ExternalLink aria-hidden="true" />
        {t("Открыть карточку конкурента")}
      </ActionLink>
      <Badge
        tone={
          result.verdict === "stronger"
            ? "success"
            : result.verdict === "weaker"
              ? "warning"
              : "neutral"
        }
      >
        {t(verdict[result.verdict])}
      </Badge>
      {!result.comparable && (
        <Text size="label" tone="muted">
          {t(
            "Выберите ту же категорию. Сравнение разных категорий не оценивается.",
          )}
        </Text>
      )}
      <Text size="caption" tone="muted">
        {formatMessage("Сравнимых показателей: {0} из 3", result.available)}
      </Text>
      <div className="table-wrap">
        <table
          className="ui-comparison-table"
          aria-label={t("Сравнение контента")}
        >
          <thead>
            <tr>
              <th scope="col">{t("Показатель")}</th>
              <th scope="col">{t("Ваша карточка")}</th>
              <th scope="col">{t("Конкурент")}</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={row.key}>
                <td>{t(labels[row.key])}</td>
                <td>{row.mine}/100</td>
                <td>
                  {row.rival === null ? (
                    <span aria-label={t("Нет данных конкурента")}>—</span>
                  ) : (
                    `${row.rival}/100`
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Disclosure label={t("Как считается сравнение")}>
        <Text size="caption" tone="muted">
          {t(
            "Название: от 3 слов и 20–90 знаков. Описание: до 200 знаков. Фото: до 3 разных снимков. Более длинный текст и дополнительные фото сверх этих ориентиров не повышают оценку.",
          )}
        </Text>
        <Text size="caption" tone="muted">
          {t(
            "Оцениваем полноту контента, а не качество товара, фотографии, продажи или позицию в поиске. Для вывода нужны минимум 2 показателя и совпадение категории.",
          )}
        </Text>
      </Disclosure>
      <Text size="caption" tone="muted">
        {t(
          benchmark.source === "public_page"
            ? "Источник: публичная карточка Uzum"
            : "Источник: сохранённые наблюдения Birla",
        )}
        {Number.isNaN(date.getTime())
          ? ""
          : ` · ${date.toLocaleString(getLocale())}`}
      </Text>
    </div>
  );
}
export function CardCompetitor({ product }: { product: Product }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<
    { id: string; title: string; shop: string | null }[]
  >([]);
  const [benchmark, setBenchmark] = useState<CardBenchmark | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [searched, setSearched] = useState(false);
  const serial = useRef(0);
  const load = async (id: string) => {
    const request = ++serial.current;
    setBusy(true);
    setError("");
    setBenchmark(null);
    setRows([]);
    try {
      const data = await api<CardBenchmark>(
        `/api/birla/listings/card-benchmark?product_id=${encodeURIComponent(id)}`,
      );
      if (request === serial.current) setBenchmark(data);
    } catch (e) {
      if (request === serial.current) setError((e as Error).message);
    } finally {
      if (request === serial.current) setBusy(false);
    }
  };
  const search = async () => {
    const text = query.trim();
    let id = /^[1-9]\d{0,11}$/.test(text) ? text : "";
    if (/^https?:/i.test(text)) {
      try {
        const url = new URL(text);
        if (url.protocol !== "https:" || url.hostname !== "uzum.uz")
          throw Error();
        id =
          url.pathname.match(
            /^\/(?:ru|uz)\/product\/[^/]*-([1-9]\d{0,11})\/?$/,
          )?.[1] || "";
        if (!id) throw Error();
      } catch {
        setError(t("Укажите ID или ссылку на товар Uzum."));
        return;
      }
    }
    if (id) {
      await load(id);
      return;
    }
    const request = ++serial.current;
    setBusy(true);
    setError("");
    setBenchmark(null);
    setRows([]);
    setSearched(false);
    try {
      const data = await api<{ rows: typeof rows }>(
        `/api/birla/market/products?q=${encodeURIComponent(text.slice(0, 100))}`,
      );
      if (request === serial.current) {
        setRows(data.rows.slice(0, 5));
        setSearched(true);
      }
    } catch (e) {
      if (request === serial.current) setError((e as Error).message);
    } finally {
      if (request === serial.current) setBusy(false);
    }
  };
  return (
    <>
      <Card className="listing-stack">
        <Heading>{t("Сравнить с конкурентом")}</Heading>
        <Text size="label" tone="muted">
          {t("Выберите похожий товар из той же категории.")}
        </Text>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          <Compare aria-hidden="true" />
          {t("Сравнить карточку")}
        </Button>
      </Card>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("Сравнить с конкурентом")}
      >
        <div className="listing-stack">
          <Text size="label" tone="muted">
            {t("Выберите похожий товар из той же категории.")}
          </Text>
          <Field
            label={t("Ссылка, ID или название товара")}
            value={query}
            maxLength={300}
            onChange={(e) => {
              serial.current++;
              setQuery(e.target.value);
              setBusy(false);
              setBenchmark(null);
              setRows([]);
              setError("");
              setSearched(false);
            }}
          />
          <Button
            variant="secondary"
            disabled={busy || query.trim().length < 2}
            loading={busy}
            onClick={search}
          >
            {t("Сравнить карточку")}
          </Button>
          {error && <Text role="alert">{serverMessage(error)}</Text>}
          {rows.map((row) => (
            <Button variant="row" key={row.id} onClick={() => load(row.id)}>
              <span>
                {row.title}
                <small>{row.shop}</small>
              </span>
            </Button>
          ))}
          {searched && !rows.length && !benchmark && !busy && !error && (
            <Text tone="muted" size="label">
              {t(
                "В собранных данных товар не найден. Вставьте ссылку на карточку Uzum.",
              )}
            </Text>
          )}
          {benchmark && (
            <CardComparisonResult product={product} benchmark={benchmark} />
          )}
          {!benchmark && (
            <Text tone="muted" size="caption">
              {t(
                "Название ищем в собранных данных. Ссылку проверяем по публичной странице, без публикации вашего черновика.",
              )}
            </Text>
          )}
        </div>
      </Modal>
    </>
  );
}
