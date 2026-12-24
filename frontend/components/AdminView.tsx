"use client";

import { useEffect, useMemo, useState } from "react";
import { apiJson, type AdminOverview } from "@/lib/api";
import { formatTweetDate } from "@/lib/archivePreview";
import { CARD } from "@/lib/ui";
import { AiSpending, money } from "./AiSpending";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en");
const DAY_MS = 86_400_000;

export function AdminView({ onRefreshMe }: { onRefreshMe: () => Promise<void> }) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiJson<AdminOverview>("/api/admin/overview")
      .then(setData)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  if (!data) {
    return (
      <p role="status" className="text-[13px] text-[var(--text-secondary)]">
        {error || "Loading"}
      </p>
    );
  }
  const t = data.totals;
  const stats = [
    { label: "Users", value: full.format(t.users), note: `${full.format(t.new_users)} new, ${full.format(t.active_users)} active this week` },
    { label: "Scans", value: full.format(t.scans), note: `${compact.format(t.flagged)} tweets flagged` },
    { label: "Tweets checked", value: compact.format(t.tweets), note: `${full.format(t.failed)} failed` },
    { label: "API calls", value: full.format(t.api_calls), note: "to all AIs" },
    {
      label: "Tokens",
      value: compact.format(t.input_tokens + t.output_tokens),
      note: `${compact.format(t.input_tokens)} in, ${compact.format(t.output_tokens)} out`,
    },
    { label: "AI cost", value: money(t.cost_usd), note: `${money(t.week_cost_usd)} in the last 7 days` },
  ];

  return (
    <section className="space-y-5">
      <h1 className="text-[22px] font-medium tracking-[-0.02em]">Admin</h1>
      <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {stats.map((stat) => (
          <div key={stat.label} className={`${CARD} px-3.5 py-3`}>
            <dt className="text-xs text-[var(--text-muted)]">{stat.label}</dt>
            <dd className="text-[22px] leading-tight font-medium mt-0.5">{stat.value}</dd>
            <dd className="text-xs text-[var(--text-muted)] mt-0.5">{stat.note}</dd>
          </div>
        ))}
      </dl>

      <AiSpending
        ais={data.ais}
        onChange={(ais) => {
          setData({ ...data, ais });
          void onRefreshMe();
        }}
      />
      {t.tweets > 0 && (
        <p className="text-xs text-[var(--text-muted)]">
          Costs are estimates from list prices. Checking 10,000 tweets has cost about{" "}
          {money((t.scan_cost_usd / t.tweets) * 10_000)}
        </p>
      )}

      <DailyChart days={data.days} />

      <Table
        title="Users"
        head={["User", "Work", "Scans", "Tweets", "API calls", "Tokens", "Cost", "Last seen"]}
        rows={data.users.map((u) => [
          u.is_admin ? `${u.email} (admin)` : u.email,
          u.about || "Not set",
          full.format(u.scans),
          full.format(u.tweets),
          full.format(u.api_calls),
          compact.format(u.input_tokens + u.output_tokens),
          money(u.cost_usd),
          formatTweetDate(u.last_seen_at),
        ])}
      />
      <Table
        title="Latest scans"
        head={["User", "Looking for", "AI", "Checked", "Flagged", "API calls", "Tokens", "Cost", "Date"]}
        rows={data.recent.map((s) => [
          s.email,
          s.persona_label,
          s.model || "None",
          `${full.format(s.audited)} of ${full.format(s.planned)}`,
          full.format(s.flagged),
          full.format(s.api_calls),
          compact.format(s.tokens),
          money(s.cost_usd),
          formatTweetDate(s.created_at),
        ])}
      />
    </section>
  );
}

function DailyChart({ days }: { days: AdminOverview["days"] }) {
  const [today] = useState(() => Date.now());
  const [active, setActive] = useState<number | null>(null);
  const bars = useMemo(() => {
    const byDay = new Map(days.map((d) => [d.day, d]));
    return Array.from({ length: 30 }, (_, i) => {
      const day = new Date(today - (29 - i) * DAY_MS).toISOString().slice(0, 10);
      const row = byDay.get(day);
      return { day, tweets: row?.tweets ?? 0, scans: row?.scans ?? 0, cost: row?.cost_usd ?? 0 };
    });
  }, [days, today]);
  const peak = Math.max(1, ...bars.map((b) => b.tweets));
  const shown = active === null ? null : bars[active];
  const label = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <figure className={`${CARD} p-4`}>
      <figcaption className="flex flex-wrap justify-between gap-x-4 gap-y-1 mb-3">
        <span className="text-[14px] font-medium">Tweets checked per day</span>
        <span className="text-xs text-[var(--text-secondary)] tabular-nums" aria-live="polite">
          {shown
            ? `${label(shown.day)}: ${full.format(shown.tweets)} tweets, ${shown.scans} scans, ${money(shown.cost)}`
            : `Last 30 days, busiest day ${full.format(Math.max(...bars.map((b) => b.tweets)))}`}
        </span>
      </figcaption>
      <div className="h-32 flex items-stretch border-b border-[var(--hairline-strong)]" onMouseLeave={() => setActive(null)}>
        {bars.map((bar, i) => (
          <button
            key={bar.day}
            type="button"
            aria-label={`${label(bar.day)}: ${full.format(bar.tweets)} tweets`}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onClick={() => setActive(i)}
            className="flex-1 min-w-0 px-px flex items-end focus:outline-none"
          >
            <span
              className={`w-full max-w-6 mx-auto rounded-t-[4px] bg-[#257de0] dark:bg-[#338ced] ${
                active === null || active === i ? "" : "opacity-50"
              }`}
              style={{ height: bar.tweets ? `max(3px, ${(bar.tweets / peak) * 100}%)` : 0 }}
            />
          </button>
        ))}
      </div>
      <div className="flex justify-between text-xs text-[var(--text-muted)] mt-1.5">
        <span>{label(bars[0].day)}</span>
        <span>{label(bars[29].day)}</span>
      </div>
    </figure>
  );
}

function Table({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return (
    <div className={CARD}>
      <h2 className="text-[14px] font-medium px-4 pt-3.5 pb-2">{title}</h2>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-[13px] text-[var(--text-muted)]">Nothing yet</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] whitespace-nowrap">
            <thead>
              <tr className="text-left text-xs text-[var(--text-muted)]">
                {head.map((name) => (
                  <th key={name} scope="col" className="font-normal px-4 py-2">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i} className="border-t border-[var(--hairline)]">
                  {row.map((cell, j) => (
                    <td key={j} className="px-4 py-2.5 tabular-nums max-w-[240px] truncate">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
