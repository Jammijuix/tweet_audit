"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/lib/ui";

interface Question {
  title: string;
  text: string;
  confirmLabel: string;
}

const CLOSE_MS = 160; // matches .confirm-closing in globals.css

/**
 * A small pop-up to use instead of the browser's own.
 * Returns a function that asks and resolves to true or false, and the pop-up to place on the page.
 */
export function useConfirm(): [(question: Question) => Promise<boolean>, React.ReactNode] {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const answerRef = useRef<((yes: boolean) => void) | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const id = useId();

  const ask = useCallback((next: Question) => {
    answerRef.current?.(false);
    setQuestion(next);
    return new Promise<boolean>((resolve) => {
      answerRef.current = resolve;
    });
  }, []);

  useEffect(() => {
    // The native dialog keeps the keyboard inside, closes on Esc and returns focus afterwards.
    if (question && !dialogRef.current?.open) dialogRef.current?.showModal();
  }, [question]);

  // Never leave the caller waiting when the page behind it goes away.
  useEffect(() => () => answerRef.current?.(false), []);

  const close = (yes: boolean) => {
    if (isClosing) return;
    setIsClosing(true);
    window.setTimeout(() => {
      dialogRef.current?.close();
      setIsClosing(false);
      setQuestion(null);
      answerRef.current?.(yes);
      answerRef.current = null;
    }, CLOSE_MS);
  };

  const dialog = question && (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={(e) => {
        e.preventDefault();
        close(false);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close(false); // a click outside the card
      }}
      className={`confirm m-auto w-[min(340px,calc(100vw-32px))] rounded-[28px] border border-[var(--hairline-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xl ${
        isClosing ? "confirm-closing" : ""
      }`}
    >
      <div className="p-4 space-y-4">
        <div className="space-y-1.5">
          <h2 id={`${id}-title`} className="text-[17px] font-semibold">
            {question.title}
          </h2>
          <p id={`${id}-text`} className="text-[15px] leading-[1.5] text-[var(--text-secondary)]">
            {question.text}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => close(false)} className={SECONDARY_BUTTON}>
            Cancel
          </button>
          <button type="button" onClick={() => close(true)} className={PRIMARY_BUTTON}>
            {question.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );

  return [ask, dialog];
}
