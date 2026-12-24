import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";
import { startLiveWords } from "./liveWords";

const MAX_MS = 120_000;
const SAMPLE_MS = 60;
/** How long a pause means the person has finished talking. */
const SILENCE_MS = 3_500;

interface VoiceNoteOptions {
  /** The words so far, while the person is still talking. */
  onWords: (text: string) => void;
  /** The finished note. */
  onText: (text: string) => void;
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

/** Shows words while someone talks, stops by itself when they stop, and hands back the finished note. */
export function useVoiceNote(options: VoiceNoteOptions) {
  const [status, setStatus] = useState<"idle" | "starting" | "recording" | "writing">("idle");
  const optionsRef = useRef(options);
  const recorderRef = useRef<MediaRecorder | null>(null);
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

  const finish = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  const writeDown = async (audio: Blob, guess: string, seconds: number) => {
    setStatus("writing");
    try {
      const response = await apiFetch(`/api/custom/transcribe?seconds=${seconds}&live=${guess !== ""}`, {
        method: "POST",
        headers: { "Content-Type": audio.type },
        body: audio,
      });
      const { text } = (await response.json()) as { text: string };
      if (!isGoneRef.current) optionsRef.current.onText(text);
    } catch (err: unknown) {
      if (isGoneRef.current) return;
      if (guess) optionsRef.current.onText(guess); // the live words are better than losing the note
      else optionsRef.current.onError(err instanceof Error ? err.message : String(err));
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
      let stopLive = () => {};
      cleanUpRef.current = () => {
        stopLive();
        stream.getTracks().forEach((track) => track.stop());
        void context.close().catch(() => {});
        cleanUpRef.current = () => {};
      };
      if (isGoneRef.current) return cleanUpRef.current();

      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);

      const recorder = new MediaRecorder(stream);
      const parts: Blob[] = [];
      const startedAt = Date.now();
      let lastHeardAt = 0;
      let guess = "";
      stopLive = startLiveWords(context, source, (words) => {
        guess = words;
        lastHeardAt = Date.now(); // new words also mean they are still talking
        if (!isGoneRef.current && recorder.state === "recording") optionsRef.current.onWords(words);
      });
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
        if (hasStoppedTalking || now - startedAt > MAX_MS) finish();
      }, SAMPLE_MS);

      recorder.ondataavailable = (event) => parts.push(event.data);
      recorder.onstop = () => {
        window.clearInterval(timer);
        const seconds = Math.round((Date.now() - startedAt) / 1000);
        cleanUpRef.current();
        if (!isGoneRef.current) void writeDown(new Blob(parts, { type: recorder.mimeType || "audio/webm" }), guess, seconds);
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
