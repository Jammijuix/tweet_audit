"use client";
/* eslint-disable @next/next/no-img-element -- the pictures are already small, and there is no image server */

import Link from "next/link";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import amaraNow from "@/images/amara-now.webp";
import amaraThen from "@/images/amara-then.webp";
import kofi from "@/images/kofi.webp";
import lucia from "@/images/lucia.webp";
import mei from "@/images/mei.webp";
import tobi from "@/images/tobi.webp";
import zainab from "@/images/zainab.webp";
import css from "./site.module.css";
import { Ending, GooFilter, source, StartButton } from "./HomeParts";
import { SiteHeader } from "./SiteHeader";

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

/** Heights of the voice note's bars. */
const WAVE = [14, 26, 44, 30, 52, 38, 20, 46, 58, 34, 22, 40, 54, 28, 16, 36, 48, 24, 12, 30, 42, 20, 10];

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
    <div id="top" className={`home-page ${css.page}`}>
      <GooFilter />
      <SiteHeader />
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
        <section className={`${css.wrap} ${css.gap}`}>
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
          <Link href="/what-it-finds" className={css.more}>
            See what it finds
          </Link>
        </section>

        <section className={`${css.wrap} ${css.gap}`}>
          <div className={`${css.stat} ${css.coral}`}>
            <p className={css.number}>47%</p>
            <div>
              <h2 className={css.title}>Your tweets meet people before you do.</h2>
              <p className={css.lead}>
                Nearly half of hiring managers in a US survey turned someone down, or thought hard about it, over
                something they saw on social media in the past year.
              </p>
              <p className={css.small}>
                <a href="https://softwarefinder.com/resources/hiring-managers-social-media-recruiting-screening">
                  Software Finder
                </a>{" "}
                asked 805 people in September and October 2026.
              </p>
            </div>
          </div>
        </section>

        <section className={`${css.wrap} ${css.gap} ${css.pair}`}>
          <div className={`${css.portrait} ${css.marigold}`}>
            <img {...source(zainab)} alt="A smiling woman in a headscarf and glasses" />
          </div>
          <div>
            <h2 className={css.title}>Or just say it.</h2>
            <p className={css.quote}>
              “I am applying for a visa. Show me anything a stranger could misunderstand.”
            </p>
            <div aria-hidden="true" className={css.wave}>
              {WAVE.map((height, i) => (
                <i key={i} style={{ height, animationDelay: `-${((i * 37) % 90) / 60}s` }} />
              ))}
            </div>
            <p className={css.lead}>
              Send a voice note or type it, in any language. It becomes your own check, and every tweet is read with
              that in mind.
            </p>
            <Link href="/how-it-works" className={css.more}>
              See how it works
            </Link>
          </div>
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

        <Ending>Read them before someone else does.</Ending>
      </main>
    </div>
  );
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

function Bubble({ look, who, label, children }: { look: string; who: string; label: string; children: string }) {
  return (
    <div className={`${css.bubble} ${look}`}>
      <strong>{who}</strong>
      <p>{children}</p>
      <span>{label}</span>
    </div>
  );
}
