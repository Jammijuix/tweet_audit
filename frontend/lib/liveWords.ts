import { apiJson } from "./api";

const RATE = 24_000;
const LIVE_URL = "wss://api.openai.com/v1/realtime";

// Runs beside the page, so a busy screen never leaves gaps in the sound. Averages down to the rate the service wants.
const RECORDER = `registerProcessor("pcm", class extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Int16Array(2400); this.n = 0; this.sum = 0; this.count = 0; this.at = 0; }
  process([input]) {
    const sound = input[0];
    if (sound) for (const v of sound) {
      this.sum += v; this.count++; this.at += ${RATE};
      if (this.at < sampleRate) continue;
      this.at -= sampleRate;
      this.out[this.n++] = Math.max(-1, Math.min(1, this.sum / this.count)) * 32767;
      this.sum = 0; this.count = 0;
      if (this.n === this.out.length) { this.port.postMessage(this.out.slice()); this.n = 0; }
    }
    return true;
  }
});`;

function toBase64(samples: Int16Array): string {
  let binary = "";
  for (const byte of new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** Streams the microphone and reports the words so far. These are quick guesses: the full recording is written down
 *  properly afterwards. Sound made before the connection opens is kept and sent. Returns a function that stops it. */
export function startLiveWords(context: AudioContext, source: AudioNode, onWords: (words: string) => void): () => void {
  const waiting: string[] = [];
  let words = "";
  let socket: WebSocket | null = null;
  let node: AudioWorkletNode | null = null;
  let isOver = false;

  const stop = () => {
    isOver = true;
    waiting.length = 0;
    node?.disconnect();
    socket?.close();
  };

  const listen = async () => {
    const url = URL.createObjectURL(new Blob([RECORDER], { type: "text/javascript" }));
    await context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    if (isOver) return;
    node = new AudioWorkletNode(context, "pcm", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
    node.port.onmessage = ({ data }: MessageEvent<Int16Array>) => {
      if (isOver) return;
      const line = JSON.stringify({ type: "input_audio_buffer.append", audio: toBase64(data) });
      if (socket?.readyState === WebSocket.OPEN) socket.send(line);
      else waiting.push(line);
    };
    source.connect(node);
  };

  const connect = async () => {
    const { token } = await apiJson<{ token: string }>("/api/custom/live", "POST");
    if (isOver) return;
    socket = new WebSocket(LIVE_URL, ["realtime", `openai-insecure-api-key.${token}`]);
    socket.onopen = () => waiting.splice(0).forEach((line) => socket?.send(line));
    socket.onclose = stop;
    socket.onmessage = ({ data }: MessageEvent<string>) => {
      const event = JSON.parse(data) as { type: string; delta?: string };
      if (isOver || !event.type.endsWith("input_audio_transcription.delta")) return;
      words += event.delta ?? "";
      onWords(words.trim());
    };
  };

  // Without live words the note still works, so there is nothing to tell the person.
  Promise.all([listen(), connect()]).catch(stop);
  return stop;
}
