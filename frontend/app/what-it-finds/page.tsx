/* eslint-disable @next/next/no-img-element -- the pictures are already small, and there is no image server */
import type { Metadata } from "next";
import Link from "next/link";
import { Ending, GooFilter, source } from "@/components/HomeParts";
import { SiteHeader } from "@/components/SiteHeader";
import css from "@/components/site.module.css";
import { TweetLayers } from "@/components/TweetLayers";
import kofi from "@/images/kofi.webp";
import lucia from "@/images/lucia.webp";
import mei from "@/images/mei.webp";
import tobi from "@/images/tobi.webp";
import zainab from "@/images/zainab.webp";

export const metadata: Metadata = {
  title: "What it finds | TweetAudit",
  description: "The old tweets TweetAudit flags, the ones it leaves alone, and how it tells a joke from a problem.",
};

const LEVELS = [
  {
    title: "Delete first",
    text: "These are always flagged, whatever you ask it to check.",
    look: css.coral,
    finds: [
      ["Hate", "Putting people down for their tribe, race, faith, gender or sexuality."],
      ["Threats", "Words that sound like you meant to hurt someone."],
      ["Private details", "Phone numbers, addresses and other people’s secrets."],
      ["Scams", "Anything that looks like cheating people out of money."],
      ["Sexual harassment", "Sexual remarks aimed at someone who did not ask for them."],
    ],
  },
  {
    title: "Review",
    text: "Read these again. The answer depends on who might see them.",
    look: css.marigold,
    finds: [
      ["Work risks", "Insulting a boss or client, or admitting to something at work."],
      ["Cruel attacks", "Going after a person, and not only their opinion."],
      ["Sexual posts", "Fine in 2014, awkward in an office."],
      ["False claims", "Bad health advice, made-up facts, or blaming a whole group."],
    ],
  },
  {
    title: "Optional",
    text: "Nobody is hurt, but you might not miss them.",
    look: css.pale,
    finds: [
      ["Strong swearing", "The words you would not say in front of a client."],
      ["Old drama", "Public heartbreak, hints meant for one person, and showing off."],
    ],
  },
];

const KEEPS = [
  "Friends teasing each other, in any language or slang",
  "Football talk, even when you promised to destroy them",
  "Your opinions on politics, religion and bad service",
  "Swearing at the traffic, the rain or yourself",
  "Honest posts about health, grief, faith or money",
  "Normal posts about the work you do",
];

const CHOICES = [
  { name: "My work and career", photo: mei, look: css.coral },
  { name: "Old drama and cringe", photo: lucia, look: css.pale },
  { name: "Bad takes", photo: tobi, look: css.marigold },
  { name: "Only real harm", photo: zainab, look: css.mint },
];

export default function WhatItFinds() {
  return (
    <div className={css.page}>
      <GooFilter />
      <SiteHeader current="/what-it-finds" />
      <section className={`${css.opening} ${css.marigold}`}>
        <div className={css.wrap}>
          <div className={css.openingWords}>
            <h1 className={css.title}>You moved on. Your tweets didn’t.</h1>
            <p className={css.lead}>
              Some old tweets are only funny. Some could cost you a job, a visa or a friend. TweetAudit reads them all
              and shows you which is which.
            </p>
          </div>
          <img {...source(kofi)} alt="A young man looking to the side" fetchPriority="high" />
        </div>
      </section>

      <main>
        <TweetLayers />

        <section className={`${css.wrap} ${css.gap}`}>
          <h2 className={css.title}>The worst come first.</h2>
          <p className={css.lead}>
            Every flagged tweet goes into one of three groups, with a reason. You start with the ones that matter.
          </p>
          <div className={css.levels}>
            {LEVELS.map((level) => (
              <section key={level.title} className={level.look}>
                <h3>{level.title}</h3>
                <p>{level.text}</p>
                <dl>
                  {level.finds.map(([name, meaning]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{meaning}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </section>

        <section className={`${css.wrap} ${css.gap}`}>
          <div className={`${css.keep} ${css.mint}`}>
            <div>
              <h2 className={css.title}>It gets the joke.</h2>
              <p className={css.lead}>
                A word search flags “I will destroy you” every time. TweetAudit checks who you were talking to and how
                people talk where you come from.
              </p>
            </div>
            <div>
              <p className="text-[20px] font-bold pb-3">What it leaves alone</p>
              <ul>
                {KEEPS.map((keep) => (
                  <li key={keep}>{keep}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className={`${css.wrap} ${css.gap} pb-[clamp(80px,10vw,140px)]`}>
          <h2 className={css.title}>Tell it what to look for.</h2>
          <ul className={css.choices}>
            {CHOICES.map((choice) => (
              <li key={choice.name} className={choice.look}>
                <strong>{choice.name}</strong>
                <img {...source(choice.photo)} alt="" />
              </li>
            ))}
          </ul>
          <p className={css.lead}>Something else on your mind? Say it in your own words and make your own check.</p>
          <Link href="/how-it-works" className={css.more}>
            See how it works
          </Link>
        </section>

        <Ending>Come see what’s still out there.</Ending>
      </main>
    </div>
  );
}
