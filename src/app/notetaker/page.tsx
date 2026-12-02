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
  Scale,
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

type DecisionType = "accepted" | "rejected" | "unresolved";

type MeetingDecision = {
  text: string;
  type: DecisionType;
};

type MeetingSentence = {
  speaker: string | null;
  text: string;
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

// -----------------------------------------------------------------------------
// Text processing
// -----------------------------------------------------------------------------

function splitSentences(text: string, language: Language): string[] {
  const pattern =
    language === "ja" ? /[^。！？\n]+[。！？]?/g : /[^.!?؟\n]+[.!?؟]?/g;

  return (text.match(pattern) ?? []).map((item) => item.trim()).filter(Boolean);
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
    const currentWords = getWords(sentence);

    const duplicate = result.some((existing) => {
      const existingWords = getWords(existing);

      const intersection = [...currentWords].filter((word) =>
        existingWords.has(word),
      ).length;

      const union = new Set([...currentWords, ...existingWords]).size;

      return union > 0 && intersection / union >= 0.92;
    });

    if (!duplicate) result.push(sentence);
  }

  return result.join(" ");
}

// -----------------------------------------------------------------------------
// Summary generation
// -----------------------------------------------------------------------------

function summarizeText(text: string, language: Language): string {
  const sentences = splitSentences(text, language).filter(
    (sentence) => sentence.length > 20,
  );

  if (!sentences.length) return "";
  if (sentences.length <= 3) return sentences.join(" ");

  const importantTerms: Record<Language, string[]> = {
    en: [
      "decided",
      "agreed",
      "decision",
      "deadline",
      "launch",
      "project",
      "completed",
      "progress",
      "issue",
      "problem",
      "solution",
      "responsible",
      "schedule",
      "meeting",
      "testing",
      "team",
      "budget",
      "design",
      "development",
      "performance",
      "because",
      "however",
      "therefore",
      "recommend",
      "ready",
    ],
    fa: [
      "تصمیم",
      "تصمیم‌گیری",
      "توافق",
      "مهلت",
      "انتشار",
      "پروژه",
      "تکمیل",
      "پیشرفت",
      "مشکل",
      "راه‌حل",
      "مسئول",
      "برنامه",
      "جلسه",
      "آزمایش",
      "تیم",
      "بودجه",
      "طراحی",
      "توسعه",
      "عملکرد",
      "زیرا",
    ],
    ar: [
      "قرار",
      "اتفق",
      "القرار",
      "الموعد",
      "الإطلاق",
      "المشروع",
      "اكتمل",
      "التقدم",
      "مشكلة",
      "حل",
      "مسؤول",
      "خطة",
      "اجتماع",
      "اختبار",
      "فريق",
      "ميزانية",
      "تصميم",
      "تطوير",
      "أداء",
    ],
    es: [
      "decidido",
      "acordado",
      "decisión",
      "fecha límite",
      "lanzamiento",
      "proyecto",
      "problema",
      "solución",
      "responsable",
      "reunión",
      "equipo",
    ],
    fr: [
      "décidé",
      "accord",
      "décision",
      "date limite",
      "lancement",
      "projet",
      "problème",
      "solution",
      "responsable",
      "réunion",
      "équipe",
    ],
    it: [
      "deciso",
      "accordo",
      "decisione",
      "scadenza",
      "lancio",
      "progetto",
      "problema",
      "soluzione",
      "responsabile",
      "riunione",
      "squadra",
    ],
    ja: [
      "決定",
      "合意",
      "期限",
      "公開",
      "プロジェクト",
      "問題",
      "解決",
      "担当",
      "会議",
      "チーム",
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
        (word) => word.length > 3 && !WORDS[language].includes(word),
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
        !instructionPattern.test(item.sentence),
    );

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence)
    .join(" ");
}

// -----------------------------------------------------------------------------
// Meeting sentence parser
// -----------------------------------------------------------------------------

function parseMeetingSentences(
  text: string,
  language: Language,
): MeetingSentence[] {
  const lines = text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const result: MeetingSentence[] = [];
  let currentSpeaker: string | null = null;

  for (const originalLine of lines) {
    let line = originalLine;

    const speakerMatch = line.match(
      /^([A-Z][a-zA-Z0-9 _-]{0,30})\s*:\s*(.*)$/u,
    );

    if (speakerMatch) {
      currentSpeaker = speakerMatch[1].trim();
      line = speakerMatch[2].trim();
    }

    if (!line) continue;

    for (const sentence of splitSentences(line, language)) {
      result.push({
        speaker: currentSpeaker,
        text: sentence.trim(),
      });
    }
  }

  return result;
}

// -----------------------------------------------------------------------------
// Deadline extraction
// -----------------------------------------------------------------------------

const DEADLINE_PATTERNS: Record<Language, RegExp> = {
  en: /\b(?:by|before|on|until|for)?\s*(?:today|tomorrow|tonight|next week|next month|monday|tuesday|wednesday|thursday|friday|saturday|sunday|this afternoon|this evening|the end of the day|before the meeting|December\s+\d{1,2}(?:st|nd|rd|th)?|January\s+\d{1,2}(?:st|nd|rd|th)?|February\s+\d{1,2}(?:st|nd|rd|th)?|March\s+\d{1,2}(?:st|nd|rd|th)?|April\s+\d{1,2}(?:st|nd|rd|th)?|May\s+\d{1,2}(?:st|nd|rd|th)?|June\s+\d{1,2}(?:st|nd|rd|th)?|July\s+\d{1,2}(?:st|nd|rd|th)?|August\s+\d{1,2}(?:st|nd|rd|th)?|September\s+\d{1,2}(?:st|nd|rd|th)?|October\s+\d{1,2}(?:st|nd|rd|th)?|November\s+\d{1,2}(?:st|nd|rd|th)?)(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:AM|PM))?(?:\s+(?:morning|afternoon|evening))?/i,

  fa: /(?:تا\s*)?(?:امروز|فردا|پس‌فردا|هفته آینده|هفتهٔ آینده|ماه آینده|ماهٔ آینده|دوشنبه|سه‌شنبه|چهارشنبه|پنجشنبه|جمعه|شنبه|یکشنبه|یک‌شنبه)(?:\s*(?:صبح|ظهر|بعدازظهر|عصر|شب))?(?:\s*ساعت\s*\d{1,2}(?::\d{2})?)?/,

  ar: /(?:اليوم|غداً|غدًا|الليلة|الأسبوع القادم|الشهر القادم|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت|الأحد)/,

  es: /\b(?:hoy|mañana|esta noche|próxima semana|próximo mes|lunes|martes|miércoles|jueves|viernes|sábado|domingo)\b/i,

  fr: /\b(?:aujourd'hui|demain|ce soir|la semaine prochaine|le mois prochain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i,

  it: /\b(?:oggi|domani|stasera|la prossima settimana|il prossimo mese|lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica)\b/i,

  ja: /(?:今日|明日|今夜|来週|来月)/,
};

function extractDeadline(text: string, language: Language): string | null {
  return text.match(DEADLINE_PATTERNS[language])?.[0]?.trim() ?? null;
}

// -----------------------------------------------------------------------------
// Task extraction
// -----------------------------------------------------------------------------

const ENGLISH_ACTIONS =
  "finish|complete|prepare|create|update|review|implement|test|check|fix|send|share|contact|coordinate|organize|finalize|investigate|replace|confirm|submit|schedule|design|build|write|ask|add|remove|deploy|document|provide|collect|deliver|attend|ensure|run|set up|follow up|make|notify|analyze|research|publish|monitor";

const PERSIAN_ACTIONS =
  "بررسی|آماده|تکمیل|ارسال|اصلاح|تهیه|پیگیری|طراحی|ساخت|ایجاد|توسعه|اجرا|تست|آزمایش|هماهنگ|تماس|ثبت|نهایی|مستندسازی|ارزیابی|انتشار|برنامه‌ریزی";

function splitEnglishActions(text: string): string[] {
  return text
    .split(
      /\s+and\s+(?=(?:send|prepare|review|update|create|finish|complete|check|write|build|test|notify|organize|investigate|contact|share|deliver|submit|fix|implement|analyze|schedule|confirm|coordinate|publish|deploy|design|research|document|collect|provide|monitor|run|make)\b)/i,
    )
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitPersianActions(text: string): string[] {
  // Separate common chained Persian verb constructions.
  return text
    .split(/،\s*(?=[\u0600-\u06ff])/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function addTask(
  tasks: MeetingTask[],
  text: string,
  assignee: string | null,
  deadline: string | null,
) {
  let cleaned = text.replace(/^[\s،,:؛]+|[.!?؟،؛]+$/gu, "").trim();

  if (cleaned.length < 3) return;

  const normalized = cleaned
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

  const duplicate = tasks.some((task) => {
    const existing = task.text
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();

    return (
      existing === normalized &&
      (task.assignee ?? "").toLowerCase() === (assignee ?? "").toLowerCase()
    );
  });

  if (duplicate) return;

  tasks.push({
    text: cleaned,
    assignee,
    deadline,
    status: "pending",
  });
}

function extractEnglishTasks(sentences: MeetingSentence[]): MeetingTask[] {
  const tasks: MeetingTask[] = [];

  for (const sentence of sentences) {
    const text = sentence.text.trim();

    if (
      /^(should we|could you|would you|can you|do you|does anyone|what if|how about)\b/i.test(
        text,
      )
    ) {
      continue;
    }

    const deadline = extractDeadline(text, "en");

    const patterns = [
      // David will investigate the issue.
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:will|must|should|needs to|has to)\s+(.+)$/i,

      // David is responsible for the report.
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+is responsible for\s+(.+)$/i,
    ];

    let matched = false;

    for (const pattern of patterns) {
      const match = text.match(pattern);

      if (!match) continue;

      const assignee = match[1];
      const actionText = match[2].replace(DEADLINE_PATTERNS.en, "").trim();

      for (const action of splitEnglishActions(actionText)) {
        addTask(tasks, action, assignee, deadline);
      }

      matched = true;
      break;
    }

    if (matched) continue;

    // I will / I'll / I need to / I have to.
    const selfMatch = text.match(
      /\b(?:I'll|I will|I need to|I have to|I must|I'm going to|I am going to)\s+(.+)/i,
    );

    if (selfMatch) {
      const actionText = selfMatch[1].replace(DEADLINE_PATTERNS.en, "").trim();

      for (const action of splitEnglishActions(actionText)) {
        addTask(tasks, action, sentence.speaker, deadline);
      }

      continue;
    }

    // Everyone should prepare the report.
    const everyoneMatch = text.match(
      /^everyone\s+(?:should|must|will|needs to)\s+(.+)/i,
    );

    if (everyoneMatch) {
      addTask(tasks, everyoneMatch[1], "Everyone", deadline);
    }
  }

  return tasks;
}

function extractPersianTasks(sentences: MeetingSentence[]): MeetingTask[] {
  const tasks: MeetingTask[] = [];

  for (const sentence of sentences) {
    const text = sentence.text.trim();
    const deadline = extractDeadline(text, "fa");

    // Explicit self-commitment: من باید گزارش را آماده کنم.
    const selfPatterns = [
      /^(?:من\s+)?باید\s+(.+)$/,
      /^(?:من\s+)?لازم است\s+(.+)$/,
      /^(?:من\s+)?باید\s+(.+?)\s+را\s+(.+?)\s+کنم$/,
      /^(?:من\s+)?(.+?)\s+را\s+(?:بررسی|آماده|تکمیل|ارسال|اصلاح|تهیه|پیگیری)\s+کنم$/,
    ];

    let matched = false;

    for (const pattern of selfPatterns) {
      const match = text.match(pattern);

      if (!match) continue;

      let action = match[1];

      if (match[2]) {
        action = `${match[1]} را ${match[2]} کنم`;
      }

      addTask(
        tasks,
        action.replace(DEADLINE_PATTERNS.fa, "").trim(),
        sentence.speaker,
        deadline,
      );

      matched = true;
      break;
    }

    if (matched) continue;

    // General responsibility: باید گزارش آماده شود.
    const passiveMatch = text.match(
      /^(?:باید|لازم است)\s+(.+?)\s+(?:شود|گردد|بشود)$/,
    );

    if (passiveMatch) {
      addTask(tasks, passiveMatch[1], sentence.speaker, deadline);
      continue;
    }

    // Direct imperative: گزارش را بررسی کنید.
    const imperativeMatch = text.match(
      new RegExp(
        `^(.+?)\\s+را\\s+(${PERSIAN_ACTIONS})\\s*(?:کن|کنید|کنیم|کند|نمایید)$`,
      ),
    );

    if (imperativeMatch) {
      addTask(
        tasks,
        `${imperativeMatch[1]} را ${imperativeMatch[2]} کنید`,
        sentence.speaker,
        deadline,
      );

      continue;
    }

    // Assignment: سارا مسئول بررسی گزارش است.
    const responsibilityMatch = text.match(
      /^(.+?)\s+مسئول(?:یت)?\s+(.+?)\s+(?:است|خواهد بود)$/,
    );

    if (responsibilityMatch) {
      addTask(
        tasks,
        responsibilityMatch[2],
        responsibilityMatch[1].trim(),
        deadline,
      );
    }
  }

  return tasks;
}

function extractBasicTasks(text: string, language: Language): MeetingTask[] {
  const patterns: Record<Language, RegExp[]> = {
    en: [
      /\bI need to\s+(.+)/i,
      /\bI should\s+(.+)/i,
      /\bI must\s+(.+)/i,
      /\bI have to\s+(.+)/i,
      /\bRemember to\s+(.+)/i,
      /\bTODO:?\s*(.+)/i,
    ],
    fa: [],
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
    fr: [/je dois\s+(.+)/i, /il faut\s+(.+)/i, /n'oublie pas de\s+(.+)/i],
    it: [/devo\s+(.+)/i, /bisogna\s+(.+)/i, /non dimenticare di\s+(.+)/i],
    ja: [/(.+)(?:する必要がある|しなければならない|するべきです)/],
  };

  const tasks: MeetingTask[] = [];

  for (const sentence of splitSentences(text, language)) {
    for (const pattern of patterns[language]) {
      const match = sentence.match(pattern);

      if (!match) continue;

      addTask(
        tasks,
        match[1].replace(/[.!?؟。！]+$/u, "").trim(),
        null,
        extractDeadline(sentence, language),
      );

      break;
    }
  }

  return tasks;
}

function extractTasks(text: string, language: Language): MeetingTask[] {
  const sentences = parseMeetingSentences(text, language);

  if (language === "en") {
    return extractEnglishTasks(sentences);
  }

  if (language === "fa") {
    return extractPersianTasks(sentences);
  }

  return extractBasicTasks(text, language);
}

// -----------------------------------------------------------------------------
// Decision extraction
// -----------------------------------------------------------------------------

const DECISION_PATTERNS: Record<DecisionType, RegExp[]> = {
  accepted: [
    /\bwe(?:'ve| have)? decided to\b/i,
    /\bwe agreed to\b/i,
    /\bwe agreed that\b/i,
    /\bthe final decision is\b/i,
    /\bwe will go with\b/i,
    /\bwe're going with\b/i,
    /\bwe are going with\b/i,
    /\bwe have chosen\b/i,
    /\bwe chose\b/i,
    /\bwe decided\b/i,
    /\bthe team approved\b/i,
    /\bwe approved\b/i,
    /تصمیم گرفتیم/,
    /به توافق رسیدیم/,
    /توافق کردیم/,
    /تصمیم نهایی این است/,
    /انتخاب کردیم/,
    /مورد تأیید قرار گرفت/,
  ],

  rejected: [
    /\bi don't think .{0,80}\bnecessary\b/i,
    /\bi do not think .{0,80}\bnecessary\b/i,
    /\bi strongly recommend against\b/i,
    /\bi recommend against\b/i,
    /\bwe rejected\b/i,
    /\bwe decided against\b/i,
    /\bwe won't\b/i,
    /\bwe will not\b/i,
    /\bnot necessary\b/i,
    /\bshouldn't\b/i,
    /\bshould not\b/i,
    /\bmust not\b/i,
    /\bnot recommended\b/i,
    /\bwe ruled out\b/i,
    /رد کردیم/,
    /مورد تأیید نیست/,
    /پیشنهاد نمی‌کنم/,
    /پیشنهاد نمی‌کنیم/,
    /ضروری نیست/,
    /نیازی نیست/,
    /نباید انجام/,
    /منتفی شد/,
  ],

  unresolved: [
    /\bwe haven't decided\b/i,
    /\bwe have not decided\b/i,
    /\bstill undecided\b/i,
    /\bwe need to decide\b/i,
    /\bwe'll decide later\b/i,
    /\bwe will decide later\b/i,
    /\bnot decided yet\b/i,
    /\bwe are not postponing\b/i,
    /\bwe're not postponing\b/i,
    /\bwe'll make that decision\b/i,
    /\bwe will make that decision\b/i,
    /\bdecision remains open\b/i,
    /\bno final decision\b/i,
    /هنوز تصمیم نگرفتیم/,
    /هنوز تصمیمی گرفته نشده/,
    /باید تصمیم بگیریم/,
    /بعداً تصمیم می‌گیریم/,
    /تصمیم نهایی مشخص نیست/,
    /هنوز مشخص نشده/,
    /تصمیم‌گیری به بعد موکول/,
  ],
};

function getDecisionType(text: string): DecisionType | null {
  // Unresolved has priority because a sentence may mention a pending decision.
  if (DECISION_PATTERNS.unresolved.some((pattern) => pattern.test(text))) {
    return "unresolved";
  }

  if (DECISION_PATTERNS.rejected.some((pattern) => pattern.test(text))) {
    return "rejected";
  }

  if (DECISION_PATTERNS.accepted.some((pattern) => pattern.test(text))) {
    return "accepted";
  }

  return null;
}

function extractDecisions(text: string, language: Language): MeetingDecision[] {
  const sentences = parseMeetingSentences(text, language);
  const decisions: MeetingDecision[] = [];

  for (const sentence of sentences) {
    const type = getDecisionType(sentence.text);

    if (!type) continue;

    const decisionText = sentence.text.trim();

    const duplicate = decisions.some(
      (decision) =>
        decision.text.toLowerCase() === decisionText.toLowerCase() &&
        decision.type === type,
    );

    if (!duplicate) {
      decisions.push({
        text: decisionText,
        type,
      });
    }
  }

  return decisions;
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
  const [manualLanguage, setManualLanguage] = useState<Language | "auto">(
    "auto",
  );
  const [message, setMessage] = useState("");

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
  // Derived values
  // ---------------------------------------------------------------------------

  const detectedLanguage = useMemo(() => detectLanguage(content), [content]);

  const language =
    manualLanguage === "auto" ? (detectedLanguage ?? "en") : manualLanguage;

  const direction = RTL_LANGUAGES.includes(language) ? "rtl" : "ltr";

  const cleaned = useMemo(
    () => cleanText(content, language),
    [content, language],
  );

  const summary = useMemo(
    () => summarizeText(cleaned, language),
    [cleaned, language],
  );

  const tasks = useMemo(
    () => extractTasks(content, language),
    [content, language],
  );

  const decisions = useMemo(
    () => extractDecisions(content, language),
    [content, language],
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

    accepted:
      language === "fa" ? "تأییدشده" : language === "ar" ? "مقبول" : "Accepted",

    rejected:
      language === "fa" ? "ردشده" : language === "ar" ? "مرفوض" : "Rejected",

    unresolved:
      language === "fa"
        ? "نامشخص"
        : language === "ar"
          ? "لم يُحسم"
          : "Unresolved",

    noDecisions:
      language === "fa"
        ? "هنوز تصمیمی شناسایی نشده است."
        : language === "ar"
          ? "لم يتم العثور على قرارات بعد."
          : "No decisions detected yet.",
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

  function getSummaryMarkdown() {
    return [
      `# ${title || "Meeting Summary"}`,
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
        task.assignee ? `**${labels.assignedTo}:** ${task.assignee}` : null,
        task.deadline ? `**${labels.deadline}:** ${task.deadline}` : null,
      ].filter(Boolean);

      return [
        `- [ ] ${task.text}`,
        ...(details.length ? [`  ${details.join(" · ")}`] : []),
        "",
      ];
    });

    return [`# ${heading}`, "", "## Tasks", "", ...taskLines].join("\n");
  }

  function getDecisionsMarkdown() {
    const heading = title || "Meeting Decisions";

    if (!decisions.length) {
      return `# ${heading}\n\nNo decisions detected.\n`;
    }

    const decisionLines = decisions.map((decision) => {
      const status =
        decision.type === "accepted"
          ? labels.accepted
          : decision.type === "rejected"
            ? labels.rejected
            : labels.unresolved;

      return `- **${status}:** ${decision.text}`;
    });

    return [`# ${heading}`, "", "## Decisions", "", ...decisionLines, ""].join(
      "\n",
    );
  }

  function exportNote() {
    downloadText(
      `# ${title || "Untitled note"}\n\n${content}`,
      `${getFilename()}.md`,
    );
  }

  function exportSummary() {
    downloadText(getSummaryMarkdown(), `${getFilename()}-summary.md`);
  }

  function exportTasks() {
    downloadText(getTasksMarkdown(), `${getFilename()}-tasks.md`);
  }

  function exportDecisions() {
    downloadText(getDecisionsMarkdown(), `${getFilename()}-decisions.md`);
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
          <button className="dashboard-btn primary" onClick={saveNote}>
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

      {/* Text Intelligence */}
      <section className="dashboard-card">
        <div className="notetaker-section-header">
          <h3>Text Intelligence</h3>
          <span className="notetaker-ai-label">OFFLINE TOOLS</span>
        </div>

        {/* Summary */}
        <div className="notetaker-result" dir={direction} lang={language}>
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

        {/* Decisions */}
        {/* Decisions */}
        {decisions.length > 0 && (
          <div className="notetaker-result" dir={direction} lang={language}>
            <div className="notetaker-result-heading">
              <div className="notetaker-result-title">
                <Scale size={15} />
                <span>
                  {language === "fa"
                    ? "تصمیم‌های جلسه"
                    : language === "ar"
                      ? "قرارات الاجتماع"
                      : "Meeting decisions"}
                </span>
                <span className="notetaker-count">{decisions.length}</span>
              </div>

              <ResultActions
                onCopy={() => copyText(getDecisionsMarkdown())}
                onExport={exportDecisions}
                disabled={false}
              />
            </div>

            {decisions.map((decision, index) => {
              const status =
                decision.type === "accepted"
                  ? labels.accepted
                  : decision.type === "rejected"
                    ? labels.rejected
                    : labels.unresolved;

              return (
                <div
                  className={`notetaker-task decision-${decision.type}`}
                  key={`${decision.type}-${index}`}
                  dir={direction}
                >
                  <span className="notetaker-task-icon">
                    <Check size={13} />
                  </span>

                  <div className="notetaker-task-content">
                    <p>{decision.text}</p>
                    <div className="notetaker-task-meta">
                      <small>{status}</small>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Tasks */}
        <div className="notetaker-result" dir={direction} lang={language}>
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

              <span className="notetaker-count">{tasks.length}</span>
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
            <div className="history-empty">{labels.noTasks}</div>
          )}
        </div>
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
