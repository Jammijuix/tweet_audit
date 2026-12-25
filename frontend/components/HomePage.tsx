"use client";
/* eslint-disable @next/next/no-img-element -- the pictures are already small, and there is no image server */

import { Bricolage_Grotesque, Figtree } from "next/font/google";
import type { StaticImageData } from "next/image";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import amaraNow from "@/images/amara-now.webp";
import amaraThen from "@/images/amara-then.webp";
import kofi from "@/images/kofi.webp";
import lucia from "@/images/lucia.webp";
import mei from "@/images/mei.webp";
import tobi from "@/images/tobi.webp";
import zainab from "@/images/zainab.webp";
import css from "./HomePage.module.css";

const bricolage = Bricolage_Grotesque({ variable: "--font-home-title", subsets: ["latin"], weight: "800" });
const figtree = Figtree({ variable: "--font-home-text", subsets: ["latin"] });

const PEOPLE = [
  {
    name: "Tobi",
    photo: tobi,
    who: "A dad of two",
    year: "2016",
    tweet: "My guy, you play football like a fridge",
    verdict: "Keep",
    why: "Friends joking. An insult is not always an insult.",
    look: css.marigold,
  },
  {
    name: "Zainab",
    photo: zainab,
    who: "Applying for a visa",
    year: "2014",
    tweet: "New number, call me on 0801 555 0142",
    verdict: "Delete",
    why: "Her phone number is still out there for anyone to find.",
    look: css.cobalt,
  },
  {
    name: "Lucia",
    photo: lucia,
    who: "Now a landlord",
    year: "2017",
    tweet: "Every landlord is a thief. No exceptions",
    verdict: "Review",
    why: "It blames a whole group for what some people do.",
    look: css.coral,
  },
  {
    name: "Kofi",
    photo: kofi,
    who: "First job next month",
    year: "2013",
    tweet: "my teacher is actually so dumb. how did they give her a job",
    verdict: "Review",
    why: "Mocks a real person. He was a kid, but a stranger won’t know that.",
    look: css.navy,
  },
  {
    name: "Mei",
    photo: mei,
    who: "Runs a studio",
    year: "2019",
    tweet: "This government has failed us, and I will keep saying it",
    verdict: "Keep",
    why: "It is her opinion, and she is allowed to have one.",
    look: css.mint,
  },
];

const CROWD = [lucia, kofi, zainab, tobi, mei];

const STEPS = [
  {
    title: "Ask X for your archive",
    text: "It is in Settings, under Your account. X can take a day or more to send the .zip file.",
    look: css.pale,
  },
  {
    title: "Say what worries you",
    text: "Work, old drama, bad takes, or your own words. Type it or send a voice note, in any language.",
    look: css.marigold,
  },
  {
    title: "Clean up, worst first",
    text: "You get a short list with a reason for each tweet and a link to it on X. You choose what goes.",
    look: css.cobalt,
  },
];

const QUESTIONS = [
  {
    ask: "Will it delete tweets for me?",
    answer:
      "No. It shows you what to look at and why, with a link to each tweet. You delete it yourself on X, so nothing disappears by accident.",
  },
  {
    ask: "Do I have to give you my X password?",
    answer: "No. You upload the archive file X gives you. TweetAudit never connects to your account.",
  },
  {
    ask: "How do I get my archive?",
    answer:
      "In X, open Settings, then Your account, then Download an archive of your data. X can take a day or more to prepare it.",
  },
  {
    ask: "What if the AI gets one wrong?",
    answer:
      "It can. That is why every flagged tweet comes with a reason, and why you always have the last word.",
  },
];

/** Drops under the main button: left %, size and how far each one falls. */
const DROPS = [
  [9, 20, 22],
  [23, 26, 40],
  [39, 18, 28],
  [52, 30, 50],
  [69, 20, 32],
  [82, 24, 24],
];

const START = 52;
const INTRO_SECONDS = 7;

function wantsCalm(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** What visitors see before they log in. */
export function HomePage() {
  const hero = useRef<HTMLElement>(null);
  const touched = useRef(false);
  const [split, setSplit] = useState(START);
  const [open, setOpen] = useState(0);

  const moveLine = (percent: number) => hero.current?.style.setProperty("--x", `${percent}%`);

  // The line swings by itself at first, so people see there are two Amaras.
  useEffect(() => {
    if (wantsCalm()) return;
    const started = performance.now();
    let frame = requestAnimationFrame(function swing(now) {
      const seconds = (now - started) / 1000;
      if (touched.current || seconds > INTRO_SECONDS) return;
      moveLine(START + Math.sin(seconds * 1.8) * 26 * (1 - seconds / INTRO_SECONDS));
      frame = requestAnimationFrame(swing);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const followMouse = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse") return;
    const box = event.currentTarget.getBoundingClientRect();
    const across = (event.clientX - box.left) / box.width;
    const down = (event.clientY - box.top) / box.height;
    if (down > 0.12) {
      touched.current = true;
      moveLine(Math.min(94, Math.max(6, across * 100)));
    }
    if (wantsCalm()) return;
    event.currentTarget.style.setProperty("--px", String((across - 0.5) * 2));
    event.currentTarget.style.setProperty("--py", String((down - 0.5) * 2));
  };

  return (
    <div id="top" className={`home-page ${css.page} ${bricolage.variable} ${figtree.variable}`}>
      <GooFilter />
      <section ref={hero} onPointerMove={followMouse} className={css.hero}>
        <div aria-hidden="true" className={`${css.half} ${css.marigold}`}>
          <HeroWords />
          <img className={css.amara} {...source(amaraThen)} alt="" fetchPriority="high" />
          <Bubble look={css.then} who="Amara, 2015" label="Work risk">
            Told my boss I had food poisoning so I could go to the beach
          </Bubble>
        </div>
        <div className={`${css.half} ${css.cobalt} ${css.right}`}>
          <HeroWords main />
          <img
            className={css.amara}
            {...source(amaraNow)}
            alt="The same woman twice: as a teenager in braids and headphones holding a phone, and today in a blazer"
            fetchPriority="high"
          />
          <Bubble look={css.now} who="Amara, today" label="Nothing to hide">
            Offer letter signed. First day is Monday
          </Bubble>
        </div>
        <Header />
        <Header copy />
        <div aria-hidden="true" className={css.line}>
          <span className={css.knob}>
            <svg width="30" height="18" viewBox="0 0 30 18" fill="none">
              <path
                d="M9 2L2 9L9 16M21 2L28 9L21 16"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </div>
        <input
          type="range"
          min={4}
          max={96}
          value={split}
          aria-label="Slide between Amara in 2015 and Amara today"
          className={css.slider}
          onChange={(event) => {
            const percent = Number(event.target.value);
            touched.current = true;
            setSplit(percent);
            moveLine(percent);
          }}
        />
        <div className={css.heroButton}>
          <StartButton look={css.navy} />
        </div>
      </section>

      <main>
        <section id="finds" className={`${css.wrap} ${css.gap}`}>
          <div className={css.intro}>
            <h2 className={css.title}>Everyone has one.</h2>
            <p>
              Not every old tweet is a problem. TweetAudit knows a joke between friends from something that could cost
              you.
            </p>
          </div>
          <div className={css.people}>
            {PEOPLE.map((person, i) => (
              <button
                key={person.name}
                type="button"
                className={`${css.person} ${person.look}`}
                aria-expanded={open === i}
                onClick={() => setOpen(i)}
                onMouseEnter={() => setOpen(i)}
              >
                <img {...source(person.photo)} alt="" />
                <span className={css.name}>{person.name}</span>
                <span className={css.card}>
                  <span className={css.cardTop}>
                    <span>{person.who}</span>
                    <span>{person.year}</span>
                  </span>
                  <span className={css.tweet}>{person.tweet}</span>
                  <span className={css.why}>
                    <strong>{person.verdict}.</strong> {person.why}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>

        <section id="how" className={`${css.wrap} ${css.gap}`}>
          <h2 className={css.title}>One file. Three steps.</h2>
          <ol className={css.steps}>
            {STEPS.map((step, i) => (
              <li key={step.title} className={step.look}>
                <span aria-hidden="true" className={css.number}>
                  {i + 1}
                </span>
                <span>
                  <strong>{step.title}</strong>
                  {step.text}
                </span>
              </li>
            ))}
          </ol>
        </section>

        <section className={`${css.wrap} ${css.gap} ${css.privacy}`}>
          <div>
            <h2 className={css.title}>Your tweets stay yours.</h2>
            <p>
              We never save your tweets on our server. An AI service reads the words to check them, and the results stay
              in your own browser. Photos, videos and messages never leave your device.
            </p>
          </div>
          <div>
            {QUESTIONS.map((question) => (
              <details key={question.ask}>
                <summary>
                  {question.ask}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{question.answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className={`${css.ending} ${css.marigold}`}>
          <h2 className={css.title}>Let your timeline catch up.</h2>
          <StartButton look={css.cobalt} />
          <div className={css.crowd}>
            {CROWD.map((photo) => (
              <img key={photo.src} {...source(photo)} alt="" />
            ))}
          </div>
        </section>
      </main>

      <footer className={css.navy}>
        <div className={`${css.wrap} ${css.footer}`}>
          <span>TweetAudit. The people and tweets on this page are made up.</span>
          <span>Not affiliated with X Corp.</span>
        </div>
      </footer>
    </div>
  );
}

/** Sizes are sent along so the page does not jump when a picture arrives. */
function source({ src, width, height }: StaticImageData) {
  return { src, width, height };
}

function HeroWords({ main = false }: { main?: boolean }) {
  const Title = main ? "h1" : "p";
  return (
    <div className={css.words}>
      <Title className={css.title}>
        People change. <br />
        Old tweets don’t.
      </Title>
      <p>
        TweetAudit reads your whole X archive, finds the posts that no longer sound like you, and tells you why.
      </p>
    </div>
  );
}

/** Drawn twice: the copy is the white one that shows on the blue side of the line. */
function Header({ copy = false }: { copy?: boolean }) {
  const tabIndex = copy ? -1 : undefined;
  return (
    <header aria-hidden={copy || undefined} className={`${css.header} ${copy ? `${css.cobalt} ${css.right}` : ""}`}>
      <div className={css.wrap}>
        <a href="#top" tabIndex={tabIndex} className={css.logo}>
          <span>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3 4.5H13M3 8H9.5M3 11.5H7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </span>
          TweetAudit
        </a>
        <nav>
          <a href="#finds" tabIndex={tabIndex} className={css.wide}>
            What it finds
          </a>
          <a href="#how" tabIndex={tabIndex} className={css.wide}>
            How it works
          </a>
          <a href="#login" tabIndex={tabIndex}>
            Log in
          </a>
          <a href="#signup" tabIndex={tabIndex} className={css.signUp}>
            Sign up
          </a>
        </nav>
      </div>
    </header>
  );
}

function Bubble({ look, who, label, children }: { look: string; who: string; label: string; children: string }) {
  return (
    <div className={`${css.bubble} ${look}`}>
      <strong>{who}</strong>
      <p>{children}</p>
      <span>{label}</span>
    </div>
  );
}

function StartButton({ look }: { look: string }) {
  return (
    <a href="#signup" className={css.start}>
      <span aria-hidden="true" className={css.goo}>
        <span className={look} />
        {DROPS.map(([left, size, fall], i) => (
          <i
            key={left}
            className={look}
            style={
              {
                left: `${left}%`,
                width: size,
                height: size,
                "--fall": `${fall}px`,
                animationDelay: `${i * -0.8}s`,
              } as CSSProperties
            }
          />
        ))}
      </span>
      <span className={css.label}>Check my tweets</span>
    </a>
  );
}

/** Melts the button and its drops into one shape. */
function GooFilter() {
  return (
    <svg width="0" height="0" aria-hidden="true" className={css.hidden}>
      <filter id="goo" x="-20%" y="-40%" width="140%" height="260%" colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation="7" />
        <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" />
      </filter>
    </svg>
  );
}
