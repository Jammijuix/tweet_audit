import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";

const MAX_MS = 120_000;
const SAMPLE_MS = 60;
/** How long a pause means the person has finished talking. */
const SILENCE_MS = 2_500;

interface VoiceNoteOptions {
  /** `send` is true when the person pressed send instead of stop. */
  onText: (text: string, send: boolean) => void;
  onError: (message: string) => void;
  /** Called many times a second with the loudness, from 0 to 1. */
  onLevel: (level: number) => void;
}

function startProblem(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError") return "Allow the microphone in your browser settings, or type it instead";
  if (name === "NotFoundError") return "No microphone was found. Type it instead";
  return err instanceof Error ? err.message : String(err);
}

/** Records a voice note, stops by itself when the person stops talking, and hands back the words. */
export function useVoiceNote(options: VoiceNoteOptions) {
  const [status, setStatus] = useState<"idle" | "starting" | "recording" | "writing">("idle");
  const optionsRef = useRef(options);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const sendRef = useRef(false);
  const cleanUpRef = useRef<() => void>(() => {});
  const isGoneRef = useRef(false);

  useEffect(() => {
    optionsRef.current = options;
  });

  useEffect(() => {
    isGoneRef.current = false;
    return () => {
      isGoneRef.current = true;
      cleanUpRef.current(); // turns the microphone off when this leaves the screen
    };
  }, []);

  const finish = useCallback((send: boolean) => {
    if (recorderRef.current?.state !== "recording") return;
    sendRef.current = send;
    recorderRef.current.stop();
  }, []);

  const transcribe = async (audio: Blob) => {
    setStatus("writing");
    try {
      const response = await apiFetch("/api/custom/transcribe", {
        method: "POST",
        headers: { "Content-Type": audio.type },
        body: audio,
      });
      const { text } = (await response.json()) as { text: string };
      if (!isGoneRef.current) optionsRef.current.onText(text, sendRef.current);
    } catch (err: unknown) {
      if (!isGoneRef.current) optionsRef.current.onError(err instanceof Error ? err.message : String(err));
    } finally {
      setStatus("idle");
    }
  };

  const start = async () => {
    optionsRef.current.onError("");
    setStatus("starting");
    let audioContext: AudioContext | null = null;
    try {
      if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") {
        throw new Error("This browser cannot record here. Type it instead");
      }
      audioContext = new AudioContext(); // made during the click, as iPhones require
      const context = audioContext;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      cleanUpRef.current = () => {
        stream.getTracks().forEach((track) => track.stop());
        void context.close().catch(() => {});
        cleanUpRef.current = () => {};
      };
      if (isGoneRef.current) return cleanUpRef.current();

      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);

      const recorder = new MediaRecorder(stream);
      const parts: Blob[] = [];
      const startedAt = Date.now();
      let lastHeardAt = 0;
      let background = 1;
      const timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(samples);
        const loudness = Math.sqrt(samples.reduce((sum, v) => sum + ((v - 128) / 128) ** 2, 0) / samples.length);
        optionsRef.current.onLevel(Math.min(1, loudness * 5));

        // Speech stands out from the room's own noise, which drifts slowly.
        background = Math.min(loudness, background * 1.01 + 0.00005);
        const now = Date.now();
        if (loudness > Math.max(0.015, background * 3)) lastHeardAt = now;
        const hasStoppedTalking = lastHeardAt > 0 && now - lastHeardAt > SILENCE_MS;
        if (hasStoppedTalking || now - startedAt > MAX_MS) finish(false);
      }, SAMPLE_MS);

      recorder.ondataavailable = (event) => parts.push(event.data);
      recorder.onstop = () => {
        window.clearInterval(timer);
        cleanUpRef.current();
        if (!isGoneRef.current) void transcribe(new Blob(parts, { type: recorder.mimeType || "audio/webm" }));
      };
      recorderRef.current = recorder;
      recorder.start();
      setStatus("recording");
    } catch (err: unknown) {
      cleanUpRef.current();
      if (audioContext && audioContext.state !== "closed") void audioContext.close().catch(() => {});
      setStatus("idle");
      optionsRef.current.onError(startProblem(err));
    }
  };

  return { status, start, finish };
}
