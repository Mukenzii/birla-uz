import { useEffect, useRef, useState } from "react";
import type { JiggiconHandle } from "jiggicons-react";
import Cart from "jiggicons-react/icons/cart";
import Cube from "jiggicons-react/icons/cube";
import type { Lang } from "./i18n";
import messages from "./telegram.json";
import "./telegram.css";

const copy = {
  ru: {
    title: "Заказы и отчёты в", brand: "Telegram",
    body: "Бот предупредит о новых заказах и низких остатках. Каждый день и каждую неделю вы получите отчёт о выручке, выплатах и прибыли.",
  },
  en: {
    title: "Orders and reports in", brand: "Telegram",
    body: "Get new order and low stock alerts, plus daily and weekly reports on revenue, payouts and profit.",
  },
  uz: {
    title: "Buyurtmalar va hisobotlar", brand: "Telegram’da",
    body: "Yangi buyurtmalar va kam qolgan tovarlar haqida xabarlar, tushum, to‘lovlar va foyda bo‘yicha kunlik va haftalik hisobotlar oling.",
  },
};

const feed = ["orders", "stock", "moreOrders", "moreStock"] as const;

function Notifications({lang}: {lang: Lang}) {
  const timeFormat = new Intl.DateTimeFormat(lang, {hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
  const [queue, setQueue] = useState(() => {
    const now = Date.now();
    return [-1, 0, 1, 2].map(id => ({id, sent:now - (2 - id) * 60000}));
  });
  const list = useRef<HTMLDivElement>(null);
  const incoming = useRef<JiggiconHandle>(null);

  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let timer: number | undefined;
    const sync = () => {
      window.clearInterval(timer);
      if (!visible || document.hidden || reduced.matches) return;
      timer = window.setInterval(() => {
        const sent = Date.now();
        setQueue(items => [...items.slice(1), {id:items[items.length - 1].id + 1, sent}]);
      }, 2000);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(list.current!);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  useEffect(() => {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) incoming.current?.play();
  }, [queue]);

  return <div className="tg-messages" ref={list}>
    <div className="tg-feed">
      {queue.map(({id, sent}, index) => {
        const position = index - 1;
        const kind = feed[(id + feed.length) % feed.length];
        const time = timeFormat.format(sent);
        const notice = messages[lang][kind];
        const Icon = kind === "orders" || kind === "moreOrders" ? Cart : Cube;
        return <article key={id} data-position={position} data-slot={(id + feed.length) % feed.length} aria-hidden={position < 0}>
          <h3>
            <Icon ref={position === 2 ? incoming : undefined} size={18} variant="solid" animate="none" />
            <span>{notice.title}{notice.suffix}</span>
          </h3>
          <p>{notice.lines.join(" · ")}</p>
          <time dateTime={time}>{time}</time>
        </article>;
      })}
    </div>
  </div>;
}

export function TelegramPreview({lang}: {lang: Lang}) {
  const t = copy[lang];
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (location.hash === "#telegram") section.current?.scrollIntoView({behavior:"instant"});
  }, []);
  return <section id="telegram" ref={section} className="tg-preview" aria-labelledby="tg-title">
    <div className="tg-intro">
      <h2 id="tg-title">{t.title}{" "}<span className="tg-brand"><span className="tg-logo" aria-hidden="true" />{t.brand}</span></h2>
      <p>{t.body}</p>
    </div>
    <Notifications lang={lang} />
  </section>;
}
