/** Shared control styles. Text is 16px on phones, because iPhones zoom in on smaller inputs. */
export const INPUT =
  "w-full h-10 rounded-[8px] border border-[var(--hairline-strong)] bg-[var(--surface-card)] px-3 text-base sm:text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] disabled:opacity-40 focus:outline-none focus:border-[var(--text-secondary)]";

export const PRIMARY_BUTTON =
  "h-10 px-4 rounded-[8px] bg-[var(--accent-fill)] hover:bg-[var(--accent-fill-hover)] disabled:opacity-40 disabled:cursor-not-allowed text-[13px] font-medium text-[var(--accent-ink)] inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer tabular-nums";

export const SECONDARY_BUTTON =
  "h-10 px-3.5 rounded-[8px] border border-[var(--hairline-strong)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] disabled:opacity-40 disabled:cursor-not-allowed text-[13px] text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer";

export const CARD = "rounded-[12px] border border-[var(--hairline)] bg-[var(--surface-card)]";
