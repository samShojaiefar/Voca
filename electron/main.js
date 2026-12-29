const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  screen,
  ipcMain,
  session,
  clipboard,
  systemPreferences,
  shell,
} = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");
const https = require("https");
const { once } = require("events");
const os = require("os");
const { randomUUID } = require("crypto");
const { spawn } = require("child_process");
const { uIOhook, UiohookKey } = require("uiohook-napi");
const navaModel = require("./nava-download");

// Every speech model that can be downloaded from the Accessibility page.
const MB = 1024 * 1024;
const whisperModel = (file, minBytes) =>
  navaModel.createDownloader(file, "ggerganov/whisper.cpp", minBytes);
const SPEECH_MODELS = {
  "ggml-tiny-q5_1.bin": whisperModel("ggml-tiny-q5_1.bin", 25 * MB),
  "ggml-base-q5_1.bin": whisperModel("ggml-base-q5_1.bin", 50 * MB),
  "ggml-small.bin": whisperModel("ggml-small.bin", 400 * MB),
  "ggml-nava-q5_0.bin": navaModel,
};

// Writing assistant models. Add a line here (and in AiModels.tsx) for more.
const llm = (repo, file, minMB) => [
  file,
  navaModel.createDownloader(file, repo, minMB * MB, "ai-models"),
];
const LLM_MODELS = Object.fromEntries([
  llm("unsloth/Qwen3-4B-GGUF", "Qwen3-4B-Q4_K_M.gguf", 2200),
  llm("unsloth/Qwen3.5-2B-GGUF", "Qwen3.5-2B-Q4_K_M.gguf", 1000),
  llm("unsloth/Qwen3.5-9B-GGUF", "Qwen3.5-9B-Q4_K_M.gguf", 4800),
  llm("unsloth/Qwen3.5-4B-GGUF", "Qwen3.5-4B-Q4_K_M.gguf", 2300),
  llm("unsloth/DeepSeek-R1-Distill-Qwen-1.5B-GGUF", "DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf", 900),
  llm("bartowski/Llama-3.2-3B-Instruct-GGUF", "Llama-3.2-3B-Instruct-Q4_K_M.gguf", 1700),
  llm("unsloth/gemma-3-4b-it-GGUF", "gemma-3-4b-it-Q4_K_M.gguf", 2200),
]);
const ALL_MODELS = { ...SPEECH_MODELS, ...LLM_MODELS };


// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const exeName = process.platform === "win32" ? ".exe" : "";
const RESOURCE_ROOT = app.isPackaged ? process.resourcesPath : __dirname;
const WHISPER_DIR = path.join(RESOURCE_ROOT, "whisper.cpp");
const BUNDLED_MODELS_DIR = path.join(WHISPER_DIR, "models");
const LLAMA_DIR = path.join(RESOURCE_ROOT, "llama");

const firstExisting = (paths) => paths.find((p) => fs.existsSync(p)) || null;

const WHISPER_BIN_CANDIDATES = [
  path.join(WHISPER_DIR, "build", "bin", `whisper-cli${exeName}`),
  path.join(WHISPER_DIR, "build", "bin", "Release", `whisper-cli${exeName}`),
  path.join(WHISPER_DIR, "build", "bin", "Debug", `whisper-cli${exeName}`),
  path.join(WHISPER_DIR, "build", "bin", `main${exeName}`),
  path.join(WHISPER_DIR, "build", "bin", "Release", `main${exeName}`),
  path.join(WHISPER_DIR, `whisper-cli${exeName}`),
  path.join(WHISPER_DIR, `main${exeName}`),
];

const WHISPER_BIN_PATH = firstExisting(WHISPER_BIN_CANDIDATES);
if (!WHISPER_BIN_PATH) {
  console.error(
    "[Voca] whisper.cpp binary not found. Looked in:\n" +
      WHISPER_BIN_CANDIDATES.map((p) => `  - ${p}`).join("\n")
  );
}
// Keep a path in error messages even when the binary is missing.
const WHISPER_BIN = WHISPER_BIN_PATH || WHISPER_BIN_CANDIDATES[0];

const LLAMA_PORT = 8765;
const LLAMA_MODEL_NAME = "Qwen3-0.6B-Q8_0.gguf";
const LLAMA_REPO = "Qwen/Qwen3-0.6B-GGUF";
const LLAMA_MODEL_URL = `https://huggingface.co/${LLAMA_REPO}/resolve/main/${LLAMA_MODEL_NAME}`;

// The downloaded model is saved here, in the user data folder, so it survives
// app updates:  %APPDATA%/<app name>/ai-models/Qwen3-0.6B-Q8_0.gguf
// The Note Taker's llama-server reads the model from this same path.
const LLAMA_MODELS_DIR = path.join(app.getPath("userData"), "ai-models");
const LLAMA_DOWNLOAD_PATH = path.join(LLAMA_MODELS_DIR, LLAMA_MODEL_NAME);

// Optional copy shipped inside the app (resources/llama/models/).
const LLAMA_BUNDLED_PATH = path.join(LLAMA_DIR, "models", LLAMA_MODEL_NAME);

// Model folder next to the installed app:
// C:\Users\<you>\AppData\Local\Programs\voca\resources\llama\model\
const LLAMA_MODEL_DIR_PATH = path.join(LLAMA_DIR, "model", LLAMA_MODEL_NAME);

// Older builds saved the model in a deeper folder. Still found if it exists.
const LLAMA_LEGACY_PATH = path.join(
  app.getPath("userData"),
  "models",
  "electron",
  "llama",
  "models",
  LLAMA_MODEL_NAME
);
const LLAMA_LOG_PATH = path.join(app.getPath("userData"), "local-ai.log");

const LLAMA_BIN_CANDIDATES = [
  path.join(LLAMA_DIR, `llama-server${exeName}`),
  path.join(LLAMA_DIR, "bin", `llama-server${exeName}`),
  path.join(LLAMA_DIR, "build", "bin", `llama-server${exeName}`),
];

// ---------------------------------------------------------------------------
// Local AI state
// ---------------------------------------------------------------------------

let llamaProc = null;
// "stopped" | "missing" | "starting" | "ready" | "error"
let llamaState = "stopped";
// Why the last start failed, shown in the app (a packaged app has no console).
let llamaLastError = "";

// Model download state, polled by the renderer through "get-local-ai-status".
let llamaDownload = {
  state: "idle", // "idle" | "downloading" | "error"
  received: 0,
  total: 0,
  error: null,
};
// The running download: { cancelled, req, file, total }. Null when idle.
let llamaDownloadJob = null;

// ---------------------------------------------------------------------------
// Logging
// ---------------------------------------------------------------------------

function llamaLog(line) {
  try {
    fs.appendFileSync(LLAMA_LOG_PATH, `[${new Date().toISOString()}] ${line}\n`);
  } catch {
    // Logging must never crash the app.
  }
}

function setLlamaError(message) {
  llamaState = "error";
  llamaLastError = message;
  console.error("[Voca]", message);
  llamaLog(message);
}

// ---------------------------------------------------------------------------
// Model and binary lookup
// ---------------------------------------------------------------------------

// The model picked on the Accessibility page, otherwise the default one.
function findLlamaModel() {
  const picked = Object.hasOwn(LLM_MODELS, config.aiModel)
    ? LLM_MODELS[config.aiModel].modelPath()
    : null;
  return picked || findDefaultModel();
}

function findDefaultModel() {
  return firstExisting([
    LLAMA_MODEL_DIR_PATH,
    LLAMA_DOWNLOAD_PATH,
    LLAMA_LEGACY_PATH,
    LLAMA_BUNDLED_PATH,
  ]);
}

function resolveLlamaBinPath() {
  return firstExisting(LLAMA_BIN_CANDIDATES);
}

// Runs at every launch. Logs whether the model exists and returns its path or null.
function checkLocalAiModel() {
  const found = findLlamaModel();
  const line = found
    ? `Model check: FOUND at ${found}`
    : `Model check: NOT FOUND. Expected at ${LLAMA_DOWNLOAD_PATH}`;

  console.log("[Voca]", line);
  llamaLog(line);
  return found;
}

// ---------------------------------------------------------------------------
// Server lifecycle
// ---------------------------------------------------------------------------

function markLlamaReady(proc) {
  if (llamaProc !== proc || llamaState === "ready") return;

  llamaState = "ready";
  llamaLastError = "";
  console.log("[Voca] Local AI ready on port", LLAMA_PORT);
  llamaLog("Ready");
}

// llama-server answers GET /health with 200 once the model is loaded (503 while loading).
// This does not depend on the wording of its log output.
function waitForLlamaReady(proc) {
  const deadline = Date.now() + 180_000;

  const poll = () => {
    // Stopped, crashed or replaced: nothing left to wait for.
    if (llamaProc !== proc || llamaState !== "starting") return;

    if (Date.now() > deadline) {
      setLlamaError("Local AI took too long to start (over 3 minutes).");
      return;
    }

    const retry = () => setTimeout(poll, 700);

    const req = http.get(
      { host: "127.0.0.1", port: LLAMA_PORT, path: "/health", timeout: 2000 },
      (res) => {
        res.resume();
        if (res.statusCode === 200) markLlamaReady(proc);
        else retry();
      }
    );

    req.on("timeout", () => req.destroy());
    req.on("error", retry);
  };

  setTimeout(poll, 700);
}

function startLlamaServer() {
  if (llamaProc) return; // already running

  const model = findLlamaModel();

  // No model yet is not an error. The user can download it from the Note Taker.
  if (!model) {
    llamaState = "missing";
    llamaLastError = "";
    console.log("[Voca] Local AI model not downloaded yet.");
    llamaLog(`Model not found at ${LLAMA_DOWNLOAD_PATH}`);
    return;
  }

  const bin = resolveLlamaBinPath();
  if (!bin) {
    setLlamaError(
      `llama-server${exeName} was not found in the app. Expected: ${LLAMA_BIN_CANDIDATES[0]}`
    );
    return;
  }

  // Leave some CPU for whisper and the rest of the system.
  const threads = Math.max(2, Math.floor(os.cpus().length / 2));

  try {
    fs.writeFileSync(LLAMA_LOG_PATH, "");
  } catch {}

  llamaLog(`Starting ${bin}`);
  llamaLog(`Model: ${model}`);

  llamaLastError = "";
  llamaState = "starting";
  console.log("[Voca] Starting local AI...");

  let proc;
  try {
    proc = spawn(
      bin,
      [
        "-m", model,
        "-c", "8192", // context: long meeting transcripts + the answer
        "-np", "1", // one slot, so all tokens go to one request
        "-t", String(threads),
        "--jinja", // needed to switch Qwen3 thinking off per request
        "--no-webui",
        "--host", "127.0.0.1",
        "--port", String(LLAMA_PORT),
      ],
      { windowsHide: true, cwd: path.dirname(bin) }
    );
  } catch (err) {
    setLlamaError(`Failed to start local AI: ${err.message}`);
    return;
  }

  llamaProc = proc;

  // Keep the end of the output so an unexpected exit can be explained.
  let tail = "";

  const onOutput = (data) => {
    const text = data.toString();
    tail = (tail + text).slice(-1000);
    llamaLog(text.trim());

    if (/listening/i.test(text)) markLlamaReady(proc);
  };

  proc.stdout.on("data", onOutput);
  proc.stderr.on("data", onOutput);

  // "error" and "close" can both fire for one failure, so only the first one reports.
  let ended = false;

  proc.on("error", (err) => {
    if (ended) return;
    ended = true;
    if (llamaProc === proc) llamaProc = null;
    setLlamaError(`Local AI process error: ${err.message}`);
  });

  proc.on("close", (code) => {
    if (ended) return;
    ended = true;
    if (llamaProc === proc) llamaProc = null;

    // "stopped" means we killed it on purpose.
    if (llamaState === "stopped") return;

    // 0xC0000135 means a DLL next to llama-server.exe is missing.
    const missingDll = code === 3221225781 || code === -1073741515;
    const lastLines = tail.trim().split("\n").slice(-3).join(" ").slice(0, 300);

    setLlamaError(
      `Local AI exited unexpectedly (code ${code}).` +
        (missingDll ? " A DLL next to llama-server.exe is missing." : "") +
        (lastLines ? ` ${lastLines}` : "")
    );
  });

  waitForLlamaReady(proc);
}

function stopLlamaServer() {
  llamaState = "stopped";

  if (!llamaProc) return;

  try {
    llamaProc.kill();
  } catch (err) {
    console.error("[Voca] Could not stop local AI:", err);
  }

  llamaProc = null;
}

// ---------------------------------------------------------------------------
// Model download (Hugging Face -> userData/models)
// ---------------------------------------------------------------------------

// Resumable, tries each source in turn, retries with backoff, and keeps the
// partial file so a dropped connection picks up where it stopped. The file is
// installed only after its size and GGUF header check out.

// Tried in order. The mirror and ModelScope serve the same official Qwen file.
const LLAMA_MODEL_SOURCES = [
  { name: "Hugging Face", url: LLAMA_MODEL_URL },
  {
    name: "mirror",
    url: `https://hf-mirror.com/${LLAMA_REPO}/resolve/main/${LLAMA_MODEL_NAME}`,
  },
  {
    name: "ModelScope", // China-friendly
    url: `https://www.modelscope.cn/models/${LLAMA_REPO}/resolve/master/${LLAMA_MODEL_NAME}`,
  },
];

const LLAMA_DL_ATTEMPTS_PER_SOURCE = 3;
const LLAMA_DL_CONNECT_TIMEOUT_MS = 20_000; // waiting for the server to answer
const LLAMA_DL_STALL_TIMEOUT_MS = 30_000; // no bytes for this long = stalled
const LLAMA_DL_BACKOFF_MS = 1500; // doubled after each failed attempt
const LLAMA_DL_REDIRECT_LIMIT = 5;

function fileSizeSync(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function badBytesError(message) {
  const err = new Error(message);
  err.badBytes = true; // tells the retry loop to discard the file
  return err;
}

function reportLlamaProgress(job, patch) {
  // Ignore late updates from a download that was cancelled or replaced.
  if (llamaDownloadJob === job) Object.assign(llamaDownload, patch);
}

function failLlamaDownload(message) {
  llamaDownload = { state: "error", received: 0, total: 0, error: message };
  llamaDownloadJob = null;
  // The .part file is kept on purpose: "Try again" resumes from it.
  console.error("[Voca] Model download failed:", message);
}

function cancelLlamaDownload() {
  if (llamaDownload.state !== "downloading") return;

  const job = llamaDownloadJob;

  llamaDownload = { state: "idle", received: 0, total: 0, error: null };
  llamaDownloadJob = null;

  if (job) {
    job.cancelled = true;
    job.req?.destroy();
    job.file?.destroy();
  }

  try {
    fs.rmSync(LLAMA_DOWNLOAD_PATH + ".part", { force: true });
  } catch {}
}

// Opens the response, following redirects (Hugging Face sends the file through
// a CDN). Asks for bytes from `start` onward when start > 0.
function openLlamaResponse(job, url, start, redirects = 0) {
  return new Promise((resolve, reject) => {
    const headers = { "User-Agent": "Voca" };
    if (start > 0) headers.Range = `bytes=${start}-`;

    console.log(`[Voca] Model download: requesting ${url} (from byte ${start})`);

    const req = https.get(url, { headers }, (res) => {
      console.log(
        `[Voca] Model download: HTTP ${res.statusCode} from ${new URL(url).host}`
      );

      if (
        [301, 302, 303, 307, 308].includes(res.statusCode) &&
        res.headers.location
      ) {
        res.resume();

        if (redirects >= LLAMA_DL_REDIRECT_LIMIT) {
          reject(new Error("Too many redirects."));
          return;
        }

        openLlamaResponse(
          job,
          new URL(res.headers.location, url).toString(),
          start,
          redirects + 1
        ).then(resolve, reject);
        return;
      }

      resolve({ req, res });
    });

    job.req = req;

    // Connect timeout here; the stall timeout takes over once data flows.
    req.setTimeout(LLAMA_DL_CONNECT_TIMEOUT_MS);
    req.on("timeout", () => req.destroy(new Error("The connection timed out.")));
    req.on("error", reject);
  });
}

// "Content-Range: bytes 500-999/1000" -> 1000. Falls back to Content-Length.
function totalFromHeaders(res, from) {
  const range = res.headers["content-range"];
  const match = range && /\/(\d+)\s*$/.exec(range);
  if (match) return Number(match[1]);

  const length = Number(res.headers["content-length"]) || 0;
  return length ? from + length : 0;
}

function closeStream(stream) {
  return new Promise((resolve) => {
    if (stream.destroyed || stream.writableFinished) return resolve();
    stream.once("error", () => resolve());
    stream.end(() => resolve());
  });
}

// One request into the .part file, resuming from wherever it stopped.
async function fetchModelPart(job, url, partPath) {
  const start = fileSizeSync(partPath);
  const { req, res } = await openLlamaResponse(job, url, start);

  // 416: the server has nothing past what we hold, so the partial may already
  // be the whole file. The size and header check decides.
  if (res.statusCode === 416 && start > 0) {
    res.resume();
    return;
  }

  if (res.statusCode !== 200 && res.statusCode !== 206) {
    res.resume();
    throw new Error(`The server refused the download (HTTP ${res.statusCode}).`);
  }

  // 206 = the server honoured the Range header. A plain 200 means it ignored
  // it, so we start the file over.
  const resuming = res.statusCode === 206 && start > 0;
  const from = resuming ? start : 0;

  job.total = totalFromHeaders(res, from);
  reportLlamaProgress(job, { total: job.total, received: from });

  const out = fs.createWriteStream(partPath, { flags: resuming ? "a" : "w" });
  job.file = out;

  let received = from;
  let lastLogged = from;
  let writeError = null;
  out.on("error", (err) => {
    writeError = err;
  });

  try {
    for await (const chunk of res) {
      if (writeError) throw writeError;
      req.setTimeout(LLAMA_DL_STALL_TIMEOUT_MS);

      if (!out.write(chunk)) await once(out, "drain");

      if (received === from) {
        console.log("[Voca] Model download: first bytes arrived");
      }

      received += chunk.length;
      reportLlamaProgress(job, { received });

      if (received - lastLogged >= 10 * 1024 * 1024) {
        lastLogged = received;
        console.log(
          `[Voca] Model download: ${(received / 1048576).toFixed(0)} MB of ${(job.total / 1048576).toFixed(0)} MB`
        );
      }
    }
  } finally {
    job.file = null;
    await closeStream(out);
  }

  if (writeError) throw writeError;
  if (job.cancelled) return;

  // A cut connection can end the stream cleanly but short. Retrying resumes.
  if (job.total && received < job.total) {
    throw new Error("The download was cut short.");
  }
}

// Throws a badBytes error if the .part file can't be the model.
function checkLlamaPart(partPath, expectedTotal) {
  const size = fileSizeSync(partPath);

  if (size === 0 || (expectedTotal && size !== expectedTotal)) {
    throw badBytesError("The downloaded file has the wrong size.");
  }

  // Every GGUF file starts with the ASCII magic "GGUF".
  const head = Buffer.alloc(4);
  const fd = fs.openSync(partPath, "r");

  try {
    fs.readSync(fd, head, 0, 4, 0);
  } finally {
    fs.closeSync(fd);
  }

  if (head.toString("ascii") !== "GGUF") {
    throw badBytesError("The downloaded file is not a valid model.");
  }
}

async function runLlamaDownload(job) {
  const partPath = LLAMA_DOWNLOAD_PATH + ".part";

  for (const source of LLAMA_MODEL_SOURCES) {
    for (let attempt = 1; attempt <= LLAMA_DL_ATTEMPTS_PER_SOURCE; attempt++) {
      if (job.cancelled) return;

      try {
        await fetchModelPart(job, source.url, partPath);
        if (job.cancelled) return;

        checkLlamaPart(partPath, job.total);
        fs.renameSync(partPath, LLAMA_DOWNLOAD_PATH);
        return;
      } catch (err) {
        if (job.cancelled) return;

        if (err.badBytes) {
          // Wrong or corrupt bytes: throw them away and try the next source.
          console.warn(`[Voca] ${source.name} gave a bad model file: ${err.message}`);
          fs.rmSync(partPath, { force: true });
          break;
        }

        // Network trouble: keep the partial, back off, and resume.
        console.warn(
          `[Voca] Model download from ${source.name} failed (attempt ${attempt}): ${err.message}`
        );

        if (attempt < LLAMA_DL_ATTEMPTS_PER_SOURCE) {
          await sleepMs(LLAMA_DL_BACKOFF_MS * 2 ** (attempt - 1));
        }
      }
    }
  }

  throw new Error(
    "Download failed from all sources. Check your connection, then press Try again."
  );
}

function downloadLlamaModel() {
  if (llamaDownload.state === "downloading") return;
  if (findDefaultModel()) return; // already installed

  try {
    fs.mkdirSync(path.dirname(LLAMA_DOWNLOAD_PATH), { recursive: true });
  } catch (err) {
    failLlamaDownload(
      "Could not create the models folder: " + (err.message || err.code)
    );
    return;
  }

  const job = { cancelled: false, req: null, file: null, total: 0 };

  llamaDownloadJob = job;
  llamaDownload = {
    state: "downloading",
    received: fileSizeSync(LLAMA_DOWNLOAD_PATH + ".part"), // resumed bytes
    total: 0,
    error: null,
  };

  runLlamaDownload(job).then(
    () => {
      if (job.cancelled || llamaDownloadJob !== job) return;

      llamaDownload = { state: "idle", received: 0, total: 0, error: null };
      llamaDownloadJob = null;
      console.log("[Voca] Local AI model downloaded.");

      llamaState = "stopped";

      if (config.localAiEnabled !== false) startLlamaServer();
    },
    (err) => {
      if (job.cancelled || llamaDownloadJob !== job) return;

      failLlamaDownload(err.message);
    }
  );
}

// ---------------------------------------------------------------------------
// Whisper model options (user picks one during setup)
// ---------------------------------------------------------------------------

const MODEL_OPTIONS = [
  { id: "ggml-nava-q5_0.bin", label: "Nava (q5_0)", desc: "Persian only, used automatically for Persian" },
  { id: "ggml-tiny-q5_1.bin", label: "Tiny (q5_1)", desc: "Fastest, lowest accuracy" },
  { id: "ggml-base-q5_1.bin", label: "Base (q5_1)", desc: "Default, balanced speed and accuracy" },
  { id: "ggml-small.bin", label: "Small", desc: "Most accurate, slowest on CPU" },
];

const DEFAULT_MODEL = "ggml-base-q5_1.bin";

// Nava is fine-tuned for Persian only. It is used automatically whenever
// Persian is the active language; every other language uses the chosen model.
const PERSIAN_MODEL = "ggml-nava-q5_0.bin";

// ---------------------------------------------------------------------------
// Languages: a primary language and an optional secondary one.
//   - primary "auto": whisper detects the language itself (secondary ignored)
//   - primary only: that language is forced (fastest, most accurate)
//   - primary + secondary: no detection at all. One of the two is "active"
//     and forced; the Ctrl+Shift+L hotkey switches between them.
// ---------------------------------------------------------------------------

// Hotkey that switches between the primary and secondary language.
const LANGUAGE_SWITCH_KEY = UiohookKey.L; // used together with Ctrl + Shift

const LANGUAGE_OPTIONS = [
  { id: "auto", label: "Auto-detect" },
  { id: "en", label: "English" },
  { id: "zh", label: "Chinese" },
  { id: "de", label: "German" },
  { id: "es", label: "Spanish" },
  { id: "ru", label: "Russian" },
  { id: "ko", label: "Korean" },
  { id: "fr", label: "French" },
  { id: "ja", label: "Japanese" },
  { id: "pt", label: "Portuguese" },
  { id: "tr", label: "Turkish" },
  { id: "pl", label: "Polish" },
  { id: "ca", label: "Catalan" },
  { id: "nl", label: "Dutch" },
  { id: "ar", label: "Arabic" },
  { id: "sv", label: "Swedish" },
  { id: "it", label: "Italian" },
  { id: "id", label: "Indonesian" },
  { id: "hi", label: "Hindi" },
  { id: "fi", label: "Finnish" },
  { id: "vi", label: "Vietnamese" },
  { id: "he", label: "Hebrew" },
  { id: "uk", label: "Ukrainian" },
  { id: "el", label: "Greek" },
  { id: "ms", label: "Malay" },
  { id: "cs", label: "Czech" },
  { id: "ro", label: "Romanian" },
  { id: "da", label: "Danish" },
  { id: "hu", label: "Hungarian" },
  { id: "ta", label: "Tamil" },
  { id: "no", label: "Norwegian" },
  { id: "th", label: "Thai" },
  { id: "ur", label: "Urdu" },
  { id: "hr", label: "Croatian" },
  { id: "bg", label: "Bulgarian" },
  { id: "lt", label: "Lithuanian" },
  { id: "la", label: "Latin" },
  { id: "mi", label: "Maori" },
  { id: "ml", label: "Malayalam" },
  { id: "cy", label: "Welsh" },
  { id: "sk", label: "Slovak" },
  { id: "te", label: "Telugu" },
  { id: "fa", label: "Persian" },
  { id: "lv", label: "Latvian" },
  { id: "bn", label: "Bengali" },
  { id: "sr", label: "Serbian" },
  { id: "az", label: "Azerbaijani" },
  { id: "sl", label: "Slovenian" },
  { id: "kn", label: "Kannada" },
  { id: "et", label: "Estonian" },
  { id: "mk", label: "Macedonian" },
  { id: "br", label: "Breton" },
  { id: "eu", label: "Basque" },
  { id: "is", label: "Icelandic" },
  { id: "hy", label: "Armenian" },
  { id: "ne", label: "Nepali" },
  { id: "mn", label: "Mongolian" },
  { id: "bs", label: "Bosnian" },
  { id: "kk", label: "Kazakh" },
  { id: "sq", label: "Albanian" },
  { id: "sw", label: "Swahili" },
  { id: "gl", label: "Galician" },
  { id: "mr", label: "Marathi" },
  { id: "pa", label: "Punjabi" },
  { id: "si", label: "Sinhala" },
  { id: "km", label: "Khmer" },
  { id: "sn", label: "Shona" },
  { id: "yo", label: "Yoruba" },
  { id: "so", label: "Somali" },
  { id: "af", label: "Afrikaans" },
  { id: "oc", label: "Occitan" },
  { id: "ka", label: "Georgian" },
  { id: "be", label: "Belarusian" },
  { id: "tg", label: "Tajik" },
  { id: "sd", label: "Sindhi" },
  { id: "gu", label: "Gujarati" },
  { id: "am", label: "Amharic" },
  { id: "yi", label: "Yiddish" },
  { id: "lo", label: "Lao" },
  { id: "uz", label: "Uzbek" },
  { id: "fo", label: "Faroese" },
  { id: "ht", label: "Haitian Creole" },
  { id: "ps", label: "Pashto" },
  { id: "tk", label: "Turkmen" },
  { id: "nn", label: "Norwegian Nynorsk" },
  { id: "mt", label: "Maltese" },
  { id: "sa", label: "Sanskrit" },
  { id: "lb", label: "Luxembourgish" },
  { id: "my", label: "Myanmar" },
  { id: "bo", label: "Tibetan" },
  { id: "tl", label: "Tagalog" },
  { id: "mg", label: "Malagasy" },
  { id: "as", label: "Assamese" },
  { id: "tt", label: "Tatar" },
  { id: "haw", label: "Hawaiian" },
  { id: "ln", label: "Lingala" },
  { id: "ha", label: "Hausa" },
  { id: "ba", label: "Bashkir" },
  { id: "jw", label: "Javanese" },
  { id: "su", label: "Sundanese" },
  { id: "yue", label: "Cantonese" },
];

function isValidLanguageId(id) {
  return LANGUAGE_OPTIONS.some((l) => l.id === id);
}

function getLanguagePrefs() {
  const primary = isValidLanguageId(config.primaryLanguage)
    ? config.primaryLanguage
    : "auto";

  const secondary =
    primary !== "auto" &&
    config.secondaryLanguage &&
    config.secondaryLanguage !== "none" &&
    config.secondaryLanguage !== "auto" &&
    config.secondaryLanguage !== primary &&
    isValidLanguageId(config.secondaryLanguage)
      ? config.secondaryLanguage
      : null;

  return { primary, secondary };
}

// The language whisper is forced to right now.
function getActiveLanguage() {
  const { primary, secondary } = getLanguagePrefs();

  return secondary && config.activeLanguage === "secondary" ? secondary : primary;
}

// Short message shown in the notch. kind: "info" or "error".
function notchNotice(text, kind = "info") {
  if (notchWin && !notchWin.isDestroyed()) {
    notchWin.webContents.send("notch-message", { text, kind });
  }
}

const PERSIAN_MISSING_TEXT = "Persian model not downloaded. Download it on the Home page.";

function getLanguageLabel(id) {
  return LANGUAGE_OPTIONS.find((l) => l.id === id)?.label || id;
}

function switchLanguage() {
  const { secondary } = getLanguagePrefs();

  let message;

  if (!secondary) {
    message = "No secondary language set";
  } else {
    config.activeLanguage =
      config.activeLanguage === "secondary" ? "primary" : "secondary";
    saveConfig(config);

    message = `Language: ${getLanguageLabel(getActiveLanguage())}`;
  }

  console.log(`[Voca] ${message}`);

  if (getActiveLanguage() === "fa" && !navaModel.modelPath(BUNDLED_MODELS_DIR)) {
    notchNotice(PERSIAN_MISSING_TEXT, "info");
    return;
  }

  // Reuse the notch's result bubble as a short on-screen confirmation.
  if (notchWin && !notchWin.isDestroyed()) {
    notchWin.webContents.send("transcription-result", message);
  }
}

function isValidModelId(id) {
  return MODEL_OPTIONS.some((m) => m.id === id);
}

function getModelPath(lang = getActiveLanguage()) {
  if (lang === "fa") {
    const navaPath = navaModel.modelPath(BUNDLED_MODELS_DIR);
    if (navaPath) return navaPath;
  }

  // Nava only handles Persian, so never use it as the general model.
  const chosen =
    isValidModelId(config.model) && config.model !== PERSIAN_MODEL
      ? config.model
      : DEFAULT_MODEL;
  const modelPath =
    SPEECH_MODELS[chosen].modelPath(BUNDLED_MODELS_DIR) ||
    path.join(BUNDLED_MODELS_DIR, chosen);

  if (!fs.existsSync(modelPath)) {
    console.error("[Voca] Whisper model not found at:", modelPath);
  }

  return modelPath;
}

process.on("uncaughtException", (err) => {
  console.error("[Voca] Uncaught exception:", err);
});

// ---------------------------------------------------------------------------
// Fixed key options
// ---------------------------------------------------------------------------

const KEY_OPTIONS = [
  { id: "alt", label: "Alt", codes: [UiohookKey.Alt, UiohookKey.AltRight] },
  { id: "ctrl", label: "Ctrl", codes: [UiohookKey.Ctrl, UiohookKey.CtrlRight] },
  { id: "shift", label: "Shift", codes: [UiohookKey.Shift, UiohookKey.ShiftRight] },
  {
    id: "meta",
    label: process.platform === "darwin" ? "Cmd" : "Win",
    codes: [UiohookKey.Meta, UiohookKey.MetaRight],
  },
  { id: "capslock", label: "Caps Lock", codes: [UiohookKey.CapsLock] },
  { id: "tab", label: "Tab", codes: [UiohookKey.Tab] },
  // Hold two keys together
  {
    id: "alt+shift",
    label: "Alt + Shift",
    codes: [
      UiohookKey.Alt,
      UiohookKey.AltRight,
      UiohookKey.Shift,
      UiohookKey.ShiftRight,
    ],
  },
];

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG = {
  triggerKey: "alt",
  model: DEFAULT_MODEL,
  primaryLanguage: "auto",
  secondaryLanguage: "none",
  activeLanguage: "primary",
  setupComplete: false,
  accounts: [], // [{ id, name, email, provider }]
  activeAccountId: null,
  saveHistoryToFile: false, // also append dictations to a .md file
  localAiEnabled: true, // run the local Qwen3 model for the Note Taker
  stickyMode: false, // tap once to start recording, tap again to stop
  speakerDetection: false,
};

const CONFIG_PATH = path.join(app.getPath("userData"), "voca-config.json");

function loadConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, "utf-8");
    return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig(cfg) {
  try {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
  } catch (err) {
    console.error("Failed to save config:", err);
  }
}

let config = loadConfig();

let notchWin = null;
let setupWin = null;
let mainWin = null;

// ---------------------------------------------------------------------------
// Dictation history (kept in RAM, loaded from the daily .md files at startup)
// ---------------------------------------------------------------------------

const MAX_HISTORY = 100;
const DAY_FILE_RE = /^\d{4}-\d{2}-\d{2}\.md$/;

function historyDir() {
  return path.join(app.getPath("documents"), "Voca");
}

// Reads the daily YYYY-MM-DD.md files (format written by appendToMarkdown:
// "## HH:MM\n\ntext\n\n") and returns newest-first, capped at MAX_HISTORY.
function loadHistoryFromMarkdown() {
  const items = [];

  try {
    const files = fs
      .readdirSync(historyDir())
      .filter((f) => DAY_FILE_RE.test(f))
      .sort()
      .reverse(); // newest day first

    for (const file of files) {
      const [y, m, d] = file.slice(0, 10).split("-").map(Number);
      const raw = fs
        .readFileSync(path.join(historyDir(), file), "utf-8")
        .replace(/\r\n/g, "\n");

      // Split on "## HH:MM" headings; parts = [pre, hh, mm, text, hh, mm, text, ...]
      const parts = raw.split(/^## (\d{2}):(\d{2})[ \t]*$/m);

      const dayEntries = [];
      for (let i = 1; i + 2 < parts.length; i += 3) {
        const text = (parts[i + 2] || "").trim();
        if (!text) continue;

        dayEntries.push({
          id: `${file}-${i}`,
          text,
          at: new Date(y, m - 1, d, Number(parts[i]), Number(parts[i + 1])).getTime(),
        });
      }

      items.push(...dayEntries.reverse()); // newest entry first within the day

      if (items.length >= MAX_HISTORY) break;
    }
  } catch (err) {
    // Folder doesn't exist yet: start empty
    if (err.code !== "ENOENT") {
      console.error("[Voca] Could not read history:", err);
    }
  }

  return items.slice(0, MAX_HISTORY);
}

// Empties the contents of the daily YYYY-MM-DD.md files. The files themselves
// are kept. Other files in the folder are left alone.
function clearHistoryFileContents() {
  try {
    const files = fs.readdirSync(historyDir()).filter((f) => DAY_FILE_RE.test(f));

    for (const file of files) {
      try {
        fs.writeFileSync(path.join(historyDir(), file), "");
      } catch (err) {
        console.error("[Voca] Could not clear", file, err);
      }
    }
  } catch (err) {
    if (err.code !== "ENOENT") {
      console.error("[Voca] Could not clear history files:", err);
    }
  }
}

let dictationHistory = loadHistoryFromMarkdown(); // [{ id, text, at }]

function appendToMarkdown(text) {
  if (!config.saveHistoryToFile) return;

  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const entry = `## ${pad(d.getHours())}:${pad(d.getMinutes())}\n\n${text}\n\n`;

  try {
    fs.mkdirSync(historyDir(), { recursive: true });
    fs.appendFile(path.join(historyDir(), `${day}.md`), entry, (err) => {
      if (err) console.error("[Voca] Could not write history:", err);
    });
  } catch (err) {
    console.error("[Voca] Could not write history:", err);
  }
}

function addToHistory(text) {
  const t = String(text || "").trim();
  if (!t) return;

  dictationHistory.unshift({ id: randomUUID(), text: t, at: Date.now() });
  if (dictationHistory.length > MAX_HISTORY) {
    dictationHistory.length = MAX_HISTORY;
  }

  appendToMarkdown(t);

  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send("history-updated", dictationHistory);
  }
}

// ---------------------------------------------------------------------------
// Local static server for the exported Next.js frontend (out/)
// ---------------------------------------------------------------------------

let vocaServer = null;
let vocaBaseUrl = null;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".webp": "image/webp",
};

const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

function startVocaServer() {
  if (!app.isPackaged) {
    vocaBaseUrl = "http://localhost:3000";
    return Promise.resolve();
  }

  // out/ sits next to the electron/ folder.
  const outDir = path.resolve(__dirname, "..", "out");

  return new Promise((resolve, reject) => {
    vocaServer = http.createServer((req, res) => {
      try {
        const pathname = decodeURIComponent(
          new URL(req.url, "http://127.0.0.1").pathname
        );

        const relativePath = pathname.replace(/^\/+|\/+$/g, "");
        const base = path.resolve(outDir, relativePath);

        if (base !== outDir && !base.startsWith(outDir + path.sep)) {
          res.writeHead(403);
          return res.end("Forbidden");
        }

        // "/" -> index.html, "/setup" -> setup.html or setup/index.html
        const filePath = [
          base,
          base + ".html",
          path.join(base, "index.html"),
        ].find(isFile);

        if (!filePath) {
          res.writeHead(404);
          return res.end("Not found");
        }

        res.writeHead(200, {
          "Content-Type":
            MIME_TYPES[path.extname(filePath).toLowerCase()] ||
            "application/octet-stream",
        });

        fs.createReadStream(filePath).pipe(res);
      } catch (error) {
        console.error("[Voca] Frontend server error:", error);
        if (!res.headersSent) res.writeHead(500);
        res.end("Internal server error");
      }
    });

    vocaServer.once("error", reject);

    // Any free port, localhost only.
    vocaServer.listen(0, "127.0.0.1", () => {
      const address = vocaServer.address();

      if (!address || typeof address === "string") {
        return reject(new Error("Could not start Voca frontend server"));
      }

      vocaBaseUrl = `http://127.0.0.1:${address.port}`;
      console.log("[Voca] Frontend server:", vocaBaseUrl);
      resolve();
    });
  });
}

// ---------------------------------------------------------------------------
// Dynamic key support
// ---------------------------------------------------------------------------

// Modifiers can be pressed as left or right key. Each pair is one "group".
const MODIFIER_PAIRS = [
  [UiohookKey.Alt, UiohookKey.AltRight],
  [UiohookKey.Ctrl, UiohookKey.CtrlRight],
  [UiohookKey.Shift, UiohookKey.ShiftRight],
  [UiohookKey.Meta, UiohookKey.MetaRight],
];

// Make a combo work with either the left or right modifier key.
function withModifierSiblings(codes) {
  const out = new Set(codes);

  for (const pair of MODIFIER_PAIRS) {
    if (codes.some((c) => pair.includes(c))) {
      pair.forEach((c) => out.add(c));
    }
  }

  return [...out];
}

function getKeyCodes(keyId) {
  // Combo such as "alt+shift" or "keycode:56+keycode:42": every key code in it.
  if (keyId.includes("+")) {
    return [...new Set(getKeyGroups(keyId).flat())];
  }

  // Dynamically detected key
  if (keyId.startsWith("keycode:")) {
    const code = Number(keyId.replace("keycode:", ""));
    if (!Number.isNaN(code)) return [code];
  }

  // Predefined key
  const opt = KEY_OPTIONS.find((key) => key.id === keyId);
  return opt ? opt.codes : KEY_OPTIONS[0].codes;
}

// A trigger is a list of "groups". It is held when at least one key from EVERY
// group is down. A single key is one group; Alt + Shift is two groups.
function getKeyGroups(keyId) {
  const parts = keyId.split("+");

  return parts.map((part) => {
    const codes = getKeyCodes(part);
    return parts.length > 1 ? withModifierSiblings(codes) : codes;
  });
}

function isValidKeyId(keyId) {
  if (typeof keyId !== "string" || !keyId) return false;

  return keyId
    .split("+")
    .every((part) =>
      part.startsWith("keycode:")
        ? !Number.isNaN(Number(part.replace("keycode:", "")))
        : KEY_OPTIONS.some((key) => key.id === part)
    );
}

// Keys that are physically down right now (updated by the global hook).
const pressedKeys = new Set();

// Set to true the first time the global keyboard hook delivers an event.
// Used by the macOS permission check (Input Monitoring can't be queried).
let keyEventsReceived = false;

let activeKeyCodes = getKeyCodes(config.triggerKey);
let activeKeyGroups = getKeyGroups(config.triggerKey);

function isTriggerHeld() {
  return activeKeyGroups.every((group) =>
    group.some((code) => pressedKeys.has(code))
  );
}

// ---------------------------------------------------------------------------
// Keycode -> readable name
// ---------------------------------------------------------------------------

const SPECIAL_KEY_LABELS = {
  [UiohookKey.Alt]: "Alt",
  [UiohookKey.AltRight]: "Right Alt",
  [UiohookKey.Ctrl]: "Ctrl",
  [UiohookKey.CtrlRight]: "Right Ctrl",
  [UiohookKey.Shift]: "Shift",
  [UiohookKey.ShiftRight]: "Right Shift",
  [UiohookKey.Meta]: "Windows",
  [UiohookKey.MetaRight]: "Right Windows",
  [UiohookKey.Space]: "Space",
  [UiohookKey.Enter]: "Enter",
  [UiohookKey.Esc]: "Escape",
  [UiohookKey.Tab]: "Tab",
  [UiohookKey.Backspace]: "Backspace",
  [UiohookKey.CapsLock]: "Caps Lock",
  [UiohookKey.Delete]: "Delete",
  [UiohookKey.Home]: "Home",
  [UiohookKey.End]: "End",
  [UiohookKey.PageUp]: "Page Up",
  [UiohookKey.PageDown]: "Page Down",
  [UiohookKey.UpArrow]: "Arrow Up",
  [UiohookKey.DownArrow]: "Arrow Down",
  [UiohookKey.LeftArrow]: "Arrow Left",
  [UiohookKey.RightArrow]: "Arrow Right",
  [UiohookKey.F1]: "F1",
  [UiohookKey.F2]: "F2",
  [UiohookKey.F3]: "F3",
  [UiohookKey.F4]: "F4",
  [UiohookKey.F5]: "F5",
  [UiohookKey.F6]: "F6",
  [UiohookKey.F7]: "F7",
  [UiohookKey.F8]: "F8",
  [UiohookKey.F9]: "F9",
  [UiohookKey.F10]: "F10",
  [UiohookKey.F11]: "F11",
  [UiohookKey.F12]: "F12",
};

// Reverse lookup of the enum name, built once.
const UIOHOOK_NAME_BY_CODE = new Map(
  Object.entries(UiohookKey).map(([name, value]) => [value, name])
);

function getKeyLabel(keycode) {
  if (SPECIAL_KEY_LABELS[keycode]) return SPECIAL_KEY_LABELS[keycode];

  const name = UIOHOOK_NAME_BY_CODE.get(keycode);
  if (name) return name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");

  return `Key ${keycode}`;
}

// Readable name for a saved trigger key id, for the settings page.
// "alt" -> "Alt", "keycode:56" -> "Alt", "keycode:56+keycode:42" -> "Alt + Shift".
function getTriggerKeyLabel(keyId) {
  if (typeof keyId !== "string" || !keyId) return "";

  return keyId
    .split("+")
    .map((part) => {
      if (part.startsWith("keycode:")) {
        const code = Number(part.replace("keycode:", ""));
        return Number.isNaN(code) ? part : getKeyLabel(code);
      }

      const opt = KEY_OPTIONS.find((key) => key.id === part);
      return opt ? opt.label : part;
    })
    .join(" + ");
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

// Full-screen bounds of the primary display, captured when the notch window is
// created. Used to restore the window after the Wikipedia card closes.
let notchDisplayBounds = null;

// Size of the strip that accepts clicks while the Wikipedia card is open.
const CARD_CAPTURE_W = 520;
const CARD_CAPTURE_H = 280;

const WEB_PREFERENCES = {
  preload: path.join(__dirname, "preload.js"),
  contextIsolation: true,
  nodeIntegration: false,
};

function createNotchWindow() {
  const display = screen.getPrimaryDisplay();
  notchDisplayBounds = display.bounds;

  const { x, y, width, height } = notchDisplayBounds;

  notchWin = new BrowserWindow({
    x,
    y,
    width,
    height,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    webPreferences: WEB_PREFERENCES,
  });

  notchWin.setAlwaysOnTop(true, "floating");

  // Click-through by default, so the full-screen transparent window never
  // blocks input to the apps underneath it. Do NOT use `{ forward: true }`:
  // on Windows it makes the cursor flicker between arrow and pointer over
  // other windows. Hover is only needed while the Wikipedia card is open,
  // and that path turns mouse events fully on (see setNotchCapture).
  notchWin.setIgnoreMouseEvents(true);

  notchWin.loadURL(`${vocaBaseUrl}/`);

  notchWin.on("closed", () => {
    notchWin = null;
  });
}

// While the Wikipedia card is open, shrink the window to a strip at the top
// center of the screen and make it clickable. Otherwise restore the full-screen,
// click-through window.
function setNotchCapture(capture) {
  if (!notchWin || notchWin.isDestroyed() || !notchDisplayBounds) return;

  const full = notchDisplayBounds;

  if (capture) {
    const w = Math.min(CARD_CAPTURE_W, full.width);
    const h = Math.min(CARD_CAPTURE_H, full.height);

    notchWin.setBounds({
      x: full.x + Math.round((full.width - w) / 2),
      y: full.y,
      width: w,
      height: h,
    });
    notchWin.setFocusable(true);
    notchWin.setIgnoreMouseEvents(false);
    notchWin.show();
    notchWin.focus();
  } else {
    notchWin.setIgnoreMouseEvents(true);
    notchWin.setFocusable(false);
    notchWin.setBounds(full);
  }

  console.log("[Voca] mouse capture:", capture, "bounds:", notchWin.getBounds());
}

function createSetupWindow() {
  setupWin = new BrowserWindow({
    width: 1050,
    height: 700,
    resizable: true,
    title: "Set up Voca",
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#fff", // title bar background
      symbolColor: "#1e1e1e", // minimize/maximize/close icons
      height: 36,
    },
    webPreferences: WEB_PREFERENCES,
  });

  setupWin.loadURL(`${vocaBaseUrl}/setup`);

  setupWin.on("closed", () => {
    setupWin = null;

    // Quit whenever setup was closed without being finished.
    if (!config.setupComplete) {
      app.quit();
    } else {
      // Setup finished (or reopened and closed): make sure the main page is open.
      createMainWindow();
    }
  });
}

// ---------------------------------------------------------------------------
// Main window (opens on launch after setup; separate from the setup page)
// ---------------------------------------------------------------------------

function createMainWindow() {
  if (mainWin && !mainWin.isDestroyed()) {
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.focus();
    return;
  }

  mainWin = new BrowserWindow({
    width: 980,
    height: 680,
    minWidth: 720,
    minHeight: 480,
    title: "Voca",
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#fff",
      symbolColor: "#1e1e1e",
      height: 36,
    },
    webPreferences: WEB_PREFERENCES,
  });

  mainWin.loadURL(`${vocaBaseUrl}/home`);

  mainWin.on("closed", () => {
    mainWin = null;
  });
}

// ---------------------------------------------------------------------------
// System tray (keeps Voca running in the background)
// ---------------------------------------------------------------------------

let tray = null;

function createTray() {
  if (tray) return;

  // Needs icon.ico at this path. Packaged builds must include it via
  // "files" or extraResources.
  const icon = nativeImage.createFromPath(path.join(__dirname, "icon.ico"));

  tray = new Tray(icon);
  tray.setToolTip("Voca");

  const menu = Menu.buildFromTemplate([
    {
      label: "Open Voca",
      click: () => {
        if (config.setupComplete) createMainWindow();
        else if (!setupWin) createSetupWindow();
      },
    },
    { type: "separator" },
    { label: "Quit Voca", click: () => app.quit() },
  ]);

  tray.setContextMenu(menu);

  // Left-click the tray icon opens the main window
  tray.on("click", () => {
    if (config.setupComplete) createMainWindow();
  });
}

// ---------------------------------------------------------------------------
// Complete setup
// ---------------------------------------------------------------------------

function completeSetupAndLaunchNotch(keyId, modelId) {
  if (modelId && isValidModelId(modelId)) {
    config.model = modelId;
  }

  // Only accept ids we understand. The setup page once sent a display label
  // here, which silently overwrote a captured key.
  if (keyId && isValidKeyId(keyId)) {
    config.triggerKey = keyId;

    activeKeyCodes = getKeyCodes(keyId);
    activeKeyGroups = getKeyGroups(keyId);
  }

  config.setupComplete = true;
  saveConfig(config);

  if (setupWin && !setupWin.isDestroyed()) {
    setupWin.close();
  }

  if (!notchWin) {
    createNotchWindow();
  }

  if (config.localAiEnabled !== false) startLlamaServer();

  createMainWindow();
}

// ---------------------------------------------------------------------------
// Key capture mode
// ---------------------------------------------------------------------------

let keyCaptureActive = false;
let keyCaptureWindow = null;
let captureKeys = []; // every key held during capture (supports combos)

function startKeyCapture(window) {
  keyCaptureActive = true;
  keyCaptureWindow = window;
  captureKeys = [];

  console.log("[Voca] Key capture started");
}

function stopKeyCapture() {
  keyCaptureActive = false;
  keyCaptureWindow = null;

  console.log("[Voca] Key capture stopped");
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

function setupIpc() {
  // -------------------------------------------------------
  // Accounts (main page)
  // -------------------------------------------------------

  const accountsState = () => ({
    accounts: config.accounts,
    activeAccountId: config.activeAccountId,
  });

  ipcMain.handle("get-accounts", () => accountsState());

  ipcMain.handle("add-account", (_e, data = {}) => {
    const account = {
      id: randomUUID(),
      name: String(data.name || "").trim(),
      email: String(data.email || "").trim(),
      provider: data.provider || "local",
    };
    config.accounts.push(account);
    if (!config.activeAccountId) config.activeAccountId = account.id;
    saveConfig(config);
    return accountsState();
  });

  ipcMain.handle("update-account", (_e, id, patch = {}) => {
    const acc = config.accounts.find((a) => a.id === id);
    if (acc) {
      if (typeof patch.name === "string") acc.name = patch.name.trim();
      if (typeof patch.email === "string") acc.email = patch.email.trim();
      saveConfig(config);
    }
    return accountsState();
  });

  ipcMain.handle("remove-account", (_e, id) => {
    config.accounts = config.accounts.filter((a) => a.id !== id);
    if (config.activeAccountId === id) {
      config.activeAccountId = config.accounts[0]?.id ?? null;
    }
    saveConfig(config);
    return accountsState();
  });

  ipcMain.handle("set-active-account", (_e, id) => {
    if (config.accounts.some((a) => a.id === id)) {
      config.activeAccountId = id;
      saveConfig(config);
    }
    return accountsState();
  });

  // Lets the main page reopen setup without it being the launch screen
  ipcMain.on("open-setup-window", () => {
    if (!setupWin || setupWin.isDestroyed()) createSetupWindow();
    else setupWin.focus();
  });

  // -------------------------------------------------------
  // Dictation history (main page)
  // -------------------------------------------------------

  ipcMain.handle("get-history", () => dictationHistory);

  ipcMain.handle("clear-history", () => {
    dictationHistory = [];
    clearHistoryFileContents();
    return dictationHistory;
  });

  ipcMain.handle("set-save-history", (_e, on) => {
    config.saveHistoryToFile = !!on;
    saveConfig(config);
    return config;
  });

  ipcMain.handle("open-history-folder", async () => {
    fs.mkdirSync(historyDir(), { recursive: true });
    return shell.openPath(historyDir());
  });

  // Testing helper: next launch opens the setup page again
  ipcMain.handle("reset-setup", () => {
    config.setupComplete = false;
    saveConfig(config);
    return true;
  });

  // Saves the name asked in setup (used in email sign-offs)
  ipcMain.handle("set-user-name", (_e, name) => {
    config.userName = String(name || "").trim();
    saveConfig(config);
    return config;
  });

  ipcMain.handle("get-key-options", () =>
    KEY_OPTIONS.map(({ id, label }) => ({ id, label }))
  );

  ipcMain.handle("get-config", () => ({
    ...config,
    triggerKeyLabel: getTriggerKeyLabel(config.triggerKey),
  }));

  // ---------------------------------------------------------
  // Local AI (llama.cpp + Qwen3) status and on/off switch
  // ---------------------------------------------------------

  const localAiStatus = () => ({
    enabled: config.localAiEnabled !== false,
    state: llamaState,
    port: LLAMA_PORT,
    modelInstalled: !!findLlamaModel(),
    defaultInstalled: !!findDefaultModel(),
    lastError: llamaLastError,
    download: { ...llamaDownload },
  });

  ipcMain.handle("get-local-ai-status", () => localAiStatus());

  // The model is not bundled in the installer to keep it small.
  ipcMain.handle("download-local-ai", () => {
    downloadLlamaModel();
    return localAiStatus();
  });

  ipcMain.handle("cancel-local-ai-download", () => {
    cancelLlamaDownload();
    return localAiStatus();
  });

  // Frees disk space (only the downloaded copy, never the bundled one).
  ipcMain.handle("delete-local-ai-model", () => {
    cancelLlamaDownload();
    stopLlamaServer();

    try {
      fs.rmSync(LLAMA_DOWNLOAD_PATH, { force: true });
      fs.rmSync(LLAMA_LEGACY_PATH, { force: true });
    } catch (err) {
      console.error("[Voca] Could not delete the model:", err);
    }

    llamaState = findLlamaModel() ? "stopped" : "missing";

    return localAiStatus();
  });

  ipcMain.handle("set-local-ai", (_event, on) => {
    config.localAiEnabled = !!on;
    saveConfig(config);

    if (config.localAiEnabled) startLlamaServer();
    else stopLlamaServer();

    return localAiStatus();
  });

  ipcMain.handle("get-model-options", () =>
    MODEL_OPTIONS.map((m) => ({
      ...m,
      installed: !!SPEECH_MODELS[m.id].modelPath(BUNDLED_MODELS_DIR),
    }))
  );

  // The notch window (mic capture + overlay) normally only exists after setup
  // finishes. The test step needs it earlier so dictation works.
  ipcMain.handle("start-dictation-test", () => {
    if (!notchWin || notchWin.isDestroyed()) {
      createNotchWindow();
    }
    return true;
  });

  ipcMain.handle("get-language-options", () => LANGUAGE_OPTIONS);

  ipcMain.handle("set-language-prefs", (_event, primary, secondary) => {
    config.primaryLanguage = isValidLanguageId(primary) ? primary : "auto";
    config.secondaryLanguage =
      isValidLanguageId(secondary) && secondary !== "auto" ? secondary : "none";

    config.activeLanguage = "primary";

    saveConfig(config);

    // Tell the user right away if Persian needs its model first.
    if (getActiveLanguage() === "fa" && !navaModel.modelPath(BUNDLED_MODELS_DIR)) {
      notchNotice(PERSIAN_MISSING_TEXT, "info");
    }

    return config;
  });

  ipcMain.handle("set-sticky-mode", (_event, on) => {
    config.stickyMode = !!on;
    stickyRecording = false;
    saveConfig(config);
    return config;
  });

  const speechStatus = () =>
    Object.entries(ALL_MODELS).map(([id, model]) => ({
      id,
      ...model.status(BUNDLED_MODELS_DIR),
      bundled: fs.existsSync(path.join(BUNDLED_MODELS_DIR, id)),
    }));

  const restartLlama = () => {
    stopLlamaServer();
    // Give the old process a moment to free the port.
    setTimeout(() => {
      if (config.localAiEnabled !== false) startLlamaServer();
    }, 800);
  };

  ipcMain.handle("set-ai-model", (_event, id) => {
    config.aiModel = Object.hasOwn(LLM_MODELS, id) ? id : "";
    saveConfig(config);
    restartLlama();
    return config;
  });

  ipcMain.handle("get-speech-models", () => speechStatus());

  ipcMain.handle("speech-model-action", (_event, id, action) => {
    const model = Object.hasOwn(ALL_MODELS, id) ? ALL_MODELS[id] : null;

    // A running server keeps its model file locked, so release it first.
    const inUse = action === "delete" && config.aiModel === id;
    if (inUse) stopLlamaServer();

    if (model && action === "download") model.startDownload(BUNDLED_MODELS_DIR);
    if (model && action === "cancel") model.cancelDownload();
    // Only the downloaded copy: the app needs its bundled models.
    if (model && action === "delete") model.deleteModel();
    if (inUse) restartLlama();

    return speechStatus();
  });

  // Persian (Nava) model: downloaded on demand, not bundled in the installer.
  ipcMain.handle("get-nava-status", () =>
    navaModel.status(BUNDLED_MODELS_DIR)
  );

  ipcMain.handle("download-nava", () => {
    navaModel.startDownload(BUNDLED_MODELS_DIR);
    return navaModel.status(BUNDLED_MODELS_DIR);
  });

  ipcMain.handle("cancel-nava-download", () => {
    navaModel.cancelDownload();
    return navaModel.status(BUNDLED_MODELS_DIR);
  });

  ipcMain.handle("delete-nava-model", () => {
    navaModel.deleteModel(BUNDLED_MODELS_DIR);
    return navaModel.status(BUNDLED_MODELS_DIR);
  });

  ipcMain.handle("set-speaker-detection", (_event, on) => {
    config.speakerDetection = !!on;
    saveConfig(config);
    return config;
  });

  // Speaker detection is not implemented yet. Reply with no turns so the
  // Note Taker does not wait forever for an answer.
  ipcMain.on("meeting-diarize", (event, id) => {
    event.sender.send("meeting-speakers", id, []);
  });

  ipcMain.handle("set-model", (_event, modelId) => {
    if (!isValidModelId(modelId)) return config;

    config.model = modelId;
    saveConfig(config);

    return config;
  });

  // ---------------------------------------------------------
  // Permissions (only macOS needs them: the global key hook and the simulated
  // paste require Accessibility / Input Monitoring).
  // Windows and Linux report "no permissions required".
  // ---------------------------------------------------------

  ipcMain.handle("get-permission-status", () => {
    const isMac = process.platform === "darwin";

    return {
      platform: process.platform,
      requiresPermissions: isMac,
      accessibilityGranted: isMac
        ? systemPreferences.isTrustedAccessibilityClient(false)
        : true,
      // Input Monitoring can't be queried directly on macOS, so we track
      // whether the global hook has actually delivered a key event.
      inputMonitoringGranted: isMac ? keyEventsReceived : true,
      microphoneGranted: isMac
        ? systemPreferences.getMediaAccessStatus("microphone") === "granted"
        : true,
    };
  });

  ipcMain.handle("open-accessibility-settings", async () => {
    if (process.platform !== "darwin") return false;

    // true = also show the system "grant access" prompt
    systemPreferences.isTrustedAccessibilityClient(true);

    await shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
    );

    return true;
  });

  ipcMain.handle("open-input-monitoring-settings", async () => {
    if (process.platform !== "darwin") return false;

    await shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent"
    );

    return true;
  });

  ipcMain.on("close-setup-window", () => {
    if (setupWin && !setupWin.isDestroyed()) {
      setupWin.close();
    }
  });

  ipcMain.handle("set-trigger-key", (_event, keyId) => {
    config.triggerKey = keyId;

    activeKeyCodes = getKeyCodes(keyId);
    activeKeyGroups = getKeyGroups(keyId);

    saveConfig(config);

    return config;
  });

  // ---------------------------------------------------------
  // Start / stop listening for a new trigger key
  // ---------------------------------------------------------

  ipcMain.on("start-key-capture", (event) => {
    startKeyCapture(event.sender);
  });

  ipcMain.on("stop-key-capture", () => {
    stopKeyCapture();
  });

  // ---------------------------------------------------------
  // Finish setup
  // ---------------------------------------------------------

  ipcMain.handle("finish-setup", (_event, keyId, modelId) => {
    stopKeyCapture();
    completeSetupAndLaunchNotch(keyId, modelId);
    return true;
  });

  // ---------------------------------------------------------
  // Audio recorded in the renderer (already a WAV, 16kHz mono)
  // -> whisper.cpp transcription.
  // ---------------------------------------------------------

  ipcMain.on("audio-recorded", (_event, wavData) => {
    const buffer = Buffer.isBuffer(wavData) ? wavData : Buffer.from(wavData);

    if (buffer.length === 0) {
      console.log("[Voca] No audio captured, skipping transcription");
      return;
    }

    const tmpPath = path.join(os.tmpdir(), `voca-${Date.now()}.wav`);

    fs.writeFileSync(tmpPath, buffer);

    transcribeAudio(tmpPath);
  });

  // ---------------------------------------------------------
  // Meeting page audio: transcribe and reply to the sender only.
  // Nothing is pasted into other apps or saved to history.
  // ---------------------------------------------------------

  ipcMain.on("meeting-audio", (event, id, wavData) => {
    const sender = event.sender;
    const reply = (text) => {
      if (!sender.isDestroyed()) sender.send("meeting-transcript", id, text);
    };

    const buffer = Buffer.isBuffer(wavData) ? wavData : Buffer.from(wavData);

    // A WAV header alone is 44 bytes: nothing was recorded.
    if (buffer.length <= 44) {
      reply(null);
      return;
    }

    const tmpPath = path.join(os.tmpdir(), `voca-meeting-${Date.now()}-${id}.wav`);

    fs.writeFileSync(tmpPath, buffer);

    runWhisper(tmpPath, getActiveLanguage(), reply);
  });

  // ---------------------------------------------------------
  // The renderer asks for mouse capture only while the Wikipedia card shows.
  // ---------------------------------------------------------

  ipcMain.on("voca:mouse-capture", (_event, capture) => {
    setNotchCapture(!!capture);
  });

  // ---------------------------------------------------------
  // Open a link in the user's default browser. Only https links are accepted,
  // so the renderer can't open arbitrary local paths.
  // ---------------------------------------------------------

  ipcMain.on("voca:open-external", (_event, url) => {
    if (typeof url === "string" && url.startsWith("https://")) {
      shell.openExternal(url);
    }
  });

  // ---------------------------------------------------------
  // Copy text from the Note Taker window. Uses Electron's clipboard in the main
  // process, so it works without browser clipboard permission.
  // ---------------------------------------------------------

  ipcMain.handle("copy-text", (_event, text) => {
    if (typeof text !== "string") return false;
    try {
      clipboard.writeText(text);
      return true;
    } catch (err) {
      console.error("[Voca] Could not copy text:", err);
      return false;
    }
  });
}

// ---------------------------------------------------------------------------
// Spoken emoji. Say "emoji" + a name from the list below and the transcript
// gets the emoji instead:
//     "hello, emoji heart"  ->  "hello, ❤️"
//     "سلام ایموجی قلب"      ->  "سلام ❤️"
// Names are matched case-insensitively and the longest name wins, so
// "emoji broken heart" gives 💔 and not ❤️. To add your own, add a line:
//     "your name": "😀",
// ---------------------------------------------------------------------------

const EMOJI_LIST = {
  // --- faces ---
  smile: "😊",
  happy: "😊",
  smiley: "😃",
  "big smile": "😄",
  grin: "😁",
  laugh: "😂",
  laughing: "😂",
  joy: "😂",
  "ho ho ": "😂",
  rofl: "🤣",
  wink: "😉",
  cool: "😎",
  sunglasses: "😎",
  "heart eyes": "😍",
  "in love": "😍",
  kiss: "😘",
  kissing: "😘",
  cry: "😢",
  sad: "😢",
  crying: "😭",
  sob: "😭",
  angry: "😠",
  mad: "😡",
  think: "🤔",
  thinking: "🤔",
  surprised: "😮",
  shocked: "😱",
  scream: "😱",
  sleepy: "😴",
  sleep: "😴",
  tired: "😫",
  sick: "🤒",
  nerd: "🤓",
  "party face": "🥳",
  hug: "🤗",
  shy: "😳",
  embarrassed: "😳",
  confused: "😕",
  neutral: "😐",
  silly: "🤪",
  crazy: "🤪",
  tongue: "😛",
  sweat: "😅",
  relieved: "😌",
  pleading: "🥺",
  skull: "💀",
  ghost: "👻",
  clown: "🤡",
  poop: "💩",
  devil: "😈",
  angel: "😇",
  robot: "🤖",
  alien: "👽",
  monkey: "🐵",

  // --- hearts ---
  heart: "❤️",
  "red heart": "❤️",
  love: "❤️",
  "broken heart": "💔",
  "blue heart": "💙",
  "green heart": "💚",
  "yellow heart": "💛",
  "purple heart": "💜",
  "black heart": "🖤",
  "white heart": "🤍",
  "orange heart": "🧡",
  "pink heart": "🩷",
  "sparkling heart": "💖",
  "two hearts": "💕",
  "kiss mark": "💋",

  // --- hands & gestures ---
  "thumbs up": "👍",
  like: "👍",
  "thumbs down": "👎",
  dislike: "👎",
  ok: "👌",
  okay: "👌",
  clap: "👏",
  applause: "👏",
  pray: "🙏",
  thanks: "🙏",
  "thank you": "🙏",
  please: "🙏",
  "folded hands": "🙏",
  wave: "👋",
  muscle: "💪",
  strong: "💪",
  fist: "✊",
  peace: "✌️",
  victory: "✌️",
  "crossed fingers": "🤞",
  "fingers crossed": "🤞",
  "point up": "☝️",
  "point right": "👉",
  "point left": "👈",
  "point down": "👇",
  "raised hands": "🙌",
  handshake: "🤝",
  fuck: "🖕",
  "writing hand": "✍️",
  eyes: "👀",
  brain: "🧠",

  // --- symbols ---
  fire: "🔥",
  star: "⭐",
  sparkles: "✨",
  hundred: "💯",
  "100": "💯",
  check: "✅",
  "check mark": "✅",
  cross: "❌",
  x: "❌",
  warning: "⚠️",
  question: "❓",
  exclamation: "❗",
  lightning: "⚡",
  zap: "⚡",
  boom: "💥",
  idea: "💡",
  "light bulb": "💡",
  bomb: "💣",
  rocket: "🚀",
  "party popper": "🎉",
  confetti: "🎉",
  party: "🎉",
  celebration: "🎉",
  gift: "🎁",
  trophy: "🏆",
  medal: "🏅",
  crown: "👑",
  money: "💰",
  dollar: "💵",
  diamond: "💎",
  lock: "🔒",
  key: "🔑",
  bell: "🔔",
  pin: "📌",
  clock: "⏰",
  hourglass: "⌛",
  calendar: "📅",

  // --- objects ---
  phone: "📱",
  computer: "💻",
  laptop: "💻",
  email: "📧",
  mail: "✉️",
  book: "📖",
  pencil: "✏️",
  memo: "📝",
  folder: "📁",
  camera: "📷",
  "video camera": "🎥",
  music: "🎵",
  microphone: "🎤",
  headphones: "🎧",
  game: "🎮",
  tv: "📺",
  car: "🚗",
  plane: "✈️",
  ship: "🚢",
  bike: "🚲",
  house: "🏠",

  // --- nature & weather ---
  earth: "🌍",
  world: "🌍",
  sun: "☀️",
  moon: "🌙",
  cloud: "☁️",
  rain: "🌧️",
  snow: "❄️",
  snowflake: "❄️",
  rainbow: "🌈",
  umbrella: "☔",
  ocean: "🌊",
  "water wave": "🌊",
  rose: "🌹",
  flower: "🌸",
  sunflower: "🌻",
  tree: "🌳",
  plant: "🌱",
  cactus: "🌵",

  // --- food & drink ---
  pizza: "🍕",
  burger: "🍔",
  fries: "🍟",
  cake: "🎂",
  coffee: "☕",
  tea: "🍵",
  beer: "🍺",
  wine: "🍷",
  apple: "🍎",
  banana: "🍌",
  strawberry: "🍓",
  watermelon: "🍉",
  cookie: "🍪",
  "ice cream": "🍦",
  popcorn: "🍿",
  taco: "🌮",
  egg: "🥚",
  bread: "🍞",

  // --- animals ---
  dog: "🐶",
  cat: "🐱",
  lion: "🦁",
  tiger: "🐯",
  bear: "🐻",
  panda: "🐼",
  rabbit: "🐰",
  mouse: "🐭",
  cow: "🐮",
  pig: "🐷",
  frog: "🐸",
  fish: "🐟",
  bird: "🐦",
  butterfly: "🦋",
  bee: "🐝",
  unicorn: "🦄",
  snake: "🐍",
  turtle: "🐢",
  penguin: "🐧",
  horse: "🐴",
  elephant: "🐘",
  chicken: "🐔",

  // --- sports ---
  football: "⚽",
  soccer: "⚽",
  basketball: "🏀",

  // --- more faces & reactions ---
  "slightly smiling": "🙂",
  "upside down": "🙃",
  relaxed: "☺️",
  blush: "😊",
  salute: "🫡",
  melting: "🫠",
  yawn: "🥱",
  "sweat smile": "😅",
  facepalm: "🤦",
  shrug: "🤷",
  zany: "🤪",
  "money face": "🤑",
  "zipper mouth": "🤐",
  shush: "🤫",
  vomit: "🤮",
  sneeze: "🤧",
  "hot face": "🥵",
  "cold face": "🥶",
  dizzy: "😵",
  "exploding head": "🤯",
  "mind blown": "🤯",
  "rolling eyes": "🙄",
  "eye roll": "🙄",
  smirk: "😏",
  unamused: "😒",
  worried: "😟",
  anxious: "😰",
  scared: "😨",
  disappointed: "😞",
  yum: "😋",
  drooling: "🤤",
  monocle: "🧐",
  cowboy: "🤠",

  // --- more hands ---
  "ok hand": "👌",
  pinch: "🤏",
  "call me": "🤙",
  "rock on": "🤘",
  "love you": "🤟",
  "raised hand": "✋",
  "high five": "🙌",
  thumbs: "👍",
  "palms up": "🤲",
  "nail polish": "💅",

  // --- more symbols ---
  plus: "➕",
  minus: "➖",
  "arrow right": "➡️",
  "arrow left": "⬅️",
  "arrow up": "⬆️",
  "arrow down": "⬇️",
  recycle: "♻️",
  infinity: "♾️",
  "red circle": "🔴",
  "green circle": "🟢",
  "blue circle": "🔵",
  "yellow circle": "🟡",
  stop: "🛑",
  "no entry": "⛔",
  forbidden: "🚫",
  new: "🆕",
  free: "🆓",
  "cool button": "🆒",
  sos: "🆘",
  pushpin: "📍",
  link: "🔗",
  paperclip: "📎",
  search: "🔍",
  "magnifying glass": "🔍",
  bookmark: "🔖",
  flag: "🚩",
  "checkered flag": "🏁",
  target: "🎯",
  dice: "🎲",
  chart: "📈",
  "chart up": "📈",
  "chart down": "📉",
  "bar chart": "📊",
  battery: "🔋",
  plug: "🔌",
  wrench: "🔧",
  hammer: "🔨",
  gear: "⚙️",
  tools: "🛠️",
  magnet: "🧲",
  shield: "🛡️",
  package: "📦",
  inbox: "📥",
  outbox: "📤",
  megaphone: "📣",
  "speech bubble": "💬",
  "thought bubble": "💭",
  zzz: "💤",
  "wave hand": "👋",
  "see no evil": "🙈",
  "hear no evil": "🙉",
  "speak no evil": "🙊",

  // --- more objects ---
  keyboard: "⌨️",
  "mouse device": "🖱️",
  printer: "🖨️",
  bug: "🐛",
  code: "👨‍💻",
  developer: "👨‍💻",
  coder: "👨‍💻",
  "floppy disk": "💾",
  cd: "💿",
  satellite: "📡",
  telescope: "🔭",
  microscope: "🔬",
  pill: "💊",
  syringe: "💉",
  stethoscope: "🩺",
  glasses: "👓",
  backpack: "🎒",
  "shopping cart": "🛒",
  "credit card": "💳",
  envelope: "✉️",
  newspaper: "📰",
  scroll: "📜",
  clipboard: "📋",
  scissors: "✂️",
  paint: "🎨",
  palette: "🎨",
  guitar: "🎸",
  piano: "🎹",
  drum: "🥁",
  movie: "🎬",
  ticket: "🎫",
  balloon: "🎈",
  candle: "🕯️",
  fireworks: "🎆",
  "christmas tree": "🎄",
  santa: "🎅",

  // --- more food & drink ---
  sushi: "🍣",
  ramen: "🍜",
  spaghetti: "🍝",
  salad: "🥗",
  sandwich: "🥪",
  "hot dog": "🌭",
  donut: "🍩",
  chocolate: "🍫",
  candy: "🍬",
  lollipop: "🍭",
  orange: "🍊",
  lemon: "🍋",
  grapes: "🍇",
  peach: "🍑",
  cherry: "🍒",
  avocado: "🥑",
  carrot: "🥕",
  corn: "🌽",
  pepper: "🌶️",
  cheese: "🧀",
  milk: "🥛",
  champagne: "🍾",
  cocktail: "🍸",
  cheers: "🥂",
  juice: "🧃",
  "bubble tea": "🧋",

  // --- more nature & animals ---
  "lightning bolt": "⚡",
  tornado: "🌪️",
  volcano: "🌋",
  mountain: "⛰️",
  beach: "🏖️",
  "palm tree": "🌴",
  leaf: "🍃",
  "four leaf clover": "🍀",
  clover: "🍀",
  mushroom: "🍄",
  tulip: "🌷",
  bouquet: "💐",
  "full moon": "🌕",
  "new moon": "🌑",
  "star struck": "🤩",
  "shooting star": "🌠",
  "milky way": "🌌",
  fox: "🦊",
  wolf: "🐺",
  koala: "🐨",
  hamster: "🐹",
  sheep: "🐑",
  goat: "🐐",
  camel: "🐫",
  giraffe: "🦒",
  zebra: "🦓",
  dolphin: "🐬",
  whale: "🐳",
  shark: "🦈",
  octopus: "🐙",
  crab: "🦀",
  spider: "🕷️",
  ant: "🐜",
  ladybug: "🐞",
  owl: "🦉",
  eagle: "🦅",
  duck: "🦆",
  swan: "🦢",
  flamingo: "🦩",
  peacock: "🦚",
  parrot: "🦜",
  dragon: "🐉",
  "t rex": "🦖",
  dinosaur: "🦕",

  // --- more places & travel ---
  train: "🚆",
  bus: "🚌",
  taxi: "🚕",
  truck: "🚚",
  helicopter: "🚁",
  boat: "⛵",
  anchor: "⚓",
  map: "🗺️",
  tent: "⛺",
  castle: "🏰",
  hospital: "🏥",
  school: "🏫",
  office: "🏢",
  bank: "🏦",
  "statue of liberty": "🗽",

  // --- more sports ---
  tennis: "🎾",
  baseball: "⚾",
  volleyball: "🏐",
  golf: "⛳",
  boxing: "🥊",
  "ping pong": "🏓",
  bowling: "🎳",
  swimming: "🏊",
  running: "🏃",
  weightlifting: "🏋️",
  "gold medal": "🥇",
  "silver medal": "🥈",
  "bronze medal": "🥉",

  // --- Persian names (say "ایموجی" + name) ---
  قلب: "❤️",
  دل: "❤️",
  عشق: "❤️",
  لبخند: "😊",
  خنده: "😂",
  گریه: "😢",
  آتش: "🔥",
  آتیش: "🔥",
  لایک: "👍",
  دستمریزاد: "👏",
  تشویق: "👏",
  ستاره: "⭐",
  تبریک: "🎉",
  جشن: "🎉",
  هدیه: "🎁",
  گل: "🌹",
  خورشید: "☀️",
  ماه: "🌙",
  باران: "🌧️",
  برف: "❄️",
  چشم: "👀",
  فکر: "🤔",
  تعجب: "😮",
  عصبانی: "😡",
  خواب: "😴",
  دعا: "🙏",
  ممنون: "🙏",
  تیک: "✅",
  ضربدر: "❌",
  هشدار: "⚠️",
  ایده: "💡",
  موشک: "🚀",
  پول: "💰",
  چای: "🍵",
  قهوه: "☕",
  پیتزا: "🍕",
  گربه: "🐱",
  سگ: "🐶",
  ماشین: "🚗",
  خانه: "🏠",
  کتاب: "📖",
  موبایل: "📱",
  ساعت: "⏰",
};

// Built once: a trigger word ("emoji", "emojis", "emoticon", or Persian
// "ایموجی" / "اموجی") + optional filler + a name from the list.
// Whisper adds its own punctuation, so commas / periods around the name are
// tolerated and a trailing "." or "," is swallowed with the emoji.
// Unicode-aware boundaries are used instead of \b so Persian names work too.
const EMOJI_REGEX = (() => {
  const names = Object.keys(EMOJI_LIST)
    .sort((a, b) => b.length - a.length)
    .map((name) =>
      name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s-]+")
    );

  return new RegExp(
    "(?<![\\p{L}\\p{N}])(?:emojis?|emoji|emoticons?|ایموجی|اموجی)[\\s,.:;!\u060C-]+" +
      "(?:(?:of\\s+)?(?:a|an|the)\\s+)?" +
      "(" +
      names.join("|") +
      ")(?![\\p{L}\\p{N}])[.,\u060C]?",
    "giu"
  );
})();

// Whisper writes non-speech annotations instead of words: sound notes in
// brackets, parentheses or asterisks ([music], (upbeat music), *clicking*,
// [BLANK_AUDIO]), special tokens (<|nocaptions|>) and music symbols (♪).
// None of that was said by the user, so it is removed before anything is shown,
// saved, or typed.
function stripNonSpeech(text) {
  return text
    .replace(/<\|[^|>]*\|>/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^()]*\)/g, " ")
    .replace(/\*[^*]*\*/g, " ")
    .replace(/[♪♫♬]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function applyEmojiCommands(text) {
  return text.replace(EMOJI_REGEX, (match, name) => {
    const key = name.toLowerCase().replace(/[\s-]+/g, " ");
    return EMOJI_LIST[key] || match;
  });
}

// ---------------------------------------------------------------------------
// Global keyboard hook
// ---------------------------------------------------------------------------

// True while Voca itself is injecting keystrokes (paste / menu mask). The hook
// ignores those synthetic events, otherwise a trigger such as Ctrl would
// "press itself" and start a recording.
let isInjecting = false;

// Windows: tapping Alt (or Win) alone makes Windows activate the target app's
// menu bar (or the Start menu). Tapping Ctrl while the trigger is held "uses up"
// the key press so the menu never opens.
function maskMenuActivation() {
  if (process.platform !== "win32") return;
  if (typeof uIOhook.keyTap !== "function") return;

  const menuKeys = [
    UiohookKey.Alt,
    UiohookKey.AltRight,
    UiohookKey.Meta,
    UiohookKey.MetaRight,
  ];

  if (!activeKeyCodes.some((code) => menuKeys.includes(code))) return;

  isInjecting = true;

  try {
    uIOhook.keyTap(UiohookKey.Ctrl);
  } catch (err) {
    console.error("[Voca] Menu mask failed:", err);
  }

  setTimeout(() => {
    isInjecting = false;
  }, 120);
}

// Puts the user's original clipboard back. Never throws.
function restoreClipboard(text, image) {
  try {
    if (typeof text === "string" && text) {
      clipboard.writeText(text);
    } else if (image && typeof clipboard.writeImage === "function") {
      clipboard.writeImage(image);
    } else {
      clipboard.clear();
    }
  } catch (err) {
    console.error("[Voca] Could not restore clipboard:", err);
  }
}

// Writes the transcript into whatever input is focused (browser, Word, Notepad,
// VS Code...). The notch window is focusable:false, so focus never leaves the
// user's app. The text goes on the clipboard and Ctrl+V / Cmd+V is simulated.
// Clipboard paste is used instead of key-by-key typing because it is instant
// and handles Persian / Unicode / emoji correctly.
function typeIntoActiveApp(text) {
  // Whisper prints markers like [BLANK_AUDIO] when it hears nothing.
  let cleaned = text.replace(/\[[A-Z_ ]+\]/g, "");

  // Dictation stays on one line.
  cleaned = cleaned.replace(/\s*\n\s*/g, " ").trim();

  if (!cleaned) return;

  // Trailing space so two dictations in a row don't glue together.
  const toPaste = cleaned + " ";

  // Safe snapshot of the user's clipboard. readText() is not guaranteed to
  // return a plain string, so validate it, and keep an image if the clipboard
  // held one instead.
  let previousClipboard = "";
  let previousImage = null;

  try {
    const t = clipboard.readText();
    previousClipboard = typeof t === "string" ? t : "";
  } catch (err) {
    console.error("[Voca] Could not read clipboard text:", err);
  }

  // Keeping an image is optional and must never block the paste.
  if (!previousClipboard && typeof clipboard.readImage === "function") {
    try {
      const img = clipboard.readImage();
      if (img && !img.isEmpty()) previousImage = img;
    } catch (err) {
      console.warn("[Voca] Could not read clipboard image:", err.message);
    }
  }

  clipboard.writeText(toPaste);

  // Preferred: send Ctrl+V / Cmd+V with uiohook-napi itself. It is instant and
  // needs no extra process. The spawn() code below is a fallback for older
  // uiohook-napi versions that have no keyTap().
  if (typeof uIOhook.keyTap === "function") {
    const pasteModifier =
      process.platform === "darwin" ? UiohookKey.Meta : UiohookKey.Ctrl;

    setTimeout(() => {
      isInjecting = true;

      try {
        uIOhook.keyTap(UiohookKey.V, [pasteModifier]);
      } catch (err) {
        console.error("[Voca] keyTap paste failed:", err);
      }

      setTimeout(() => {
        isInjecting = false;
      }, 250);

      // Let the target app read the clipboard, then restore the old one.
      setTimeout(() => {
        restoreClipboard(previousClipboard, previousImage);
      }, 800);
    }, 60);

    return;
  }

  let pasteProc;

  try {
    if (process.platform === "win32") {
      pasteProc = spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-WindowStyle",
          "Hidden",
          "-Command",
          "Add-Type -AssemblyName System.Windows.Forms; " +
            "[System.Windows.Forms.SendKeys]::SendWait('^v')",
        ],
        { windowsHide: true }
      );
    } else if (process.platform === "darwin") {
      // Needs Accessibility permission (System Settings > Privacy & Security).
      pasteProc = spawn("osascript", [
        "-e",
        'tell application "System Events" to keystroke "v" using command down',
      ]);
    } else {
      // Linux (X11): requires `xdotool`.
      pasteProc = spawn("xdotool", ["key", "ctrl+v"]);
    }
  } catch (err) {
    console.error("[Voca] Failed to simulate paste:", err);
    return;
  }

  pasteProc.on("error", (err) => {
    console.error("[Voca] Paste helper error:", err);
  });

  pasteProc.on("close", () => {
    // Give the target app a moment to read the clipboard, then restore it.
    setTimeout(() => {
      restoreClipboard(previousClipboard, previousImage);
    }, 300);
  });
}

// ---------------------------------------------------------------------------
// Whisper transcription (transcription only, no recording here)
// ---------------------------------------------------------------------------

function transcribeAudio(wavPath) {
  runWhisper(wavPath, getActiveLanguage());
}

// onResult (optional): when given, the text goes only to that callback. Nothing
// is sent to the notch, pasted or saved to history. Used by the Meeting page.
// It is called exactly once, with null if Whisper failed.
function runWhisper(wavPath, lang, onResult) {
  const startedAt = Date.now();
  let reported = false;

  const report = (text) => {
    if (reported) return;
    reported = true;
    if (onResult) onResult(text);
  };

  // Persian needs the separately downloaded Nava model.
  if (lang === "fa" && !navaModel.modelPath(BUNDLED_MODELS_DIR)) {
    console.error("[Voca]", PERSIAN_MISSING_TEXT);
    fs.unlink(wavPath, () => {});

    if (onResult) {
      report(null);
    } else {
      notchNotice(PERSIAN_MISSING_TEXT, "error");
    }
    return;
  }

  console.log(`[Voca] Transcribing with Whisper (language: ${lang})...`);

  // NVIDIA RTX 3050 is Vulkan device 1. Device 0 is the Intel iGPU.
  const WHISPER_GPU_DEVICE = "1";

  const args = [
    "-m",
    getModelPath(lang),
    "-f",
    wavPath,
    "-nt", // no timestamps, plain text only
    "-l",
    lang,
    "-dev",
    WHISPER_GPU_DEVICE,
  ];
  console.log("[Voca] Using model:", getModelPath(lang));
  let proc;

  try {
    proc = spawn(WHISPER_BIN, args);
  } catch (err) {
    console.error("[Voca] Failed to spawn whisper binary:", err);
    console.error("[Voca] Check the whisper.cpp binary path:", WHISPER_BIN);
    fs.unlink(wavPath, () => {});
    report(null);
    return;
  }

  // Small/base models can take over a minute on CPU. Log a heartbeat every 5s
  // so it's clear the process is still working rather than frozen.
  const heartbeat = setInterval(() => {
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`[Voca] ...still transcribing (${elapsed}s elapsed)`);
  }, 5000);

  let output = "";
  let errOutput = "";

  proc.stdout.on("data", (data) => {
    output += data.toString();
  });

  proc.stderr.on("data", (data) => {
    errOutput += data.toString();
  });

  proc.on("close", (code) => {
    clearInterval(heartbeat);
    fs.unlink(wavPath, () => {});

    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);

    if (code !== 0) {
      console.error(`[Voca] Whisper exited with code ${code} after ${elapsed}s`);
      console.error(errOutput);
      report(null);
      return;
    }

    const rawText = stripNonSpeech(output.trim());

    if (onResult) {
      console.log(`[Voca] Meeting transcript (${elapsed}s):`, rawText);
      report(rawText);
      return;
    }

    // Turn spoken "emoji heart" into an emoji before showing or pasting it.
    const text = applyEmojiCommands(rawText);

    if (text !== rawText) {
      console.log("[Voca] Raw transcript (before emoji):", rawText);
    }

    console.log(`[Voca] Transcript (${elapsed}s):`, text);

    if (notchWin && !notchWin.isDestroyed()) {
      notchWin.webContents.send("transcription-result", text);
    }

    if (text) {
      // Search commands open a browser or show a Wikipedia card. They must not
      // be pasted into the focused input or saved as dictation.
      const isSearchCommand = /^search (google|bing|wikipedia) for /i.test(text);

      if (!isSearchCommand) {
        addToHistory(text);
        typeIntoActiveApp(text);
      }
    }
  });

  proc.on("error", (err) => {
    clearInterval(heartbeat);
    console.error("[Voca] Whisper process error:", err);
    console.error("[Voca] Check the whisper.cpp binary path:", WHISPER_BIN);
    report(null);
  });
}

function setupKeyboard() {
  // ---------------------------------------------------------
  // KEY DOWN
  // ---------------------------------------------------------

  uIOhook.on("keydown", (event) => {
    // Ignore keys that Voca injected itself.
    if (isInjecting) return;

    keyEventsReceived = true;

    // Remember which keys are physically held (needed for combos).
    pressedKeys.add(event.keycode);

    // -----------------------------------------------------
    // Setup key capture mode
    // -----------------------------------------------------

    if (keyCaptureActive) {
      // Collect every key held during capture. The result is sent on key
      // RELEASE (see keyup below) so a combo like Alt + Shift is one trigger.
      if (!captureKeys.includes(event.keycode)) {
        captureKeys.push(event.keycode);
      }
      return;
    }

    // -----------------------------------------------------
    // Language switch hotkey (Ctrl + Shift + L)
    // -----------------------------------------------------

    if (
      event.keycode === LANGUAGE_SWITCH_KEY &&
      (pressedKeys.has(UiohookKey.Ctrl) || pressedKeys.has(UiohookKey.CtrlRight)) &&
      (pressedKeys.has(UiohookKey.Shift) || pressedKeys.has(UiohookKey.ShiftRight))
    ) {
      if (!languageSwitchHeld) {
        languageSwitchHeld = true;
        switchLanguage();
      }
      return;
    }

    // -----------------------------------------------------
    // Normal trigger
    // -----------------------------------------------------

    if (!activeKeyCodes.includes(event.keycode)) return;

    // Ignore repeated keydown events.
    if (keyIsDown) return;

    // For a combo (e.g. Alt + Shift) wait until every key is held.
    if (!isTriggerHeld()) return;

    keyIsDown = true;

    if (config.stickyMode) {
      // Sticky: the first press starts recording, the next press stops it.
      if (stickyRecording) {
        stickyRecording = false;

        if (altHoldTimer) {
          // Stopped before the start delay ran out: nothing was started.
          clearTimeout(altHoldTimer);
          altHoldTimer = null;
        } else if (notchWin && !notchWin.isDestroyed()) {
          notchWin.webContents.send("alt-state", false);
        }
      } else {
        stickyRecording = true;

        altHoldTimer = setTimeout(() => {
          altHoldTimer = null;
          if (stickyRecording && notchWin && !notchWin.isDestroyed()) {
            maskMenuActivation();
            notchWin.webContents.send("alt-state", true);
          }
        }, 100);
      }
      return;
    }

    altHoldTimer = setTimeout(() => {
      if (keyIsDown && notchWin && !notchWin.isDestroyed()) {
        // Stop Alt / Win from opening the target app's menu.
        maskMenuActivation();

        // Renderer listens for this and starts capturing mic audio.
        notchWin.webContents.send("alt-state", true);
      }
    }, 100);
  });

  // ---------------------------------------------------------
  // KEY UP
  // ---------------------------------------------------------

  uIOhook.on("keyup", (event) => {
    if (isInjecting) return;

    // Forget the released key.
    pressedKeys.delete(event.keycode);

    if (event.keycode === LANGUAGE_SWITCH_KEY) {
      languageSwitchHeld = false;
    }

    // Finish key capture (single key or combo) on release.
    if (keyCaptureActive && keyCaptureWindow && captureKeys.length > 0) {
      const keyId = captureKeys.map((code) => `keycode:${code}`).join("+");
      const label = captureKeys.map(getKeyLabel).join(" + ");

      keyCaptureWindow.send("key-detected", { id: keyId, label });

      // Only detect one key / combo.
      captureKeys = [];
      keyCaptureActive = false;

      return;
    }

    if (!activeKeyCodes.includes(event.keycode)) return;

    // Only react if the trigger was actually active.
    if (!keyIsDown) return;

    keyIsDown = false;

    // Sticky mode: releasing the key does nothing; the next press stops.
    if (config.stickyMode) return;

    if (altHoldTimer) {
      clearTimeout(altHoldTimer);
      altHoldTimer = null;
    }

    if (notchWin && !notchWin.isDestroyed()) {
      // Renderer stops capturing, encodes the WAV and sends it back.
      notchWin.webContents.send("alt-state", false);
    }
  });

  uIOhook.start();

  console.log("[Voca] Global keyboard hook started");
}

let altHoldTimer = null;
let keyIsDown = false;
let languageSwitchHeld = false;
let stickyRecording = false;

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (config.setupComplete) createMainWindow();
  });
}

app.whenReady().then(async () => {
  // Start Voca automatically when the user signs in to Windows.
  if (process.platform === "win32" && app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: true, openAsHidden: false });
  }

  // Auto-grant mic access to our own windows only.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === "media");
  });

  try {
    await startVocaServer();

    setupIpc();
    setupKeyboard();
    createTray();

    if (config.setupComplete) {
      checkLocalAiModel();

      // Not awaited: the model loads in the background.
      if (config.localAiEnabled !== false) startLlamaServer();

      createMainWindow();
      createNotchWindow();
    } else {
      createSetupWindow();
    }
  } catch (error) {
    console.error("[Voca] Failed to start:", error);
    app.quit();
  }
});

app.on("will-quit", () => {
  uIOhook.stop();
  Object.values(ALL_MODELS).forEach((model) => model.cancelDownload());
  cancelLlamaDownload();
  stopLlamaServer();

  if (vocaServer) {
    vocaServer.close();
    vocaServer = null;
  }
});

app.on("window-all-closed", (event) => {
  // Keep Voca running in the tray while setup is complete.
  if (config.setupComplete) event.preventDefault();
});