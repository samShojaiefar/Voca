
"use client";

import { useEffect, useMemo, useState } from "react";
import "./notetaker.css";
import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";


type Language = "en" | "fa" | "ar" | "es" | "fr" | "it" | "ja";

type Note = {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
};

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

function detectLanguage(text: string): Language | null {
  const value = text.trim().toLowerCase();

  if (value.length < 8) return null;

  if (/[\u3040-\u30ff\u3400-\u9fff]/u.test(value)) {
    return "ja";
  }

  if (/[\u0600-\u06ff]/u.test(value)) {
    return /[پچژگکی]/u.test(value) ? "fa" : "ar";
  }

  const scores = Object.entries(WORDS).reduce(
    (result, [language, words]) => {
      if (language === "fa" || language === "ar" || language === "ja") {
        return result;
      }

      result[language as Language] = words.reduce((score, word) => {
        const regex = new RegExp(
          `(^|\\s)${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$)`,
          "gi"
        );

        return score + (value.match(regex)?.length ?? 0);
      }, 0);

      return result;
    },
    {} as Partial<Record<Language, number>>
  );

  if (/[ñ¿¡]/i.test(value)) scores.es = (scores.es ?? 0) + 3;
  if (/[œæëÿ]/i.test(value)) scores.fr = (scores.fr ?? 0) + 3;
  if (/[ìòù]/i.test(value)) scores.it = (scores.it ?? 0) + 3;

  const ranked = Object.entries(scores).sort(
    (a, b) => (b[1] ?? 0) - (a[1] ?? 0)
  );

  if (!ranked.length || !ranked[0][1]) return "en";

  return ranked[0][0] as Language;
}

function splitSentences(text: string, language: Language) {
  const pattern =
    language === "ja"
      ? /[^。！？\n]+[。！？]?/g
      : /[^.!?؟\n]+[.!?؟]?/g;

  return text.match(pattern) ?? [];
}

function cleanText(text: string, language: Language) {
  const normalized = text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const sentences = splitSentences(normalized, language);
  const result: string[] = [];

  for (const sentence of sentences) {
    const current = sentence.trim();

    if (!current) continue;

    const words = (value: string) =>
      new Set(
        value.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
      );

    const currentWords = words(current);

    const duplicate = result.some((existing) => {
      const existingWords = words(existing);
      const intersection = [...currentWords].filter((word) =>
        existingWords.has(word)
      ).length;

      const union = new Set([...currentWords, ...existingWords]).size;

      return union > 0 && intersection / union >= 0.88;
    });

    if (!duplicate) result.push(current);
  }

  return result.join(" ");
}

function summarizeText(text: string, language: Language) {
  const sentences = splitSentences(text, language)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  if (sentences.length <= 3) return sentences.join(" ");

  const stopWords = new Set(WORDS[language]);

  const frequencies: Record<string, number> = {};

  for (const sentence of sentences) {
    const words = sentence.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

    for (const word of words) {
      if (word.length < 2 || stopWords.has(word)) continue;
      frequencies[word] = (frequencies[word] ?? 0) + 1;
    }
  }

  return sentences
    .map((sentence, index) => {
      const words = sentence.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

      const useful = words.filter(
        (word) => word.length >= 2 && !stopWords.has(word)
      );

      const score = useful.reduce(
        (total, word) => total + (frequencies[word] ?? 0),
        0
      );

      return {
        sentence,
        index,
        score: useful.length ? score / useful.length : 0,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence)
    .join(" ");
}

function extractTasks(text: string, language: Language) {
  const patterns: Record<Language, RegExp[]> = {
    en: [
      /\bI need to\s+(.+)/i,
      /\bI should\s+(.+)/i,
      /\bI must\s+(.+)/i,
      /\bI have to\s+(.+)/i,
      /\bRemember to\s+(.+)/i,
      /\bTODO:?\s*(.+)/i,
    ],
    fa: [
      /باید\s+(.+)/,
      /لازم است\s+(.+)/,
      /لازم دارم\s+(.+)/,
      /فراموش نکن(?:ید)?\s+(.+)/,
    ],
    ar: [
      /يجب أن\s+(.+)/,
      /يجب علي\s+(.+)/,
      /علي أن\s+(.+)/,
      /لا تنس(?:ى)?\s+(.+)/,
    ],
    es: [
      /necesito\s+(.+)/i,
      /debo\s+(.+)/i,
      /tengo que\s+(.+)/i,
      /recuerda\s+(.+)/i,
    ],
    fr: [
      /je dois\s+(.+)/i,
      /il faut\s+(.+)/i,
      /n'oublie pas de\s+(.+)/i,
    ],
    it: [
      /devo\s+(.+)/i,
      /bisogna\s+(.+)/i,
      /non dimenticare di\s+(.+)/i,
    ],
    ja: [
      /(.+)(?:する必要がある|しなければならない|するべきです)/,
    ],
  };

  const deadlines: Record<Language, RegExp> = {
    en: /\b(today|tomorrow|tonight|next week|next month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i,
    fa: /(امروز|فردا|پس‌فردا|هفته آینده|ماه آینده)/,
    ar: /(اليوم|غداً|غدًا|الليلة|الأسبوع القادم|الشهر القادم)/,
    es: /\b(hoy|mañana|esta noche|próxima semana|próximo mes|lunes|martes|miércoles|jueves|viernes|sábado|domingo)\b/i,
    fr: /\b(aujourd'hui|demain|ce soir|la semaine prochaine|le mois prochain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i,
    it: /\b(oggi|domani|stasera|la prossima settimana|il prossimo mese|lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica)\b/i,
    ja: /(今日|明日|今夜|来週|来月)/,
  };

  const tasks: { text: string; deadline: string | null }[] = [];

  for (const sentence of splitSentences(text, language)) {
    for (const pattern of patterns[language]) {
      const match = sentence.trim().match(pattern);

      if (!match) continue;

      const action = language === "ja"
        ? sentence.trim()
        : match[1].replace(/[.!?؟。！]+$/, "").trim();

      if (!action) break;

      const deadline = sentence.match(deadlines[language])?.[0] ?? null;

      if (!tasks.some((task) => task.text === action)) {
        tasks.push({ text: action, deadline });
      }

      break;
    }
  }

  return tasks;
}

export default function NoteTaker() {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [notes, setNotes] = useState<Note[]>([]);
  const [activeNote, setActiveNote] = useState<string | null>(null);
  const [manualLanguage, setManualLanguage] = useState<Language | "auto">("auto");
  const [message, setMessage] = useState("");
const router = useRouter();
  useEffect(() => {
    try {
      const stored = localStorage.getItem("voca-notes");

      if (stored) {
        const parsed = JSON.parse(stored);

        if (Array.isArray(parsed)) {
          setNotes(parsed);
        }
      }
    } catch {
      console.error("Could not load saved notes.");
    }
  }, []);

  const detectedLanguage = useMemo(
    () => detectLanguage(content),
    [content]
  );

  const language =
    manualLanguage === "auto"
      ? detectedLanguage ?? "en"
      : manualLanguage;

  const direction = language === "fa" || language === "ar" ? "rtl" : "ltr";

  const cleaned = useMemo(
    () => cleanText(content, language),
    [content, language]
  );

  const summary = useMemo(
    () => summarizeText(cleaned, language),
    [cleaned, language]
  );

  const tasks = useMemo(
    () => extractTasks(cleaned, language),
    [cleaned, language]
  );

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

    const updated = [
      note,
      ...notes.filter((item) => item.id !== note.id),
    ];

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
  }

  function newNote() {
    setActiveNote(null);
    setTitle("");
    setContent("");
    setMessage("");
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

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied to clipboard.");
    } catch {
      setMessage("Clipboard access unavailable.");
    }
  }

  function exportNote() {
    const markdown = `# ${title || "Untitled note"}\n\n${content}`;

    const blob = new Blob([markdown], {
      type: "text/markdown;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = `${(title || "note").replace(/[\\/:*?"<>|]/g, "-")}.md`;
    anchor.click();

    URL.revokeObjectURL(url);
  }

  return (
    <main className="dashboard notetaker">


<div className="topbar">
  <h1 className="title">Note Taker</h1>

  <button
    className="accessability-btn arrowleft"
    onClick={() => router.push("./home")}
    aria-label="Go back home"
  >
    <ArrowLeft color="#2d2d2d" />
  </button>


</div>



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
          onChange={(event) => setContent(event.target.value)}
          placeholder="Start writing your thoughts..."
          dir={direction}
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
            Save note
          </button>

          <button
            className="dashboard-btn"
            onClick={() => setContent(cleaned)}
            disabled={!content.trim()}
          >
            Clean text
          </button>

          <button
            className="dashboard-btn"
            onClick={() => copyText(content)}
            disabled={!content.trim()}
          >
            Copy
          </button>

          <button
            className="dashboard-btn"
            onClick={exportNote}
            disabled={!content.trim()}
          >
            Export Markdown
          </button>
        </div>

        {message && (
          <p className="notetaker-message" role="status">
            {message}
          </p>
        )}
      </section>

      <section className="dashboard-card">
        <div className="notetaker-section-header">
          <h3>Text Intelligence</h3>
          <span className="notetaker-ai-label">OFFLINE TOOLS</span>
        </div>

        <div className="notetaker-result">
          <div className="notetaker-result-heading">
            <span>Summary</span>
            <button
              className="copy-btn"
              onClick={() => copyText(summary)}
              disabled={!summary}
            >
              Copy
            </button>
          </div>

          <p dir={direction}>
            {summary || "Your summary will appear here."}
          </p>
        </div>

        <div className="notetaker-result">
          <div className="notetaker-result-heading">
            <span>Extracted tasks</span>
            <span className="notetaker-count">{tasks.length}</span>
          </div>

          {tasks.length ? (
            tasks.map((task, index) => (
              <div className="notetaker-task" key={`${index}-${task.text}`}>
                <span className="notetaker-task-icon">✓</span>
                <div dir={direction}>
                  <p>{task.text}</p>
                  {task.deadline && (
                    <small>Deadline: {task.deadline}</small>
                  )}
                </div>
              </div>
            ))
          ) : (
            <div className="history-empty">
              No tasks detected yet.
            </div>
          )}
        </div>
      </section>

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
                  <small>
                    {new Date(note.updatedAt).toLocaleString()}
                  </small>
                </button>

                <button
                  className="copy-btn"
                  onClick={() => deleteNote(note.id)}
                  aria-label={`Delete ${note.title}`}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="notetaker-footer">
        Voca · Your notes stay on your device.
      </p>
    </main>
  );
}
