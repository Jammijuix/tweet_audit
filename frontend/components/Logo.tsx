export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 sm:gap-2.5">
      <span className="h-[30px] w-[30px] rounded-[9px] bg-[#14204a] dark:bg-[#ffb400] text-[#ffb400] dark:text-[#14204a] flex items-center justify-center shrink-0">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3 4.5H13M3 8H9.5M3 11.5H7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </span>
      <span className="max-[359px]:sr-only text-[17px] sm:text-[18px] font-bold">TweetAudit</span>
    </span>
  );
}
