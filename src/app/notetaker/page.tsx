"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Copy,
  Download,
  Check,
  Trash2,
  Plus,
  Save,
  WandSparkles,
  Sparkles,
  List,
  Scissors,
  Mic,
  Square,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import "./notetaker.css";
import "./notetaker-download.css";
import {
  askAboutNote,
  isLlmReady,
  rewriteText,
  type RewriteKind,
} from "./llm";

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

type Language = "en" | "fa" | "ar" | "es" | "fr" | "it" | "ja";

type Note = {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
};

// -----------------------------------------------------------------------------
// Language configuration
// -----------------------------------------------------------------------------

const LANGUAGE_NAMES: Record<Language, string> = {
  en: "English",
  fa: "Persian",
  ar: "Arabic",
  es: "Spanish",
  fr: "French",
  it: "Italian",
  ja: "Japanese",
};

const WORDS: Record<Language, string[]> = {
  en: ["the", "and", "this", "that", "with", "you", "is", "are", "for", "from"],
  fa: ["است", "برای", "من", "باید", "که", "را", "این", "از", "با"],
  ar: ["في", "من", "هذا", "هذه", "على", "إلى", "الذي", "أن", "مع"],
  es: ["el", "la", "que", "para", "con", "pero", "una", "los", "del"],
  fr: ["le", "la", "les", "avec", "pour", "mais", "une", "des", "dans"],
  it: ["il", "lo", "che", "per", "con", "sono", "una", "della", "questo"],
  ja: ["です", "ます", "する", "こと", "これ", "それ", "ため", "から"],
};

const RTL_LANGUAGES: Language[] = ["fa", "ar"];

// -----------------------------------------------------------------------------
// Language detection
// -----------------------------------------------------------------------------

function detectLanguage(text: string): Language | null {
  const value = text.trim().toLowerCase();

  if (value.length < 8) return null;

  if (/[\u3040-\u30ff\u3400-\u9fff]/u.test(value)) {
    return "ja";
  }

  if (/[\u0600-\u06ff]/u.test(value)) {
    return /[پچژگکی]/u.test(value) ? "fa" : "ar";
  }

  const scores: Partial<Record<Language, number>> = {};

  for (const [language, words] of Object.entries(WORDS)) {
    if (language === "fa" || language === "ar" || language === "ja") {
      continue;
    }

    scores[language as Language] = words.reduce((score, word) => {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, "gi");

      return score + (value.match(regex)?.length ?? 0);
    }, 0);
  }

  if (/[ñ¿¡]/i.test(value)) scores.es = (scores.es ?? 0) + 3;
  if (/[œæëÿ]/i.test(value)) scores.fr = (scores.fr ?? 0) + 3;
  if (/[ìòù]/i.test(value)) scores.it = (scores.it ?? 0) + 3;

  const ranked = Object.entries(scores).sort(
    (a, b) => (b[1] ?? 0) - (a[1] ?? 0),
  );

  if (!ranked.length || !ranked[0][1]) return "en";

  return ranked[0][0] as Language;
}

const REWRITE_LABELS: Record<RewriteKind, string> = {
  clean: "Cleaned-up version",
  list: "List and tasks found",
  shorten: "Shorter version",
};

// -----------------------------------------------------------------------------
// Recording (microphone -> WAV -> whisper through Electron)
// -----------------------------------------------------------------------------

type VocaBridge = {
  transcribeMeetingAudio?: (id: string, wav: ArrayBuffer) => void;
  onMeetingTranscript?: (
    callback: (id: string, text: string | null) => void,
  ) => () => void;
  // Local AI model download (see main.js)
  copyText?: (text: string) => Promise<boolean>;
  getLocalAiStatus?: () => Promise<LocalAiStatus>;
  downloadLocalAi?: () => Promise<LocalAiStatus>;
  cancelLocalAiDownload?: () => Promise<LocalAiStatus>;
  deleteLocalAiModel?: () => Promise<LocalAiStatus>;
};

type LocalAiStatus = {
  enabled: boolean;
  state: "stopped" | "missing" | "starting" | "ready" | "error";
  modelInstalled: boolean;
  download: {
    state: "idle" | "downloading" | "error";
    received: number;
    total: number;
    error: string | null;
  };
};

function formatMegabytes(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

function getVoca(): VocaBridge | undefined {
  return (window as unknown as { voca?: VocaBridge }).voca;
}

// whisper.cpp wants 16 kHz mono audio.
const RECORD_SAMPLE_RATE = 16000;

// Live transcription. The audio of the current "segment" is sent to whisper
// again every second, so a word that is only half spoken at one tick is
// completed at the next one and nothing is cut in the middle. A segment is
// closed (and its text made final) at a pause in the speech, or after
// MAX_SEGMENT_SECONDS at the quietest spot of the last seconds.
const TICK_MS = 1000;
const PAUSE_SECONDS = 0.8;
const MAX_SEGMENT_SECONDS = 12;
const TAIL_SECONDS = 0.3;
const PREROLL_SECONDS = 0.2;
const MIN_VOICE_SECONDS = 0.25;
const WHISPER_TIMEOUT_MS = 90000;
const FRAME = 320; // 20 ms at 16 kHz

const PAUSE_SAMPLES = PAUSE_SECONDS * RECORD_SAMPLE_RATE;
const MAX_SEGMENT_SAMPLES = MAX_SEGMENT_SECONDS * RECORD_SAMPLE_RATE;
const TAIL_SAMPLES = TAIL_SECONDS * RECORD_SAMPLE_RATE;
const PREROLL_SAMPLES = PREROLL_SECONDS * RECORD_SAMPLE_RATE;
const MIN_VOICE_SAMPLES = MIN_VOICE_SECONDS * RECORD_SAMPLE_RATE;

type LiveSegment = { text: string; closed: boolean };

type LiveJob = { segIndex: number; final: boolean; samples: Float32Array };

type RecSession = {
  stream: MediaStream;
  ctx: AudioContext;
  processor: ScriptProcessorNode;
  voca: Required<VocaBridge>;
  chunks: Float32Array[];
  segLen: number;
  voiceLen: number;
  silentLen: number;
  noiseFloor: number;
  lastPreviewVoice: number;
  segs: LiveSegment[];
  cur: number;
  queue: LiveJob[];
  running: boolean;
  pending: Map<string, (text: string | null) => void>;
  base: string;
  stopping: boolean;
  disposed: boolean;
  timer: number;
  unsubscribe: () => void;
};

function rmsOf(samples: Float32Array, from = 0, to = samples.length) {
  let sum = 0;

  for (let i = from; i < to; i++) sum += samples[i] * samples[i];

  return to > from ? Math.sqrt(sum / (to - from)) : 0;
}

function concatChunks(chunks: Float32Array[]) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Float32Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }

  return out;
}

function voiceThreshold(noiseFloor: number) {
  return Math.max(0.01, noiseFloor * 3);
}

function countVoice(samples: Float32Array, threshold: number) {
  let count = 0;

  for (let i = 0; i + FRAME <= samples.length; i += FRAME) {
    if (rmsOf(samples, i, i + FRAME) > threshold) count += FRAME;
  }

  return count;
}

function trailingSilence(samples: Float32Array, threshold: number) {
  let count = 0;

  for (let end = samples.length; end - FRAME >= 0; end -= FRAME) {
    if (rmsOf(samples, end - FRAME, end) > threshold) break;
    count += FRAME;
  }

  return count;
}

// Center of the quietest 100 ms between two positions: the safest place to
// cut a long stretch of continuous speech.
function quietestCut(samples: Float32Array, from: number, to: number) {
  const window = RECORD_SAMPLE_RATE / 10;
  const start = Math.max(0, from);
  const stop = Math.min(samples.length, to);
  let best = Math.max(0, Math.min(samples.length, stop));
  let bestRms = Infinity;

  for (let i = start; i + window <= stop; i += FRAME) {
    const value = rmsOf(samples, i, i + window);

    if (value < bestRms) {
      bestRms = value;
      best = i + window / 2;
    }
  }

  return Math.floor(best);
}

// whisper prints tags like [BLANK_AUDIO] or (music) when there is no speech.
function cleanTranscript(raw: string | null) {
  if (!raw) return "";

  const text = raw.replace(/\s+/g, " ").trim();

  if (/^[\[(][^\])]*[\])]$/.test(text)) return "";
  if (!/[\p{L}\p{N}]/u.test(text)) return "";

  return text;
}

function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeText(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true); // PCM header size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeText(36, "data");
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));

    view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }

  return buffer;
}

function formatTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

const QUICK_QUESTIONS = [
  "Who is responsible for what?",
  "What was decided?",
  "Summarize in 3 points",
];

// -----------------------------------------------------------------------------
// Main component
// -----------------------------------------------------------------------------

export default function NoteTaker() {
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [notes, setNotes] = useState<Note[]>([]);
  const [activeNote, setActiveNote] = useState<string | null>(null);
  const [manualLanguage, setManualLanguage] = useState<Language | "auto">(
    "auto",
  );
  const [message, setMessage] = useState("");

  // Recording
  const [recState, setRecState] = useState<
    "idle" | "recording" | "transcribing"
  >("idle");
  const [recSeconds, setRecSeconds] = useState(0);
  const recRef = useRef<RecSession | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  // Local AI (Qwen3 via llama-server)
  const [llmReady, setLlmReady] = useState(false);
  const [busy, setBusy] = useState<RewriteKind | "ask" | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<{
    question: string;
    text: string;
    found: boolean;
  } | null>(null);
  const [aiError, setAiError] = useState("");
  const [aiNotice, setAiNotice] = useState("");
  const [suggestion, setSuggestion] = useState<{
    kind: RewriteKind;
    text: string;
    source: string;
  } | null>(null);

  // ---------------------------------------------------------------------------
  // Local AI model download (the model is not inside the installer)
  // ---------------------------------------------------------------------------

  const [aiStatus, setAiStatus] = useState<LocalAiStatus | null>(null);

  const downloading = aiStatus?.download.state === "downloading";

  // false while unknown (plain browser or old preload): behaves like before.
  const modelMissing = aiStatus ? !aiStatus.modelInstalled : false;

  useEffect(() => {
    const voca = getVoca();

    if (!voca?.getLocalAiStatus) return;

    let cancelled = false;
    let timer: number | undefined;

    async function refresh() {
      try {
        const status = await voca!.getLocalAiStatus!();

        if (cancelled) return;

        setAiStatus(status);

        // Fast updates for the progress bar, slow otherwise.
        timer = window.setTimeout(
          refresh,
          status.download.state === "downloading" ? 500 : 5000,
        );
      } catch {
        // main.js is older than this page: leave the AI card as it was.
      }
    }

    refresh();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  async function startModelDownload() {
    try {
      setAiStatus(await getVoca()!.downloadLocalAi!());
    } catch {
      setAiError("Could not start the download.");
    }
  }

  async function cancelModelDownload() {
    try {
      setAiStatus(await getVoca()!.cancelLocalAiDownload!());
    } catch {}
  }

  // ---------------------------------------------------------------------------
  // Load saved notes
  // ---------------------------------------------------------------------------

  useEffect(() => {
    try {
      const stored = localStorage.getItem("voca-notes");

      if (stored) {
        const parsed: unknown = JSON.parse(stored);

        if (Array.isArray(parsed)) {
          setNotes(parsed);
        }
      }
    } catch {
      console.error("Could not load saved notes.");
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Local AI health check (the model needs a few seconds to load at launch)
  // ---------------------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    async function check() {
      const ready = await isLlmReady();

      if (cancelled) return;

      setLlmReady(ready);
      timer = window.setTimeout(check, ready ? 15000 : 3000);
    }

    check();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Recording cleanup when leaving the page
  // ---------------------------------------------------------------------------

  useEffect(() => {
    return () => {
      const r = recRef.current;

      if (!r) return;

      r.disposed = true;
      window.clearInterval(r.timer);
      r.processor.disconnect();
      r.stream.getTracks().forEach((track) => track.stop());
      void r.ctx.close().catch(() => {});
      r.unsubscribe();
      recRef.current = null;
    };
  }, []);

  // Keep the newest words in view while recording.
  useEffect(() => {
    const editor = editorRef.current;

    if (recState === "recording" && editor) {
      editor.scrollTop = editor.scrollHeight;
    }
  }, [content, recState]);

  // ---------------------------------------------------------------------------
  // Derived values
  // ---------------------------------------------------------------------------

  const detectedLanguage = useMemo(() => detectLanguage(content), [content]);

  const language =
    manualLanguage === "auto" ? (detectedLanguage ?? "en") : manualLanguage;

  const direction = RTL_LANGUAGES.includes(language) ? "rtl" : "ltr";

  const canUseAi =
    llmReady && !busy && recState === "idle" && content.trim().length > 0;

  // ---------------------------------------------------------------------------
  // Note actions
  // ---------------------------------------------------------------------------

  function saveNote() {
    if (!content.trim()) {
      setMessage("Write something before saving.");
      return;
    }

    const note: Note = {
      id: activeNote ?? crypto.randomUUID(),
      title: title.trim() || "Untitled note",
      content,
      updatedAt: Date.now(),
    };

    const updated = [note, ...notes.filter((item) => item.id !== note.id)];

    setNotes(updated);
    setActiveNote(note.id);

    try {
      localStorage.setItem("voca-notes", JSON.stringify(updated));
      setMessage("Note saved successfully.");
    } catch {
      setMessage("Could not save note. Local storage may be full.");
    }
  }

  function openNote(note: Note) {
    setActiveNote(note.id);
    setTitle(note.title);
    setContent(note.content);
    setMessage("");
    setAiError("");
    setAiNotice("");
    setSuggestion(null);
    setAnswer(null);
  }

  function newNote() {
    setActiveNote(null);
    setTitle("");
    setContent("");
    setMessage("");
    setAiError("");
    setAiNotice("");
    setSuggestion(null);
    setAnswer(null);
  }

  function deleteNote(id: string) {
    const updated = notes.filter((note) => note.id !== id);

    setNotes(updated);

    try {
      localStorage.setItem("voca-notes", JSON.stringify(updated));
    } catch {
      setMessage("Could not update saved notes.");
    }

    if (activeNote === id) newNote();
  }

  // ---------------------------------------------------------------------------
  // Recording actions (live transcription)
  // ---------------------------------------------------------------------------

  // The note is the text it had before recording plus every segment so far.
  function renderLive(r: RecSession) {
    if (r.disposed) return;

    const live = r.segs
      .map((segment) => segment.text)
      .filter(Boolean)
      .join(" ");
    const base = r.base.trimEnd();

    setContent(base && live ? `${base}\n\n${live}` : base || live);
  }

  function transcribeSamples(
    r: RecSession,
    samples: Float32Array,
  ): Promise<string | null> {
    const id = crypto.randomUUID();

    return new Promise((resolve) => {
      const timeout = window.setTimeout(() => {
        r.pending.delete(id);
        resolve(null);
      }, WHISPER_TIMEOUT_MS);

      r.pending.set(id, (text) => {
        window.clearTimeout(timeout);
        resolve(text);
      });

      r.voca.transcribeMeetingAudio(
        id,
        encodeWav(samples, RECORD_SAMPLE_RATE),
      );
    });
  }

  // One whisper call at a time. Final jobs keep their order; a preview job is
  // only added when nothing else is waiting, so slow machines just update
  // less often instead of falling behind.
  async function pump(r: RecSession) {
    if (r.running) return;

    r.running = true;

    while (r.queue.length) {
      const job = r.queue.shift()!;
      const raw = await transcribeSamples(r, job.samples);
      const segment = r.segs[job.segIndex];

      if (raw !== null && segment && (job.final || !segment.closed)) {
        segment.text = cleanTranscript(raw);
      }

      renderLive(r);
    }

    r.running = false;

    if (r.stopping) finishRecording(r);
  }

  function finishRecording(r: RecSession) {
    if (r.disposed || recRef.current !== r) return;

    r.unsubscribe();
    renderLive(r);
    recRef.current = null;
    setRecState("idle");

    const hasText = r.segs.some((segment) => segment.text);

    setMessage(
      hasText ? "Recording added to the note." : "No speech was recognized.",
    );
  }

  // Close the open segment: its audio becomes a final job. Audio from
  // restFrom on stays in the buffer and starts the next segment, so words
  // spoken around the cut are never dropped.
  function closeSegment(r: RecSession, end: number, restFrom: number) {
    const all = concatChunks(r.chunks);
    const segmentSamples = all.slice(0, Math.min(end, all.length));
    const rest = all.slice(Math.min(restFrom, all.length));
    const threshold = voiceThreshold(r.noiseFloor);

    if (r.voiceLen >= MIN_VOICE_SAMPLES) {
      r.queue.push({ segIndex: r.cur, final: true, samples: segmentSamples });
      r.segs[r.cur].closed = true;
      r.segs.push({ text: "", closed: false });
      r.cur = r.segs.length - 1;
    }

    r.chunks = rest.length ? [rest] : [];
    r.segLen = rest.length;
    r.voiceLen = countVoice(rest, threshold);
    r.silentLen = trailingSilence(rest, threshold);
    r.lastPreviewVoice = -1;
  }

  function handleAudio(r: RecSession, chunk: Float32Array) {
    r.chunks.push(chunk);
    r.segLen += chunk.length;

    const rms = rmsOf(chunk);

    // Follow the background noise: down fast, up slowly.
    r.noiseFloor =
      rms < r.noiseFloor
        ? rms
        : r.noiseFloor + (rms - r.noiseFloor) * 0.002;

    if (rms > voiceThreshold(r.noiseFloor)) {
      r.voiceLen += chunk.length;
      r.silentLen = 0;
    } else {
      r.silentLen += chunk.length;
    }

    if (r.voiceLen > 0 && r.silentLen >= PAUSE_SAMPLES) {
      // The speaker paused: finish this segment.
      closeSegment(
        r,
        r.segLen - r.silentLen + TAIL_SAMPLES,
        r.segLen - PREROLL_SAMPLES,
      );
      pump(r);
    } else if (r.voiceLen === 0 && r.segLen > 3 * RECORD_SAMPLE_RATE) {
      // Only silence so far: keep a short lead-in, drop the rest.
      closeSegment(r, 0, r.segLen - PREROLL_SAMPLES);
    } else if (r.segLen >= MAX_SEGMENT_SAMPLES) {
      // Long continuous speech: cut at the quietest point of the last seconds.
      const all = concatChunks(r.chunks);
      const cut = quietestCut(
        all,
        all.length - 4 * RECORD_SAMPLE_RATE,
        all.length - RECORD_SAMPLE_RATE / 2,
      );

      closeSegment(r, cut, cut);
      pump(r);
    }
  }

  // Every second: send everything of the open segment, so the text of the
  // words still being spoken keeps improving.
  function tick(r: RecSession) {
    setRecSeconds((seconds) => seconds + 1);

    if (
      r.stopping ||
      r.running ||
      r.queue.length ||
      r.voiceLen < MIN_VOICE_SAMPLES ||
      r.voiceLen === r.lastPreviewVoice
    ) {
      return;
    }

    r.lastPreviewVoice = r.voiceLen;
    r.queue.push({
      segIndex: r.cur,
      final: false,
      samples: concatChunks(r.chunks),
    });
    pump(r);
  }

  async function startRecording() {
    if (recState !== "idle") return;

    const voca = getVoca();

    if (!voca?.transcribeMeetingAudio || !voca.onMeetingTranscript) {
      setMessage("Recording only works inside the Voca app.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });

      const ctx = new AudioContext({ sampleRate: RECORD_SAMPLE_RATE });
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);

      const r: RecSession = {
        stream,
        ctx,
        processor,
        voca: voca as Required<VocaBridge>,
        chunks: [],
        segLen: 0,
        voiceLen: 0,
        silentLen: 0,
        noiseFloor: 0.01,
        lastPreviewVoice: -1,
        segs: [{ text: "", closed: false }],
        cur: 0,
        queue: [],
        running: false,
        pending: new Map(),
        base: content,
        stopping: false,
        disposed: false,
        timer: 0,
        unsubscribe: () => {},
      };

      // One listener for the whole recording; replies are matched by id.
      r.unsubscribe = voca.onMeetingTranscript((id, text) => {
        const resolve = r.pending.get(id);

        if (resolve) {
          r.pending.delete(id);
          resolve(text);
        }
      });

      processor.onaudioprocess = (event) => {
        if (r.stopping) return;

        handleAudio(r, new Float32Array(event.inputBuffer.getChannelData(0)));
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      r.timer = window.setInterval(() => tick(r), TICK_MS);
      recRef.current = r;

      setMessage("");
      setAiNotice("");
      setRecSeconds(0);
      setRecState("recording");
    } catch {
      setMessage("Could not access the microphone.");
    }
  }

  async function stopRecording() {
    const r = recRef.current;

    if (!r || r.stopping) return;

    r.stopping = true;
    window.clearInterval(r.timer);
    r.processor.disconnect();
    r.stream.getTracks().forEach((track) => track.stop());

    try {
      await r.ctx.close();
    } catch {
      // Already closed.
    }

    // Send what is left (without the trailing silence) as the last segment.
    closeSegment(r, r.segLen - r.silentLen + TAIL_SAMPLES, r.segLen);
    setRecState("transcribing");

    if (r.running) return; // the running loop finishes when the queue is empty

    if (r.queue.length) {
      pump(r);
    } else {
      finishRecording(r);
    }
  }

  // ---------------------------------------------------------------------------
  // Local AI actions
  // ---------------------------------------------------------------------------

  async function rewrite(kind: RewriteKind) {
    if (!canUseAi) return;

    // Remember which text this answer belongs to. If the user keeps typing,
    // the suggestion is hidden instead of replacing newer text.
    const source = content;

    setBusy(kind);
    setAiError("");
    setAiNotice("");

    try {
      const text = await rewriteText(kind, source, LANGUAGE_NAMES[language]);

      if (text === null) {
        setSuggestion(null);
        setAiNotice("No list or tasks found in this note.");
        return;
      }

      setSuggestion({ kind, text, source });
    } catch (error) {
      setAiError(
        error instanceof Error ? error.message : "Local AI failed. Try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function ask(quickQuestion?: string) {
    const text = (quickQuestion ?? question).trim();

    if (!text || !canUseAi) return;

    setQuestion(text);
    setBusy("ask");
    setAiError("");
    setAiNotice("");

    try {
      const result = await askAboutNote(text, content);

      setAnswer(
        result === null
          ? {
              question: text,
              text: "I couldn't find the answer to that in this note.",
              found: false,
            }
          : { question: text, text: result, found: true },
      );
    } catch (error) {
      setAiError(
        error instanceof Error ? error.message : "Local AI failed. Try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  function addAnswerToNote() {
    if (!answer || !answer.found) return;

    setContent(`${content.trimEnd()}\n\n${answer.question}\n${answer.text}`);
    setAnswer(null);
    setMessage("Answer added to the note.");
  }

  function applySuggestion() {
    if (!suggestion) return;

    // A list only holds the tasks found, so add it under the note instead of
    // replacing the whole note.
    setContent(
      suggestion.kind === "list"
        ? `${content.trimEnd()}\n\n${suggestion.text}`
        : suggestion.text,
    );
    setSuggestion(null);
    setMessage(
      suggestion.kind === "list" ? "List added to the note." : "Suggestion applied.",
    );
  }

  // ---------------------------------------------------------------------------
  // Copy and export
  // ---------------------------------------------------------------------------

  async function copyText(text: string) {
    let ok = false;

    // Electron: copy through the main process (always allowed).
    try {
      const voca = getVoca();
      if (voca?.copyText) ok = await voca.copyText(text);
    } catch {
      ok = false;
    }

    // Browser fallback.
    if (!ok) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }

    setMessage(ok ? "Copied to clipboard." : "Could not copy to the clipboard.");
  }

  function downloadText(
    text: string,
    filename: string,
    type = "text/markdown;charset=utf-8",
  ) {
    const blob = new Blob(["\uFEFF", text], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = filename;

    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    setMessage("File exported.");
  }

  function safeFilename(name: string) {
    return name
      .replace(/[\\/:*?"<>|]/g, "-")
      .replace(/\s+/g, "-")
      .trim();
  }

  function getFilename() {
    return safeFilename(title || "note") || "note";
  }

  function exportNote() {
    downloadText(
      `# ${title || "Untitled note"}\n\n${content}`,
      `${getFilename()}.md`,
    );
  }

  // ---------------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------------

  return (
    <main className="dashboard notetaker">
      <div className="topbar">
        <h1 className="title">Note Taker</h1>

        <button
          className="accessibility-btn arrowleft"
          onClick={() => router.push("/home")}
          aria-label="Go back home"
        >
          <ArrowLeft color="#2d2d2d" />
        </button>
      </div>

      {/* Workspace */}
      <section className="dashboard-card">
        <div className="notetaker-section-header">
          <h3>Your workspace</h3>

          <span className="notetaker-private">
            <span />
            Saved locally
          </span>
        </div>

        <input
          className="notetaker-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Untitled note"
          aria-label="Note title"
        />

        <textarea
          ref={editorRef}
          className="notetaker-editor"
          value={content}
          onChange={(event) => {
            setContent(event.target.value);
            setAiNotice("");
          }}
          placeholder="Start writing your thoughts..."
          dir={direction}
          lang={language}
          aria-label="Note content"
          readOnly={recState !== "idle"}
          spellCheck
        />

        <div className="notetaker-toolbar">
          <div className="notetaker-language">
            <span className="notetaker-language-dot" />

            <span>
              {manualLanguage === "auto"
                ? `Auto: ${LANGUAGE_NAMES[language]}`
                : `Manual: ${LANGUAGE_NAMES[language]}`}
            </span>
          </div>

          <select
            className="notetaker-select"
            value={manualLanguage}
            onChange={(event) =>
              setManualLanguage(event.target.value as Language | "auto")
            }
            aria-label="Note language"
          >
            <option value="auto">Auto detect</option>

            {Object.entries(LANGUAGE_NAMES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <div className="notetaker-actions">
          <button
            className="dashboard-btn notetaker-record-btn"
            data-recording={recState === "recording"}
            onClick={recState === "recording" ? stopRecording : startRecording}
            disabled={recState === "transcribing"}
            aria-pressed={recState === "recording"}
          >
            {recState === "recording" ? (
              <>
                <Square size={14} />
                Stop recording · {formatTime(recSeconds)}
              </>
            ) : (
              <>
                <Mic size={14} />
                {recState === "transcribing"
                  ? "Transcribing…"
                  : "Start recording"}
              </>
            )}
          </button>

          <button className="dashboard-btn primary" onClick={saveNote}>
            <Save size={14} />
            Save note
          </button>

          <button
            className="dashboard-btn"
            onClick={() => copyText(content)}
            disabled={!content.trim()}
          >
            <Copy size={14} />
            Copy
          </button>

          <button
            className="dashboard-btn"
            onClick={exportNote}
            disabled={!content.trim()}
          >
            <Download size={14} />
            Export note
          </button>

          <button className="dashboard-btn" onClick={newNote}>
            <Plus size={14} />
            New note
          </button>
        </div>

        {message && (
          <p className="notetaker-message" role="status">
            {message}
          </p>
        )}
      </section>

      {/* Local AI */}
      <section className="dashboard-card">
        <div className="notetaker-section-header">
          <h3>Local AI</h3>

          <span className="notetaker-ai-status" data-ready={llmReady}>
            <span className="notetaker-ai-dot" />
            {llmReady
              ? "Ready"
              : downloading
                ? "Downloading"
                : modelMissing
                  ? "Not downloaded"
                  : "Not running"}
          </span>
        </div>

        {modelMissing && aiStatus && (
          <div className="notetaker-download">
            {downloading ? (
              <>
                <div className="notetaker-download-row">
                  <span>
                    Downloading local AI…{" "}
                    {aiStatus.download.total > 0
                      ? `${formatMegabytes(aiStatus.download.received)} / ${formatMegabytes(aiStatus.download.total)}`
                      : formatMegabytes(aiStatus.download.received)}
                  </span>

                  <button
                    type="button"
                    className="notetaker-tool-btn"
                    onClick={cancelModelDownload}
                  >
                    <X size={14} />
                    <span>Cancel</span>
                  </button>
                </div>

                <div
                  className="notetaker-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={
                    aiStatus.download.total
                      ? Math.round(
                          (aiStatus.download.received /
                            aiStatus.download.total) *
                            100,
                        )
                      : undefined
                  }
                >
                  <div
                    className="notetaker-progress-bar"
                    style={{
                      width: aiStatus.download.total
                        ? `${(aiStatus.download.received / aiStatus.download.total) * 100}%`
                        : "30%",
                    }}
                  />
                </div>
              </>
            ) : (
              <>
                <p className="notetaker-ai-hint" style={{ margin: 0 }}>
                  The local AI is not installed yet. It is a one-time download
                  of about 640 MB, runs fully on your computer, and keeps the
                  app itself small.
                </p>

                {aiStatus.download.error && (
                  <p className="notetaker-error" role="alert">
                    {aiStatus.download.error}
                  </p>
                )}

                <div className="notetaker-actions">
                  <button
                    type="button"
                    className="dashboard-btn"
                    onClick={startModelDownload}
                  >
                    <Download size={14} />
                    {aiStatus.download.error ? "Try again" : "Download AI"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        <div className="notetaker-actions notetaker-ai-actions">
          <button
            className="dashboard-btn"
            onClick={() => rewrite("clean")}
            disabled={!canUseAi}
          >
            <WandSparkles size={14} />
            {busy === "clean" ? "Working…" : "Clean up"}
          </button>

          <button
            className="dashboard-btn"
            onClick={() => rewrite("list")}
            disabled={!canUseAi}
          >
            <List size={14} />
            {busy === "list" ? "Working…" : "Make list"}
          </button>

          <button
            className="dashboard-btn"
            onClick={() => rewrite("shorten")}
            disabled={!canUseAi}
          >
            <Scissors size={14} />
            {busy === "shorten" ? "Working…" : "Shorten"}
          </button>
        </div>

        {aiError && (
          <p className="notetaker-error" role="alert">
            {aiError}
          </p>
        )}

        {suggestion && suggestion.source === content ? (
          <div className="notetaker-suggestion" dir={direction} lang={language}>
            <div className="notetaker-result-heading">
              <div className="notetaker-result-title">
                <Sparkles size={15} />
                <span>{REWRITE_LABELS[suggestion.kind]}</span>
              </div>

              <div className="notetaker-result-actions">
                <button
                  type="button"
                  className="notetaker-tool-btn notetaker-export-btn"
                  onClick={applySuggestion}
                >
                  <Check size={14} />
                  <span>{suggestion.kind === "list" ? "Add to note" : "Apply"}</span>
                </button>

                <button
                  type="button"
                  className="notetaker-tool-btn"
                  onClick={() => copyText(suggestion.text)}
                >
                  <Copy size={14} />
                  <span>Copy</span>
                </button>

                <button
                  type="button"
                  className="notetaker-tool-btn"
                  onClick={() => setSuggestion(null)}
                >
                  <X size={14} />
                  <span>Discard</span>
                </button>
              </div>
            </div>

            <p className="notetaker-suggestion-text">{suggestion.text}</p>
          </div>
        ) : (
          <p className="notetaker-ai-hint">
            {aiNotice ||
              (llmReady
                ? "Write a note, then choose an action. You can review the result before applying it."
                : modelMissing
                  ? "Download the local AI above to unlock these buttons."
                  : "The local model is still loading or turned off. The buttons unlock when it is ready.")}
          </p>
        )}

        <div className="notetaker-ask">
          <div className="notetaker-ask-chips">
            {QUICK_QUESTIONS.map((quick) => (
              <button
                key={quick}
                type="button"
                className="notetaker-chip"
                onClick={() => ask(quick)}
                disabled={!canUseAi}
              >
                {quick}
              </button>
            ))}
          </div>

          <div className="notetaker-ask-row">
            <input
              className="notetaker-ask-input"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") ask();
              }}
              placeholder="Ask about this note, for example a meeting transcript"
              aria-label="Ask about this note"
            />

            <button
              className="dashboard-btn primary"
              onClick={() => ask()}
              disabled={!canUseAi || !question.trim()}
            >
              {busy === "ask" ? "Thinking…" : "Ask"}
            </button>
          </div>
        </div>

        {answer && (
          <div className="notetaker-suggestion">
            <p className="notetaker-answer-question">{answer.question}</p>

            <p className="notetaker-suggestion-text">{answer.text}</p>

            <div className="notetaker-result-actions notetaker-answer-actions">
              {answer.found && (
                <button
                  type="button"
                  className="notetaker-tool-btn notetaker-export-btn"
                  onClick={addAnswerToNote}
                >
                  <Check size={14} />
                  <span>Add to note</span>
                </button>
              )}

              <button
                type="button"
                className="notetaker-tool-btn"
                onClick={() => copyText(answer.text)}
              >
                <Copy size={14} />
                <span>Copy</span>
              </button>

              <button
                type="button"
                className="notetaker-tool-btn"
                onClick={() => setAnswer(null)}
              >
                <X size={14} />
                <span>Clear</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Saved notes */}
      <section className="dashboard-card">
        <div className="notetaker-section-header">
          <h3>Your notes</h3>

          <span className="notetaker-count">{notes.length}</span>
        </div>

        {notes.length === 0 ? (
          <div className="history-empty">
            Your saved notes will appear here.
          </div>
        ) : (
          <div className="history-list">
            {notes.map((note) => (
              <div className="notetaker-saved-note" key={note.id}>
                <button
                  className="notetaker-note-open"
                  onClick={() => openNote(note)}
                >
                  <strong>{note.title}</strong>

                  <span>{note.content.slice(0, 100)}</span>

                  <small>{new Date(note.updatedAt).toLocaleString()}</small>
                </button>

                <button
                  className="notetaker-delete-btn"
                  onClick={() => deleteNote(note.id)}
                  aria-label={`Delete ${note.title}`}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="notetaker-footer">Voca · Your notes stay on your device.</p>
    </main>
  );
}