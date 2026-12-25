import { CARD, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/lib/ui";

interface SeenBeforeNoticeProps {
  /** False when the file was only checked with another "Check my tweets for" option. */
  hasResults: boolean;
  uncheckedCount: number;
  plannedCount: number;
  otherLabel?: string;
  /** Left out when the same button is already showing in the side panel. */
  onCheck?: () => void;
  onClear: () => void;
  onSeeOther: () => void;
}

/** Shown after uploading a file whose tweets were checked before, so nobody pays for them twice. */
export function SeenBeforeNotice({
  hasResults,
  uncheckedCount,
  plannedCount,
  otherLabel,
  onCheck,
  onClear,
  onSeeOther,
}: SeenBeforeNoticeProps) {
  return (
    <section role="status" className={`${CARD} p-5 space-y-3`}>
      <div className="space-y-1">
        <h2 className="text-[17px] font-semibold">You have checked these tweets before</h2>
        <p className="text-[15px] leading-[1.5] text-[var(--text-secondary)]">
          {!hasResults
            ? `Your earlier results are under "${otherLabel}"`
            : uncheckedCount > 0
              ? `Your earlier results are below. ${uncheckedCount.toLocaleString()} ${
                  uncheckedCount === 1 ? "tweet has" : "tweets have"
                } not been checked yet`
              : "Your earlier results are below. There are no new tweets to check"}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {hasResults ? (
          <>
            {onCheck && uncheckedCount > 0 && plannedCount > 0 && (
              <button type="button" onClick={onCheck} className={PRIMARY_BUTTON}>
                Check {plannedCount.toLocaleString()} {plannedCount === 1 ? "tweet" : "tweets"}
              </button>
            )}
            <button type="button" onClick={onClear} className={SECONDARY_BUTTON}>
              Clear and check again
            </button>
          </>
        ) : (
          <button type="button" onClick={onSeeOther} className={SECONDARY_BUTTON}>
            See those results
          </button>
        )}
      </div>
    </section>
  );
}
