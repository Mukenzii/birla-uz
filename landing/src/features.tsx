import { useEffect, useState } from "react";
import type { Lang } from "./i18n";
import "./features.css";

const features = ["profit", "stock", "reports", "competitors"] as const;
type Feature = typeof features[number];
type Messages = Record<Feature, [string, string]> & {
  heading: string;
};
const messages: Record<Lang, Messages> = {
  ru: {
    heading: "Как Birla помогает продавать на Uzum",
    profit: ["Чистая прибыль", "Укажите себестоимость товаров. Birla вычтет её, комиссии и логистику из выручки и покажет, сколько вы заработали"],
    stock: ["Остатки и закупки", "Посмотрите, на сколько дней хватит каждого товара при текущем темпе продаж. Так проще решить, что заказать первым"],
    reports: ["Отчёты о продажах", "Сравните заказы и выручку за два периода. В отчёте также видно, сколько товаров выкупили и вернули"],
    competitors: ["Сравнение с конкурентами", "Выберите похожий товар на Uzum. Сравните цены, рейтинги и количество отзывов у вас и у конкурента"],
  },
  en: {
    heading: "How Birla helps you sell on Uzum",
    profit: ["Net profit", "Enter your product costs. Birla subtracts them, marketplace fees and shipping from revenue to show what you earned"],
    stock: ["Stock and restocking", "See how long each product will last at your current sales pace and decide what to reorder first"],
    reports: ["Sales reports", "Compare orders and revenue across two periods. See how many items customers kept and how many they returned"],
    competitors: ["Competitor comparison", "Choose a similar product on Uzum and compare prices, ratings and review counts side by side"],
  },
  uz: {
    heading: "Birla Uzum’da savdo qilishga qanday yordam beradi?",
    profit: ["Sof foyda", "Tovar tannarxini kiriting. Birla tushumdan tannarx, komissiya va logistika xarajatlarini ayirib, sof foydani ko‘rsatadi"],
    stock: ["Qoldiqlar va xaridlar", "Hozirgi savdo sur’atida har bir tovar necha kunga yetishini ko‘ring va avval qaysi birini buyurtma qilishni tanlang"],
    reports: ["Savdo hisobotlari", "Ikki davrdagi buyurtmalar va tushumni solishtiring. Nechta tovar sotilgani va qaytarilganini ko‘ring"],
    competitors: ["Raqobatchilar bilan taqqoslash", "Uzum’da o‘xshash tovarni tanlang. Narx, reyting va sharhlar sonini yonma-yon solishtiring"],
  },
};

export function Features({ lang }: { lang: Lang }) {
  const [active, setActive] = useState<Feature>("profit");
  const t = messages[lang];
  useEffect(() => {
    if (location.hash === "#features") document.getElementById("features")?.scrollIntoView({ behavior: "instant" });
  }, []);
  return <section className="features" id="features" aria-labelledby="features-title">
    <h2 id="features-title">{t.heading}</h2>
    <div className="feature-list">
      {features.map(kind => {
        const open = active === kind;
        return <div className="feature-item" key={kind}>
          <h3><button type="button" aria-expanded={open} aria-disabled={open}
            aria-controls={"feature-" + kind} onClick={event => {
              if (open) return;
              setActive(kind);
              const button = event.currentTarget;
              if (matchMedia("(max-width: 680px)").matches) {
                requestAnimationFrame(() => button.scrollIntoView({ block: "start" }));
              }
            }}>
            {t[kind][0]}
          </button></h3>
          <div id={"feature-" + kind} hidden={!open}>
            <p>{t[kind][1]}</p>
            {open && <div className="feature-art">
              <img className="feature-report" src={`${import.meta.env.BASE_URL}assets/features/${lang}-${kind}.webp`}
                alt={`Birla · ${t[kind][0]} · Sokin Home`} loading="lazy" />
            </div>}
          </div>
        </div>;
      })}
    </div>
  </section>;
}
