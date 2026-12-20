"use client";

import {
  Briefcase,
  Sparkles,
  Flame,
  ShieldAlert,
  Scale,
  Check,
  AtSign,
  CalendarRange,
  SlidersHorizontal,
  ArrowRight,
  History,
} from "lucide-react";
import { addYearsIso, clampEndDateToMaxWindow } from "@/lib/archivePreview";
import {
  MAX_WINDOW_YEARS,
  PERSONAS,
  type PersonaId,
} from "@/lib/types";

interface AuditConfigPanelProps {
  selectedPersona: PersonaId;
  onSelectPersona: (persona: PersonaId) => void;
  startDate: string;
  endDate: string;
  earliestDate: string | null;
  latestDate: string | null;
  onChangeDateRange: (start: string, end: string) => void;
  rangeCount: number;
  remainingCount: number;
  savedAuditedCount: number;
  skipAlreadyAudited: boolean;
  onToggleSkipAlreadyAudited: (val: boolean) => void;
  onResetSavedHistory: () => void;
  skipLinkOnly: boolean;
  onToggleSkipLinkOnly: (val: boolean) => void;
  sampleLimit: number;
  onChangeLimit: (limit: number) => void;
  username: string;
  onChangeUsername: (username: string) => void;
  disabled: boolean;
}

const PERSONA_ICONS: Record<PersonaId, typeof Briefcase> = {
  corporate: Briefcase,
  anti_cringe: Sparkles,
  naija_street: Flame,
  sfw: ShieldAlert,
  clumsy_takes: Scale,
};

const LIMIT_OPTIONS = [
  { value: 0, label: "All your tweets" },
  { value: 1000, label: "First 1,000 tweets" },
  { value: 100, label: "First 100 tweets" },
  { value: 5, label: "First 5 tweets" },
];

export function AuditConfigPanel({
  selectedPersona,
  onSelectPersona,
  startDate,
  endDate,
  earliestDate,
  latestDate,
  onChangeDateRange,
  rangeCount,
  remainingCount,
  savedAuditedCount,
  skipAlreadyAudited,
  onToggleSkipAlreadyAudited,
  onResetSavedHistory,
  skipLinkOnly,
  onToggleSkipLinkOnly,
  sampleLimit,
  onChangeLimit,
  username,
  onChangeUsername,
  disabled,
}: AuditConfigPanelProps) {
  const activePersona = PERSONAS.find((p) => p.id === selectedPersona) ?? PERSONAS[0];

  const handleStartChange = (newStart: string) => {
    const nextEnd = endDate && endDate >= newStart ? endDate : latestDate ?? newStart;
    onChangeDateRange(newStart, nextEnd);
  };

  const handleEndChange = (newEnd: string) => {
    onChangeDateRange(startDate, startDate && newEnd < startDate ? startDate : newEnd);
  };

  const applyAllYears = () => {
    if (!earliestDate || !latestDate) return;
    onChangeDateRange(earliestDate, latestDate);
  };

  const applyFirstFiveYears = () => {
    if (!earliestDate) return;
    const end = clampEndDateToMaxWindow(
      earliestDate,
      addYearsIso(earliestDate, MAX_WINDOW_YEARS),
      latestDate
    );
    onChangeDateRange(earliestDate, end);
  };

  const shiftNextFiveYears = () => {
    if (!startDate || !latestDate) return;
    const nextStart = endDate && endDate < latestDate ? endDate : startDate;
    const nextEnd = clampEndDateToMaxWindow(
      nextStart,
      addYearsIso(nextStart, MAX_WINDOW_YEARS),
      latestDate
    );
    onChangeDateRange(nextStart, nextEnd);
  };

  const applyLastFiveYears = () => {
    if (!latestDate) return;
    const candidateStart = addYearsIso(latestDate, -MAX_WINDOW_YEARS);
    const boundedStart =
      earliestDate && candidateStart < earliestDate ? earliestDate : candidateStart;
    onChangeDateRange(boundedStart, latestDate);
  };

  return (
    <section className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 shadow-xl space-y-6">
      {/* 5-Year Max Date Window */}
      <div className="space-y-3 pb-5 border-b border-slate-800/80">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Step 2
            </span>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <CalendarRange className="h-4 w-4 text-emerald-400" />
              Select Date Range
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            Scan all years at once or pick any custom / 5-year window
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">From Date</span>
            <input
              type="date"
              value={startDate}
              min={earliestDate ?? undefined}
              max={latestDate ?? undefined}
              disabled={!earliestDate || disabled}
              onChange={(e) => handleStartChange(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 disabled:opacity-50 focus:outline-none focus:border-emerald-500"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">To Date</span>
            <input
              type="date"
              value={endDate}
              min={startDate || earliestDate || undefined}
              max={latestDate ?? undefined}
              disabled={!earliestDate || disabled}
              onChange={(e) => handleEndChange(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 disabled:opacity-50 focus:outline-none focus:border-emerald-500"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!earliestDate || !latestDate || disabled}
              onClick={applyAllYears}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-40 px-2.5 py-1 text-xs font-semibold text-emerald-300 transition cursor-pointer"
            >
              All Years
            </button>
            <button
              type="button"
              disabled={!earliestDate || disabled}
              onClick={applyFirstFiveYears}
              className="rounded-lg border border-slate-800 bg-slate-950 hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-40 px-2.5 py-1 text-xs font-medium text-slate-300 transition cursor-pointer"
            >
              First 5 Years
            </button>
            <button
              type="button"
              disabled={!earliestDate || !latestDate || endDate >= latestDate || disabled}
              onClick={shiftNextFiveYears}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-40 px-2.5 py-1 text-xs font-medium text-slate-300 transition cursor-pointer"
            >
              Next 5 Years <ArrowRight className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={!latestDate || disabled}
              onClick={applyLastFiveYears}
              className="rounded-lg border border-slate-800 bg-slate-950 hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-40 px-2.5 py-1 text-xs font-medium text-slate-300 transition cursor-pointer"
            >
              Latest 5 Years
            </button>
          </div>

          <div className="text-xs font-medium text-slate-300">
            {earliestDate ? (
              <span>
                <span className="text-emerald-300 font-bold">{remainingCount.toLocaleString()}</span>{" "}
                remaining ({rangeCount.toLocaleString()} in range)
              </span>
            ) : (
              <span className="text-slate-500">Load an archive to unlock date range</span>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={skipAlreadyAudited}
                disabled={disabled}
                onChange={(e) => onToggleSkipAlreadyAudited(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-emerald-500 focus:ring-emerald-500"
              />
              Skip already-audited tweets ({savedAuditedCount.toLocaleString()} saved locally)
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={skipLinkOnly}
                disabled={disabled}
                onChange={(e) => onToggleSkipLinkOnly(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-emerald-500 focus:ring-emerald-500"
              />
              Skip bare <code className="text-slate-400">https://t.co/...</code> links
            </label>
          </div>

          {savedAuditedCount > 0 && (
            <button
              type="button"
              disabled={disabled}
              onClick={onResetSavedHistory}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-300 disabled:opacity-40 transition cursor-pointer shrink-0"
            >
              <History className="h-3.5 w-3.5" />
              Reset saved history
            </button>
          )}
        </div>
      </div>

      {/* Persona Selector */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Step 3
            </span>
            <h2 className="text-base font-semibold text-white">Choose Audit Persona &amp; Output</h2>
          </div>
          <span className="text-xs text-slate-400">
            Returns only flagged tweets matching this persona
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {PERSONAS.map((persona) => {
            const Icon = PERSONA_ICONS[persona.id];
            const isSelected = selectedPersona === persona.id;
            return (
              <button
                key={persona.id}
                type="button"
                disabled={disabled}
                onClick={() => onSelectPersona(persona.id)}
                className={`relative text-left rounded-xl border p-4 transition cursor-pointer disabled:opacity-60 ${
                  isSelected
                    ? "border-emerald-500/80 bg-emerald-500/10 shadow-[0_0_0_1px_rgba(16,185,129,0.25)]"
                    : "border-slate-800 bg-slate-950/50 hover:border-slate-700 hover:bg-slate-950"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div
                    className={`h-8 w-8 rounded-lg flex items-center justify-center border ${
                      isSelected
                        ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                        : "bg-slate-900 border-slate-800 text-slate-400"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  {isSelected && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                      <Check className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>
                <div className="font-semibold text-sm text-white">{persona.label}</div>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">{persona.tagline}</p>
              </button>
            );
          })}
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <span className="font-semibold text-rose-300">Flags: </span>
            <span className="text-slate-300">{activePersona.flagsHint}</span>
          </div>
          <div>
            <span className="font-semibold text-emerald-300">Preserves: </span>
            <span className="text-slate-300">{activePersona.keepsHint}</span>
          </div>
        </div>
      </div>

      {/* Batch & Handle controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
            Tweets to Audit
          </span>
          <select
            value={sampleLimit}
            disabled={disabled}
            onChange={(e) => onChangeLimit(Number(e.target.value))}
            className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 disabled:opacity-50 focus:outline-none focus:border-emerald-500"
          >
            {LIMIT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value === 0 && earliestDate
                  ? `All your tweets (${remainingCount.toLocaleString()} remaining)`
                  : opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
            <AtSign className="h-3.5 w-3.5 text-slate-400" />
            Your X Handle
          </span>
          <input
            type="text"
            value={username}
            disabled={disabled}
            onChange={(e) => onChangeUsername(e.target.value)}
            placeholder="e.g. yourhandle"
            className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-50 focus:outline-none focus:border-emerald-500"
          />
        </label>
      </div>
    </section>
  );
}
