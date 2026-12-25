"use client";

import Link from "next/link";
import { Menu } from "lucide-react";
import { useIsMember } from "@/lib/member";
import { Logo } from "./Logo";
import { ThemeButton } from "./ThemeButton";

const PAGES = [
  { href: "/what-it-finds", label: "What it finds" },
  { href: "/how-it-works", label: "How it works" },
];
// Full page loads, because the home page reads the part after "#" when it opens.
const HOME = "/";
const LOG_IN = "/#login";
const SIGN_UP = "/#signup";

const LINK =
  "min-h-11 px-3 rounded-full inline-flex items-center whitespace-nowrap text-[16px] font-semibold hover:bg-[var(--surface-hover)] transition-colors duration-150";

/** Stays at the top of every page for visitors while the rest scrolls. */
export function SiteHeader({ current }: { current?: string }) {
  const isMember = useIsMember();
  return (
    <header className="fixed inset-x-0 top-0 z-30 px-3 sm:px-6 pt-3 pointer-events-none text-[var(--text-primary)]">
      <div className="pointer-events-auto max-w-[1152px] mx-auto h-[60px] rounded-full bg-[var(--surface-card)] shadow-[0_8px_28px_rgb(10_20_70/0.18)] pl-2 sm:pl-3 pr-2 flex items-center justify-between gap-1">
        <a href={HOME} className="min-h-11 pl-1 sm:pr-2 rounded-full inline-flex items-center">
          <Logo />
        </a>
        <nav aria-label="Main" className="flex items-center gap-0.5 sm:gap-1">
          {PAGES.map((page) => (
            <Link
              key={page.href}
              href={page.href}
              aria-current={current === page.href ? "page" : undefined}
              className={`${LINK} max-md:hidden aria-[current]:bg-[var(--surface-hover)]`}
            >
              {page.label}
            </Link>
          ))}
          <span className="max-md:hidden">
            <ThemeButton />
          </span>
          {!isMember && (
            <a href={LOG_IN} className={`${LINK} max-md:px-1.5`}>
              Log in
            </a>
          )}
          <a
            href={isMember ? HOME : SIGN_UP}
            className="min-h-11 px-4 sm:px-5 rounded-full inline-flex items-center whitespace-nowrap text-[16px] font-bold bg-[#14204a] text-white dark:bg-[#ffb400] dark:text-[#14204a]"
          >
            {isMember ? "My tweets" : "Sign up"}
          </a>
          <details
            className="md:hidden relative"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }}
          >
            <summary
              aria-label="Menu"
              className="h-11 w-11 rounded-full flex items-center justify-center list-none [&::-webkit-details-marker]:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" strokeWidth={2} />
            </summary>
            <div
              tabIndex={-1}
              className="absolute right-0 top-[56px] w-[220px] p-2 rounded-[24px] bg-[var(--surface-card)] shadow-[0_16px_44px_rgb(10_20_70/0.28)] flex flex-col"
            >
              {PAGES.map((page) => (
                <Link key={page.href} href={page.href} className={LINK}>
                  {page.label}
                </Link>
              ))}
              <span className="flex items-center justify-between pl-3 text-[16px] font-semibold">
                Theme
                <ThemeButton />
              </span>
            </div>
          </details>
        </nav>
      </div>
    </header>
  );
}
