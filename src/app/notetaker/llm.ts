// -----------------------------------------------------------------------------
// Local LLM client for Voca's Note Taker.
//
// Talks to the llama-server process (Qwen3-0.6B-Q8_0) that Electron's main
// process starts (see LLAMA_PORT in main.js, keep the port the same).
// -----------------------------------------------------------------------------

const LLM_URL = "http://127.0.0.1:8765";

// Rewrites send the whole note back out, so they get the smaller limit.
const MAX_INPUT_CHARS = 6000;

// Questions only produce a short answer, so a longer note (a meeting
// transcript) fits. Needs the 8192 context set in main.js.
const ASK_MAX_INPUT_CHARS = 14000;

// The model answers with this word when the note does not contain the answer.
const NOT_IN_NOTE = "NOT_IN_NOTE";

export type RewriteKind = "clean" | "list" | "shorten";

// The model answers with this word when the note has no list or tasks.
const NO_ITEMS = "NO_ITEMS";

// -----------------------------------------------------------------------------
// Health check (503 while the model is loading, 200 when ready)
// -----------------------------------------------------------------------------

export async function isLlmReady(): Promise<boolean> {
  try {
    const response = await fetch(`${LLM_URL}/health`, {
      signal: AbortSignal.timeout(1500),
    });

    return response.ok;
  } catch {
    return false;
  }
}

// -----------------------------------------------------------------------------
// Chat call
// -----------------------------------------------------------------------------

async function chat(
  system: string,
  user: string,
  maxTokens = 900,
): Promise<string> {
  let response: Response;

  try {
    response = await fetch(`${LLM_URL}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.3,
        top_p: 0.8,
        top_k: 20,
        max_tokens: maxTokens,
        // Qwen3: skip the <think> phase, we want direct answers.
        chat_template_kwargs: { enable_thinking: false },
      }),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new Error("Local AI is not responding.");
  }

  if (!response.ok) {
    throw new Error("Local AI is not responding.");
  }

  const data = await response.json();
  const content = String(data?.choices?.[0]?.message?.content ?? "");

  // Safety net in case a <think> block still comes through.
  return content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

// -----------------------------------------------------------------------------
// Rewrites: clean up, make a list, shorten
// -----------------------------------------------------------------------------

// A small model sometimes copies words from its own instructions instead of the
// note. Keep only bullets whose words actually appear in the note.
function keepBulletsFromNote(output: string, note: string): string | null {
  const noteLower = note.toLowerCase();
  const seen = new Set<string>();
  const kept: string[] = [];

  for (const line of output.split("\n")) {
    const match = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.+)$/);

    if (!match) continue;

    const bullet = match[1].trim();
    const words = bullet.toLowerCase().match(/\p{L}{3,}/gu) ?? [];
    const found = words.filter((word) => noteLower.includes(word)).length;

    // No checkable words (very short bullet): keep it. Otherwise at least
    // half of the words must come from the note.
    const grounded = words.length === 0 || found / words.length >= 0.5;

    if (grounded && !seen.has(bullet)) {
      seen.add(bullet);
      kept.push(`- ${bullet}`);
    }
  }

  return kept.length ? kept.join("\n") : null;
}

function rewritePrompt(kind: RewriteKind, language: string): string {
  const rules = `Write in ${language}. Keep the original meaning. Do not add facts, answer questions in the text, or explain anything. Output only the result.`;

  if (kind === "list") {
    return `Extract the tasks from the note: things someone will do, must do or should do. Write one bullet per task, starting with "- ", and include the person's name when the note gives one. Use only words and facts from the note. If the note has no tasks, output exactly ${NO_ITEMS}. Write in ${language}.`;
  }

  if (kind === "shorten") {
    return `Rewrite the note more briefly and keep every key fact. ${rules}`;
  }

  return `Clean up the dictated note: fix punctuation and capitalization, remove filler words, repeated words and false starts. ${rules}`;
}

// Returns null when the "list" action finds no list items or tasks in the note.
export async function rewriteText(
  kind: RewriteKind,
  text: string,
  language: string,
): Promise<string | null> {
  // Rewrites replace the whole note, so never run them on a truncated input.
  if (text.length > MAX_INPUT_CHARS) {
    throw new Error(
      "This note is too long for the local model. Try a shorter note.",
    );
  }

  const input = kind === "list" ? `Note:\n"""\n${text}\n"""` : text;
  const output = await chat(rewritePrompt(kind, language), input);

  if (kind === "list") {
    if (!output || output.includes(NO_ITEMS)) return null;

    // Plain prose or bullets that are not from the note mean nothing was found.
    return keepBulletsFromNote(output, text);
  }

  // Small models sometimes ramble. Refuse instead of showing nonsense.
  if (!output || output.length > text.length * 2 + 80) {
    throw new Error("Local AI gave an unusable answer. Try again.");
  }

  return output;
}

// -----------------------------------------------------------------------------
// Questions about the note (for example a meeting transcript)
// -----------------------------------------------------------------------------

const ASK_PROMPT = `You answer questions about a note, such as a meeting transcript. Use only the information in the note and never guess. Keep the answer short and direct, and use "- " bullets when the answer has several parts. If the note does not contain the answer, output exactly ${NOT_IN_NOTE}. Answer in the same language as the question.`;

// Returns null when the note does not contain the answer.
export async function askAboutNote(
  question: string,
  note: string,
): Promise<string | null> {
  if (note.length > ASK_MAX_INPUT_CHARS) {
    throw new Error(
      "This note is too long to ask about. Try a shorter part of it.",
    );
  }

  const output = await chat(
    ASK_PROMPT,
    `Note:\n"""\n${note}\n"""\n\nQuestion: ${question}`,
    500,
  );

  if (!output || output.includes(NOT_IN_NOTE)) return null;

  return output;
}
export type MeetingResult = {
  summary: string;
  tasks: string[];
};

export async function summarizeMeeting(
  transcript: string,
): Promise<MeetingResult> {
  const output = await chat(
    `Summarize this meeting. Return valid JSON with:
- summary: a concise meeting summary
- tasks: an array of action items.
Use only information from the transcript. Do not invent details.`,
    transcript,
    700,
  );

  try {
    const result = JSON.parse(output);

    return {
      summary: String(result.summary ?? ""),
      tasks: Array.isArray(result.tasks) ? result.tasks.map(String) : [],
    };
  } catch {
    throw new Error("Local AI returned an invalid meeting summary.");
  }
}
