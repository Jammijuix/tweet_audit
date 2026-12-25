/* eslint-disable @next/next/no-img-element -- the picture is already small, and there is no image server */
import type { Metadata } from "next";
import css from "@/components/site.module.css";
import { GooFilter, source, StartButton } from "@/components/HomeParts";
import kofi from "@/images/kofi.webp";

export const metadata: Metadata = { title: "Page not found | TweetAudit" };

const FOUND = [
  { tweet: "lol nobody will ever read this", year: "2012" },
  { tweet: "someone fight me right now", year: "2013" },
  { tweet: "New number, call me on 0801 555 0142", year: "2014" },
  { tweet: "Every landlord is a thief. No exceptions", year: "2017" },
];

/** Any address that does not exist. Full page loads, because the home page reads the address when it opens. */
export default function NotFound() {
  return (
    <div className={`${css.page} ${css.lost} ${css.cobalt}`}>
      <GooFilter />
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className={css.logo}>
        <span>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3 4.5H13M3 8H9.5M3 11.5H7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </span>
        TweetAudit
      </a>
      <div aria-hidden="true" className={css.found}>
        {FOUND.map(({ tweet, year }) => (
          <div key={year}>
            <p>{tweet}</p>
            <span>Found from {year}</span>
          </div>
        ))}
      </div>
      <main className={css.lostWords}>
        <p role="img" aria-label="404" className={`${css.big} ${css.number}`}>
          4
          <span className={`${css.face} ${css.marigold}`}>
            <img {...source(kofi)} alt="" fetchPriority="high" />
          </span>
          4
        </p>
        <h1 className={css.title}>We can’t find this page. But we can find your old tweets.</h1>
        <p>TweetAudit reads your X archive and helps you find the ones worth deleting, before someone else does.</p>
        <StartButton look={css.navy} />
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className={css.homeLink}>
          Go to the home page
        </a>
      </main>
    </div>
  );
}
