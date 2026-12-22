import { pricingCopy as copy } from "./pricing-copy";
import { RisingDust } from "./rising-dust";
import { useEffect, useRef, useState } from "react";
import type { Lang } from "./i18n";
import "./pricing.css";

const basePrice = 250000;
const included = 3;
const extraPrice = 50000;
const maxStores = 30;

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
  const format = new Intl.NumberFormat(lang).format;
  const amount = basePrice + Math.max(0, count - included) * extraPrice;
  return <section className="pricing" id="pricing" aria-labelledby="pricing-title">
    <div className="price-banner">
      <RisingDust />
      <div className="price-offer">
        <h2 id="pricing-title">
          <img className="price-diamond" src={import.meta.env.BASE_URL + "assets/price-diamond.svg"} alt="" width="44" height="44" loading="lazy" />
          {t.title}
        </h2>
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
