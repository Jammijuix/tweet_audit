/* eslint-disable @next/next/no-img-element -- the pictures are already small, and there is no image server */
/** Pieces shared by the pages for visitors. */
import type { StaticImageData } from "next/image";
import type { CSSProperties, ReactNode } from "react";
import kofi from "@/images/kofi.webp";
import lucia from "@/images/lucia.webp";
import mei from "@/images/mei.webp";
import tobi from "@/images/tobi.webp";
import zainab from "@/images/zainab.webp";
import css from "./site.module.css";

/** Drops under the main button: left %, size and how far each one falls. */
const DROPS = [
  [9, 20, 22],
  [23, 26, 40],
  [39, 18, 28],
  [52, 30, 50],
  [69, 20, 32],
  [82, 24, 24],
];

/** Sizes are sent along so the page does not jump when a picture arrives. */
export function source({ src, width, height }: StaticImageData) {
  return { src, width, height };
}

/** Opens sign up from any page. */
export function StartButton({ look }: { look: string }) {
  return (
    // eslint-disable-next-line @next/next/no-html-link-for-pages
    <a href="/#signup" className={css.start}>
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
export function GooFilter() {
  return (
    <svg width="0" height="0" aria-hidden="true" className={css.hidden}>
      <filter id="goo" x="-20%" y="-40%" width="140%" height="260%" colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation="7" />
        <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" />
      </filter>
    </svg>
  );
}

const CROWD = [lucia, kofi, zainab, tobi, mei];

/** The last screen of every page, with the main button. */
export function Ending({ children }: { children: ReactNode }) {
  return (
    <>
      <section className={`${css.ending} ${css.marigold}`}>
        <h2 className={css.title}>{children}</h2>
        <StartButton look={css.cobalt} />
        <div className={css.crowd}>
          {CROWD.map((photo) => (
            <img key={photo.src} {...source(photo)} alt="" />
          ))}
        </div>
      </section>
      <footer className={css.navy}>
        <div className={`${css.wrap} ${css.footer}`}>
          <span>TweetAudit. The people and tweets on this page are made up.</span>
          <span>Not affiliated with X Corp.</span>
        </div>
      </footer>
    </>
  );
}
