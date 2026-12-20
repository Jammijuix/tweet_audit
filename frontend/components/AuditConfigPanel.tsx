"use client";

import { RotateCcw } from "lucide-react";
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
    <div className="space-y-6">
      {/* Persona dropdown */}
      <div className="space-y-2">
        <label className="block space-y-1.5">
          <span className="text-[13px] font-medium text-[var(--text-primary)]">Persona</span>
          <select
            value={selectedPersona}
            disabled={disabled}
            onChange={(e) => onSelectPersona(e.target.value as PersonaId)}
            className="w-full h-9 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] px-3 text-[13px] text-[var(--text-primary)] disabled:opacity-40 focus:outline-none focus:border-[var(--hairline-strong)] cursor-pointer"
          >
            {PERSONAS.map((persona) => (
              <option key={persona.id} value={persona.id}>
                {persona.label}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          {activePersona.tagline}
        </p>
      </div>

      {/* Date range */}
      <div className="space-y-3 pt-5 border-t border-[var(--hairline)]">
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-medium text-[var(--text-primary)]">Date range</h2>
          {earliestDate && (
            <span className="text-xs font-mono text-[var(--text-muted)] tabular-nums">
              {remainingCount.toLocaleString()} left
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-muted)]">From</span>
            <input
              type="date"
              value={startDate}
              min={earliestDate ?? undefined}
              max={latestDate ?? undefined}
              disabled={!earliestDate || disabled}
              onChange={(e) => handleStartChange(e.target.value)}
              className="w-full h-9 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] px-2.5 text-xs font-mono text-[var(--text-primary)] tabular-nums disabled:opacity-40 focus:outline-none focus:border-[var(--hairline-strong)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-muted)]">To</span>
            <input
              type="date"
              value={endDate}
              min={startDate || earliestDate || undefined}
              max={latestDate ?? undefined}
              disabled={!earliestDate || disabled}
              onChange={(e) => handleEndChange(e.target.value)}
              className="w-full h-9 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] px-2.5 text-xs font-mono text-[var(--text-primary)] tabular-nums disabled:opacity-40 focus:outline-none focus:border-[var(--hairline-strong)]"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={!earliestDate || !latestDate || disabled}
            onClick={applyAllYears}
            className="h-7 px-2.5 rounded-[6px] border border-[var(--hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] disabled:opacity-40 text-xs text-[var(--text-primary)] transition-colors duration-150 cursor-pointer"
          >
            All years
          </button>
          <button
            type="button"
            disabled={!earliestDate || disabled}
            onClick={applyFirstFiveYears}
            className="h-7 px-2.5 rounded-[6px] border border-[var(--hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] disabled:opacity-40 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors duration-150 cursor-pointer"
          >
            First 5 yrs
          </button>
          <button
            type="button"
            disabled={!earliestDate || !latestDate || endDate >= latestDate || disabled}
            onClick={shiftNextFiveYears}
            className="h-7 px-2.5 rounded-[6px] border border-[var(--hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] disabled:opacity-40 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors duration-150 cursor-pointer"
          >
            Next 5 yrs
          </button>
          <button
            type="button"
            disabled={!latestDate || disabled}
            onClick={applyLastFiveYears}
            className="h-7 px-2.5 rounded-[6px] border border-[var(--hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] disabled:opacity-40 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors duration-150 cursor-pointer"
          >
            Latest 5 yrs
          </button>
        </div>
      </div>

      {/* Scope & options */}
      <div className="space-y-4 pt-5 border-t border-[var(--hairline)]">
        <label className="block space-y-1.5">
          <span className="text-[13px] font-medium text-[var(--text-primary)]">
            Tweets to audit
          </span>
          <select
            value={sampleLimit}
            disabled={disabled}
            onChange={(e) => onChangeLimit(Number(e.target.value))}
            className="w-full h-9 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] px-3 text-[13px] text-[var(--text-primary)] disabled:opacity-40 focus:outline-none focus:border-[var(--hairline-strong)] cursor-pointer"
          >
            {LIMIT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value === 0 && earliestDate
                  ? `All your tweets (${rangeCount.toLocaleString()} in range)`
                  : opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1.5">
          <span className="text-[13px] font-medium text-[var(--text-primary)]">X handle</span>
          <input
            type="text"
            value={username}
            disabled={disabled}
            onChange={(e) => onChangeUsername(e.target.value)}
            placeholder="username"
            className="w-full h-9 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] disabled:opacity-40 focus:outline-none focus:border-[var(--hairline-strong)]"
          />
        </label>

        <div className="space-y-2.5 pt-1">
          <label className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={skipAlreadyAudited}
              disabled={disabled}
              onChange={(e) => onToggleSkipAlreadyAudited(e.target.checked)}
              className="h-3.5 w-3.5 rounded-[4px] border-[var(--hairline-strong)] bg-[var(--surface-card)] accent-[var(--accent-fill)]"
            />
            <span>
              Skip audited ({savedAuditedCount.toLocaleString()} saved)
            </span>
          </label>

          <label className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={skipLinkOnly}
              disabled={disabled}
              onChange={(e) => onToggleSkipLinkOnly(e.target.checked)}
              className="h-3.5 w-3.5 rounded-[4px] border-[var(--hairline-strong)] bg-[var(--surface-card)] accent-[var(--accent-fill)]"
            />
            <span>Skip link-only posts</span>
          </label>

          {savedAuditedCount > 0 && (
            <button
              type="button"
              disabled={disabled}
              onClick={onResetSavedHistory}
              className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors duration-150 cursor-pointer pt-1"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
              Reset saved history
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
