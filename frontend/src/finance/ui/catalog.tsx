import { useEffect, useState } from "react";
import { Check, Download, Plus } from "@/icons";
import * as Icons from "@/icons";
import {
  Button,
  Card,
  Heading,
  Text,
  Field,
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
      <Card className="ui-kit-header">
        <div>
          <Text size="label" tone="muted">
            BIRLA · DESIGN SYSTEM
          </Text>
          <Heading level={1}>UI-кит</Heading>
          <Text tone="muted">
            Одни токены и компоненты для всех страниц прототипа.
          </Text>
        </div>
        <Badge>Версия 1.0</Badge>
      </Card>
      <nav className="ui-kit-links" aria-label="Разделы UI-кита">
        {[
          ["colors", "Цвета"],
          ["type", "Типографика"],
          ["spacing", "Отступы"],
          ["controls", "Компоненты"],
          ["icons", "Иконки"],
          ["metrics", "Показатели"],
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
            {name}
          </Button>
        ))}
      </nav>
      <Card id="kit-colors">
        <Heading>Цвета по назначению</Heading>
        <Text tone="muted">
          Синий — для действий и данных. Активная навигация и переключатели —
          белые, без тени.
        </Text>
        <div className="ui-kit-colors">
          {colors.map(([name, label]) => (
            <div className="ui-kit-swatch" key={name}>
              <span
                className="ui-kit-color"
                style={{ background: `var(--color-${name})` }}
              />
              <div>
                <Text size="label">{label}</Text>
                <code>--color-{name}</code>
                <Text size="caption" tone="muted">
                  {values[name]}
                </Text>
              </div>
            </div>
          ))}
        </div>
      </Card>
      <Card id="kit-type">
        <Heading>Типографика · Onest</Heading>
        <Text tone="muted">
          Шрифт хранится в проекте. Крупные суммы набираются пропорциональными
          цифрами, таблицы — табличными.
        </Text>
        <div className="ui-kit-type">
          <div>
            <code>title / 28 · 600</code>
            <Text as="span" className="ui-kit-title-example">
              Финансы магазина
            </Text>
          </div>
          <div>
            <code>section / 20 · 550</code>
            <Heading>Структура расходов</Heading>
          </div>
          <div>
            <code>subsection / 16 · 500</code>
            <Heading level={3}>Выплаты по дням</Heading>
          </div>
          <div>
            <code>body / 16 · 400</code>
            <Text>Продажи, комиссии и услуги — в одном месте.</Text>
          </div>
          <div>
            <code>label / 14 · 400</code>
            <Text size="label">Выберите магазин</Text>
          </div>
          <div>
            <code>caption / 12 · 400</code>
            <Text size="caption" tone="muted">
              Демонстрационные данные
            </Text>
          </div>
          <div>
            <code>number / 28 · 500</code>
            <NumberValue unit="сум">5 332 536</NumberValue>
          </div>
        </div>
      </Card>
      <div className="ui-kit-columns">
        <Card id="kit-spacing">
          <Heading>Отступы</Heading>
          <Text tone="muted">
            Базовый шаг — 4 px; 2 px — для точной настройки компактных
            контролов.
          </Text>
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
          <Heading>Форма и состояния</Heading>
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
                <Text size="label">{label}</Text>
              </div>
            ))}
          </div>
          <Text size="label" tone="muted">
            Фокус: синяя рамка 2 px с отступом 3 px. Тень используется у
            всплывающих меню и подсказок. Карточки и активные переключатели —
            без тени.
          </Text>
        </Card>
      </div>
      <Card id="kit-controls">
        <Heading>Кнопки</Heading>
        <Text tone="muted">
          Наведите курсор или перейдите клавишей Tab, чтобы проверить состояния.
        </Text>
        <div className="ui-kit-row">
          <Button variant="primary">
            <Plus />
            Добавить
          </Button>
          <Button variant="secondary">Вторичная</Button>
          <Button variant="outline">
            <Download />
            Скачать
          </Button>
          <Button variant="ghost">Подробнее</Button>
          <Button variant="text">Название товара</Button>
          <Button variant="danger">Удалить</Button>
          <Button variant="primary" disabled>
            Недоступно
          </Button>
        </div>
        <div className="ui-kit-row">
          <Button size="sm" variant="outline">
            Компактная
          </Button>
          <Button size="md" variant="outline">
            Обычная
          </Button>
          <Button size="lg" variant="outline">
            Большая
          </Button>
          <Button
            variant="primary"
            loading={saving}
            onClick={() => {
              setSaved(false);
              setSaving(true);
            }}
          >
            {saving ? "Сохранение…" : "Проверить загрузку"}
          </Button>
          {saved && (
            <span role="status">
              <Badge tone="success">Сохранено</Badge>
            </span>
          )}
        </div>
      </Card>
      <Card>
        <Heading>Поля и выбор</Heading>
        <div className="ui-kit-fields">
          <Field
            label="Название магазина"
            placeholder="Введите название"
            hint="Пояснение под полем"
          />
          <Field
            label="Себестоимость"
            defaultValue="-10"
            error="Значение должно быть не меньше нуля"
          />
          <Field label="Недоступное поле" value="Только для чтения" disabled />
          <div className="ui-field">
            <span>Магазин</span>
            <Select
              label="Магазин UI-кита"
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
            <span>Дата</span>
            <DatePicker label="Дата UI-кита" value={date} onChange={setDate} />
          </div>
        </div>
        <CustomCheckbox checked={checked} onChange={setChecked}>
          Учитывать возвраты
        </CustomCheckbox>
        <div className="ui-kit-row">
          <Segments
            label="Пример переключателя"
            value={segment}
            onChange={setSegment}
            items={[
              ["sales", "Продажи"],
              ["services", "Оплата услуг"],
            ]}
          />
          <Button variant="outline" onClick={() => setDialog(true)}>
            Открыть диалог
          </Button>
        </div>
      </Card>
      <Card>
        <Heading>Статусы и подсказки</Heading>
        <div className="ui-kit-row">
          <Badge>Не проверено</Badge>
          <Badge tone="success">Подключено</Badge>
          <Badge tone="warning">Нужна проверка</Badge>
          <Badge tone="danger">Ошибка загрузки</Badge>
        </div>
        <div className="ui-kit-tooltip">
          <ChartTooltip>
            <b>Себестоимость</b>
            <strong>3 601 495 сум</strong>
          </ChartTooltip>
        </div>
      </Card>
      <Card as="section" id="kit-icons">
        <Heading>Иконотека · Jiggicons</Heading>
        <Text tone="muted">Единый стиль Filled. Все иконки ниже используются в интерфейсе Birla.</Text>
        <div className="ui-kit-icon-grid">
          {Object.entries(Icons).filter(([name]) => !["CheckIcon", "ChevronDownIcon", "XIcon"].includes(name)).map(([name, Icon]) => (
            <div className="ui-kit-icon" key={name}><Icon size={24} /><Text size="caption">{name}</Text></div>
          ))}
        </div>
      </Card>
      <section id="kit-metrics">
        <Heading>Показатели с одинаковой сеткой</Heading>
        <Text tone="muted">
          Значение и сравнение остаются на одной высоте даже при переносе
          пояснения.
        </Text>
        <div className="ui-kit-metrics">
          <MetricCard
            name="Выручка"
            value="7,4 млн"
            unit="сум"
            note="Только выкупленные товары"
            change="−11%"
          />
          <MetricCard
            name="Себестоимость"
            value="3,6 млн"
            unit="сум"
            note="Стоимость выкупленных товаров за выбранный период"
            change="−10,3%"
          />
          <MetricCard
            name="Маржа"
            value="22,5%"
            note="Прибыль / выручка"
            change="−0,5 п.п."
          />
        </div>
      </section>
      <Modal
        open={dialog}
        onClose={() => setDialog(false)}
        title="Общий диалог"
      >
        <Text>
          Этот же компонент используется в фильтрах и редакторе себестоимости.
          Escape закрывает окно и возвращает фокус.
        </Text>
        <div className="ui-kit-row">
          <Button variant="secondary" onClick={() => setDialog(false)}>
            Отмена
          </Button>
          <Button variant="primary" onClick={() => setDialog(false)}>
            <Check />
            Готово
          </Button>
        </div>
      </Modal>
    </div>
  );
}
