"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { addYearsIso } from "@/lib/archivePreview";
import type { CustomWish } from "@/lib/custom";
import { MAX_WINDOW_YEARS, PERSONAS, type PersonaId } from "@/lib/types";
import { CARD, INPUT } from "@/lib/ui";
import { Field } from "./AuthScreen";
import { Collapse } from "./Collapse";
import { CustomPersona } from "./CustomPersona";
import { MonthRange } from "./MonthRange";

interface AuditConfigPanelProps {
  open: boolean;
  onToggleOpen: () => void;
  about: string;
  onEditProfile: () => void;
  selectedPersona: PersonaId;
  onSelectPersona: (persona: PersonaId) => void;
  wish: CustomWish | null;
  onChangeWish: (wish: CustomWish) => void;
  voiceAvailable: boolean;
  startDate: string;
  endDate: string;
  earliestDate: string | null;
  latestDate: string | null;
  onChangeDateRange: (start: string, end: string) => void;
  rangeTotal: number;
  linkOnlyCount: number;
  alreadyCheckedCount: number;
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

const LIMIT_OPTIONS = [1000, 100, 5];
const CHECKBOX = "h-4 w-4 accent-[var(--accent-fill)]";
const LINK_BUTTON = "underline underline-offset-4 hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer";

export function AuditConfigPanel({
  open,
  onToggleOpen,
  about,
  onEditProfile,
  selectedPersona,
  onSelectPersona,
  wish,
  onChangeWish,
  voiceAvailable,
  startDate,
  endDate,
  earliestDate,
  latestDate,
  onChangeDateRange,
  rangeTotal,
  linkOnlyCount,
  alreadyCheckedCount,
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
  const [showCustom, setShowCustom] = useState(false);
  const [wholeYear, setWholeYear] = useState(true);
  const persona = PERSONAS.find((p) => p.id === selectedPersona) ?? PERSONAS[0];

  const ranges =
    earliestDate && latestDate
      ? (() => {
          const firstEnd = addYearsIso(earliestDate, MAX_WINDOW_YEARS);
          const lastStart = addYearsIso(latestDate, -MAX_WINDOW_YEARS);
          return [
            { label: "All years", start: earliestDate, end: latestDate },
            { label: "First 5", start: earliestDate, end: firstEnd > latestDate ? latestDate : firstEnd },
            { label: "Last 5", start: lastStart < earliestDate ? earliestDate : lastStart, end: latestDate },
          ];
        })()
      : [];
  const matching = showCustom ? undefined : ranges.find((r) => r.start === startDate && r.end === endDate);
  const customOpen = ranges.length > 0 && !matching;

  const toCheck = rangeTotal - linkOnlyCount - alreadyCheckedCount;
  const skipped = [
    linkOnlyCount > 0 && `${linkOnlyCount.toLocaleString()} only a link`,
    alreadyCheckedCount > 0 && `${alreadyCheckedCount.toLocaleString()} already checked`,
  ].filter(Boolean);

  const rangeButton = (active: boolean) =>
    `h-10 rounded-full text-[14px] transition-colors duration-150 cursor-pointer disabled:opacity-40 ${
      active
        ? "bg-[var(--accent-fill)] text-[var(--accent-ink)] font-semibold"
        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
    }`;

  return (
    <div className={CARD}>
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        className="w-full h-11 px-3.5 flex items-center gap-2 text-left text-[15px] cursor-pointer"
      >
        <span className="flex-1 truncate">
          <span className="font-semibold">{open ? "Scan settings" : persona.label}</span>
          {!open && startDate && (
            <span className="text-[var(--text-muted)] tabular-nums">
              {` · ${startDate.slice(0, 4)}${endDate.slice(0, 4) === startDate.slice(0, 4) ? "" : `–${endDate.slice(0, 4)}`}`}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-4 w-4 text-[var(--text-muted)] shrink-0 transition-transform duration-300 ${open ? "rotate-180" : ""}`}
          strokeWidth={1.5}
        />
      </button>
      <Collapse open={open}>
        <div className="px-3.5 pb-3.5 pt-1 space-y-4">
      <div className="space-y-1.5">
        <Field label="Check my tweets for" hint={persona.tagline}>
          <select
            value={selectedPersona}
            disabled={disabled}
            onChange={(e) => onSelectPersona(e.target.value as PersonaId)}
            className={INPUT}
          >
            {PERSONAS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        {selectedPersona === "custom" && (
          <div className="py-1.5">
            <CustomPersona wish={wish} onChange={onChangeWish} voiceAvailable={voiceAvailable} disabled={disabled} />
          </div>
        )}
        <p className="text-[13px] text-[var(--text-secondary)]">
          {about ? `Judged as: ${about}. ` : "Add your work for fairer results. "}
          <button type="button" onClick={onEditProfile} className={LINK_BUTTON}>
            {about ? "Change" : "Add it"}
          </button>
        </p>
      </div>

      {ranges.length > 0 && (
        <fieldset disabled={disabled} className="space-y-1.5">
          <legend className="text-[15px] font-semibold mb-1.5">Date range</legend>
          <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded-full bg-[var(--surface-raised)]">
            {ranges.map((range) => (
              <button
                key={range.label}
                type="button"
                aria-pressed={matching?.label === range.label}
                onClick={() => {
                  setShowCustom(false);
                  onChangeDateRange(range.start, range.end);
                }}
                className={rangeButton(matching?.label === range.label)}
              >
                {range.label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={customOpen}
              onClick={() => {
                if (!customOpen) setWholeYear(true);
                setShowCustom(true);
              }}
              className={rangeButton(customOpen)}
            >
              Custom
            </button>
          </div>
          {customOpen && earliestDate && latestDate && (
            <MonthRange
              startDate={startDate}
              endDate={endDate}
              earliestDate={earliestDate}
              latestDate={latestDate}
              onChange={onChangeDateRange}
              wholeYear={wholeYear}
              onPickExact={() => setWholeYear(false)}
            />
          )}
          <p aria-live="polite" className="pt-1 text-[15px] tabular-nums">
            <span className="font-semibold">{rangeTotal.toLocaleString()}</span>
            {` ${rangeTotal === 1 ? "tweet" : "tweets"} in these dates`}
            {skipped.length > 0 && (
              <span className="block text-[13px] text-[var(--text-muted)]">Skipping {skipped.join(", ")}</span>
            )}
          </p>
        </fieldset>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Field label="How many">
          <select
            value={sampleLimit}
            disabled={disabled}
            onChange={(e) => onChangeLimit(Number(e.target.value))}
            className={INPUT}
          >
            <option value={0}>{toCheck > 0 ? `All ${toCheck.toLocaleString()}` : "All"}</option>
            {LIMIT_OPTIONS.map((count) => (
              <option key={count} value={count}>
                First {count.toLocaleString()}
              </option>
            ))}
          </select>
        </Field>
        <Field label="X handle">
          <input
            type="text"
            value={username}
            disabled={disabled}
            autoCapitalize="none"
            autoCorrect="off"
            onChange={(e) => onChangeUsername(e.target.value)}
            placeholder="Optional"
            className={INPUT}
          />
        </Field>
      </div>

      <div className="space-y-2 text-[13px] text-[var(--text-secondary)]">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={skipLinkOnly}
            disabled={disabled}
            onChange={(e) => onToggleSkipLinkOnly(e.target.checked)}
            className={CHECKBOX}
          />
          Skip tweets that are only a link
        </label>
        {savedAuditedCount > 0 && (
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={skipAlreadyAudited}
                disabled={disabled}
                onChange={(e) => onToggleSkipAlreadyAudited(e.target.checked)}
                className={CHECKBOX}
              />
              Skip {savedAuditedCount.toLocaleString()} already checked
            </label>
            <button type="button" disabled={disabled} onClick={onResetSavedHistory} className={LINK_BUTTON}>
              Start over
            </button>
          </div>
        )}
      </div>
        </div>
      </Collapse>
    </div>
  );
}
