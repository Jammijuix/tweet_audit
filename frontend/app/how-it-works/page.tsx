/* eslint-disable @next/next/no-img-element -- the picture is already small, and there is no image server */
import type { Metadata } from "next";
import Link from "next/link";
import { Ending, GooFilter, source } from "@/components/HomeParts";
import { SiteHeader } from "@/components/SiteHeader";
import css from "@/components/site.module.css";
import tobi from "@/images/tobi.webp";

export const metadata: Metadata = {
  title: "How it works | TweetAudit",
  description: "Get your archive from X, say what worries you, and clean up the worst tweets first. Watch it in 40 seconds.",
};

const STEPS = [
  {
    title: "Ask X for your archive",
    text: [
      "On X, open Settings, then Your account, then Download an archive of your data.",
      "X makes a .zip file with everything you ever posted. It can take a day or more, so ask for it today.",
    ],
    look: css.pale,
  },
  {
    title: "Say what worries you",
    text: [
      "Choose the .zip in TweetAudit, then pick a check: your work, old drama, bad takes, or your own words.",
      "You can check every year or only a few.",
    ],
    look: css.marigold,
  },
  {
    title: "Clean up, worst first",
    text: [
      "You get a short list with a reason for each tweet and a link to it on X.",
      "Open it, delete it there, or keep it. Nothing goes unless you do it yourself.",
    ],
    look: css.coral,
  },
];

const PLACES = [
  {
    title: "Your device",
    text: "Opens the .zip. Photos, videos and messages never leave it, and your results are kept in your browser.",
    look: css.mint,
  },
  {
    title: "Our server",
    text: "Passes on the words of your tweets and never saves them. It keeps only totals, such as how many were checked.",
    look: css.pale,
  },
  {
    title: "An AI service",
    text: "Reads the words, decides what could hurt you, and sends back a reason.",
    look: css.marigold,
  },
];

export default function HowItWorks() {
  return (
    <div className={css.page}>
      <GooFilter />
      <SiteHeader current="/how-it-works" />
      <section className={`${css.opening} ${css.cobalt}`}>
        <div className={css.wrap}>
          <div className={css.openingWords}>
            <h1 className={css.title}>One file. Three steps.</h1>
            <p className={css.lead}>
              No X password, and nothing to install. You bring the file X gives you, and TweetAudit does the reading.
            </p>
          </div>
          <img {...source(tobi)} alt="A smiling man with a beard" fetchPriority="high" />
        </div>
      </section>

      <main>
        <section className={`${css.wrap} ${css.gap}`}>
          <h2 className={css.title}>What you do.</h2>
          <ol className={css.rows}>
            {STEPS.map((step, i) => (
              <li key={step.title} className={step.look}>
                <span aria-hidden="true" className={css.number}>
                  {i + 1}
                </span>
                <h3>{step.title}</h3>
                <div>
                  {step.text.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className={`${css.wrap} ${css.gap} ${css.pair}`}>
          {/* Nothing is downloaded until someone presses play. The words are also shown in the picture. */}
          <video
            className={css.video}
            src="/just-say-it.mp4"
            poster="/just-say-it.jpg"
            controls
            playsInline
            preload="none"
            aria-label="Video, 40 seconds: a woman wants to delete everything, and a friend shows her how to ask TweetAudit for only the tweets that worry her"
          />
          <div>
            <h2 className={css.title}>Just tell it.</h2>
            <p className={css.lead}>
              Your worry is probably not on any list. So say it the way you would say it to a friend. Watch how, in 40
              seconds.
            </p>
            <ol className={css.points}>
              <li>
                <strong>Choose Custom</strong>
                Then send a voice note or type, in any language. “Find the arguments I had with strangers, but leave my
                football jokes alone.”
              </li>
              <li>
                <strong>Read the plan</strong>
                TweetAudit writes back what it will look for and what it will leave alone. Wrong? Remove a line or say it
                again.
              </li>
              <li>
                <strong>Start the check</strong>
                Every tweet is read with your plan in mind, so the banter stays and the insult gets flagged.
              </li>
            </ol>
          </div>
        </section>

        <section className={`${css.wrap} ${css.gap} pb-[clamp(80px,10vw,140px)]`}>
          <h2 className={css.title}>Where your tweets go.</h2>
          <div className={css.levels}>
            {PLACES.map((place) => (
              <section key={place.title} className={place.look}>
                <h3>{place.title}</h3>
                <p>{place.text}</p>
              </section>
            ))}
          </div>
          <Link href="/what-it-finds" className={css.more}>
            See what it finds
          </Link>
        </section>

        <Ending>Let your timeline catch up.</Ending>
      </main>
    </div>
  );
}
