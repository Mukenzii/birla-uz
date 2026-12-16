import { Disclosure } from "./disclosure";
import { CardComparisonResult } from "../card-assistant";
import { emptyProduct } from "../listing-model";
import { CompletionMeter } from "./completion-meter";
import { t as uiText } from "../i18n";
import { FilePicker } from "./file-picker";
import { StepNavigation } from "./step-navigation";
import { MarketplaceFirstSync } from "../marketplaces";
import { formatMessage } from "../i18n";
import { Switch } from "./switch";
import { RichTextField } from "./rich-text-field";
import { t as translate } from "../i18n";
import { useEffect, useState } from "react";
import { Check, Download, Plus, ChevronRight, X } from "@/icons";
import * as Icons from "@/icons";
import {
  Button,
  Card,
  Heading,
  Text,
  Field,
  TextareaField,
  Badge,
  NumberValue,
  ChartTooltip,
} from "./primitives";
import { Select } from "./select";
import { Segments } from "./segments";
import { DatePicker, CustomCheckbox } from "./controls";
import { Modal } from "./dialog";
import { MetricCard } from "./metric-card";
import "./catalog.css";
import { ChartCatalog } from "./chart-catalog";
import { SyncBannerView, useDemoSyncProgress } from "../session";
import { getLocale } from "../locale";

const compact = (v: number) => new Intl.NumberFormat(getLocale(), { notation: "compact", maximumFractionDigits: 1 }).format(v);

const colors = [
  ["brand", "Основной акцент"],
  ["brand-hover", "Акцент при наведении"],
  ["brand-soft", "Мягкий акцент"],
  ["canvas", "Фон страницы"],
  ["surface", "Карточки"],
  ["surface-hover", "Наведение"],
  ["ink", "Основной текст"],
  ["muted", "Вторичный текст"],
  ["border", "Границы"],
  ["success", "Успех"],
  ["warning", "Предупреждение"],
  ["danger", "Ошибка"],
] as const;
const spacing = [4, 8, 12, 16, 20, 24, 32, 40, 48];
export default function UICatalog() {
  const [notifications, setNotifications] = useState(false);
  const [richText, setRichText] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [shop, setShop] = useState("all"),
    [date, setDate] = useState("2026-12-07"),
    [checked, setChecked] = useState(true),
    [segment, setSegment] = useState("sales"),
    [dialog, setDialog] = useState(false),
    [saving, setSaving] = useState(false),
    [saved, setSaved] = useState(false);
  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    setValues(
      Object.fromEntries(
        colors.map(([name]) => [
          name,
          css.getPropertyValue(`--color-${name}`).trim(),
        ]),
      ),
    );
  }, []);
  useEffect(() => {
    if (!saving) return;
    const timer = window.setTimeout(() => {
      setSaving(false);
      setSaved(true);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [saving]);
  return (
    <div className="ui-catalog">
      <Card className="ui-kit-stack"><Heading>{translate("Прогресс карточки")}</Heading>{[0,55,100].map(value=><CompletionMeter key={value} value={value} label={translate("Заполнение карточки")} note={formatMessage("Заполнено {0} из {1} основных полей. Свойства категории проверяются отдельно.",Math.round(value/100*11),11)}/>)}</Card>
      <Card className="ui-kit-header">
        <div>
          <Text size="label" tone="muted">
            {translate("Birla · Дизайн-система")}
          </Text>
          <Heading level={1}>{translate("UI-кит")}</Heading>
          <Text tone="muted">{translate("Одни токены и компоненты для всех страниц прототипа.")}</Text>
        </div>
        <Badge>{translate("Версия 1.0")}</Badge>
      </Card>
      <nav className="ui-kit-links" aria-label={translate("Разделы UI-кита")}>
        {[
          ["colors", "Цвета"],
          ["type", "Типографика"],
          ["spacing", "Отступы"],
          ["controls", "Компоненты"],
          ["icons", "Иконки"],
          ["metrics", "Показатели"],
          ["charts", "Графики"],
        ].map(([id, name]) => (
          <Button
            key={id}
            variant="ghost"
            size="sm"
            onClick={() =>
              document
                .getElementById(`kit-${id}`)
                ?.scrollIntoView({ behavior: "smooth" })
            }
          >
            {translate(name)}
          </Button>
        ))}
      </nav>
      <Card id="kit-colors">
        <Heading>{translate("Цвета по назначению")}</Heading>
        <Text tone="muted">{translate("Синий — для действий и данных. Активная навигация и переключатели — белые, без тени.")}</Text>
        <div className="ui-kit-colors">
          {colors.map(([name, label]) => (
            <div className="ui-kit-swatch" key={name}>
              <span
                className="ui-kit-color"
                style={{ background: `var(--color-${name})` }}
              />
              <div>
                <Text size="label">{translate(label)}</Text>
                <code>--color-{translate(name)}</code>
                <Text size="caption" tone="muted">
                  {translate(values[name])}
                </Text>
              </div>
            </div>
          ))}
        </div>
      </Card>
      <Card id="kit-type">
        <Heading>{translate("Типографика · Onest")}</Heading>
        <Text tone="muted">{translate("Шрифт хранится в проекте. Крупные суммы набираются пропорциональными цифрами, таблицы — табличными.")}</Text>
        <div className="ui-kit-type">
          <div>
            <code>title / 28 · 500</code>
            <Text as="span" className="ui-kit-title-example">{translate("Финансы магазина")}</Text>
          </div>
          <div>
            <code>section / 20 · 550</code>
            <Heading>{translate("Структура расходов")}</Heading>
          </div>
          <div>
            <code>subsection / 16 · 500</code>
            <Heading level={3}>{translate("Выплаты по дням")}</Heading>
          </div>
          <div>
            <code>body / 16 · 400</code>
            <Text>{translate("Продажи, комиссии и услуги — в одном месте.")}</Text>
          </div>
          <div>
            <code>label / 14 · 400</code>
            <Text size="label">{translate("Выберите магазин")}</Text>
          </div>
          <div>
            <code>caption / 12 · 400</code>
            <Text size="caption" tone="muted">{translate("Демонстрационные данные")}</Text>
          </div>
          <div>
            <code>number / 28 · 500</code>
            <NumberValue unit={translate("сум")}>5 332 536</NumberValue>
          </div>
        </div>
      </Card>
      <div className="ui-kit-columns">
        <Card id="kit-spacing">
          <Heading>{translate("Отступы")}</Heading>
          <Text tone="muted">{translate("Базовый шаг — 4 px; 2 px — для точной настройки компактных контролов.")}</Text>
          <div className="ui-kit-space-list">
            {spacing.map((n) => (
              <div key={n}>
                <code>space-{n}</code>
                <span style={{ width: `var(--space-${n})` }} />
                <Text size="caption" tone="muted">
                  {n} px
                </Text>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <Heading>{translate("Форма и состояния")}</Heading>
          <div className="ui-kit-radius-list">
            {[
              ["control", "Поля · 14"],
              ["popup", "Меню · 20"],
              ["card", "Карточки · 24"],
            ].map(([token, label]) => (
              <div
                key={token}
                style={{ borderRadius: `var(--radius-${token})` }}
              >
                <Text size="label">{translate(label)}</Text>
              </div>
            ))}
          </div>
          <Text size="label" tone="muted">{translate("Фокус: синяя рамка 2 px с отступом 3 px. Тень используется у всплывающих меню и подсказок. Карточки и активные переключатели — без тени.")}</Text>
        </Card>
      </div>
      <Card id="kit-controls">
        <Heading>{translate("Кнопки")}</Heading>
        <Text tone="muted">{translate("Наведите курсор или перейдите клавишей Tab, чтобы проверить состояния.")}</Text>
        <div className="ui-kit-row">
          <Button variant="primary">
            <Plus />{translate("Добавить")}</Button>
          <Button variant="secondary">{translate("Вторичная")}</Button>
          <Button variant="outline">
            <Download />{translate("Скачать")}</Button>
          <Button variant="ghost">{translate("Подробнее")}</Button>
          <Button variant="text">{translate("Название товара")}</Button>
          <Button variant="danger">{translate("Удалить")}</Button>
          <Button variant="primary" disabled>{translate("Недоступно")}</Button>
        </div>
        <div className="ui-kit-row">
          <Button size="sm" variant="outline">{translate("Компактная")}</Button>
          <Button size="md" variant="outline">{translate("Обычная")}</Button>
          <Button size="lg" variant="outline">{translate("Большая")}</Button>
          <Button
            variant="primary"
            loading={saving}
            onClick={() => {
              setSaved(false);
              setSaving(true);
            }}
          >
            {translate(saving ? "Сохранение…" : "Проверить загрузку")}
          </Button>
          {saved && (
            <span role="status">
              <Badge tone="success">{translate("Сохранено")}</Badge>
            </span>
          )}
        </div>
      </Card>
      <Card>
        <Heading>{translate("Поля и выбор")}</Heading>
        <div className="ui-kit-fields">
          <Field
            label={translate("Название магазина")}
            placeholder={translate("Введите название")}
            hint={translate("Пояснение под полем")}
          />
          <Field
            label={translate("Себестоимость")}
            defaultValue="-10"
            error={translate("Значение должно быть не меньше нуля")}
          />
          <Field label={translate("Недоступное поле")} value={translate("Только для чтения")} disabled />
          <Field label={uiText("Загрузить фотографии")} type="file" accept="image/jpeg,image/png,image/webp" multiple hint={uiText("Выберите фотографии с устройства")} />
          <TextareaField label={uiText("Описание товара")} placeholder={uiText("Расскажите о товаре")} hint={uiText("Многострочное поле с теми же стилями, что и остальные поля.")} />
          <TextareaField label={uiText("Описание с ошибкой")} error={uiText("Добавьте описание товара")} />
          <Switch label={translate("Уведомления")} checked={notifications} onChange={setNotifications} />
          <RichTextField label={uiText("Описание с форматированием")} value={richText} onChange={setRichText} />
          <TextareaField label={uiText("Недоступное описание")} defaultValue={uiText("Только для чтения")} disabled />
          <div className="ui-field">
            <span>{translate("Магазин")}</span>
            <Select
              label={translate("Магазин UI-кита")}
              value={shop}
              onChange={setShop}
              options={[
                { value: "all", label: "Все магазины" },
                { value: "falaq", label: "Falaq Nashr" },
                { value: "noma", label: "Noma Nashr" },
              ]}
            />
          </div>
          <div className="ui-field">
            <span>{translate("Дата")}</span>
            <DatePicker label={translate("Дата UI-кита")} value={date} onChange={setDate} />
          </div>
        </div>
        <CustomCheckbox checked={checked} onChange={setChecked}>{translate("Учитывать возвраты")}</CustomCheckbox>
        <div className="ui-kit-row">
          <Segments
            label={translate("Пример переключателя")}
            value={segment}
            onChange={setSegment}
            items={[
              ["sales", "Продажи"],
              ["services", "Оплата услуг"],
            ]}
          />
          <Button variant="outline" onClick={() => setDialog(true)}>{translate("Открыть диалог")}</Button>
        </div>
      </Card>
      <Card>
        <Heading>{translate("Статусы и подсказки")}</Heading>
        <div className="ui-kit-row">
          <Badge>{translate("Не проверено")}</Badge>
          <Badge tone="success">{translate("Подключено")}</Badge>
          <Badge tone="warning">{translate("Нужна проверка")}</Badge>
          <Badge tone="danger">{translate("Ошибка загрузки")}</Badge>
        </div>
        <div className="ui-kit-tooltip">
          <ChartTooltip>
            <b>{translate("Себестоимость")}</b>
            <strong>{translate("3 601 495 сум")}</strong>
          </ChartTooltip>
        </div>
      </Card>
      <Card as="section" id="kit-icons">
        <Heading>{translate("Иконотека · Jiggicons")}</Heading>
        <Text tone="muted">{translate("Единый стиль Filled. Все иконки ниже используются в интерфейсе Birla.")}</Text>
        <div className="ui-kit-icon-grid">
          {Object.entries(Icons).filter(([name]) => !["CheckIcon", "ChevronDownIcon", "XIcon"].includes(name)).map(([name, Icon]) => (
            <div className="ui-kit-icon" key={name}><Icon size={24} /><Text size="caption">{translate(name)}</Text></div>
          ))}
        </div>
      </Card>
      <SyncBannerDemo />
      <MarketplaceSyncDemo />
      <ProductControlsDemo />
      <Card className="ui-kit-stack" id="kit-card-assistant">
        <Heading>{translate("Советы по карточке")}</Heading>
        <Disclosure label={translate("Показать все поля")}><Text size="label">{translate("Название товара")}</Text></Disclosure>
        <CardComparisonResult product={{...emptyProduct(),category_id:1,title:"Книга об истории Самарканда",title_uz:"Samarqand tarixi haqida kitob",description:"Описание",images:[]}} benchmark={{id:"123",category_id:1,title:"Книга об истории Самарканда",description:"",photo_count:null,price:null,observed_at:"",source:"saved_observation",url:"https://uzum.uz/ru/product/item-123"}}/>
      </Card>
      <section id="kit-metrics">
        <Heading>{translate("Показатели с одинаковой сеткой")}</Heading>
        <Text tone="muted">{translate("Значение и сравнение остаются на одной высоте даже при переносе пояснения.")}</Text>
        <div className="ui-kit-metrics">
          <MetricCard
            name={translate("Выручка")}
            value={compact(7_400_000)}
            unit={translate("сум")}
            note={translate("Только выкупленные товары")}
            change="−11%"
          />
          <MetricCard
            name={translate("Себестоимость")}
            value={compact(3_600_000)}
            unit={translate("сум")}
            note={translate("Стоимость выкупленных товаров за выбранный период")}
            change="−10,3%"
          />
          <MetricCard
            name={translate("Маржа")}
            value="22,5%"
            note={translate("Прибыль / выручка")}
            change={translate("−0,5 п.п.")}
          />
        </div>
      </section>
      <ChartCatalog />
      <Modal
        open={dialog}
        onClose={() => setDialog(false)}
        title={translate("Общий диалог")}
      >
        <Text>{translate("Этот же компонент используется в фильтрах и редакторе себестоимости. Escape закрывает окно и возвращает фокус.")}</Text>
        <div className="ui-kit-row">
          <Button variant="secondary" onClick={() => setDialog(false)}>{translate("Отмена")}</Button>
          <Button variant="primary" onClick={() => setDialog(false)}>
            <Check />{translate("Готово")}</Button>
        </div>
      </Modal>
    </div>
  );
}

/* Sync banner with made-up progress that loops, so the overview banner can be reviewed without a real Uzum sync. */
function SyncBannerDemo() {
  const progress = useDemoSyncProgress();
  return (
    <section id="kit-sync">
      <Heading>{translate("Баннер синхронизации")}</Heading>
      <Text tone="muted">{translate("Показывается в шапке обзора, пока идёт загрузка из Uzum. Здесь прогресс условный и повторяется по кругу.")}</Text>
      <SyncBannerView progress={progress} />
    </section>
  );
}


/** Fixed, isolated states: never queries or changes a marketplace account. */
function MarketplaceSyncDemo() {
  const [state, setState] = useState("running");
  const [market, setMarket] = useState<"wb" | "ozon">("wb");
  return <Card id="kit-marketplace-sync" className="ui-kit-stack">
    <Heading>{translate("Первая загрузка маркетплейса")}</Heading>
    <Text tone="muted">{translate("Примеры состояний интерфейса. Подключения и данные магазинов не изменяются.")}</Text>
    <Segments<"wb" | "ozon"> label={translate("Маркетплейс")} value={market} onChange={setMarket} items={[["wb", "Wildberries"], ["ozon", "Ozon"]]}/>
    <Select label={translate("Состояние загрузки данных")} value={state} onChange={setState}
      options={[["running", "Синхронизация…"], ["paused", "Синхронизация приостановлена"], ["waiting", "Ожидание повторной попытки"], ["error", "Ошибка"], ["completed", "Обновлено"]].map(([value,label]) => ({value,label:translate(label)}))}/>
    <MarketplaceFirstSync account={{market, account:{id:"catalog-only", name:market, enabled:state!=="paused"}, datasets:[],
      first_sync:state==="completed" ? null : {state, completed:3, total:6, kind:"products", pages:12,
        error:state==="waiting" ? "rate_limit" : state==="error" ? "permission" : ""}}}/>
    {state==="completed" && <Text role="status">{translate("Загрузка завершена. Баннер скрыт.")}</Text>}
  </Card>;
}

function ProductControlsDemo() {
  const [step, setStep] = useState("content");
  const [files, setFiles] = useState(0);
  const [disabled, setDisabled] = useState(false);
  return <Card id="kit-product-controls" className="ui-kit-stack">
    <Heading>{translate("Элементы карточки товара")}</Heading>
    <Text tone="muted">{translate("Примеры состояний интерфейса. Подключения и данные магазинов не изменяются.")}</Text>
    <Switch checked={disabled} onChange={setDisabled} label={translate("Отключить элементы")}/>
    <StepNavigation label={translate("Шаг создания карточки")} value={step} onChange={setStep}
      steps={[["content","Карточка товара"],["sku","SKU и цены"],["properties","Свойства товара"]].map(([value,label]) => ({value,label:translate(label),disabled}))}/>
    <Button variant="picker" disabled={disabled} onClick={() => setStep("content")}>{translate("Выберите категорию")}<ChevronRight/></Button>
    <Button variant="row" disabled={disabled} onClick={() => setStep("content")}><span>{translate("Книги")}<small>{translate("Категория товара")}</small></span><ChevronRight/></Button>
    <div><Button variant="outline" size="icon" disabled={disabled} aria-label={translate("Удалить фото")} onClick={() => setFiles(0)}><X/></Button></div>
    <FilePicker label={translate("Выбрать файлы")} hint={translate("Файлы остаются на устройстве и не загружаются.")}
      accept="image/jpeg,image/png,image/webp" multiple disabled={disabled} onFiles={selected=>setFiles(selected.length)}/>
    <Text role="status">{formatMessage("Выбрано файлов: {0}", files)}</Text>
  </Card>;
}
