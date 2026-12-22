"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { SECONDARY_BUTTON } from "@/lib/ui";

const MAX_SECONDS = 120;

interface VoiceNoteButtonProps {
  disabled: boolean;
  onText: (text: string) => void;
  onError: (message: string) => void;
}

/** Records a voice note and hands back the words. */
export function VoiceNoteButton({ disabled, onText, onError }: VoiceNoteButtonProps) {
  const [status, setStatus] = useState<"idle" | "starting" | "recording" | "writing">("idle");
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const isGoneRef = useRef(false);

  useEffect(() => {
    isGoneRef.current = false;
    return () => {
      // Turn the microphone off when this leaves the screen.
      isGoneRef.current = true;
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (status !== "recording") return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_SECONDS && recorderRef.current?.state === "recording") recorderRef.current.stop();
    }, 250);
    return () => window.clearInterval(timer);
  }, [status]);

  const send = async (audio: Blob) => {
    setStatus("writing");
    try {
      const response = await apiFetch("/api/custom/transcribe", {
        method: "POST",
        headers: { "Content-Type": audio.type },
        body: audio,
      });
      const { text } = (await response.json()) as { text: string };
      if (!isGoneRef.current) onText(text);
    } catch (err: unknown) {
      if (!isGoneRef.current) onError(err instanceof Error ? err.message : String(err));
    } finally {
      setStatus("idle");
    }
  };

  const start = async () => {
    onError("");
    setSeconds(0);
    setStatus("starting");
    try {
      if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") {
        throw new Error("This browser cannot record here. Type it instead");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (isGoneRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const recorder = new MediaRecorder(stream);
      const parts: Blob[] = [];
      recorder.ondataavailable = (event) => parts.push(event.data);
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (!isGoneRef.current) void send(new Blob(parts, { type: recorder.mimeType || "audio/webm" }));
      };
      recorderRef.current = recorder;
      recorder.start();
      setStatus("recording");
    } catch (err: unknown) {
      setStatus("idle");
      const name = err instanceof DOMException ? err.name : "";
      onError(
        name === "NotAllowedError"
          ? "Allow the microphone in your browser settings, or type it instead"
          : name === "NotFoundError"
            ? "No microphone was found. Type it instead"
            : err instanceof Error
              ? err.message
              : String(err)
      );
    }
  };

  if (status === "recording") {
    return (
      <button type="button" onClick={() => recorderRef.current?.stop()} className={SECONDARY_BUTTON}>
        <Square className="h-3 w-3 fill-[var(--negative)] text-[var(--negative)]" />
        <span className="tabular-nums">
          Stop {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
      </button>
    );
  }
  return (
    <button type="button" onClick={start} disabled={disabled || status !== "idle"} className={SECONDARY_BUTTON}>
      {status === "idle" ? (
        <Mic className="h-3.5 w-3.5" strokeWidth={1.5} />
      ) : (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      )}
      {status === "writing" ? "Writing it down" : "Speak"}
    </button>
  );
}
