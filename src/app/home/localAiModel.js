// localAiModel.js
// Model download for the Note Taker: resumable, mirror fallback,
// stall detection, retries, and SHA-256 verification.
// Requires Node 18+ (global fetch), which Electron provides.

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { once } = require("node:events");

// ========================================
// CONFIG: fill these in
// ========================================
// ========================================
// CONFIG
// ========================================

const MODEL_FILE_NAME = "Qwen3-0.6B-Q8_0.gguf";
const MODEL_SIZE_BYTES = 0; // exact size in bytes; 0 disables the size check
const MODEL_SHA256 = ""; // lowercase hex SHA-256; "" disables the hash check

// Tried in order. All three serve the same official Qwen Q8_0 file.
const MODEL_SOURCES = [
  {
    name: "Hugging Face",
    url: "https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q8_0.gguf",
  },
  {
    name: "hf-mirror",
    url: "https://hf-mirror.com/Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q8_0.gguf",
  },
  {
    name: "ModelScope",
    url: "https://www.modelscope.cn/models/Qwen/Qwen3-0.6B-GGUF/resolve/master/Qwen3-0.6B-Q8_0.gguf",
  },
];
const TUNING = {
  attemptsPerSource: 3,
  connectTimeoutMs: 20_000,
  stallTimeoutMs: 30_000, // abort if no bytes arrive for this long
  backoffBaseMs: 1_000, // 1s, 2s, 4s...
};

// Messages shown in the UI (page.tsx renders download.error as-is).
const MESSAGES = {
  CANCELLED: "Download cancelled.",
  TIMEOUT: "Couldn't reach the server. Check your connection.",
  STALLED: "The connection stalled. Retrying…",
  NETWORK: "Connection interrupted. Retrying…",
  TRUNCATED: "The download was cut short. Resuming…",
  HTTP: "The server refused the download. Trying another source…",
  SIZE_MISMATCH: "The downloaded file has the wrong size. Trying another source…",
  CHECKSUM_MISMATCH: "The downloaded file is corrupt. Trying another source…",
  ALL_FAILED:
    "Download failed from all sources. Check your connection and press Try again.",
};

// ========================================
// ERRORS
// ========================================

class DownloadError extends Error {
  constructor(code, message = MESSAGES[code] ?? code) {
    super(message);
    this.code = code;
  }
}

const fail = (code) => new DownloadError(code);

// ========================================
// FILE HELPERS
// ========================================

async function fileSize(file) {
  try {
    return (await fsp.stat(file)).size;
  } catch {
    return 0;
  }
}

// Cheap check used for status polling: size only.
async function sizeOk(file) {
  const size = await fileSize(file);
  return size > 0 && (!MODEL_SIZE_BYTES || size === MODEL_SIZE_BYTES);
}

async function sha256(file, signal) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) {
    if (signal?.aborted) throw fail("CANCELLED");
    hash.update(chunk);
  }
  return hash.digest("hex");
}

// Full check used before trusting a file: size, then hash if configured.
async function fullyVerified(file, signal) {
  if (!(await sizeOk(file))) return false;
  if (!MODEL_SHA256) return true;
  return (await sha256(file, signal)) === MODEL_SHA256;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(fail("CANCELLED"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function throwIfCancelled(signal) {
  if (signal?.aborted) throw fail("CANCELLED");
}

// ========================================
// SINGLE REQUEST: writes to the .part file, resuming if possible
// ========================================

async function fetchIntoPart(url, partPath, { signal, onProgress }) {
  const start = await fileSize(partPath);
  if (MODEL_SIZE_BYTES && start >= MODEL_SIZE_BYTES) return; // already all here

  const ctrl = new AbortController();
  const onOuterAbort = () => ctrl.abort(fail("CANCELLED"));
  signal?.addEventListener("abort", onOuterAbort, { once: true });

  let stallTimer = null;
  const armStall = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(
      () => ctrl.abort(fail("STALLED")),
      TUNING.stallTimeoutMs,
    );
  };
  const connectTimer = setTimeout(
    () => ctrl.abort(fail("TIMEOUT")),
    TUNING.connectTimeoutMs,
  );

  let out = null;
  try {
    const res = await fetch(url, {
      headers: start > 0 ? { Range: `bytes=${start}-` } : {},
      signal: ctrl.signal,
    });
    clearTimeout(connectTimer);
    armStall();

    // 416 with a partial file: the server has nothing beyond what we hold.
    if (res.status === 416 && start > 0) return;
    if (!res.ok) throw fail("HTTP");

    // 206 = resuming. A 200 means the server ignored Range, so start over.
    const resume = res.status === 206 && start > 0;
    const from = resume ? start : 0;
    const remaining = Number(res.headers.get("content-length")) || 0;
    const total = MODEL_SIZE_BYTES || (remaining ? from + remaining : 0);

    out = fs.createWriteStream(partPath, { flags: resume ? "a" : "w" });
    let received = from;
    onProgress?.({ received, total });

    for await (const chunk of res.body) {
      armStall();
      if (!out.write(chunk)) await once(out, "drain");
      received += chunk.length;
      onProgress?.({ received, total });
    }

    await new Promise((resolve, reject) =>
      out.end((err) => (err ? reject(err) : resolve())),
    );
    out = null;

    if (total && received < total) throw fail("TRUNCATED");
  } catch (err) {
    if (out) out.destroy();
    if (signal?.aborted) throw fail("CANCELLED");
    if (ctrl.signal.reason instanceof DownloadError) throw ctrl.signal.reason;
    if (err instanceof DownloadError) throw err;
    throw fail("NETWORK");
  } finally {
    clearTimeout(connectTimer);
    clearTimeout(stallTimer);
    signal?.removeEventListener("abort", onOuterAbort);
  }
}

// ========================================
// VERIFY the .part file before it becomes the model
// ========================================

async function verifyPart(partPath, signal) {
  if (MODEL_SIZE_BYTES && (await fileSize(partPath)) !== MODEL_SIZE_BYTES) {
    throw fail("SIZE_MISMATCH");
  }
  if (MODEL_SHA256 && (await sha256(partPath, signal)) !== MODEL_SHA256) {
    throw fail("CHECKSUM_MISMATCH");
  }
}

// ========================================
// FULL DOWNLOAD: retries per source, then falls back to the next source
// ========================================

async function downloadWithFallback({ destPath, signal, onProgress }) {
  const partPath = destPath + ".part";
  await fsp.mkdir(path.dirname(destPath), { recursive: true });

  if (await fullyVerified(destPath, signal)) return;

  for (const source of MODEL_SOURCES) {
    for (let attempt = 1; attempt <= TUNING.attemptsPerSource; attempt++) {
      throwIfCancelled(signal);
      try {
        await fetchIntoPart(source.url, partPath, { signal, onProgress });
        await verifyPart(partPath, signal);
        await fsp.rename(partPath, destPath);
        return;
      } catch (err) {
        if (err.code === "CANCELLED") throw err;

        if (err.code === "SIZE_MISMATCH" || err.code === "CHECKSUM_MISMATCH") {
          // Bad bytes: discard the partial and move to the next source.
          await fsp.rm(partPath, { force: true });
          break;
        }

        // Network trouble: keep the partial, back off, and resume.
        if (attempt < TUNING.attemptsPerSource) {
          await sleep(TUNING.backoffBaseMs * 2 ** (attempt - 1), signal);
        }
      }
    }
  }

  throw fail("ALL_FAILED");
}

// ========================================
// IPC: state and handlers used by the Home page
// ========================================

let modelFile = null;
let active = null; // AbortController for the running download

const status = {
  enabled: true,
  // Engine state ("stopped" | "starting" | "ready" | "error") belongs to your
  // existing engine code. This module only sets "missing" vs "stopped".
  state: "missing",
  modelInstalled: false,
  download: { state: "idle", received: 0, total: 0, error: null },
};

async function refreshStatus() {
  status.modelInstalled = await sizeOk(modelFile);
  if (!status.modelInstalled) status.state = "missing";
  else if (status.state === "missing") status.state = "stopped";
}

function snapshot() {
  return { ...status, download: { ...status.download } };
}

async function runDownload() {
  const ctrl = new AbortController();
  active = ctrl;

  status.download = {
    state: "downloading",
    received: await fileSize(modelFile + ".part"),
    total: MODEL_SIZE_BYTES,
    error: null,
  };

  try {
    await downloadWithFallback({
      destPath: modelFile,
      signal: ctrl.signal,
      onProgress: ({ received, total }) => {
        status.download.received = received;
        if (total) status.download.total = total;
      },
    });
    status.download = { state: "idle", received: 0, total: 0, error: null };
  } catch (err) {
    if (err.code === "CANCELLED") {
      status.download = { state: "idle", received: 0, total: 0, error: null };
    } else {
      status.download = {
        state: "error",
        received: status.download.received,
        total: status.download.total,
        error:
          err instanceof DownloadError
            ? err.message
            : `Download failed: ${err.message}`,
      };
    }
  } finally {
    active = null;
    await refreshStatus();
  }
}

function register(ipcMain, app) {
  modelFile = path.join(app.getPath("userData"), "models", MODEL_FILE_NAME);

  ipcMain.handle("get-local-ai-status", async () => {
    await refreshStatus();
    return snapshot();
  });

  ipcMain.handle("download-local-ai", async () => {
    if (!active && !(await sizeOk(modelFile))) {
      runDownload(); // runs in the background; the page polls for progress
    }
    return snapshot();
  });

  ipcMain.handle("cancel-local-ai-download", async () => {
    active?.abort();
    return snapshot();
  });

  refreshStatus();
}

module.exports = { register };