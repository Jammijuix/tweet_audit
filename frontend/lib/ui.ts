/** Shared control styles, matching the home page. Text is 16px on phones, because iPhones zoom in on smaller inputs. */
export const INPUT =
  "w-full h-11 rounded-[14px] border border-[var(--hairline-strong)] bg-[var(--surface-card)] px-3.5 text-base sm:text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] disabled:opacity-40 focus:outline-none focus:border-[var(--accent-fill)] focus:ring-1 focus:ring-[var(--accent-fill)]";

export const PRIMARY_BUTTON =
  "min-h-11 px-5 py-1.5 rounded-full bg-[var(--accent-fill)] hover:bg-[var(--accent-fill-hover)] disabled:opacity-40 disabled:cursor-not-allowed text-[15px] font-bold text-[var(--accent-ink)] inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 active:scale-[0.97] cursor-pointer tabular-nums";

export const SECONDARY_BUTTON =
  "min-h-11 px-4 py-1.5 rounded-full border border-[var(--hairline-strong)] bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed text-[15px] font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 transition-[background-color,transform] duration-150 active:scale-[0.97] cursor-pointer";

export const CARD = "rounded-[24px] border border-[var(--hairline)] bg-[var(--surface-card)]";

export const TITLE = "font-heading font-extrabold tracking-[-0.045em] leading-[1.02] text-[34px] sm:text-[42px] text-balance";
