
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
  FileText,
} from "lucide-react";
import { useRouter } from "next/navigation";
import "./notetaker.css";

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

type MeetingTask = {
  text: string;
  assignee: string | null;
  deadline: string | null;
  status: "pending";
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
      const regex = new RegExp(
        `(^|\\s)${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$)`,
        "gi"
      );

      return score + (value.match(regex)?.length ?? 0);
    }, 0);
  }

  if (/[ñ¿¡]/i.test(value)) scores.es = (scores.es ?? 0) + 3;
  if (/[œæëÿ]/i.test(value)) scores.fr = (scores.fr ?? 0) + 3;
  if (/[ìòù]/i.test(value)) scores.it = (scores.it ?? 0) + 3;

  const ranked = Object.entries(scores).sort(
    (a, b) => (b[1] ?? 0) - (a[1] ?? 0)
  );

  if (!ranked.length || !ranked[0][1]) return "en";

  return ranked[0][0] as Language;
}

// -----------------------------------------------------------------------------
// Text processing
// -----------------------------------------------------------------------------

function splitSentences(text: string, language: Language): string[] {
  const pattern =
    language === "ja"
      ? /[^。！？\n]+[。！？]?/g
      : /[^.!?؟\n]+[.!?؟]?/g;

  return text.match(pattern) ?? [];
}

function cleanText(text: string, language: Language): string {
  const normalized = text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const sentences = splitSentences(normalized, language);
  const result: string[] = [];

  const getWords = (value: string) =>
    new Set(value.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

  for (const sentence of sentences) {
    const current = sentence.trim();

    if (!current) continue;

    const currentWords = getWords(current);

    const duplicate = result.some((existing) => {
      const existingWords = getWords(existing);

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

// -----------------------------------------------------------------------------
// Summary generation
// -----------------------------------------------------------------------------

function summarizeText(text: string, language: Language): string {
  const sentences = splitSentences(text, language)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 20);

  if (!sentences.length) return "";

  if (sentences.length <= 3) {
    return sentences.join(" ");
  }

  const importantTerms: Record<Language, string[]> = {
    en: [
      "decided", "agreed", "decision", "deadline", "launch",
      "project", "completed", "progress", "issue", "problem",
      "solution", "responsible", "schedule", "meeting", "testing",
      "team", "budget", "design", "development", "performance",
      "because", "however", "therefore", "recommend", "ready",
    ],
    fa: [
      "تصمیم", "تصمیم‌گیری", "توافق", "مهلت", "انتشار",
      "پروژه", "تکمیل", "پیشرفت", "مشکل", "راه‌حل",
      "مسئول", "برنامه", "جلسه", "آزمایش", "تیم",
      "بودجه", "طراحی", "توسعه", "عملکرد", "زیرا",
    ],
    ar: [
      "قرار", "اتفق", "القرار", "الموعد", "الإطلاق",
      "المشروع", "اكتمل", "التقدم", "مشكلة", "حل",
      "مسؤول", "خطة", "اجتماع", "اختبار", "فريق",
      "ميزانية", "تصميم", "تطوير", "أداء",
    ],
    es: [
      "decidido", "acordado", "decisión", "fecha límite",
      "lanzamiento", "proyecto", "problema", "solución",
      "responsable", "reunión", "equipo",
    ],
    fr: [
      "décidé", "accord", "décision", "date limite",
      "lancement", "projet", "problème", "solution",
      "responsable", "réunion", "équipe",
    ],
    it: [
      "deciso", "accordo", "decisione", "scadenza",
      "lancio", "progetto", "problema", "soluzione",
      "responsabile", "riunione", "squadra",
    ],
    ja: [
      "決定", "合意", "期限", "公開", "プロジェクト",
      "問題", "解決", "担当", "会議", "チーム",
    ],
  };

  const questionPattern =
    /^(should we|could we|can we|what if|does anyone|how about|is it|are we|would you)\b/i;

  const instructionPattern =
    /^(first|second|third|also|finally|next)?\s*,?\s*(finish|complete|prepare|create|update|review|implement|test|check|fix|send|share|contact|coordinate|organize|finalize|investigate|replace|confirm|schedule|build|write|please)\b/i;

  const candidates = sentences
    .map((sentence, index) => {
      const lower = sentence.toLowerCase();
      const words = lower.match(/[\p{L}\p{N}]+/gu) ?? [];

      let score = 0;

      for (const term of importantTerms[language]) {
        if (lower.includes(term.toLowerCase())) score += 2;
      }

      const usefulWords = words.filter(
        (word) => word.length > 3 && !WORDS[language].includes(word)
      );

      score += Math.min(usefulWords.length / 8, 2);

      if (/we will|we'll|let's|we decided|we agreed/i.test(sentence)) {
        score += 3;
      }

      if (/\b(because|however|therefore|but)\b/i.test(sentence)) {
        score += 1;
      }

      if (questionPattern.test(sentence)) score -= 10;
      if (instructionPattern.test(sentence)) score -= 10;

      if (sentence.length > 250) score -= 2;
      if (sentence.length < 45) score -= 1;

      return { sentence, index, score };
    })
    .filter(
      (item) =>
        !questionPattern.test(item.sentence) &&
        !instructionPattern.test(item.sentence)
    );

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence)
    .join(" ");
}

// -----------------------------------------------------------------------------
// Task extraction
// -----------------------------------------------------------------------------

function extractTasks(
  text: string,
  language: Language
): MeetingTask[] {
  if (language !== "en") {
    return extractBasicTasks(text, language);
  }

  const tasks: MeetingTask[] = [];

  let currentSpeaker: string | null = null;
  let currentAssignee: string | null = null;

  const knownNames = new Set<string>();

  const normalized = text
    .replace(/\r\n/g, "\n")
    .replace(
      /(?<!^)\s+(?=[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?(?:\s+\([^)]*\))?:)/gm,
      "\n"
    );

  const lines = normalized
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const deadlinePattern =
    /\b(?:by\s+)?(?:today|tomorrow|tonight|next week|next month|monday|tuesday|wednesday|thursday|friday|saturday|sunday|this afternoon|this evening|the end of the day|before the meeting|by the end of the day)(?:\s+(?:morning|afternoon|evening))?\b/i;

  const questionPattern =
    /^(should we|could we|can we|do we|does anyone|what if|is it|are we|would you|how about|why don't we)\b/i;

  const actionPattern =
    /^(?:please\s+)?(?:finish|complete|prepare|create|update|review|implement|test|check|fix|send|share|contact|coordinate|organize|finalize|investigate|replace|confirm|submit|schedule|design|build|write|ask|add|remove|deploy|document|provide|collect|deliver|attend|ensure|run|set up|follow up|make)\b/i;

  function addTask(
    rawText: string,
    assignee: string | null,
    deadline: string | null
  ) {
    let action = rawText
      .replace(/^[,:\s]+|[.!?؟،]+$/g, "")
      .trim();

    if (!action || action.length < 5) return;
    if (questionPattern.test(action)) return;

    action = action.replace(
      /^(?:first|second|third|also|finally|next)\s*,?\s*/i,
      ""
    );

    if (deadline) {
      action = action.replace(deadline, "").trim();
      action = action.replace(/\s+(?:and|by)\s*$/i, "").trim();
    }

    if (!action) return;

    const duplicate = tasks.some(
      (task) =>
        task.text.toLowerCase() === action.toLowerCase() &&
        task.assignee?.toLowerCase() === assignee?.toLowerCase()
    );

    if (!duplicate) {
      tasks.push({
        text: action,
        assignee,
        deadline,
        status: "pending",
      });
    }
  }

  function getDeadline(value: string): string | null {
    return value.match(deadlinePattern)?.[0] ?? null;
  }

  function processSentence(sentence: string) {
    const line = sentence.trim();

    if (!line || questionPattern.test(line)) return;

    const directAssignment = line.match(
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?),\s*(?:please\s+)?(.+)$/i
    );

    if (directAssignment && knownNames.has(directAssignment[1])) {
      const assignee = directAssignment[1];
      const instruction = directAssignment[2].trim();

      currentAssignee = assignee;

      if (actionPattern.test(instruction)) {
        addTask(instruction, assignee, getDeadline(line));
        return;
      }
    }

    const contextAssignment = line.match(
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?),\s*(?:let's|we need to|your task is|your first task is|your responsibility is)/i
    );

    if (contextAssignment && knownNames.has(contextAssignment[1])) {
      currentAssignee = contextAssignment[1];
      return;
    }

    const assignedTask = line.match(
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?),\s*(?:your\s+(?:first|second|third)?\s*task\s+is|you(?:'re| are)\s+responsible\s+for)\s+(?:to\s+)?(.+)$/i
    );

    if (assignedTask) {
      addTask(
        assignedTask[2],
        assignedTask[1],
        getDeadline(line)
      );
      return;
    }

    const namedAssignment = line.match(
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:will|must|should|needs to|has to)\s+(.+)$/i
    );

    if (namedAssignment) {
      addTask(
        namedAssignment[2],
        namedAssignment[1],
        getDeadline(line)
      );
      return;
    }

    const responsibleAssignment = line.match(
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+is responsible for\s+(.+)$/i
    );

    if (responsibleAssignment) {
      addTask(
        responsibleAssignment[2],
        responsibleAssignment[1],
        getDeadline(line)
      );
      return;
    }

    const selfAssignment = line.match(
      /\b(?:I'll|I will|I can|I'm going to)\s+(.+)/i
    );

    if (selfAssignment) {
      const action = selfAssignment[1];

      if (actionPattern.test(action)) {
        addTask(action, currentSpeaker, getDeadline(line));
      }

      return;
    }

    const everyoneMatch = line.match(
      /^everyone\s+(?:should|must|needs to|will)\s+(.+)/i
    );

    if (everyoneMatch) {
      addTask(everyoneMatch[1], "Everyone", getDeadline(line));
      return;
    }

    if (actionPattern.test(line)) {
      addTask(line, currentAssignee, getDeadline(line));
    }
  }

  for (const originalLine of lines) {
    let line = originalLine;

    const speakerMatch = line.match(
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)(?:\s*\([^)]*\))?:\s*/
    );

    if (speakerMatch) {
      currentSpeaker = speakerMatch[1];
      knownNames.add(currentSpeaker);
      line = line.slice(speakerMatch[0].length).trim();
    }

    if (!line) continue;

    const sentences = line.match(/[^.!?]+[.!?]?/g) ?? [line];

    for (const sentence of sentences) {
      processSentence(sentence);
    }
  }

  return tasks;
}

// -----------------------------------------------------------------------------
// Multilingual task extraction fallback
// -----------------------------------------------------------------------------

function extractBasicTasks(
  text: string,
  language: Language
): MeetingTask[] {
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
      /مسئول(?:یت)?\s+(.+?)\s+(?:است|خواهد بود)/,
      /(.+?)\s+را\s+(?:بررسی|آماده|تکمیل|ارسال|اصلاح|تهیه|پیگیری)\s+کن(?:م|د|ید|ند)/,
    ],
    ar: [
      /يجب أن\s+(.+)/,
      /يجب علي\s+(.+)/,
      /علي أن\s+(.+)/,
      /لا تنس(?:ى)?\s+(.+)/,
      /سوف أقوم ب(?:ـ)?(.+)/,
      /يرجى\s+(.+)/,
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
    en: /\b(today|tomorrow|tonight|next week|next month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+(?:morning|afternoon|evening))?\b/i,
    fa: /(امروز|فردا|پس‌فردا|هفته آینده|ماه آینده|دوشنبه|سه‌شنبه|چهارشنبه|پنجشنبه|جمعه|شنبه|یکشنبه)(?:\s*(?:صبح|ظهر|بعدازظهر|عصر|شب))?/,
    ar: /(اليوم|غداً|غدًا|الليلة|الأسبوع القادم|الشهر القادم|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت|الأحد)/,
    es: /\b(hoy|mañana|esta noche|próxima semana|próximo mes|lunes|martes|miércoles|jueves|viernes|sábado|domingo)\b/i,
    fr: /\b(aujourd'hui|demain|ce soir|la semaine prochaine|le mois prochain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i,
    it: /\b(oggi|domani|stasera|la prossima settimana|il prossimo mese|lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica)\b/i,
    ja: /(今日|明日|今夜|来週|来月)/,
  };

  const tasks: MeetingTask[] = [];

  for (const sentence of splitSentences(text, language)) {
    const current = sentence.trim();

    for (const pattern of patterns[language]) {
      const match = current.match(pattern);

      if (!match) continue;

      const action =
        language === "ja"
          ? current
          : match[1].replace(/[.!?؟。！]+$/, "").trim();

      if (!action) break;

      const deadline = current.match(deadlines[language])?.[0] ?? null;

      if (!tasks.some((task) => task.text === action)) {
        tasks.push({
          text: action,
          assignee: null,
          deadline,
          status: "pending",
        });
      }

      break;
    }
  }

  return tasks;
}

// -----------------------------------------------------------------------------
// Result action buttons
// -----------------------------------------------------------------------------

function ResultActions({
  onCopy,
  onExport,
  disabled,
}: {
  onCopy: () => void;
  onExport: () => void;
  disabled: boolean;
}) {
  return (
    <div className="notetaker-result-actions">
      <button
        type="button"
        className="notetaker-tool-btn"
        onClick={onCopy}
        disabled={disabled}
      >
        <Copy size={14} />
        <span>Copy</span>
      </button>

      <button
        type="button"
        className="notetaker-tool-btn notetaker-export-btn"
        onClick={onExport}
        disabled={disabled}
      >
        <Download size={14} />
        <span>Export .md</span>
      </button>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Main component
// -----------------------------------------------------------------------------

export default function NoteTaker() {
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [notes, setNotes] = useState<Note[]>([]);
  const [activeNote, setActiveNote] = useState<string | null>(null);
  const [manualLanguage, setManualLanguage] = useState<Language | "auto">("auto");
  const [message, setMessage] = useState("");

  // ---------------------------------------------------------------------------
  // Load saved notes
  // ---------------------------------------------------------------------------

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

  // ---------------------------------------------------------------------------
  // Derived values
  // ---------------------------------------------------------------------------

  const detectedLanguage = useMemo(
    () => detectLanguage(content),
    [content]
  );

  const language =
    manualLanguage === "auto"
      ? detectedLanguage ?? "en"
      : manualLanguage;

  const direction = RTL_LANGUAGES.includes(language) ? "rtl" : "ltr";

  const cleaned = useMemo(
    () => cleanText(content, language),
    [content, language]
  );

  const summary = useMemo(
    () => summarizeText(cleaned, language),
    [cleaned, language]
  );

  const tasks = useMemo(
    () => extractTasks(content, language),
    [content, language]
  );

  const labels = {
    assignedTo:
      language === "fa"
        ? "مسئول"
        : language === "ar"
          ? "المسؤول"
          : "Assigned to",

    deadline:
      language === "fa"
        ? "مهلت"
        : language === "ar"
          ? "الموعد النهائي"
          : "Deadline",

    pending:
      language === "fa"
        ? "در انتظار"
        : language === "ar"
          ? "قيد الانتظار"
          : "Pending",

    noTasks:
      language === "fa"
        ? "هنوز وظیفه‌ای شناسایی نشده است."
        : language === "ar"
          ? "لم يتم العثور على مهام بعد."
          : "No tasks detected yet.",
  };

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
    type = "text/markdown;charset=utf-8"
  ) {
    // BOM helps some Windows applications display UTF-8 RTL text correctly.
    const blob = new Blob(["\uFEFF", text], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = filename;

    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    setMessage("Markdown file exported.");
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

  function getSummaryMarkdown() {
    const heading = title || "Meeting Summary";

    return [
      `# ${heading}`,
      "",
      "## Summary",
      "",
      summary || "No summary available.",
      "",
    ].join("\n");
  }

  function getTasksMarkdown() {
    const heading = title || "Meeting Tasks";

    if (!tasks.length) {
      return `# ${heading}\n\nNo tasks detected.\n`;
    }

    const taskLines = tasks.flatMap((task) => {
      const details = [
        task.assignee
          ? `**${labels.assignedTo}:** ${task.assignee}`
          : null,
        task.deadline
          ? `**${labels.deadline}:** ${task.deadline}`
          : null,
      ].filter(Boolean);

      return [
        `- [ ] ${task.text}`,
        ...(details.length ? [`  ${details.join(" · ")}`] : []),
        "",
      ];
    });

    return [
      `# ${heading}`,
      "",
      "## Tasks",
      "",
      ...taskLines,
    ].join("\n");
  }

  function exportNote() {
    downloadText(
      `# ${title || "Untitled note"}\n\n${content}`,
      `${getFilename()}.md`
    );
  }

  function exportSummary() {
    downloadText(
      getSummaryMarkdown(),
      `${getFilename()}-summary.md`
    );
  }

  function exportTasks() {
    downloadText(
      getTasksMarkdown(),
      `${getFilename()}-tasks.md`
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
          className="accessability-btn arrowleft"
          onClick={() => router.push("./home")}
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
          onChange={(event) => setContent(event.target.value)}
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
          <button
            className="dashboard-btn primary"
            onClick={saveNote}
          >
            <Save size={14} />
            Save note
          </button>

          <button
            className="dashboard-btn"
            onClick={() => {
              setContent(cleaned);
              setMessage("Text cleaned.");
            }}
            disabled={!content.trim()}
          >
            <WandSparkles size={14} />
            Clean text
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

          <button
            className="dashboard-btn"
            onClick={newNote}
          >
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

      {/* Text intelligence */}
      <section className="dashboard-card">
        <div className="notetaker-section-header">
          <h3>Text Intelligence</h3>
          <span className="notetaker-ai-label">OFFLINE TOOLS</span>
        </div>

        {/* Summary */}
        <div
          className="notetaker-result"
          dir={direction}
          lang={language}
        >
          <div className="notetaker-result-heading">
            <div className="notetaker-result-title">
              <FileText size={15} />
              <span>
                {language === "fa"
                  ? "خلاصه"
                  : language === "ar"
                    ? "الملخص"
                    : "Summary"}
              </span>
            </div>

            <ResultActions
              onCopy={() => copyText(summary)}
              onExport={exportSummary}
              disabled={!summary}
            />
          </div>

          <p className="notetaker-summary-text">
            {summary ||
              (language === "fa"
                ? "خلاصه متن شما اینجا نمایش داده می‌شود."
                : language === "ar"
                  ? "سيظهر ملخص النص هنا."
                  : "Your summary will appear here.")}
          </p>
        </div>

        {/* Tasks */}
        <div
          className="notetaker-result"
          dir={direction}
          lang={language}
        >
          <div className="notetaker-result-heading">
            <div className="notetaker-result-title">
              <Check size={15} />
              <span>
                {language === "fa"
                  ? "وظایف استخراج‌شده"
                  : language === "ar"
                    ? "المهام المستخرجة"
                    : "Extracted tasks"}
              </span>

              <span className="notetaker-count">
                {tasks.length}
              </span>
            </div>

            <ResultActions
              onCopy={() => copyText(getTasksMarkdown())}
              onExport={exportTasks}
              disabled={!tasks.length}
            />
          </div>

          {tasks.length ? (
            tasks.map((task, index) => (
              <div
                className="notetaker-task"
                key={`${index}-${task.text}`}
                dir={direction}
              >
                <span className="notetaker-task-icon">
                  <Check size={13} />
                </span>

                <div className="notetaker-task-content">
                  <p>{task.text}</p>

                  <div className="notetaker-task-meta">
                    {task.assignee && (
                      <small>
                        {labels.assignedTo}: {task.assignee}
                      </small>
                    )}

                    {task.deadline && (
                      <small>
                        {labels.deadline}: {task.deadline}
                      </small>
                    )}

                    <small>{labels.pending}</small>
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="history-empty">
              {labels.noTasks}
            </div>
          )}
        </div>
      </section>

      {/* Saved notes */}
      <section className="dashboard-card">
        <div className="notetaker-section-header">
          <h3>Your notes</h3>

          <span className="notetaker-count">
            {notes.length}
          </span>
        </div>

        {notes.length === 0 ? (
          <div className="history-empty">
            Your saved notes will appear here.
          </div>
        ) : (
          <div className="history-list">
            {notes.map((note) => (
              <div
                className="notetaker-saved-note"
                key={note.id}
              >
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

      <p className="notetaker-footer">
        Voca · Your notes stay on your device.
      </p>
    </main>
  );
}
