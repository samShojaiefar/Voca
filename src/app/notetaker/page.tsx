"use client";

import { useEffect, useMemo, useState } from "react";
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
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import "./notetaker.css";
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
  // Derived values
  // ---------------------------------------------------------------------------

  const detectedLanguage = useMemo(() => detectLanguage(content), [content]);

  const language =
    manualLanguage === "auto" ? (detectedLanguage ?? "en") : manualLanguage;

  const direction = RTL_LANGUAGES.includes(language) ? "rtl" : "ltr";

  const canUseAi = llmReady && !busy && content.trim().length > 0;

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
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied to clipboard.");
    } catch {
      setMessage("Clipboard access unavailable.");
    }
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
            {llmReady ? "Ready" : "Not running"}
          </span>
        </div>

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