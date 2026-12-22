import { useEffect, useRef, useState } from "react";
import type { Lang } from "./i18n";
import "./pricing.css";

const basePrice = 250000;
const included = 3;
const extraPrice = 50000;
const maxStores = 30;

const copy = {
  ru: {
    title: "Подписка Birla", trial: "10 дней бесплатно для одного магазина Uzum. Без привязки карты",
    stores: "До 3 магазинов включено", monthly: "сум в месяц", action: "Бесплатный анализ",
    all: "Что входит в подписку", features: [
      ["Продажи и прибыль", "Выручка, себестоимость, комиссии, логистика, выкупы и возвраты по товарам"],
      ["Управление магазином", "Остатки, закупки, заказы FBS/DBS, отзывы и автоматические ответы"],
      ["ИИ-прогнозы и рекомендации", "Прогноз спроса на 30 дней, риск дефицита и рекомендации по объёму закупок"],
      ["Анализ рынка Uzum", "Исследование категорий и магазинов, сравнение цен, рейтингов и отзывов конкурентов"],
      ["Telegram-бот", "Отчёты за день и неделю, уведомления о новых заказах и низких остатках"],
      ["Командный доступ", "Приглашайте сотрудников и назначайте им роли в общем кабинете"],
    ],
    question: "Сколько у вас магазинов?", extra: "Каждый дополнительный магазин — 50 000 сум в месяц",
    minus: "Убрать магазин", plus: "Добавить магазин",
  },
  en: {
    title: "Birla subscription", trial: "Try Birla free for 10 days with one Uzum store. No card required",
    stores: "Up to 3 stores included", monthly: "sum per month", action: "Get a free analysis",
    all: "What’s included", features: [
      ["Sales and profit", "Track revenue, product costs, fees, shipping, completed sales and returns by product"],
      ["Store management", "Manage stock, purchasing, FBS/DBS orders, reviews and automatic replies"],
      ["AI forecasts and recommendations", "Forecast demand for 30 days, spot stockout risks and see how much to reorder"],
      ["Uzum market research", "Explore categories and stores. Compare competitors’ prices, ratings and reviews"],
      ["Telegram bot", "Get daily and weekly reports, new order alerts and low-stock warnings"],
      ["Team access", "Invite teammates and assign roles in a shared workspace"],
    ],
    question: "How many stores do you run?", extra: "Each additional store costs 50 000 sum per month",
    minus: "Remove a store", plus: "Add a store",
  },
  uz: {
    title: "Birla obunasi", trial: "Bitta Uzum do‘konida 10 kun bepul sinab ko‘ring. Karta kerak emas",
    stores: "3 tagacha do‘kon tarifga kiradi", monthly: "so‘m oyiga", action: "Bepul tahlil",
    all: "Tarifga nimalar kiradi", features: [
      ["Savdo va foyda", "Har bir tovar bo‘yicha tushum, tannarx, komissiya, logistika, sotuvlar va qaytarishlar"],
      ["Do‘kon boshqaruvi", "Qoldiqlar, xaridlar, FBS/DBS buyurtmalari, sharhlar va avtomatik javoblar"],
      ["AI prognozlari va tavsiyalari", "30 kunlik talab prognozi, tovar tanqisligi xavfi va xarid miqdori bo‘yicha tavsiyalar"],
      ["Uzum bozori tahlili", "Toifalar va do‘konlarni o‘rganing. Raqobatchilarning narxlari, reytinglari va sharhlarini solishtiring"],
      ["Telegram boti", "Kunlik va haftalik hisobotlar, yangi buyurtmalar va kam qolgan tovarlar haqida xabarlar"],
      ["Jamoa uchun kirish", "Xodimlarni umumiy kabinetga taklif qiling va ularga rollar belgilang"],
    ],
    question: "Nechta do‘koningiz bor?", extra: "Har bir qo‘shimcha do‘kon uchun oyiga 50 000 so‘m",
    minus: "Do‘konni kamaytirish", plus: "Do‘kon qo‘shish",
  },
};

// Bencho Notch — https://bencho.dev/sounds/notch
function useStoreTick() {
  const audio = useRef<AudioContext | null>(null);
  const lastTick = useRef(-Infinity);
  useEffect(() => () => {
    void audio.current?.close();
    audio.current = null;
  }, []);

  return () => {
    if (!window.AudioContext) return;
    try {
      const ctx = audio.current ??= new AudioContext();
      if (ctx.state !== "running") void ctx.resume().catch(() => {});
      const now = ctx.currentTime;
      if (now - lastTick.current < 0.049) return;
      lastTick.current = now;
      const tone = ctx.createOscillator();
      tone.frequency.value = 230;
      const filter = ctx.createBiquadFilter();
      filter.frequency.value = 820;
      const volume = ctx.createGain();
      volume.gain.setValueAtTime(0.0001, now);
      volume.gain.exponentialRampToValueAtTime(0.06, now + 0.006);
      volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.049);
      tone.connect(filter).connect(volume).connect(ctx.destination);
      tone.start(now);
      tone.stop(now + 0.049);
    } catch {
      // The calculator also works when the browser blocks audio.
    }
  };
}

export function Pricing({lang, href}: {lang: Lang; href: string}) {
  const t = copy[lang];
  const [count, setCount] = useState(included);
  const tick = useStoreTick();
  function changeCount(next: number) {
    if (next === count) return;
    setCount(next);
    tick();
  }
  const format = new Intl.NumberFormat("fr-FR").format;
  const amount = basePrice + Math.max(0, count - included) * extraPrice;
  return <section className="pricing" id="pricing" aria-labelledby="pricing-title">
    <div className="price-banner">
      <div className="price-offer">
        <h2 id="pricing-title">{t.title}</h2>
        <div className="price-figure" aria-live="polite" aria-atomic="true">
          <strong>{format(amount)}</strong> {t.monthly}
        </div>
        <p>{t.stores}</p>
      </div>
      <div className="price-controls">
        <div className="price-row">
          <label htmlFor="store-count">{t.question}</label>
          <div className="price-stepper">
            <button type="button" aria-label={t.minus} disabled={count === 1} onClick={() => changeCount(count - 1)}>−</button>
            <output htmlFor="store-count">{count}</output>
            <button type="button" aria-label={t.plus} disabled={count === maxStores} onClick={() => changeCount(count + 1)}>+</button>
          </div>
        </div>
        <div className="price-ruler">
          <div aria-hidden="true">
            {Array.from({ length: maxStores }, (_, i) =>
              <span key={i} data-filled={i < count} />)}
          </div>
          <input id="store-count" type="range" min="1" max={maxStores} value={count}
            onChange={e => changeCount(e.currentTarget.valueAsNumber)} />
        </div>
        <p>{t.extra}</p>
      </div>
      <div className="price-action">
        <a className="head-btn raised-btn" href={href}>{t.action}</a>
        <p>{t.trial}</p>
      </div>
    </div>
    <div className="price-features">
      <h3>{t.all}</h3>
      <ul>{t.features.map(([name, detail]) =>
        <li key={name}><h4>{name}</h4><p>{detail}</p></li>
      )}</ul>
    </div>
  </section>;
}
