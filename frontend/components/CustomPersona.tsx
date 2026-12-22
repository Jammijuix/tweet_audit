"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { apiJson } from "@/lib/api";
import type { CustomWish } from "@/lib/custom";
import type { CustomRules } from "@/lib/types";
import { INPUT, PRIMARY_BUTTON } from "@/lib/ui";
import { VoiceNoteButton } from "./VoiceNoteButton";

interface CustomPersonaProps {
  wish: CustomWish | null;
  onChange: (wish: CustomWish) => void;
  voiceAvailable: boolean;
  disabled: boolean;
}

/** People say what they want in their own words, then check what the AI understood before scanning. */
export function CustomPersona({ wish, onChange, voiceAvailable, disabled }: CustomPersonaProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [text, setText] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [error, setError] = useState("");

  const understand = async () => {
    setIsThinking(true);
    setError("");
    try {
      onChange({ text, rules: await apiJson<CustomRules>("/api/custom/rules", "POST", { text }) });
      setIsEditing(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsThinking(false);
    }
  };

  if (wish && !isEditing) {
    const without = (list: "flag" | "keep", point: string) =>
      onChange({ ...wish, rules: { ...wish.rules, [list]: wish.rules[list].filter((p) => p !== point) } });
    return (
      <div className="space-y-3">
        <Points
          title="We will look for"
          points={wish.rules.flag}
          // Something must be left to look for.
          onRemove={wish.rules.flag.length > 1 ? (point) => without("flag", point) : undefined}
          disabled={disabled}
        />
        <Points
          title="We will leave alone"
          points={wish.rules.keep}
          onRemove={(point) => without("keep", point)}
          disabled={disabled}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setText(wish.text);
            setError("");
            setIsEditing(true);
          }}
          className="text-xs underline underline-offset-4 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
        >
          Change what I said
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <textarea
        aria-label="What do you want your account to look like?"
        value={text}
        disabled={disabled || isThinking}
        onChange={(e) => setText(e.target.value)}
        maxLength={3000}
        rows={5}
        placeholder="Tell us how you want your account to look. For example: find tweets where I argue about politics, but leave my football jokes"
        className={`${INPUT} h-auto py-2 leading-[1.5] resize-y`}
      />
      {error && (
        <p role="alert" className="text-xs text-[var(--negative)]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {voiceAvailable && (
          <VoiceNoteButton
            disabled={disabled || isThinking}
            onError={setError}
            onText={(said) => setText((typed) => (typed.trim() ? `${typed.trim()} ${said}` : said).slice(0, 3000))}
          />
        )}
        <button
          type="button"
          onClick={understand}
          disabled={disabled || isThinking || !text.trim()}
          className={`${PRIMARY_BUTTON} flex-1`}
        >
          {isThinking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Continue
        </button>
      </div>
      {voiceAvailable && (
        <p className="text-xs text-[var(--text-muted)]">Voice notes are turned into text by AI and never saved by us</p>
      )}
    </div>
  );
}

interface PointsProps {
  title: string;
  points: string[];
  onRemove?: (point: string) => void;
  disabled: boolean;
}

function Points({ title, points, onRemove, disabled }: PointsProps) {
  if (points.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="text-[13px] font-medium">{title}</p>
      <ul className="text-xs leading-[1.5] text-[var(--text-secondary)]">
        {points.map((point) => (
          <li key={point} className="flex items-start gap-2 py-0.5">
            <span className="flex-1 min-w-0 break-words">{point}</span>
            {onRemove && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onRemove(point)}
                aria-label={`Remove: ${point}`}
                className="p-1 -my-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
