"use client";

import { sendAudioToVoca } from "@/lib/audio";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

const TARGET_SAMPLE_RATE = 16000;

// -----------------------------------------------------------------------
// Audio processing
// -----------------------------------------------------------------------

function downsampleBuffer(
  buffer: Float32Array,
  inputSampleRate: number,
  outputSampleRate: number,
): Float32Array {
  if (outputSampleRate === inputSampleRate) {
    return buffer;
  }

  const ratio = inputSampleRate / outputSampleRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);

  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);

    let accum = 0;
    let count = 0;

    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }

    result[offsetResult] = count > 0 ? accum / count : 0;

    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }

  return result;
}

function floatTo16BitPCM(float32Array: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);

  let offset = 0;

  for (let i = 0; i < float32Array.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return buffer;
}

function encodeWav(pcm16: ArrayBuffer, sampleRate: number): ArrayBuffer {
  const numChannels = 1;
  const bitDepth = 16;
  const byteRate = (sampleRate * numChannels * bitDepth) / 8;
  const blockAlign = (numChannels * bitDepth) / 8;
  const dataSize = pcm16.byteLength;

  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  function writeString(offset: number, str: string) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  new Uint8Array(buffer, 44).set(new Uint8Array(pcm16));

  return buffer;
}

// -----------------------------------------------------------------------
// THEMES
// -----------------------------------------------------------------------

type ThemeConfig = {
  visual: "bars" | "dots";
  bars: number;
  processing: "wave" | "typing";
  orb: boolean;
  orbInResult: boolean;
  label: boolean;
  labels: { listening: string; processing: string };
};

const THEMES: Record<string, ThemeConfig> = {
  notch: {
    visual: "bars",
    bars: 9,
    processing: "wave",
    orb: true,
    orbInResult: false,
    label: false,
    labels: { listening: "Listening", processing: "Transcribing" },
  },

  island: {
    visual: "bars",
    bars: 9,
    processing: "wave",
    orb: true,
    orbInResult: false,
    label: false,
    labels: { listening: "Listening", processing: "Transcribing" },
  },

  glass: {
    visual: "bars",
    bars: 7,
    processing: "wave",
    orb: true,
    orbInResult: true,
    label: true,
    labels: { listening: "Listening", processing: "Transcribing" },
  },

  classic: {
    visual: "dots",
    bars: 0,
    processing: "wave",
    orb: false,
    orbInResult: false,
    label: true,
    labels: { listening: "Listening…", processing: "Transcribing…" },
  },
};

const ACTIVE_THEME = "notch";
const THEME_STORAGE_KEY = "voca-theme";

const FONT_STORAGE_KEY = "voca-font";

const FONT_CSS_VARS: Record<string, string> = {
  pixel: "var(--font-geist-pixel-square)",
  serif: "var(--font-geist-serif-square)",
};

function barWeight(i: number, count: number) {
  const mid = (count - 1) / 2;
  return mid === 0 ? 1 : 1 - (Math.abs(i - mid) / mid) * 0.35;
}

const LANGUAGE_MESSAGE = /^Language:\s*(.+)$/i;
const BLANK_AUDIO = "[BLANK_AUDIO]";

const GOOGLE_SEARCH_PREFIX = "search google for ";
const BING_SEARCH_PREFIX = "search bing for ";

type NotchState = "idle" | "listening" | "processing" | "result";
type ResultKind = "info" | "error";

const PROCESSING_TIMEOUT_MS = 30000;
const MIN_DWELL_MS = 1800;
const DWELL_MS_PER_CHAR = 60;

// -----------------------------------------------------------------------
// Visualizer
// -----------------------------------------------------------------------

function Visualizer({
  visual,
  bars: barCount,
  processing,
  mode,
  levelRef,
  rootRef,
}: {
  visual: ThemeConfig["visual"];
  bars: number;
  processing: ThemeConfig["processing"];
  mode: "listening" | "processing";
  levelRef: React.MutableRefObject<number>;
  rootRef: React.RefObject<HTMLDivElement | null>;
}) {
  const barsRef = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    const bars = barsRef.current;

    if (mode !== "listening") {
      rootRef.current?.style.setProperty("--level", "0");

      bars.forEach((bar) => {
        if (bar) bar.style.transform = "";
      });

      return;
    }

    let raf = 0;
    let smooth = 0;

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    const tick = (t: number) => {
      const raw = Math.min(1, levelRef.current * 7);

      smooth = raw > smooth ? raw : smooth * 0.88 + raw * 0.12;

      const v = Math.pow(smooth, 0.6);

      rootRef.current?.style.setProperty("--level", v.toFixed(3));

      bars.forEach((bar, i) => {
        if (!bar) return;

        const idle = reduced ? 0.22 : 0.22 + 0.12 * Math.sin(t / 220 + i * 0.7);
        const wobble = reduced ? 1 : 0.7 + 0.3 * Math.sin(t / 95 + i * 1.7);
        const h = Math.min(
          1,
          idle + v * barWeight(i, bars.length) * wobble,
        );

        bar.style.transform = `scaleY(${h.toFixed(3)})`;
      });

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(raf);
  }, [mode, levelRef, rootRef]);

  if (mode === "processing" && processing === "typing") {
    return (
      <span className="notch-typing">
        <span />
        <span />
        <span />
      </span>
    );
  }

  if (visual === "dots") {
    return <span className="notch-dot" data-mode={mode} />;
  }

  return (
    <span className="notch-bars" data-mode={mode}>
      {Array.from({ length: barCount }, (_, i) => (
        <span
          key={i}
          className="notch-bar"
          style={{ "--i": i } as React.CSSProperties}
          ref={(el) => {
            barsRef.current[i] = el;
          }}
        />
      ))}
    </span>
  );
}

// -----------------------------------------------------------------------
// Result
// -----------------------------------------------------------------------

function ResultContent({ text }: { text: string }) {
  const language = text.match(LANGUAGE_MESSAGE);

  if (language) {
    return (
      <>
        <span className="notch-tag">Language</span>
        <span className="notch-result" dir="auto">
          {language[1]}
        </span>
      </>
    );
  }

  return (
    <span className="notch-result" dir="auto">
      {text}
    </span>
  );
}

// -----------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------

export default function Home() {
  const [notchState, setNotchState] = useState<NotchState>("idle");
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<ResultKind>("info");
  const [theme, setTheme] = useState<string>(ACTIVE_THEME);
  const [fontId, setFontId] = useState<string>("pixel");

  const notchRef = useRef<HTMLDivElement | null>(null);
  const levelRef = useRef(0);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const chunksRef = useRef<Float32Array[]>([]);
  const recordingRef = useRef(false);

  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const processingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // Which content the notch last showed, so it can fade out (not vanish)
  // when the state returns to idle.
  const shownRef = useRef<"live" | "result">("live");

  // Mirrors notchState so timers can read it without a setState updater.
  const stateRef = useRef<NotchState>("idle");

  // Show a result (or error) in the notch, then return to idle after a
  // dwell time that scales with the text length.
  const showResult = useCallback((text: string, kind: ResultKind = "info") => {
    setMessage(text);
    setMessageKind(kind);
    setNotchState("result");

    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
    }

    hideTimerRef.current = setTimeout(
      () => setNotchState("idle"),
      Math.max(MIN_DWELL_MS, text.length * DWELL_MS_PER_CHAR),
    );
  }, []);

  // Load theme and font preferences.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);

      if (saved && THEMES[saved]) {
        setTheme(saved);
      }

      const savedFont = localStorage.getItem(FONT_STORAGE_KEY);

      if (savedFont && FONT_CSS_VARS[savedFont]) {
        setFontId(savedFont);
      }
    } catch {
      // Keep defaults.
    }

    function onStorage(e: StorageEvent) {
      if (e.key === THEME_STORAGE_KEY && e.newValue && THEMES[e.newValue]) {
        setTheme(e.newValue);
      }

      if (
        e.key === FONT_STORAGE_KEY &&
        e.newValue &&
        FONT_CSS_VARS[e.newValue]
      ) {
        setFontId(e.newValue);
      }
    }

    window.addEventListener("storage", onStorage);

    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Measure notch width for result messages.
  useLayoutEffect(() => {
    const notch = notchRef.current;
    if (!notch) return;

    if (notchState !== "result") {
      notch.style.removeProperty("--result-w");
      return;
    }

    let cancelled = false;

    const measure = () => {
      if (cancelled) return;

      const content = notch.querySelector<HTMLElement>(".notch-content");
      const text = notch.querySelector<HTMLElement>(".notch-result");
      const tag = notch.querySelector<HTMLElement>(".notch-tag");

      if (!content || !text) return;

      const prevFlex = text.style.flex;
      text.style.flex = "none";

      const textW = text.getBoundingClientRect().width;

      text.style.flex = prevFlex;

      const gap = parseFloat(getComputedStyle(content).columnGap) || 0;
      const tagW = tag ? tag.getBoundingClientRect().width + gap : 0;

      const padding = 36;

      const openW =
        parseFloat(getComputedStyle(notch).getPropertyValue("--open-w")) || 0;

      const max = window.innerWidth - 16;

      const width = Math.min(
        max,
        Math.max(openW, Math.ceil(textW + tagW + padding)),
      );

      notch.style.setProperty("--result-w", `${width}px`);
    };

    measure();

    document.fonts?.ready.then(measure);

    return () => {
      cancelled = true;
    };
  }, [notchState, message, fontId]);

  // Initialize microphone.
  useEffect(() => {
    let cancelled = false;

    async function initMic() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;

        const source = audioCtx.createMediaStreamSource(stream);
        sourceRef.current = source;

        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (e) => {
          if (!recordingRef.current) {
            levelRef.current = 0;
            return;
          }

          const data = e.inputBuffer.getChannelData(0);

          let sum = 0;

          for (let i = 0; i < data.length; i++) {
            sum += data[i] * data[i];
          }

          levelRef.current = Math.sqrt(sum / data.length);

          chunksRef.current.push(new Float32Array(data));
        };

        const silentGain = audioCtx.createGain();
        silentGain.gain.value = 0;

        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(audioCtx.destination);
      } catch (err) {
        console.error("[Voca] Microphone access failed:", err);

        if (!cancelled) {
          showResult("Microphone unavailable. Check permissions.", "error");
        }
      }
    }

    initMic();

    return () => {
      cancelled = true;

      processorRef.current?.disconnect();
      sourceRef.current?.disconnect();

      streamRef.current?.getTracks().forEach((t) => t.stop());

      audioCtxRef.current?.close();
    };
  }, [showResult]);

  // Convert captured audio to WAV and send to Whisper.
  async function flushAndSend(): Promise<boolean> {
    const audioCtx = audioCtxRef.current;
    const chunks = chunksRef.current;

    chunksRef.current = [];

    if (!audioCtx || chunks.length === 0) {
      return false;
    }

    return sendAudioToVoca(chunks, audioCtx.sampleRate);
  }

  // Listen for Alt key state.
  useEffect(() => {
    // NOTE: needs onAltState in preload to return an unsubscribe function.
    const off = window.voca?.onAltState((isDown) => {
      if (isDown) {
        if (hideTimerRef.current) {
          clearTimeout(hideTimerRef.current);
        }

        if (processingTimeoutRef.current) {
          clearTimeout(processingTimeoutRef.current);
          processingTimeoutRef.current = null;
        }

        // Browsers can suspend the context until a user gesture.
        audioCtxRef.current?.resume();

        setMessage("");
        setNotchState("listening");

        chunksRef.current = [];
        recordingRef.current = true;
      } else {
        recordingRef.current = false;
        levelRef.current = 0;

        setNotchState("processing");

        flushAndSend()
          .catch((err) => {
            console.error("[Voca] Sending audio failed:", err);
            return null;
          })
          .then((sent) => {
            // A new press started while this one was being sent.
            if (recordingRef.current) return;

            if (sent === null) {
              showResult("Couldn't process audio. Try again.", "error");
              return;
            }

            // Too short or empty: nothing was sent, so nothing will come back.
            if (!sent) {
              setNotchState("idle");
              return;
            }

            if (processingTimeoutRef.current) {
              clearTimeout(processingTimeoutRef.current);
            }

            processingTimeoutRef.current = setTimeout(() => {
              processingTimeoutRef.current = null;
              if (stateRef.current === "processing") {
                showResult("Took too long. Try again.", "error");
              }
            }, PROCESSING_TIMEOUT_MS);
          });
      }
    }) as unknown as (() => void) | undefined;

    return () => {
      if (typeof off === "function") off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showResult]);

  // Handle Whisper transcription results.
  useEffect(() => {
    const unsubscribe = window.voca?.onTranscriptionResult?.((text) => {
      console.log("[Voca] Transcript:", text);

      if (processingTimeoutRef.current) {
        clearTimeout(processingTimeoutRef.current);
        processingTimeoutRef.current = null;
      }

      if (!text) {
        setNotchState("idle");
        return;
      }

      const trimmed = text.trim();
      const lower = trimmed.toLowerCase();

      // Google and Bing voice commands.
      const openSearch = (
        prefix: string,
        makeUrl: (q: string) => string,
      ) => {
        const query = trimmed.slice(prefix.length).trim();

        if (query) {
          window.open(makeUrl(query), "_blank");
        }

        setNotchState("idle");
      };

      if (lower.startsWith(GOOGLE_SEARCH_PREFIX)) {
        openSearch(
          GOOGLE_SEARCH_PREFIX,
          (q) =>
            `https://www.google.com/search?q=${encodeURIComponent(q)}`,
        );

        return;
      }

      if (lower.startsWith(BING_SEARCH_PREFIX)) {
        openSearch(
          BING_SEARCH_PREFIX,
          (q) =>
            `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
        );

        return;
      }

      const isLanguage = LANGUAGE_MESSAGE.test(trimmed);
      const isBlank = trimmed === BLANK_AUDIO;

      // Normal dictation closes the notch.
      if (!isLanguage && !isBlank) {
        setNotchState("idle");
        return;
      }

      showResult(isBlank ? "Try another time" : trimmed);
    });

    return () => {
      unsubscribe?.();

      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }

      if (processingTimeoutRef.current) {
        clearTimeout(processingTimeoutRef.current);
      }
    };
  }, [showResult]);

  // Short notices from main.js, e.g. "Persian model not downloaded".
  useEffect(() => {
    const unsubscribe = (window as any).voca?.onNotchMessage?.(
      (msg: { text: string; kind: "info" | "error" }) => {
        if (processingTimeoutRef.current) {
          clearTimeout(processingTimeoutRef.current);
          processingTimeoutRef.current = null;
        }

        showResult(msg.text, msg.kind === "error" ? "error" : "info");
      },
    );

    return () => {
      unsubscribe?.();
    };
  }, [showResult]);

  const config = THEMES[theme] ?? THEMES[ACTIVE_THEME];

  const live =
    notchState === "listening" || notchState === "processing";

  stateRef.current = notchState;

  if (notchState === "result") shownRef.current = "result";
  else if (live) shownRef.current = "live";

  const shown = shownRef.current;

  return (
    <main className="container">
      <span className="sr-only" role="status" aria-live="polite">
        {notchState === "listening"
          ? config.labels.listening
          : notchState === "processing"
            ? config.labels.processing
            : notchState === "result"
              ? message
              : ""}
      </span>

      <div
        ref={notchRef}
        className="notch"
        data-theme={theme}
        data-state={notchState}
        data-kind={messageKind}
        style={
          {
            "--notch-font": FONT_CSS_VARS[fontId] ?? FONT_CSS_VARS.pixel,
          } as React.CSSProperties
        }
      >
        {/* Always mounted: CSS fades it at idle instead of unmounting it.
            The key remounts it when switching live <-> result so the
            fade-in replays. */}
        <div key={shown} className="notch-content">
          {shown === "live" ? (
            <>
              <Visualizer
                visual={config.visual}
                bars={config.bars}
                processing={config.processing}
                mode={
                  notchState === "processing" ? "processing" : "listening"
                }
                levelRef={levelRef}
                rootRef={notchRef}
              />

              {config.label && (
                <span className="notch-label">
                  {notchState === "processing"
                    ? config.labels.processing
                    : config.labels.listening}
                </span>
              )}
            </>
          ) : (
            <ResultContent text={message} />
          )}
        </div>
      </div>
    </main>
  );
}