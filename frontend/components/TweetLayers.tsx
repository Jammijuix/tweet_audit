"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import css from "./site.module.css";

const LAYERS = [
  {
    name: "The words",
    text: "What you actually typed, in any language.",
    look: css.white,
    card: <>Told my boss I had food poisoning so I could go to the beach</>,
  },
  {
    name: "The time",
    text: "When you wrote it, and how old it is now.",
    look: css.pale,
    card: <strong>Jan 17, 2015</strong>,
  },
  {
    name: "The target",
    text: "A friend, a stranger, a boss, or a whole group.",
    look: css.mint,
    card: (
      <>
        Who is it about? <strong>My boss</strong>
      </>
    ),
  },
  {
    name: "The tone",
    text: "Banter stays banter. Real harm does not hide behind a joke.",
    look: css.marigold,
    card: (
      <>
        Joke or serious? <strong>Sounds true</strong>
      </>
    ),
  },
  {
    name: "The verdict",
    text: "One clear reason, so you can decide in seconds.",
    look: css.coral,
    card: (
      <>
        <strong>Work risk</strong> Admits lying to an employer.
      </>
    ),
  },
];

/** One tweet that comes apart as you scroll, to show everything that is looked at. */
export function TweetLayers() {
  const section = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const spread = () => {
      const top = section.current?.getBoundingClientRect().top ?? 0;
      const amount = (window.innerHeight * 0.75 - top) / (window.innerHeight * 0.8);
      section.current?.style.setProperty("--e", Math.min(1, Math.max(0.06, amount)).toFixed(3));
    };
    spread();
    window.addEventListener("scroll", spread, { passive: true });
    window.addEventListener("resize", spread);
    return () => {
      window.removeEventListener("scroll", spread);
      window.removeEventListener("resize", spread);
    };
  }, []);

  return (
    <section ref={section} className={`${css.apart} ${css.cobalt}`}>
      <div className={css.wrap}>
        <h2 className={css.title}>We take every tweet apart.</h2>
        <div className={css.layers}>
          <div aria-hidden="true" className={css.space}>
            <div className={css.pile}>
              {LAYERS.map((layer, i) => (
                <div
                  key={layer.name}
                  data-hot={picked === i}
                  className={`${css.layer} ${layer.look}`}
                  style={{ "--k": LAYERS.length - 1 - i } as CSSProperties}
                >
                  {layer.card}
                </div>
              )).reverse()}
            </div>
          </div>
          <ul className={css.tabs}>
            {LAYERS.map((layer, i) => (
              <li key={layer.name}>
                <button
                  type="button"
                  aria-pressed={picked === i}
                  onClick={() => setPicked(i)}
                  onMouseEnter={() => setPicked(i)}
                >
                  <i aria-hidden="true" className={layer.look} />
                  <span>
                    <strong>{layer.name}</strong>
                    {layer.text}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
