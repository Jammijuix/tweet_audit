"use client";

import { useLayoutEffect, useRef } from "react";
import { ArrowUp, Loader2, Mic, Square } from "lucide-react";
import { useVoiceNote } from "@/lib/useVoiceNote";

const BARS = 40;
const MAX_LENGTH = 3000;
const ROUND = "h-9 w-9 shrink-0 rounded-full inline-flex items-center justify-center transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed";

interface WishBoxProps {
  text: string;
  onChangeText: (text: string) => void;
  onSend: (text: string) => void;
  onError: (message: string) => void;
  isSending: boolean;
  voiceAvailable: boolean;
  disabled: boolean;
}

/** One box for typing or talking. Words appear while someone speaks, and are sent when they stop. */
export function WishBox({ text, onChangeText, onSend, onError, isSending, voiceAvailable, disabled }: WishBoxProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const waveRef = useRef<HTMLDivElement>(null);
  const levelsRef = useRef<number[]>([]);
  const typedRef = useRef(""); // what was in the box before they started talking

  const withTyped = (said: string) => [typedRef.current, said].filter(Boolean).join(" ").slice(0, MAX_LENGTH);
  const { status, start, finish } = useVoiceNote({
    onError,
    onWords: (said) => onChangeText(withTyped(said)),
    onText: (said) => {
      onChangeText(withTyped(said));
      onSend(withTyped(said));
    },
    // Drawn straight onto the page, because this runs many times a second.
    onLevel: (level) => {
      const levels = [...levelsRef.current, level].slice(-BARS);
      levelsRef.current = levels;
      const bars = waveRef.current?.children;
      if (!bars) return;
      for (let i = 0; i < bars.length; i++) {
        const value = levels[levels.length - bars.length + i] ?? 0;
        (bars[i] as HTMLElement).style.height = `${Math.max(3, value * 28)}px`;
      }
    },
  });
  const isRecording = status === "recording";
  const isBusy = status === "writing" || isSending;

  useLayoutEffect(() => {
    const box = textareaRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
    if (isRecording) box.scrollTop = box.scrollHeight; // keep the newest words in view
  }, [text, isRecording]);

  return (
    <div className="rounded-[24px] border border-[var(--hairline-strong)] bg-[var(--surface-card)] focus-within:border-[var(--text-secondary)] p-2">
      <textarea
        ref={textareaRef}
        aria-label="How do you want your account to look?"
        value={text}
        rows={1}
        maxLength={MAX_LENGTH}
        disabled={disabled || isBusy}
        readOnly={isRecording}
        onChange={(e) => onChangeText(e.target.value)}
        onKeyDown={(e) => {
          // On phones the Return key adds a line, as people expect there.
          const isKeyboard = window.matchMedia("(pointer: fine)").matches;
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || !isKeyboard) return;
          e.preventDefault();
          if (text.trim() && status === "idle") onSend(text);
        }}
        placeholder={isRecording ? "Listening" : "How do you want your account to look?"}
        className="block w-full max-h-[260px] resize-none bg-transparent px-2 pt-1.5 pb-2 text-base sm:text-[15px] leading-[1.5] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:opacity-60"
      />
      <div className="flex items-center gap-1.5">
        <div className="flex-1 min-w-0 px-2 text-[13px] text-[var(--text-muted)]" aria-live="polite">
          {isRecording ? (
            <div ref={waveRef} role="img" aria-label="Listening" className="h-7 flex items-center justify-between gap-px overflow-hidden">
              {Array.from({ length: BARS }, (_, i) => (
                <span key={i} className="w-[2px] h-[3px] shrink-0 rounded-full bg-[var(--text-primary)]" />
              ))}
            </div>
          ) : status === "writing" ? (
            "Correcting the words"
          ) : (
            isSending && "Filling in your points"
          )}
        </div>
        {voiceAvailable && !isRecording && (
          <button
            type="button"
            aria-label="Speak"
            title="Speak. We never save recordings"
            disabled={disabled || isBusy || status === "starting"}
            onClick={() => {
              levelsRef.current = [];
              typedRef.current = text.trim();
              void start();
            }}
            className={`${ROUND} text-[var(--text-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] disabled:opacity-40`}
          >
            <Mic className="h-[18px] w-[18px]" strokeWidth={1.5} />
          </button>
        )}
        <button
          type="button"
          aria-label={isRecording ? "Done talking" : "Send"}
          title={isRecording ? "Done talking" : "Send"}
          disabled={disabled || isBusy || (!isRecording && !text.trim())}
          onClick={() => (isRecording ? finish() : onSend(text))}
          className={`${ROUND} bg-[var(--accent-fill)] hover:bg-[var(--accent-fill-hover)] text-[var(--accent-ink)] disabled:opacity-30`}
        >
          {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : isRecording ? <Square className="h-3 w-3 fill-current" /> : <ArrowUp className="h-4 w-4" strokeWidth={2} />}
        </button>
      </div>
    </div>
  );
}
