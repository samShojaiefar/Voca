const { app } = require("electron");
const path = require("path");
const fs = require("fs");
const https = require("https");
const { once } = require("events");

const ATTEMPTS_PER_SOURCE = 3;
const CONNECT_TIMEOUT_MS = 20_000;
const STALL_TIMEOUT_MS = 30_000;
const BACKOFF_MS = 1500;
const REDIRECT_LIMIT = 5;

// One independent downloader per model file.
function createDownloader(NAVA_FILE, repo, MIN_VALID_BYTES, folder = "whisper-models") {
const NAVA_SOURCES = [
  { name: "Hugging Face", url: `https://huggingface.co/${repo}/resolve/main/${NAVA_FILE}` },
  { name: "mirror", url: `https://hf-mirror.com/${repo}/resolve/main/${NAVA_FILE}` },
];

const modelsDir = () => path.join(app.getPath("userData"), folder);
const destPath = () => path.join(modelsDir(), NAVA_FILE);
const partPath = () => destPath() + ".part";

function sizeOf(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Returns the path of a usable Nava model, or null. Checks the downloaded copy
// first, then a copy shipped inside the app (bundledDir), if one exists.
function modelPath(bundledDir) {
  if (sizeOf(destPath()) >= MIN_VALID_BYTES) return destPath();

  if (bundledDir) {
    const bundled = path.join(bundledDir, NAVA_FILE);
    if (sizeOf(bundled) >= MIN_VALID_BYTES) return bundled;
  }

  return null;
}

let state = { state: "idle", received: 0, total: 0, error: null };
let job = null;

function status(bundledDir) {
  return {
    installed: !!modelPath(bundledDir),
    state: job ? "downloading" : state.state,
    received: job ? state.received : sizeOf(partPath()),
    total: state.total,
    error: state.error,
  };
}

function progress(j, patch) {
  // Ignore late updates from a download that was cancelled or replaced.
  if (job === j) Object.assign(state, patch);
}

function fail(message) {
  state = {
    state: "error",
    received: sizeOf(partPath()),
    total: 0,
    error: message,
  };
  job = null;
  // The .part file is kept so "Try again" can resume from it.
  console.error(`[Voca] ${NAVA_FILE} download failed:`, message);
}

function cancelDownload() {
  if (!job) return;

  const j = job;
  job = null;
  j.cancelled = true;
  j.req?.destroy();
  j.file?.destroy();

  state = { state: "idle", received: 0, total: 0, error: null };
  fs.rmSync(partPath(), { force: true });
}

// Removes every copy that modelPath() would count as installed.
function deleteModel(bundledDir) {
  cancelDownload();

  const files = [destPath(), partPath()];
  if (bundledDir) files.push(path.join(bundledDir, NAVA_FILE));

  state = { state: "idle", received: 0, total: 0, error: null };

  for (const file of files) {
    try {
      fs.rmSync(file, { force: true });
    } catch (err) {
      // Usually the file is in use (Windows) or the folder is read-only.
      console.error("[Voca] Could not delete", file, err);
      state = {
        state: "error",
        received: 0,
        total: 0,
        error: `Could not delete the model (${err.code || err.message}).`,
      };
    }
  }
}

// Opens the response, following redirects. Asks for bytes from `start` onward.
function openResponse(j, url, start, redirects = 0) {
  return new Promise((resolve, reject) => {
    const headers = { "User-Agent": "Voca" };
    if (start > 0) headers.Range = `bytes=${start}-`;

    const req = https.get(url, { headers }, (res) => {
      if (
        [301, 302, 303, 307, 308].includes(res.statusCode) &&
        res.headers.location
      ) {
        res.resume();

        if (redirects >= REDIRECT_LIMIT) {
          reject(new Error("Too many redirects."));
          return;
        }

        openResponse(
          j,
          new URL(res.headers.location, url).toString(),
          start,
          redirects + 1
        ).then(resolve, reject);
        return;
      }

      resolve({ req, res });
    });

    j.req = req;
    req.setTimeout(CONNECT_TIMEOUT_MS);
    req.on("timeout", () => req.destroy(new Error("The connection timed out.")));
    req.on("error", reject);
  });
}

// One request into the .part file, resuming from wherever it stopped.
async function fetchPart(j, url) {
  const part = partPath();
  const start = sizeOf(part);
  const { req, res } = await openResponse(j, url, start);

  // 416: the server has nothing past what we hold, so the partial may be whole.
  if (res.statusCode === 416 && start > 0) {
    res.resume();
    return;
  }

  if (res.statusCode !== 200 && res.statusCode !== 206) {
    res.resume();
    throw new Error(`The server refused the download (HTTP ${res.statusCode}).`);
  }

  // 206 = the server honoured the Range header; a plain 200 means start over.
  const resuming = res.statusCode === 206 && start > 0;
  const from = resuming ? start : 0;
  const length = Number(res.headers["content-length"]) || 0;

  j.total = length ? from + length : 0;
  progress(j, { total: j.total, received: from });

  const out = fs.createWriteStream(part, { flags: resuming ? "a" : "w" });
  j.file = out;

  let received = from;
  let writeError = null;
  out.on("error", (err) => {
    writeError = err;
  });

  try {
    for await (const chunk of res) {
      if (writeError) throw writeError;
      req.setTimeout(STALL_TIMEOUT_MS);

      if (!out.write(chunk)) await once(out, "drain");

      received += chunk.length;
      progress(j, { received });
    }
  } finally {
    j.file = null;
    await new Promise((resolve) => {
      if (out.destroyed || out.writableFinished) return resolve();
      out.once("error", resolve);
      out.end(resolve);
    });
  }

  if (writeError) throw writeError;
  if (j.cancelled) return;

  // A cut connection can end cleanly but short. Retrying resumes.
  if (j.total && received < j.total) {
    throw new Error("The download was cut short.");
  }
}

async function runDownload(j) {
  for (const source of NAVA_SOURCES) {
    for (let attempt = 1; attempt <= ATTEMPTS_PER_SOURCE; attempt++) {
      if (j.cancelled) return;

      try {
        await fetchPart(j, source.url);
        if (j.cancelled) return;

        const size = sizeOf(partPath());
        if (size < MIN_VALID_BYTES || (j.total && size !== j.total)) {
          const err = new Error("The downloaded file has the wrong size.");
          err.badBytes = true;
          throw err;
        }

        fs.renameSync(partPath(), destPath());
        return;
      } catch (err) {
        if (j.cancelled) return;

        if (err.badBytes) {
          // Wrong bytes: discard them and move on to the next source.
          console.warn(`[Voca] ${source.name} gave a bad file: ${err.message}`);
          fs.rmSync(partPath(), { force: true });
          break;
        }

        console.warn(
          `[Voca] ${NAVA_FILE} from ${source.name} failed (attempt ${attempt}): ${err.message}`
        );

        if (attempt < ATTEMPTS_PER_SOURCE) {
          await sleep(BACKOFF_MS * 2 ** (attempt - 1));
        }
      }
    }
  }

  throw new Error(
    "Download failed from all sources. Check your connection, then press Try again."
  );
}

function startDownload(bundledDir) {
  if (job || modelPath(bundledDir)) return;

  try {
    fs.mkdirSync(modelsDir(), { recursive: true });
  } catch (err) {
    fail("Could not create the models folder: " + (err.message || err.code));
    return;
  }

  const j = { cancelled: false, req: null, file: null, total: 0 };
  job = j;
  state = {
    state: "downloading",
    received: sizeOf(partPath()),
    total: 0,
    error: null,
  };

  runDownload(j).then(
    () => {
      if (j.cancelled || job !== j) return;

      job = null;
      state = { state: "idle", received: 0, total: 0, error: null };
      console.log(`[Voca] ${NAVA_FILE} downloaded.`);
    },
    (err) => {
      if (j.cancelled || job !== j) return;

      fail(err.message);
    }
  );
}

return { modelPath, status, startDownload, cancelDownload, deleteModel };
}

module.exports = {
  ...createDownloader("ggml-nava-q5_0.bin", "Nimruz/Nava-ggml", 100 * 1024 * 1024),
  createDownloader,
};