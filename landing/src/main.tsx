import { MarketPreview } from "./market";
import { Pricing } from "./pricing";
import { TelegramPreview } from "./telegram";
import { Features } from "./features";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type RefObject } from "react";
import { createRoot } from "react-dom/client";
import type { JiggiconHandle } from "jiggicons-react";
import Earth from "jiggicons-react/icons/earth";
import { Add, CartLink, ChevronDown, DataBarVerticalSearch, Dismiss, Navigation } from "./icons";
import { COPY, LANGS, initialLang, saveLang, type Copy, type Lang } from "./i18n";
import "./style.css";
import "./raised-button.css";
import { Wallet, BoxDismiss, DocumentText, Tag } from "./icons";
import "./problems.css";

/* Birla landing, built 1:1 from the Figma frame "Birla" (node 8131:5636): header, hero, FAQ, footer.
   Icons are animated Jiggicons. */

/* Standalone previews and the integrated site share the same sign-in links. */
const APP_URL = (import.meta.env.VITE_APP_URL || (import.meta.env.DEV ? "http://127.0.0.1:5178" : location.origin)).replace(/\/$/, "");
const guide = (lang: Lang) => import.meta.env.VITE_GUIDE_URL
  ? import.meta.env.VITE_GUIDE_URL.replace(/\/$/, "") + "/" + lang
  : "#start";

function appLink(lang: Lang, shop?: string) {
  const url = new URL(APP_URL + (shop ? "/check" : "/overview"));
  url.searchParams.set("login", "1");
  url.searchParams.set("lang", lang);
  const ref = new URLSearchParams(location.search).get("ref");
  if (ref) url.searchParams.set("ref", ref);
  if (shop) url.searchParams.set("shop", shop);
  return url.href;
}

/* Current language and its copy, set by the language menu in the header. */
const LangContext = createContext<{ lang: Lang; t: Copy; setLang: (l: Lang) => void }>({ lang: "en", t: COPY.en, setLang: () => {} });
const useT = () => useContext(LangContext).t;

const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/* Plays an icon's motion when the whole control is hovered or focused, not only the icon itself. */
function useIconPlay() {
  const ref = useRef<JiggiconHandle>(null);
  const play = () => { if (!reduceMotion()) ref.current?.play(); };
  return { ref, bind: { onMouseEnter: play, onFocus: play } };
}

// Observe individual rows on long sections so they also enter progressively on phones.
const revealTargets = [
  ".seller-problems h2", ".seller-problems li",
  ".features h2", ".feature-list",
  ".getting-started h2", ".getting-started li", ".getting-started .head-btn",
  ".forecast-intro", ".forecast-stage", ".tg-preview",
  ".market-preview > *", ".price-banner", ".price-features h3", ".price-features li",
  ".faq h2", ".faq-list details", ".faq-more", ".footer > *",
].join(",");

function useScrollReveals(lang: Lang) {
  useLayoutEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const targets = document.querySelectorAll<HTMLElement>(revealTargets);
    const observer = new IntersectionObserver(entries => {
      const entering = entries.filter(entry => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      entering.forEach(({target}, index) => {
        observer.unobserve(target);
        const el = target as HTMLElement;
        el.dataset.reveal = "shown";
        if (motion.matches || el.matches(":focus-within")) return;
        el.animate([
          { opacity: 0, translate: "0 16px" },
          { opacity: 1, translate: "0 0" },
        ], {
          id: "scroll-enter",
          duration: 480,
          delay: Math.min(index, 4) * 55,
          easing: "cubic-bezier(.22,.75,.25,1)",
          fill: "backwards",
        });
      });
    });
    for (const el of targets) {
      if (el.dataset.reveal === "shown") continue;
      el.dataset.reveal = "pending";
      observer.observe(el);
    }
    const cancelReveal = (el: Element) => {
      for (const animation of el.getAnimations()) {
        if (animation.id === "scroll-enter") animation.cancel();
      }
    };
    const onFocus = (event: FocusEvent) => {
      const el = event.target instanceof Element && event.target.closest("[data-reveal]");
      if (!el) return;
      observer.unobserve(el);
      el.setAttribute("data-reveal", "shown");
      cancelReveal(el);
    };
    const onMotionChange = () => {
      if (motion.matches) targets.forEach(cancelReveal);
    };
    document.addEventListener("focusin", onFocus);
    motion.addEventListener("change", onMotionChange);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", onFocus);
      motion.removeEventListener("change", onMotionChange);
    };
  }, [lang]);
}

/* Straightens the cabinet as the page scrolls: --k goes from 1 at the top to 0.4 one viewport down.
   The variable is written straight onto the cabinet (no React re-render per frame), and the scroll
   listener only runs while the hero is on screen. */
function useCabinetTilt() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduceMotion()) return;
    let frame = 0;
    let last = -1;
    const update = () => {
      frame = 0;
      const k = 1 - Math.min(1, Math.max(0, scrollY / innerHeight)) * 0.6;
      const rounded = Math.round(k * 1000) / 1000;
      if (rounded !== last) { last = rounded; el.style.setProperty("--k", String(rounded)); }
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { addEventListener("scroll", onScroll, { passive: true }); update(); }
      else removeEventListener("scroll", onScroll);
    });
    io.observe(el);
    return () => { io.disconnect(); removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, []);
  return ref;
}

function NavLink({ href,label, icon }: { href: string; label: string; icon?: "external" | "more" }) {
  return (
    <a href={href} className={icon ? "nav-with-icon" : undefined}>
      {label}
      {icon === "external" && <img className="nav-icon" src={import.meta.env.BASE_URL+"assets/icon-external.svg"} alt="" width={18} height={18} />}
      {icon === "more" && <img className="nav-icon" src={import.meta.env.BASE_URL+"assets/icon-chevron-down.svg"} alt="" width={18} height={18} />}
    </a>
  );
}

/* Language menu on the globe button: English, Russian, Uzbek. Closes on choice, outside click or Escape. */
function LangMenu() {
  const { lang, t, setLang } = useContext(LangContext);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", onDown);
    addEventListener("keydown", onKey);
    return () => { removeEventListener("pointerdown", onDown); removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className="lang-wrap" ref={ref}>
      <button type="button" className="lang" aria-label={t.language} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Earth variant="solid" animate="none" size={24} aria-hidden="true" />
      </button>
      {open && (
        <ul className="lang-menu" aria-label={t.language}>
          {LANGS.map(([code, name]) => (
            <li key={code}>
              <button type="button" lang={code} aria-current={code === lang} onClick={() => { setLang(code); setOpen(false); }}>{code === "ru" && lang !== "ru" ? (lang === "en" ? "Russian" : "Ruscha") : name}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* Burger menu for tablets and phones (≤900px), where the header has no room for the navigation.
   Holds the same links as the desktop nav, the video button and, on phones, the language choice.
   Closes on a link, outside click or Escape. */
function MobileMenu() {
  const { lang, t, setLang } = useContext(LangContext);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onResize = () => { if (innerWidth > 900) setOpen(false); };
    addEventListener("pointerdown", onDown);
    addEventListener("keydown", onKey);
    addEventListener("resize", onResize);
    return () => { removeEventListener("pointerdown", onDown); removeEventListener("keydown", onKey); removeEventListener("resize", onResize); };
  }, [open]);
  const close = () => setOpen(false);
  return (
    <div className="burger-wrap" ref={ref}>
      <button type="button" className="burger" aria-label={open ? t.closeMenu : t.menu} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen(!open)}>
        {open ? <Dismiss variant="solid" size={24} aria-hidden="true" /> : <Navigation variant="solid" size={24} aria-hidden="true" />}
      </button>
      {open && (
        <div className="mobile-menu" id="mobile-menu">
          <nav className="mobile-nav" aria-label={t.menu}>
            <a href={guide(lang)} onClick={close}>{t.nav.guide}</a>
            <a href="#faq" onClick={close}>{t.faqTitle}</a>
            <a href="#audit" onClick={close}>{t.analyse}</a>
          </nav>
          <a className="mobile-video" href={appLink(lang)} onClick={close}>{t.video}</a>
          <div className="mobile-langs" role="group" aria-label={t.language}>
            {LANGS.map(([code, name]) => (
              <button key={code} type="button" lang={code} aria-pressed={code === lang} onClick={() => { setLang(code); close(); }}>{code === "ru" && lang !== "ru" ? (lang === "en" ? "Russian" : "Ruscha") : name}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* Header (8131:5781) */
function Header() {
  const {lang,t} = useContext(LangContext);
  const [floating, setFloating] = useState(() => window.scrollY > 24);
  useEffect(() => {
    const update = () => setFloating(window.scrollY > 24);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  return (
    <header className={floating ? "header is-floating" : "header"}>
      <div className="header-inner">
        <a href="#top" className="logo" aria-label="Birla">
          <img src={import.meta.env.BASE_URL+"assets/birla-white.svg"} alt="" width={100} height={36} />
        </a>
        <nav className="nav" aria-label="Main">
          <NavLink href={guide(lang)} label={t.nav.guide} icon="external" />
          <NavLink href="#faq" label={t.faqTitle} />
        </nav>
        <div className="header-actions">
          <LangMenu />
          <div className="header-buttons">
            <a className="head-btn ghost" href={appLink(lang)}>{t.video}</a>
            <a className={floating ? "head-btn demo-secondary" : "head-btn solid"} href="#audit">{t.analyse}</a>
          </div>
          <MobileMenu />
        </div>
      </div>
    </header>
  );
}

/* Store link form (8131:5765). The hero form and the pinned copy at the bottom share one value. */
type StoreValue = { value: string; setValue: (v: string) => void };

function StoreForm({ value, setValue }: StoreValue) {
  const {lang,t} = useContext(LangContext);
  const [error, setError] = useState(false);
  const store = useRef<JiggiconHandle>(null);
  const submitIcon = useIconPlay();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) { setError(true); return; }
    location.href = appLink(lang, value.trim());
  };
  return (
    <form className="store-form" onSubmit={submit} noValidate>
      <div className="store-box">
        <label className="store-field">
          <CartLink ref={store} variant="solid" size={24} className="store-icon" aria-hidden="true" />
          <span className="sr-only">{t.storeLabel}</span>
          <input
            value={value}
            onChange={(e) => { setValue(e.target.value); setError(false); }}
            onFocus={() => { if (!reduceMotion()) store.current?.play(); }}
            placeholder={t.storeLabel}
            autoComplete="off"
            maxLength={300}
            aria-invalid={error}
          />
        </label>
        <button type="submit" className="store-submit raised-btn" {...submitIcon.bind}>
          <DataBarVerticalSearch ref={submitIcon.ref} variant="solid" size={24} aria-hidden="true" />
          {t.analyse}
        </button>
      </div>
      {error && <p className="store-error" role="alert">{t.storeError}</p>}
    </form>
  );
}

/* Hero: canvas (8131:5751) + section (8131:5753). The cabinet straightens a little as you scroll past it. */
function Hero({ store, formRef }: { store: StoreValue; formRef: RefObject<HTMLDivElement | null> }) {
  const {lang,t} = useContext(LangContext);
  const cabinet = useCabinetTilt();
  return (
    <section className="hero">
      <div className="hero-canvas" aria-hidden="true" />
      <div className="hero-copy">
        <a href="#audit" className="chip rise" style={{ "--d": 0 } as CSSProperties}>
          <span className="chip-tag">{t.chipTag}</span>
          <span className="chip-text">{t.chip}</span>
        </a>
        <h1 lang={lang}>
          <span className="rise" style={{ "--d": 1 } as CSSProperties}>{t.h1[0]}{t.h1.length === 3 && <><br />{t.h1[1]}</>}</span>
          <span className="h1-soft rise" style={{ "--d": 2 } as CSSProperties}>{t.h1[t.h1.length - 1]}</span>
        </h1>
        <p className="hero-sub rise" style={{ "--d": 3 } as CSSProperties}>{t.sub}</p>
        <div className="form-rise rise" style={{ "--d": 4 } as CSSProperties} id="audit" ref={formRef}><StoreForm {...store} /></div>
      </div>
      <div className="cabinet-rise">
        <div className="cabinet" ref={cabinet}>
          <img src={import.meta.env.BASE_URL+"assets/hero-cabinet.png"} alt={t.cabinetAlt} width={3418} height={2058} decoding="async" fetchPriority="high" />
        </div>
      </div>
    </section>
  );
}

const problemIcons = { profit: Wallet, stock: BoxDismiss, reports: DocumentText, competitors: Tag };

function Problem({ kind }: { kind: keyof typeof problemIcons }) {
  const [title, details] = useT().problems[kind];
  const Icon = problemIcons[kind];
  const { ref, bind } = useIconPlay();
  return (
    <li {...bind}>
      <Icon ref={ref} variant="solid" animate="none" size={36} aria-hidden="true" />
      <h3>{title}</h3>
      <p>{details}</p>
    </li>
  );
}

function SellerProblems() {
  const t = useT();
  return (
    <section className="seller-problems" id="problems" aria-labelledby="problems-title">
      <h2 id="problems-title">{t.problems.title}</h2>
      <ul>
        <Problem kind="profit" />
        <Problem kind="stock" />
        <Problem kind="reports" />
        <Problem kind="competitors" />
      </ul>
    </section>
  );
}

function GettingStarted() {
  const {t} = useContext(LangContext); const {start} = t;
  return <section className="getting-started" id="start" aria-labelledby="start-title">
    <h2 id="start-title">{start.title}</h2>
    <ol>
      {start.steps.map(([title, text], index) => <li key={title}>
        <span aria-hidden="true">{index + 1}</span>
        <h3>{title}</h3>
        <p>{text}</p>
      </li>)}
    </ol>
    <a className="head-btn" href="#audit">{t.analyse}</a>
  </section>;
}

function ForecastPreview() {
  const {lang, t: {forecast}} = useContext(LangContext);
  const [selected, setSelected] = useState<"forecast" | "advice">("forecast");
  return <section id="forecast" className="forecast-preview" aria-labelledby="forecast-title">
    <div className="forecast-panels">
      <div className="forecast-intro">
        <div className="forecast-switch" role="group" aria-labelledby="forecast-title">
          {(["forecast", "advice"] as const).map(name =>
            <button key={name} type="button" aria-pressed={selected === name}
              onClick={() => setSelected(name)}>{forecast.views[name][0]}</button>
          )}
        </div>
        <h2 id="forecast-title">{forecast.title}</h2>
        <p aria-live="polite">{forecast.views[selected][1]}</p>
      </div>
      <div className="forecast-stage">
        <img key={selected} loading="lazy" src={import.meta.env.BASE_URL+"assets/features/"+lang+"-"+selected+".webp"}
          alt={selected === "forecast" ? forecast.chart : forecast.advice}
          width={selected === "forecast" ? 680 : 476} height={selected === "forecast" ? 393 : 412} />
      </div>
    </div>
  </section>;
}

/* FAQ (8131:5639). The design has the questions only; the answers describe the product as it works today. */
function Question({ q, a }: { q: string; a: string }) {
  const { ref, bind } = useIconPlay();
  return (
    <details>
      <summary {...bind}>
        <h3>{q}</h3>
        <Add ref={ref} className="faq-plus" variant="solid" size={24} aria-hidden="true" />
      </summary>
      <p>{a}</p>
    </details>
  );
}

function Faq() {
  const t = useT();
  const more = useIconPlay();
  return (
    <section className="faq" id="faq">
      <div className="faq-inner">
        <h2>{t.faqTitle}</h2>
        <div className="faq-list">
          {t.faq.map(([q, a]) => <Question key={q} q={q} a={a} />)}
          <a className="faq-more" href="#top" {...more.bind}>
            {t.analyse} <ChevronDown ref={more.ref} className="faq-more-icon" variant="solid" size={20} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}

/* Footer (8131:5692) */
function Footer() {
  const {lang,t} = useContext(LangContext);
  return (
    <footer className="footer">
      <div className="legal">
        <p>{t.legal[0]}</p>
        <p>{t.legal[1]}</p>
      </div>
      <div className="footer-grid">
        <img className="footer-logo" src={import.meta.env.BASE_URL+"assets/birla-ink.svg"} alt="Birla" width={100} height={36} />
        <div className="footer-col"><a href={guide(lang)}>{t.nav.guide}</a><a href="#faq">{t.faqTitle}</a></div>
        <div className="footer-col"><a href={appLink(lang)}>{t.video}</a><a href="#top">{t.analyse}</a></div>
        <span className="footer-copy">© 2026</span>
      </div>
    </footer>
  );
}

/* Stop promoting store analysis when the product search and pricing take over. */
function PinnedForm({ store, formRef }: { store: StoreValue; formRef: RefObject<HTMLDivElement | null> }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const heroForm = formRef.current;
    const main = heroForm?.closest("main");
    if (!heroForm || !main) return;
    const update = () => {
      const market = main.querySelector("#market");
      setShown(heroForm.getBoundingClientRect().bottom <= 0 &&
        !!market && market.getBoundingClientRect().top > window.innerHeight);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(main);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [formRef]);
  return (
    <div className={`pinned-form${shown ? " is-shown" : ""}`} inert={!shown} aria-hidden={!shown}>
      <StoreForm {...store} />
    </div>
  );
}

function Landing() {
  useEffect(() => {
    const focusStore = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('a[href="#audit"]') || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      const field = document.querySelector<HTMLInputElement>("#audit input");
      field?.scrollIntoView({ block: "center", behavior: reduceMotion() ? "instant" : "smooth" });
      field?.focus({preventScroll:true});
    };
    document.addEventListener("click", focusStore);
    return () => document.removeEventListener("click", focusStore);
  }, []);
  useEffect(() => {
    if (["#forecast", "#market", "#pricing"].includes(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" });
  }, []);
  const [lang, setLangState] = useState<Lang>(initialLang);
  useScrollReveals(lang);
  const t = COPY[lang];
  const setLang = (l: Lang) => { setLangState(l); saveLang(l); };
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.title;
  }, [lang, t]);
  const [value, setValue] = useState("");
  const store = { value, setValue };
  const formRef = useRef<HTMLDivElement>(null);
  return (
    <LangContext.Provider value={{ lang, t, setLang }}>
    <div className="page" id="top">
      <Header />
      <main>
        <Hero store={store} formRef={formRef} />
        <SellerProblems />
        <Features lang={lang} />
        <GettingStarted />
        <ForecastPreview />
        <TelegramPreview lang={lang} />
        <MarketPreview key={lang} lang={lang} />
        <Pricing lang={lang} href="#audit" />
        <Faq />
      </main>
      <Footer />
      <PinnedForm store={store} formRef={formRef} />
    </div>
    </LangContext.Provider>
  );
}

createRoot(document.getElementById("root")!).render(<Landing />);
