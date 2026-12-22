import { useEffect, useRef, useState } from "react";
import type { JiggiconHandle } from "jiggicons-react";
import type { Lang } from "./i18n";
import Search from "./icons/search";
import { ArrowRight, Dismiss } from "./icons";
import "./market.css";

const samples = ["competitors", "bedding", "pillowcases"];
const copy = {
  ru: {
    title: "Как ваш товар выглядит на фоне конкурентов?",
    body: "Выберите товар и сравните цены, отзывы и позиции двух магазинов в категории на Uzum.",
    names: ["Вафельные полотенца", "Постельное бельё", "Сатиновые наволочки"],
    labels: ["Полотенца", "Постельное бельё", "Наволочки"],
    clear: "Очистить поиск", search: "Название товара на Uzum", action: "Сравнить",
    offer: "Сравните свой товар с конкурентами",
    benefit: "С подпиской Birla можно сравнивать цены, отзывы и позиции своих товаров на Uzum. Первые 10 дней бесплатно.",
    pricing: "Посмотреть тариф",
  },
  en: {
    title: "How does your product compare on Uzum?",
    body: "Pick a product to compare prices, reviews and category rankings across two stores.",
    names: ["Waffle towels", "Bedding set", "Satin pillowcases"],
    labels: ["Towels", "Bedding", "Pillowcases"],
    clear: "Clear search", search: "Product name on Uzum", action: "Compare",
    offer: "Compare your own product",
    benefit: "With a Birla subscription, you can compare your prices, reviews and rankings with competitors on Uzum. Try it free for 10 days.",
    pricing: "View pricing",
  },
  uz: {
    title: "Tovaringiz Uzum’da raqobatchilardan qanday farq qiladi?",
    body: "Tovarni tanlang va ikki do‘konning narxlari, sharhlari va toifadagi o‘rnini solishtiring.",
    names: ["Vafli sochiqlar", "Choyshab to‘plami", "Satin yostiq jildlari"],
    labels: ["Sochiqlar", "Choyshab", "Yostiq jildlari"],
    clear: "Qidiruvni tozalash", search: "Uzum’dagi tovar nomi", action: "Solishtirish",
    offer: "O‘z tovaringizni raqobatchilarniki bilan solishtiring",
    benefit: "Birla obunasi bilan Uzum’dagi narxlar, sharhlar va toifadagi o‘rinlarni solishtiring. Dastlabki 10 kun bepul.",
    pricing: "Tarifni ko‘rish",
  },
};

export function MarketPreview({lang}: {lang: Lang}) {
  const t = copy[lang];
  const input = useRef<HTMLInputElement>(null);
  const section = useRef<HTMLElement>(null);
  const icon = useRef<JiggiconHandle>(null);
  const [example, setExample] = useState<number | null>(0);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<number | null>(null);
  const [showOffer, setShowOffer] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(section.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || example === null) return;
    const text = t.names[example];
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setQuery(text);
      setResult(example);
      return;
    }
    icon.current?.play();
    let length = 0;
    const timer = window.setInterval(() => {
      setQuery(text.slice(0, ++length));
      if (length >= text.length) {
        window.clearInterval(timer);
        setResult(example);
      }
    }, 55);
    return () => window.clearInterval(timer);
  }, [visible, example, t]);

  function show(index: number) {
    setShowOffer(false);
    if (index === example) {
      setExample(null);
      setQuery(t.names[index]);
      setResult(index);
    } else {
      setQuery("");
      setResult(null);
      setExample(index);
    }
  }

  const image = result === null ? null : <img key={result} src={import.meta.env.BASE_URL + "assets/features/" + lang + "-" + samples[result] + ".webp"}
    alt={t.names[result] + " · Sokin Home / " + ["Nafis Uy", "Dala Cotton", "Qum Cotton"][result]} width="630" height="322" />;

  return <section id="market" ref={section} className="market-preview" aria-labelledby="market-title">
    <h2 id="market-title">{t.title}</h2>
    <p>{t.body}</p>
    <form className="market-search" onSubmit={event => {
      event.preventDefault();
      const value = query.trim().toLowerCase();
      const index = value ? t.names.findIndex((name,i) =>
        [name, t.labels[i]].some(label => label.toLowerCase().includes(value))) : -1;
      setExample(null);
      setShowOffer(Boolean(value) && index < 0);
      if (!value) input.current?.focus();
      setResult(index < 0 ? null : index);
      if (index >= 0) setQuery(t.names[index]);
    }}>
      <Search ref={icon} variant="solid" animate="none" size={24} aria-hidden="true" />
      <input ref={input} type="search" value={query} placeholder={t.search} aria-label={t.search}
        onFocus={e => {setExample(null); e.target.select();}}
        onChange={e => {setExample(null); setQuery(e.target.value); setShowOffer(false); setResult(null);}} />
      {query && <button type="button" className="market-clear" aria-label={t.clear} onClick={() => {
        setExample(null);
        setQuery("");
        setShowOffer(false);
        setResult(null);
        input.current?.focus();
      }}>
        <Dismiss variant="solid" animate="none" size={20} aria-hidden="true" />
      </button>}
      <button type="submit" className="market-submit raised-btn" aria-label={t.action}>
        <ArrowRight variant="solid" animate="none" size={24} aria-hidden="true" />
      </button>
    </form>
    <div className="market-samples">
      {t.labels.map((name,i) => <button key={name} aria-pressed={(example ?? result) === i} onClick={() => show(i)}>
        <img src={import.meta.env.BASE_URL + "assets/market/" + i + ".jpg"} width="36" height="36" alt="" loading="lazy" />
        {name}
      </button>)}
    </div>
    <div className="market-result" aria-live="polite">
      {showOffer && <div className="market-offer">
        <h3>{t.offer}</h3>
        <p>{t.benefit}</p>
        <a className="head-btn" href="#pricing">{t.pricing}</a>
      </div>}
      {image}
    </div>
  </section>;
}
