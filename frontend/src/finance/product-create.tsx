import { serverMessage as diagnosticText } from "./i18n";
import { formatMessage as localeMessage } from "./i18n";
import { t as uiText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { t } from "./i18n";
import { useImperativeHandle, type Ref, useCallback, useEffect, useRef, useState } from "react";
import { Tooltip, TooltipProvider } from "./ui/tooltip";
import { ChevronLeft, Plus, ExternalLink } from "@/icons";
import { api } from "./api";
import { useSession } from "./session";
import { goTo } from "./routes";
import { Modal } from "./parts";
import {
  ActionLink,
  Badge,
  Button,
  Card,
  Field,
  Heading,
  Text,
  TextareaField,
} from "./ui/primitives";
import { Select } from "./ui/select";
import { Segments } from "./ui/segments";
import { ListingNumberField } from "./listing-number-field";
import { UzumCardForm } from "./uzum-card-form";
import { uzumExportRows, cardOf } from "./uzum-card-model";
import { ListingCategory } from "./listing-category";
import {
  cabinet,
  editable,
  emptyProduct,
  marketNames,
  stateLabels,
  type Connection,
  type Draft,
  type Market,
  type Product,
} from "./listing-model";
import { downloadXlsx, tableSheet } from "./xlsx";
import "./product-create.css";

export default function ProductCreatePage({ backRef }: { backRef: Ref<() => void> }) {
  const session = useSession();
  const live = session.mode === "live";
  const allowed = live && session.user?.role !== "analyst";
  const owner = session.user?.role === "owner";
  const [uzumPublishing, setUzumPublishing] = useState<{connected: boolean; shops: {id: string; name: string; sku_prefix: string}[]; message: string} | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [product, setProduct] = useState<Product>(() => emptyProduct());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(live);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cardIssues, setCardIssues] = useState<string[] | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  useEffect(() => {
    if (allowed) api<{connected: boolean; shops: {id: string; name: string; sku_prefix: string}[]; message: string}>("/api/birla/listings/uzum-publishing")
      .then(setUzumPublishing).catch(e => setError(e.message));
  }, [allowed]);
  useEffect(() => {
    const prefix = uzumPublishing?.shops.find(x => x.id === product.uzum_shop_id)?.sku_prefix;
    if (product.market === "uzum" && prefix && product.uzum_card?.shop_sku !== prefix) {
      setProduct(p => ({...p, uzum_card: {...cardOf(p), shop_sku: prefix}}));
    }
  }, [product.market, product.uzum_shop_id, product.uzum_card?.shop_sku, uzumPublishing]);
  const [review, setReview] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pendingOpen, setPendingOpen] = useState<Draft | "new" | "back" | null>(
    null,
  );
  const slots = useRef<
    Partial<
      Record<Market, { product: Product; draft: Draft | null; dirty: boolean }>
    >
  >({});
  useEffect(() => {
    if (
      !live ||
      busy ||
      dirty ||
      !draft ||
      ["draft", "rejected", "created"].includes(draft.state)
    )
      return;
    let active = true;
    const timer = window.setInterval(() => {
      api<Draft[]>("/api/birla/listings")
        .then((rows) => {
          if (!active) return;
          setDrafts(rows);
          const current = rows.find((x) => x.id === draft.id);
          if (current) setDraft(current);
        })
        .catch(() => {});
    }, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [live, busy, dirty, draft?.id, draft?.state]);
  const connection = connections.find((c) => c.market === product.market);
  const connected = !!connection?.connected;
  const canEdit = allowed && editable(draft);
  const refresh = useCallback(async () => {
    if (!live) return;
    const [cs, ds] = await Promise.all([
      api<Connection[]>("/api/birla/listings/connections"),
      api<Draft[]>("/api/birla/listings"),
    ]);
    setConnections(cs);
    setDrafts(ds);
  }, [live]);
  useEffect(() => {
    refresh()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [refresh]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [dirty]);
  const change = (patch: Partial<Product>) => {
    setCardIssues(null);
    setProduct((p) => ({ ...p, ...patch }));
    setDirty(true);
    setNotice("");
  };
  const selectMarket = (market: Market) => {
    setCardIssues(null);
    if (busy) return;
    slots.current[product.market] = { product, draft, dirty };
    const cached = slots.current[market];
    setProduct(cached?.product || emptyProduct(market));
    setDraft(cached?.draft || null);
    setDirty(cached?.dirty || false);
    setError("");
    setNotice("");
  };
  const apply = (d: Draft) => {
    setDraft(d);
    setProduct({ ...d.product, revision: d.revision });
    setDirty(false);
    setDrafts((ds) => [d, ...ds.filter((x) => x.id !== d.id)]);
  };
  const save = async () => {
    const p = {
      ...product,
      images: product.images.map((x) => x.trim()).filter(Boolean),
      connection_id: product.connection_id || connection?.accounts[0]?.id || "",
      revision: draft?.revision || 0,
    };
    const d = await api<Draft>(
      `/api/birla/listings${draft ? `/${draft.id}` : ""}`,
      { method: draft ? "PUT" : "POST", body: p },
    );
    apply(d);
    return d;
  };
  const saveClick = async (thenReview = false) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await save();
      if (thenReview) {
        if (product.market !== "uzum") await api(`/api/birla/listings/${saved.id}/validate`, {
          method: "POST",
          body: { revision: saved.revision },
        });
        setReview(true);
      } else setNotice("Черновик сохранён. Можно вернуться к нему позже.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const checkCard = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await save();
      const result = await api<{ valid: boolean; issues: string[] }>(
        `/api/birla/listings/${saved.id}/validate`,
        { method: "POST", body: { revision: saved.revision } },
      );
      setCardIssues(result.issues);
      if (result.valid)
        setNotice(
          "Основные поля заполнены. Проверьте свойства категории и требования Uzum перед публикацией в кабинете.",
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = async () => {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      apply(
        await api<Draft>(`/api/birla/listings/${draft.id}/submit`, {
          method: "POST",
          body: { revision: draft.revision },
        }),
      );
      setReview(false);
    } catch (e) {
      setError((e as Error).message);
      setReview(false);
    } finally {
      setBusy(false);
    }
  };
  const check = async () => {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      apply(
        await api<Draft>(`/api/birla/listings/${draft.id}/check`, {
          method: "POST",
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const openDraft = (d: Draft | "new" | "back") => {
    setCardIssues(null);
    if (d === "back") {
      goTo("products");
      return;
    }
    if (d === "new") {
      setProduct(emptyProduct(product.market));
      setDraft(null);
      setDirty(false);
    } else apply(d);
    setError("");
    setNotice("");
    setPendingOpen(null);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const exportDraft = () => {
    const fields = [
      ["Маркетплейс", marketNames[product.market]],
      ["Название", product.title],
      ["Название на узбекском", product.title_uz],
      ["Артикул", product.offer_id],
      ["Описание", product.description],
      ["Описание на узбекском", product.description_uz],
      ["Бренд", product.brand],
      ["Категория", product.category_name],
      ["Цена", product.price],
      ["Валюта", product.currency],
      ["Штрихкод", product.barcode],
      ["Вес, г", product.weight],
      [
        product.market === "uzum" ? "Длина, мм" : "Длина, см",
        product.length * (product.market === "uzum" ? 10 : 1),
      ],
      [
        product.market === "uzum" ? "Ширина, мм" : "Ширина, см",
        product.width * (product.market === "uzum" ? 10 : 1),
      ],
      [
        product.market === "uzum" ? "Высота, мм" : "Высота, см",
        product.height * (product.market === "uzum" ? 10 : 1),
      ],
      ...(product.market === "uzum" ? uzumExportRows(product) : []),
      ...product.images.map((x, i) => [localeMessage("Фото {0}", i + 1), x]),
    ];
    downloadXlsx(
      [
        tableSheet({
          name: "Карточка товара",
          title: "Данные товара для переноса в кабинет",
          head: ["Поле", "Значение"],
          rows: fields.map((row) =>
            row.map((value, index) =>
              typeof value === "string" &&
              value.startsWith("/api/birla/listing-media/")
                ? new URL(value, window.location.origin).href
                : index === 0 ? uiText(value) : value,
            ),
          ),
        }),
      ],
      "birla-product-card.xlsx",
    );
  };
  const accounts = connection?.accounts || [];
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (notice || cardIssues?.length)
      feedback.current?.scrollIntoView({ block: "nearest" });
  }, [notice, cardIssues]);
  const goBack = useCallback(() => {
    if (busy) return;
    if (dirty) setPendingOpen("back");
    else goTo("products");
  }, [busy, dirty]);
  useImperativeHandle(backRef, () => goBack, [goBack]);
  const backLabel = t("Назад к товарам");
  return (
    <div className="ui-page listing-page">
      <Card>
        <div className="listing-heading">
          <div className="listing-title">
            <TooltipProvider delayDuration={220}>
              <Tooltip label={backLabel}>
                <Button
                  className="listing-back"
                  variant="secondary"
                  aria-label={backLabel}
                  disabled={busy}
                  onClick={goBack}
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
              </Tooltip>
            </TooltipProvider>
            <Heading level={1}>{uiText("Создать карточку товара")}</Heading>
          </div>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => (dirty ? setPendingOpen("new") : openDraft("new"))}
          >
            <Plus />
            {uiText("Новая карточка")}
          </Button>
        </div>
        <div className="listing-inline uc-market">
          <Segments<Market>
            label={uiText("Маркетплейс")}
            value={product.market}
            onChange={selectMarket}
            items={[
              ["uzum", "Uzum"],
              ["wb", "Wildberries"],
              ["ozon", "Ozon"],
            ]}
          />
          {loading ? (
            <Skeleton shape="line" />
          ) : connected ? (
            <div className="listing-inline">
              <Badge tone="success">{uiText("Подключено")}</Badge>
              {accounts.length > 1 ? (
                <Select
                  label={uiText("Магазин")}
                  value={product.connection_id || accounts[0].id}
                  options={accounts.map((c) => ({
                    value: c.id,
                    label: c.name,
                  }))}
                  disabled={!canEdit}
                  onChange={(id) => change({ connection_id: id })}
                />
              ) : (
                <Text tone="muted">{accounts[0]?.name}</Text>
              )}
            </div>
          ) : (
            <div className="listing-connection">
              <div>
                <Heading level={3}>
                  {localeMessage("Подключите {0}", marketNames[product.market])}
                </Heading>
                <Text tone="muted">
                  {uiText("После подключения появятся поля для добавления товара.")}
                </Text>
              </div>
              <Button
                variant="primary"
                disabled={!owner || !live}
                onClick={() => setConnectOpen(true)}
              >
                {uiText("Добавить API-ключ")}
              </Button>
              {!live ? (
                <Text tone="muted">
                  {uiText("Войдите в аккаунт, чтобы подключить магазин и сохранить товары.")}
                </Text>
              ) : (
                !owner && (
                  <Text tone="muted">
                    {uiText("API-ключ добавляет владелец аккаунта.")}
                  </Text>
                )
              )}
            </div>
          )}
        </div>
      </Card>
      {error && (
        <Card>
          <p
            ref={errorRef}
            tabIndex={-1}
            role="alert"
            className="listing-error"
          >
            {diagnosticText(error)}
          </p>
          <Button
            variant="text"
            onClick={() => {
              setError("");
              void refresh().catch((e) => setError(e.message));
            }}
          >
            {uiText("Обновить данные")}
          </Button>
        </Card>
      )}
      <div className="uc-feedback" ref={feedback}>
        {notice && (
          <Card>
            <Text role="status">{notice}</Text>
          </Card>
        )}
        {cardIssues && cardIssues.length > 0 && (
          <Card className="listing-stack">
            <Heading>{uiText("Что ещё заполнить")}</Heading>
            <ul>
              {cardIssues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      {connected && (
        <>
          {draft && (
            <Card className="listing-stack">
              <div className="listing-inline">
                <Badge
                  tone={
                    draft.state === "created"
                      ? "success"
                      : draft.state === "rejected" ||
                          draft.state === "attention"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {stateLabels[draft.state] || draft.state}
                </Badge>
                {draft.external_id && (
                  <Text size="label">ID: {draft.external_id}</Text>
                )}
              </div>
              {draft.message && <Text role="status">{diagnosticText(draft.message)}</Text>}
              {(!editable(draft) || !!draft.external_id) && (
                <div className="listing-inline">
                  {draft.state !== "created" && (
                    <Button variant="secondary" loading={busy} onClick={check}>
                      {uiText("Проверить статус")}
                    </Button>
                  )}
                  <ActionLink
                    className="ui-button"
                    href={product.market === "uzum" && draft.external_id && product.uzum_shop_id ? `https://seller.uzum.uz/seller/${product.uzum_shop_id}/products/all/id/${draft.external_id}/main` : cabinet[product.market]}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {uiText("Открыть кабинет")} <ExternalLink />
                  </ActionLink>
                </div>
              )}
            </Card>
          )}
          {!canEdit && (
            <Card>
              <Text role="status">
                {!allowed
                  ? "У вас доступ только для просмотра. Добавлять и редактировать товары могут владелец и редактор."
                  : "Эта карточка уже отправлена. Для нового товара нажмите «Новая карточка»."}
              </Text>
            </Card>
          )}
          {product.market === "uzum" && canEdit && (
            <Card className="listing-stack">
              <Heading>{uiText("Отправка в Uzum Seller")}</Heading>
              <Text tone="muted">{uiText("В Uzum передаются данные карточки, фото, SKU, цены, скидки, ИКПУ, размеры и свойства категории. Остатки не отправляются. Доступность для покупателей зависит от модерации и остатков.")}</Text>
              {!uzumPublishing ? <Skeleton shape="line" /> : uzumPublishing.connected ? <>
                <Select label={uiText("Магазин Uzum Seller")} value={product.uzum_shop_id || ""}
                  options={[{value: "", label: uiText("Выберите магазин")}, ...uzumPublishing.shops.map(x => ({value: x.id, label: x.name}))]}
                  onChange={id => change({uzum_shop_id: id})} disabled={busy || !!draft?.external_id}/>
                <Button variant="primary" disabled={busy || !product.uzum_shop_id} loading={busy} onClick={() => saveClick(true)}>{uiText(draft?.external_id ? "Обновить карточку в Uzum Seller" : "Создать карточку в Uzum Seller")}</Button>
              </> : <Text><ActionLink href="/reviews">{uiText("Подключите аккаунт Uzum Seller в разделе отзывов.")}</ActionLink></Text>}
            </Card>
          )}
          <fieldset
            key={`${product.market}:${draft?.id || "new"}`}
            className="listing-form"
            disabled={!canEdit || busy}
          >
            {product.market === "uzum" ? (
              <UzumCardForm
                dirty={dirty}
                onSave={() => saveClick()}
                onCheck={checkCard}
                product={product}
                change={change}
                onBusy={setBusy}
                onError={setError}
              />
            ) : (
              <>
                <Card>
                  <ListingCategory
                    key={`${product.market}:${draft?.id || "new"}`}
                    product={product}
                    change={change}
                  />
                </Card>
                <Card className="listing-stack">
                  <Heading>{uiText("Основное")}</Heading>
                  <Text tone="muted" size="label">
                    {uiText("Поля со звёздочкой нужны для отправки из Birla. Незаполненную карточку можно сохранить как черновик.")}
                  </Text>
                  <div className="listing-fields">
                    <Field
                      label={uiText("Название товара *")}
                      value={product.title}
                      maxLength={product.market === "wb" ? 60 : 500}
                      placeholder={uiText("Например, книга «История Самарканда»")}
                      onChange={(e) => change({ title: e.target.value })}
                    />
                    <Field
                      label={`Артикул продавца *`}
                      value={product.offer_id}
                      maxLength={64}
                      hint={uiText("Ваш уникальный код товара, например BOOK-001")}
                      onChange={(e) => change({ offer_id: e.target.value })}
                    />
                    {product.market !== "ozon" && (
                      <Field
                        label={uiText("Бренд")}
                        value={product.brand}
                        maxLength={100}
                        onChange={(e) => change({ brand: e.target.value })}
                      />
                    )}
                    <ListingNumberField
                      label={localeMessage("Цена, {0} *", product.currency)}
                      required
                      value={product.price}
                      hint={
                        product.market === "wb"
                          ? "Целая сумма в валюте кабинета"
                          : undefined
                      }
                      onValue={(price) => change({ price })}
                    />
                  </div>
                  <div className="listing-inline">
                    <Select
                      label={uiText("Валюта кабинета")}
                      value={product.currency}
                      options={(product.market === "wb"
                        ? ["RUB", "UZS", "KZT", "BYN", "KGS", "AMD"]
                        : ["RUB", "USD", "CNY", "EUR", "KZT", "BYN"]
                      )
                        .filter((x) => x !== "UZS")
                        .map((x) => ({ value: x, label: x }))}
                      onChange={(currency) => change({ currency })}
                    />
                    <Text tone="muted" size="label">
                      {uiText("Укажите валюту своего кабинета. Цена не конвертируется автоматически.")}
                    </Text>
                  </div>
                  <TextareaField
                    label={`Описание товара *`}
                    value={product.description}
                    maxLength={10000}
                    onChange={(e) => change({ description: e.target.value })}
                    rows={5}
                  />
                </Card>

                <Card className="listing-stack">
                  <Heading>{uiText("Фото")}</Heading>
                  <Text tone="muted" size="label">
                    {uiText("Прямые HTTPS-ссылки на изображения без пароля. Первое фото станет главным. До 10 фото.")}
                  </Text>
                  <TextareaField
                    label={`Ссылки на фото — по одной в строке *`}
                    rows={3}
                    value={product.images.join("\n")}
                    placeholder="https://example.com/product.jpg"
                    onChange={(e) =>
                      change({ images: e.target.value.split("\n") })
                    }
                  />
                </Card>
                <Card className="listing-stack">
                  <Heading>{uiText("Упаковка и штрихкод")}</Heading>
                  <Text tone="muted" size="label">
                    {uiText("Размеры и вес товара вместе с упаковкой.")}
                  </Text>
                  <div className="listing-dimensions">
                    {(
                      [
                        ["length", "Длина, см"],
                        ["width", "Ширина, см"],
                        ["height", "Высота, см"],
                        ["weight", "Вес, г"],
                      ] as const
                    ).map(([key, label]) => (
                      <ListingNumberField
                        key={key}
                        label={`${label} *`}
                        required
                        value={product[key]}
                        onValue={(value) => change({ [key]: value })}
                      />
                    ))}
                  </div>
                  <Field
                    label={uiText("Штрихкод")}
                    value={product.barcode}
                    maxLength={100}
                    onChange={(e) => change({ barcode: e.target.value })}
                    hint={
                      product.market === "wb"
                        ? "Необязательно. Если оставить пустым, Wildberries создаст штрихкод."
                        : "Если уже есть на упаковке — укажите его."
                    }
                  />
                  {product.market === "wb" && (
                    <details>
                      <summary>{uiText("Размер товара (для одежды и обуви)")}</summary>
                      <div className="listing-fields">
                        <Text tone="muted" size="label">
                          {uiText("Для товара без размера оставьте оба поля пустыми.")}
                        </Text>
                        <Field
                          label={uiText("Размер производителя")}
                          value={product.tech_size}
                          onChange={(e) =>
                            change({ tech_size: e.target.value })
                          }
                        />
                        <Field
                          label={uiText("Российский размер")}
                          value={product.wb_size}
                          onChange={(e) => change({ wb_size: e.target.value })}
                        />
                      </div>
                    </details>
                  )}
                  {product.market === "ozon" && (
                    <Field
                      label={uiText("Ставка НДС *")}
                      value={product.vat}
                      placeholder={uiText("Например, 0 или 0.1")}
                      hint={uiText("Возьмите ставку из кабинета Ozon: 10% → 0.1, 0% → 0. Не выбираем ставку за вас.")}
                      onChange={(e) => change({ vat: e.target.value })}
                    />
                  )}
                </Card>
              </>
            )}
          </fieldset>
          <Card className="listing-stack">
            <div className="listing-inline">
              {editable(draft) && product.market !== "uzum" && (
                <>
                  <Button
                    variant="secondary"
                    loading={busy}
                    disabled={!allowed}
                    onClick={() => saveClick()}
                  >
                    {uiText("Сохранить черновик")}
                  </Button>
                  <Button
                    variant="primary"
                    disabled={!allowed}
                    loading={busy}
                    onClick={() => saveClick(true)}
                  >
                    {uiText("Проверить и отправить")}
                  </Button>
                </>
              )}
              {product.market === "uzum" && (
                <>
                  <Button
                    variant="secondary"
                    disabled={!product.title}
                    onClick={exportDraft}
                  >
                    {uiText("Скачать данные товара")}
                  </Button>
                  <ActionLink
                    className="ui-button"
                    href={cabinet.uzum}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {uiText("Открыть Uzum")} <ExternalLink />
                  </ActionLink>
                </>
              )}
            </div>
            <Text tone="muted" size="label">
              {uiText(product.market === "uzum"
                ? "Файл содержит данные для переноса в Uzum Seller. Это не шаблон импорта."
                : "Одна карточка — один вариант товара. Остатки и поставки настраиваются в кабинете маркетплейса.")}
            </Text>
            {!allowed && (
              <Text tone="muted">
                {uiText("Добавлять товары могут владелец и редактор.")}
              </Text>
            )}
          </Card>
        </>
      )}
      <Card className="listing-stack">
        <Heading>{uiText("Ваши карточки товаров")}</Heading>
        {!drafts.length ? (
          <Text tone="muted">
            {uiText("Сохранённые черновики и отправленные карточки появятся здесь.")}
          </Text>
        ) : (
          <div className="listing-drafts">
            {drafts.map((d) => (
              <Button
                className="listing-draft"
                key={d.id}
                disabled={busy}
                onClick={() => (dirty ? setPendingOpen(d) : openDraft(d))}
              >
                <span>
                  <strong>{d.product.title}</strong>
                  <small>
                    {marketNames[d.product.market]} ·{" "}
                    {d.product.offer_id || "Без артикула"}
                  </small>
                </span>
                <Badge>{stateLabels[d.state] || d.state}</Badge>
              </Button>
            ))}
          </div>
        )}
      </Card>
      <ConnectionDialog
        open={connectOpen}
        market={product.market}
        onClose={() => setConnectOpen(false)}
        onConnected={async () => {
          setConnectOpen(false);
          await refresh();
        }}
      />
      <Modal
        open={review}
        onClose={() => {
          if (!busy) setReview(false);
        }}
        title={uiText("Отправить карточку товара?")}
      >
        <div className="listing-stack">
          <Text>
            {marketNames[product.market]} · {product.title}
          </Text>
          {product.market === "uzum" && <Text>{uiText("Магазин Uzum Seller")}: {uzumPublishing?.shops.find(x => x.id === product.uzum_shop_id)?.name}</Text>}
          {product.market === "uzum" && <Text tone="muted">{uiText("В Uzum передаются данные карточки, фото, SKU, цены, скидки, ИКПУ, размеры и свойства категории. Остатки не отправляются. Доступность для покупателей зависит от модерации и остатков.")}</Text>}
          {product.market !== "uzum" && <><Text>{uiText("Артикул:")} {product.offer_id || uiText("не заполнен")}</Text><Text>{uiText("Цена:")} {product.price} {product.currency}</Text></>}
          <Text tone="muted">
            {uiText("Карточка будет отправлена в ваш магазин. Маркетплейс проверит данные и может вернуть ошибки. Это ещё не означает, что товар появился в продаже.")}
          </Text>
          <Button variant="primary" loading={busy} onClick={submit}>
            {uiText("Отправить в")} {marketNames[product.market]}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => setReview(false)}
          >
            {uiText("Вернуться к редактированию")}
          </Button>
        </div>
      </Modal>
      <Modal
        open={!!pendingOpen}
        onClose={() => setPendingOpen(null)}
        title={uiText("Сохранить текущий черновик?")}
      >
        <div className="listing-stack">
          <Text>{uiText("В форме есть несохранённые изменения.")}</Text>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await save();
                if (pendingOpen) openDraft(pendingOpen);
              } catch (e) {
                setError((e as Error).message);
                setPendingOpen(null);
              } finally {
                setBusy(false);
              }
            }}
          >
            {uiText("Сохранить и продолжить")}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (pendingOpen) openDraft(pendingOpen);
            }}
          >
            {uiText("Продолжить без сохранения")}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
function ConnectionDialog({
  open,
  market,
  onClose,
  onConnected,
}: {
  open: boolean;
  market: Market;
  onClose: () => void;
  onConnected: () => Promise<void>;
}) {
  const [key, setKey] = useState("");
  const [client, setClient] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) {
      setKey("");
      setClient("");
      setName("");
      setError("");
    }
  }, [open]);
  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      await api(`/api/birla/listings/connections/${market}`, {
        method: "POST",
        body: { api_key: key, client_id: client, name },
      });
      setKey("");
      await onConnected();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={localeMessage("Подключить {0}", marketNames[market])}
    >
      <form
        className="listing-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
      >
        <Text tone="muted">
          {market === "wb"
            ? "Создайте API-токен с доступом «Контент» и правом изменения товаров."
            : market === "ozon"
              ? "В кабинете Ozon откройте «Настройки → Seller API». Нужны права на чтение и создание товаров."
              : "В кабинете продавца Uzum создайте ключ Seller API."}
        </Text>
        <Field
          label={uiText("Название магазина")}
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          placeholder={marketNames[market]}
        />
        {market === "ozon" && (
          <Field
            label="Client ID"
            required
            inputMode="numeric"
            pattern="[0-9]+"
            value={client}
            onChange={(e) => setClient(e.target.value)}
          />
        )}
        <Field
          label={uiText("API-ключ")}
          type="password"
          required
          autoComplete="off"
          minLength={16}
          maxLength={4096}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <Text tone="muted" size="label">
          {uiText("Ключ проверяется перед сохранением и хранится на сервере в зашифрованном виде.")}
        </Text>
        {error && (
          <p role="alert" className="listing-error">
            {diagnosticText(error)}
          </p>
        )}
        <Button type="submit" variant="primary" loading={busy}>
          {uiText("Проверить и подключить")}
        </Button>
      </form>
    </Modal>
  );
}
