"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Copy, Mic, Plus, Send, Square, X } from "lucide-react";
import "../notetaker/notetaker.css";
import "./meeting.css";
import {
  askAboutNote,
  isLlmReady,
  summarizeMeeting,
  type MeetingResult,
} from "@/app/notetaker/llm";
import { createTranscriber, type Transcriber } from "./transcriber";

// Questions use at most this many characters; longer meetings use the end.
const ASK_LIMIT = 14000;

const QUICK_QUESTIONS = [
  "Who is responsible for what?",
  "What was decided?",
  "What is still open?",
];

type Note = {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Local AI failed. Try again.";
}

export default function MeetingPage() {
  const router = useRouter();
  const transcriberRef = useRef<Transcriber | null>(null);
  const startedAt = useRef<Date | null>(null);

  const [recording, setRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [llmReady, setLlmReady] = useState(false);
  const [busy, setBusy] = useState<"ask" | "finish" | null>(null);
  const [speechError, setSpeechError] = useState("");
  const [aiError, setAiError] = useState("");
  const [message, setMessage] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<{
    question: string;
    text: string | null;
  } | null>(null);
  const [result, setResult] = useState<
    (MeetingResult & { title: string }) | null
  >(null);

  // Local AI health check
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

  // Stop the microphone when the user leaves the page
  useEffect(() => {
    return () => transcriberRef.current?.stop();
  }, []);

  const canAi = llmReady && !busy && transcript.trim().length > 0;
  const askText =
    transcript.length > ASK_LIMIT ? transcript.slice(-ASK_LIMIT) : transcript;

  // ---------------------------------------------------------------------------
  // Recording
  // ---------------------------------------------------------------------------

  function startRecording() {
    setSpeechError("");
    setMessage("");

    const transcriber = createTranscriber({
      lang: navigator.language || "en-US",
      onText: (text) =>
        setTranscript((prev) => (prev ? `${prev}\n${text}` : text)),
      onError: (error) => {
        transcriberRef.current = null;
        setRecording(false);
        setSpeechError(error);
      },
    });

    if (!transcriber) {
      setSpeechError("Live transcription is not available in this app.");
      return;
    }

    transcriberRef.current = transcriber;
    startedAt.current ??= new Date();
    transcriber.start();
    setRecording(true);
  }

  function stopRecording() {
    transcriberRef.current?.stop();
    transcriberRef.current = null;
    setRecording(false);
  }

  function newMeeting() {
    stopRecording();
    setTranscript("");
    setResult(null);
    setAnswer(null);
    setQuestion("");
    setMessage("");
    setAiError("");
    setSpeechError("");
    startedAt.current = null;
  }

  // ---------------------------------------------------------------------------
  // Ask and finish
  // ---------------------------------------------------------------------------

  async function ask(quick?: string) {
    const text = (quick ?? question).trim();

    if (!text || !canAi) return;

    setQuestion(text);
    setBusy("ask");
    setAiError("");

    try {
      const reply = await askAboutNote(text, askText);

      setAnswer({ question: text, text: reply });
    } catch (error) {
      setAiError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  function saveNote(title: string, content: string): boolean {
    try {
      const stored = localStorage.getItem("voca-notes");
      const notes: Note[] = stored ? JSON.parse(stored) : [];
      const note: Note = {
        id: crypto.randomUUID(),
        title,
        content,
        updatedAt: Date.now(),
      };

      localStorage.setItem("voca-notes", JSON.stringify([note, ...notes]));
      return true;
    } catch {
      return false;
    }
  }

  async function finish() {
    stopRecording();

    if (!transcript.trim()) {
      setMessage("Nothing was transcribed yet.");
      return;
    }

    if (!llmReady) {
      setAiError("Local AI is not running, so no summary was made.");
      return;
    }

    setBusy("finish");
    setAiError("");
    setMessage("");

    try {
      const made = await summarizeMeeting(transcript);
      const title = `Meeting ${(startedAt.current ?? new Date()).toLocaleString()}`;
      const content = [
        "Summary",
        made.summary,
        "",
        "Tasks",
        made.tasks || "No tasks found.",
        "",
        "Transcript",
        transcript,
      ].join("\n");

      const saved = saveNote(title, content);

      setResult({ ...made, title });
      setMessage(
        saved
          ? "Meeting saved to Note Taker."
          : "Could not save the meeting to Note Taker.",
      );
    } catch (error) {
      setAiError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied to clipboard.");
    } catch {
      setMessage("Clipboard access unavailable.");
    }
  }

  // ---------------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------------

  return (
    <main className="dashboard notetaker">
      <div className="topbar">
        <h1 className="title">Meeting</h1>

        <button
          className="accessibility-btn arrowleft"
          onClick={() => router.push("/home")}
          aria-label="Go back home"
        >
          <ArrowLeft color="#2d2d2d" />
        </button>
      </div>

      {/* Transcript */}
      <section className="dashboard-card">
        <div className="notetaker-section-header">
          <h3>Live transcript</h3>

          <span className="notetaker-ai-status" data-ready={llmReady}>
            <span className="notetaker-ai-dot" />
            {llmReady ? "Local AI ready" : "Local AI not running"}
          </span>
        </div>

        <div className="meeting-controls">
          {recording ? (
            <button className="meeting-record-btn stop" onClick={stopRecording}>
              <Square size={14} />
              Stop
            </button>
          ) : (
            <button
              className="meeting-record-btn start"
              onClick={startRecording}
              disabled={busy !== null}
            >
              <Mic size={14} />
              Start transcribing
            </button>
          )}

          {recording && (
            <span className="meeting-live">
              <span className="meeting-live-dot" />
              Recording
            </span>
          )}
        </div>

        {speechError && (
          <p className="notetaker-error" role="alert">
            {speechError}
          </p>
        )}

        <textarea
          className="notetaker-editor meeting-transcript"
          value={transcript}
          onChange={(event) => setTranscript(event.target.value)}
          placeholder="The transcript appears here as people speak. You can also type or paste text."
          aria-label="Meeting transcript"
        />

        <div className="notetaker-actions">
          <button
            className="dashboard-btn primary"
            onClick={finish}
            disabled={busy !== null || !transcript.trim()}
          >
            <Check size={14} />
            {busy === "finish" ? "Writing…" : "Finish: write tasks and summary"}
          </button>

          <button className="dashboard-btn" onClick={newMeeting}>
            <Plus size={14} />
            New meeting
          </button>
        </div>

        {message && (
          <p className="notetaker-message" role="status">
            {message}
          </p>
        )}

        {aiError && (
          <p className="notetaker-error" role="alert">
            {aiError}
          </p>
        )}
      </section>

      {/* Ask */}
      <section className="dashboard-card">
        <div className="notetaker-section-header">
          <h3>Ask about this meeting</h3>
        </div>

        <div className="notetaker-ask-chips">
          {QUICK_QUESTIONS.map((quick) => (
            <button
              key={quick}
              type="button"
              className="notetaker-chip"
              onClick={() => ask(quick)}
              disabled={!canAi}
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
            placeholder="Ask anything about the meeting"
            aria-label="Ask about this meeting"
          />

          <button
            className="dashboard-btn primary"
            onClick={() => ask()}
            disabled={!canAi || !question.trim()}
          >
            <Send size={14} />
            {busy === "ask" ? "Thinking…" : "Ask"}
          </button>
        </div>

        {transcript.length > ASK_LIMIT && (
          <p className="notetaker-ai-hint">
            Long meeting: questions use the last part of the transcript.
          </p>
        )}

        {answer && (
          <div className="notetaker-suggestion">
            <p className="notetaker-answer-question">{answer.question}</p>

            <p className="notetaker-suggestion-text">
              {answer.text ?? "I couldn't find the answer to that in this meeting."}
            </p>

            <div className="notetaker-result-actions notetaker-answer-actions">
              {answer.text && (
                <button
                  type="button"
                  className="notetaker-tool-btn"
                  onClick={() => answer.text && copyText(answer.text)}
                >
                  <Copy size={14} />
                  <span>Copy</span>
                </button>
              )}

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

      {/* Result */}
      {result && (
        <section className="dashboard-card">
          <div className="notetaker-section-header">
            <h3>{result.title}</h3>
          </div>

          <p className="meeting-result-label">Summary</p>
          <p className="notetaker-suggestion-text">{result.summary}</p>

          <p className="meeting-result-label">Tasks</p>
          <p className="notetaker-suggestion-text">
            {result.tasks || "No tasks found."}
          </p>

          <div className="notetaker-result-actions notetaker-answer-actions">
            <button
              type="button"
              className="notetaker-tool-btn"
              onClick={() =>
                copyText(`Summary\n${result.summary}\n\nTasks\n${result.tasks}`)
              }
            >
              <Copy size={14} />
              <span>Copy</span>
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
