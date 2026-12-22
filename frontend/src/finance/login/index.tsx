import { TelegramQr, telegramPath } from "./qr";
import { RisingDust } from "../rising-dust";
import { useState, useEffect } from "react";
import { useLoginTheme } from "../theme";

import { RefreshCw } from "@/icons";
import { Button } from "@/finance/ui/primitives";
import { LanguageSelect } from "@/finance/header-actions";
import { useLanguage, t } from "@/finance/i18n";
import "./page.css";

const slides = [
  { page: "overview", title: "Сколько приносит\nмагазин?", detail: "Сравните выручку и прибыль за два периода" },
  { page: "buyouts", title: "Сколько остаётся\nпосле расходов?", detail: "Узнайте прибыль с учётом всех затрат" },
  { page: "products", title: "Что пора\nзаказать?", detail: "Проверьте, на сколько дней хватит запасов" },
  { page: "analytics", title: "Как меняется\nспрос?", detail: "Сравните заказы, выкупы и возвраты" },
];

function Telegram() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d={telegramPath}
      />
    </svg>
  );
}
function ThemeIcon({ dark }: { dark: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    >
      {dark ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5" />
        </>
      ) : (
        <path d="M20.6 14A9 9 0 0 1 10 3.4 9 9 0 1 0 20.6 14Z" />
      )}
    </svg>
  );
}
const slideDuration = 5000;

function screenUrl(lang: string, index: number) {
  const name = lang + "-" + slides[index].page;
  return new URL(`./screens/${name}.webp`, import.meta.url).href;
}

function Showcase() {
  const lang = useLanguage();
  const [index, select] = useState(0);
  const [visible, setVisible] = useState(false);
  const [displayed, show] = useState(0);
  const slide = slides[displayed];
  const title = t(slide.title);
  const detail = t(slide.detail);
  useEffect(() => {
    const desktop = matchMedia("(min-width: 851px) and (min-height: 461px)");
    const update = () => setVisible(desktop.matches);
    update();
    desktop.addEventListener("change", update);
    return () => desktop.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const image = new Image();
    image.src = screenUrl(lang, index);
    image.decode().then(() => {
      if (cancelled) return;
      show(index);
      const next = new Image();
      next.src = screenUrl(lang, (index + 1) % slides.length);
    }).catch(() => {
      if (!cancelled) select(displayed);
    });
    return () => { cancelled = true; };
  }, [visible, index, lang]);
  useEffect(() => {
    if (!visible || displayed !== index) return;
    const timer = window.setTimeout(() => {
      select(i => (i + 1) % slides.length);
    }, slideDuration);
    return () => window.clearTimeout(timer);
  }, [visible, index, displayed]);

  if (!visible) return null;
  return (
    <aside className="login-showcase">
      <RisingDust />
      <div className="login-poster" key={displayed}>
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>
      <div className="login-live-screen" inert>
        <img key={displayed} src={screenUrl(lang, displayed)} width="3840" height="2880" alt="" />
      </div>
      <div className="login-slide-controls">
        {slides.map((item, i) => (
          <button key={item.page} aria-label={t(item.title).replace("\n", " ")} aria-current={displayed === i}
            className="login-slide-dot" onClick={() => select(i)}>
            <span style={{ animationDuration: slideDuration + "ms" }} />
          </button>
        ))}
      </div>
    </aside>
  );
}

function RetryNotice({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return <p className="login-retry">{t("Слишком много попыток. Вход будет доступен через")}{" "}
    <span role="timer" aria-live="off">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
  </p>;
}

type LoginProps = {
  retryAt: number;
  busy: boolean;
  error: string;
  referral: boolean;
  start: () => void;
  desktop: boolean;
  startQr: () => void;
  botUrl?: string;
  cancel: () => void;
  reopen?: () => void;
};

export function LoginScreen({ busy, retryAt, error, referral, desktop, start, startQr, botUrl, cancel, reopen }: LoginProps) {
  useLanguage();
  const { dark, toggle } = useLoginTheme();
  const waiting = Boolean(reopen);
  return (
    <main className="login-entry">
      <section className="login-signin">
        <header>
          <img width="94" src="/brand/birla-black.svg" alt="Birla" />
          <div className="login-settings">
            <LanguageSelect />
            <Button
              variant="secondary"
              size="icon"
              aria-label={t("Сменить тему")}
              onClick={toggle}
            >
              <ThemeIcon dark={dark} />
            </Button>
          </div>
        </header>
        <div className="login-form" aria-live="polite">
          <h1>{waiting ? t("Подтвердите вход") : t("Войти в Birla")}</h1>
          {!botUrl && <p>{waiting ? t("Откройте чат с ботом Birla в Telegram и подтвердите вход в аккаунт") : t("Управляйте продажами, прибылью и остатками в одном месте")}</p>}
          {referral && <p className="login-referral">{t("Вы перешли по реферальной ссылке. Она действует при создании нового аккаунта.")}</p>}
          {retryAt > 0 && <RetryNotice until={retryAt} />}
          {waiting ? (
            <>
              {botUrl && (
                <div className="login-qr">
                  <TelegramQr value={botUrl} label={t("QR-код для входа через Telegram")} />
                  <small>{t("Отсканируйте код камерой телефона и подтвердите вход в Telegram.")}</small>
                </div>
              )}
              <div role="status">
                <RefreshCw />
                {t("Ждём подтверждения в Telegram")}
              </div>
              <Button variant="secondary" onClick={cancel}>
                {t("Вернуться назад")}
              </Button>
              <Button variant="ghost" className="login-reopen" onClick={reopen}>
                {t("Открыть Telegram")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="primary" size="lg" onClick={start} disabled={retryAt > 0} loading={busy}>
                <Telegram />
                {t("Войти через Telegram")}
              </Button>
              {desktop && (
                <Button variant="secondary" className="login-qr-start" size="lg" onClick={startQr} disabled={busy || retryAt > 0}>
                  {t("Войти по QR-коду")}
                </Button>
              )}
              <small>{t("Впервые в Birla? Создадим аккаунт автоматически при первом входе.")}</small>
            </>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <footer>© 2026 Birla</footer>
      </section>
      <Showcase />
    </main>
  );
}
