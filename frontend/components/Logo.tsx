export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="h-6 w-6 rounded-[6px] bg-[var(--accent-fill)] text-[var(--accent-ink)] flex items-center justify-center shrink-0">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3 4.5H13M3 8H9.5M3 11.5H7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </span>
      <span className="text-[15px] font-medium tracking-[-0.01em]">TweetAudit</span>
    </span>
  );
}
