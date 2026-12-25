"use client";

import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { apiJson, type AiAccount } from "@/lib/api";
import { formatTweetDate } from "@/lib/archivePreview";
import { CARD, INPUT, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/lib/ui";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const KINDS: Record<string, string> = { scan: "Scans", custom: "Custom wishes", voice: "Voice notes", test: "Your tests" };

export function money(usd: number): string {
  return usd > 0 && usd < 0.01 ? "<$0.01" : `${usd < 0 ? "-" : ""}$${Math.abs(usd).toFixed(2)}`;
}

function lasts(ai: AiAccount): string {
  if (ai.days_left === null) return "";
  if (ai.days_left < 1) return "less than a day at this pace";
  if (ai.days_left > 365) return "over a year at this pace";
  const days = Math.floor(ai.days_left);
  return `about ${days} ${days === 1 ? "day" : "days"} at this pace`;
}

function warning(ai: AiAccount): string {
  if (ai.problem === "Out of credit" || ai.credit_level === "empty") return `${ai.label} is out of credit. Add more now`;
  if (ai.problem === "Key refused") return `${ai.label} refused its key. Check it in your settings`;
  if (ai.credit_level === "low") {
    return `Add credit to ${ai.label} soon. ${money(ai.credit_left_usd ?? 0)} is left${lasts(ai) ? `, ${lasts(ai)}` : ""}`;
  }
  return "";
}

/** What each AI costs and how much credit it has left, with a warning before it runs out. */
export function AiSpending({ ais, onChange }: { ais: AiAccount[]; onChange: (ais: AiAccount[]) => void }) {
  const warnings = ais.filter((ai) => ai.in_use).map(warning).filter(Boolean);
  return (
    <>
      {warnings.length > 0 && (
        <div
          role="alert"
          className="rounded-[24px] border border-[var(--negative)]/25 bg-[var(--negative)]/10 px-4 py-3 text-[15px] flex items-start gap-2.5"
        >
          <AlertCircle className="h-4 w-4 text-[var(--negative)] shrink-0 mt-0.5" strokeWidth={1.5} />
          <ul className="space-y-1 min-w-0">
            {warnings.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <div className={CARD}>
        <h2 className="text-[16px] font-semibold px-4 pt-3.5 pb-2">AI spending</h2>
        {ais.map((ai) => (
          <AiRow key={ai.provider} ai={ai} onChange={onChange} />
        ))}
      </div>
    </>
  );
}

function AiRow({ ai, onChange }: { ai: AiAccount; onChange: (ais: AiAccount[]) => void }) {
  const [draft, setDraft] = useState<string | null>(null); // null when not editing
  const [error, setError] = useState("");
  const kinds = Object.entries(ai.kinds).filter(([, cost]) => cost > 0);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = (draft ?? "").replace(/[$,\s]/g, "");
    if (!Number.isFinite(Number(text))) {
      setError("Type a number, such as 4.25");
      return;
    }
    try {
      const reply = await apiJson<{ ais: AiAccount[] }>("/api/admin/credit", "PUT", {
        provider: ai.provider,
        amount_usd: text === "" ? null : Math.max(0, Number(text)),
      });
      setDraft(null);
      setError("");
      onChange(reply.ais);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="border-t border-[var(--hairline)] px-4 py-3 text-[15px] grid gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0 space-y-0.5">
        <p>
          <span className="font-semibold">{ai.label}</span>
          <span className="text-[var(--text-muted)]">{` ${ai.models.join(", ")}`}</span>
        </p>
        <p className="tabular-nums text-[var(--text-secondary)]">
          {money(ai.cost_usd)} in total, {money(ai.week_cost_usd)} in the last 7 days,{" "}
          {compact.format(ai.input_tokens + ai.output_tokens)} tokens
        </p>
        {kinds.length > 1 && (
          <p className="text-[13px] text-[var(--text-muted)] tabular-nums">
            {kinds.map(([kind, cost]) => `${KINDS[kind] ?? kind} ${money(cost)}`).join(" · ")}
          </p>
        )}
        {ai.unpriced_calls > 0 && (
          <p className="text-[13px] text-[var(--text-muted)]">Some calls have no known price, so the real cost is higher</p>
        )}
        {ai.problem && <p className="text-[13px] text-[var(--negative)]">{ai.problem} the last time it was used</p>}
      </div>
      {draft === null ? (
        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1">
          <p className="tabular-nums sm:text-right">
            {ai.credit_left_usd === null ? (
              <span className="text-[var(--text-muted)]">Credit not set</span>
            ) : (
              <>
                <span className={ai.credit_level === "ok" ? "font-semibold" : "font-semibold text-[var(--negative)]"}>
                  About {money(ai.credit_left_usd)} left
                </span>
                <span className="block text-[13px] text-[var(--text-muted)]">
                  {lasts(ai) || (ai.credit_set_at ? `set ${formatTweetDate(ai.credit_set_at)}` : "")}
                </span>
              </>
            )}
          </p>
          <button
            type="button"
            aria-label={`Update ${ai.label} credit`}
            onClick={() => {
              setDraft("");
              setError("");
            }}
            className="text-[13px] underline underline-offset-4 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Update credit
          </button>
        </div>
      ) : (
        <form onSubmit={save} className="sm:w-[280px] space-y-1.5">
          <div className="flex gap-2">
            <input
              autoFocus
              inputMode="decimal"
              aria-label={`${ai.label} balance in dollars`}
              placeholder="4.25"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className={`${INPUT} min-w-0`}
            />
            <button type="submit" className={PRIMARY_BUTTON}>
              Save
            </button>
            <button type="button" onClick={() => setDraft(null)} className={SECONDARY_BUTTON}>
              Cancel
            </button>
          </div>
          <p role="status" className={`text-[13px] ${error ? "text-[var(--negative)]" : "text-[var(--text-muted)]"}`}>
            {error || `Copy the balance from ${ai.label}'s billing page`}
          </p>
        </form>
      )}
    </div>
  );
}
