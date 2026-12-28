"use client";

import { useEffect, useState } from "react";
import "./page.css";
import {
  Copy,
  CopyCheck,
  ChevronDown,
  Search,
  Check,
  AlertTriangle,
  Settings,
  Notebook,
  NotebookText,
  MessageCircleText,
} from "lucide-react";
import { useRouter } from "next/navigation";

// ========================================
// TYPES
// ========================================

type Account = {
  id: string;
  name: string;
  email: string;
  provider: string;
};

type AccountsState = {
  accounts: Account[];
  activeAccountId: string | null;
};

type HistoryItem = {
  id: string;
  text: string;
  at: number;
};

type LanguageOption = {
  id: string;
  label: string;
};

// Local AI model status (see main.js: get-local-ai-status)
type LocalAiStatus = {
  enabled: boolean;
  state: "stopped" | "missing" | "starting" | "ready" | "error";
  modelInstalled: boolean;
  download: {
    state: "idle" | "downloading" | "error";
    received: number;
    total: number;
    error: string | null;
  };
};

// Persian (Nava) model status (see nava-download.js: get-nava-status)
type NavaStatus = {
  installed: boolean;
  downloaded: boolean;
  bundled: boolean;
  state: "idle" | "downloading" | "error";
  received: number;
  total: number;
  error: string | null;
};
const formatMegabytes = (bytes: number) =>
  `${(bytes / (1024 * 1024)).toFixed(0)} MB`;

// ========================================
// NOTCH DESIGNS
// Must match setup.types.ts (DESIGNS / DESIGN_STORAGE_KEY / DEFAULT_DESIGN)
// and the theme ids in the notch page.
// ========================================

type DesignId = "notch" | "island";

const DESIGN_STORAGE_KEY = "voca-theme";
const DEFAULT_DESIGN: DesignId = "notch";

// ========================================
// NOTCH FONTS
// Must match setup.types.ts (FONTS / FONT_STORAGE_KEY).
// The chosen font is written to --notch-font on <html>, which
// page.css and globals.css read.
// ========================================

const FONT_STORAGE_KEY = "voca-font";
const FONT_CSS_VARS: Record<string, string> = {
  pixel: "var(--font-geist-pixel-square)",
  serif: "var(--font-geist-serif-square)",
};

const FONTS: { id: string; label: string; desc: string }[] = [
  { id: "pixel", label: "Pixel", desc: "Geist Pixel Square" },
  { id: "serif", label: "Serif", desc: "Geist Serif Square" },
];

const DESIGNS: { id: DesignId; label: string; desc: string }[] = [
  { id: "notch", label: "Notch", desc: "Attached to the top edge" },
  {
    id: "island",
    label: "Island",
    desc: "A floating pill, like Dynamic Island",
  },
];

const isDesignId = (value: unknown): value is DesignId =>
  DESIGNS.some((d) => d.id === value);

// ========================================
// PRELOAD API
// ========================================

const voca = () => (window as any).voca;

// ========================================
// HOME PAGE
// ========================================

export default function HomePage() {
  // ---- accounts ----

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState({ name: "", email: "" });

  // ---- history ----

  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [saveToFile, setSaveToFile] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // ---- languages ----

  const [languageOptions, setLanguageOptions] = useState<LanguageOption[]>([]);
  const [primaryLanguage, setPrimaryLanguage] = useState("auto");
  const [secondaryLanguage, setSecondaryLanguage] = useState("none");

  const [savingLanguages, setSavingLanguages] = useState(false);
  const [languageSaved, setLanguageSaved] = useState(false);

  const primaryIsAuto = primaryLanguage === "auto";
  const router = useRouter();

  const secondaryOptions = [
    { id: "none", label: "None" },
    ...languageOptions.filter(
      (language) => language.id !== "auto" && language.id !== primaryLanguage,
    ),
  ];

  // ---- notch design ----

  const [design, setDesign] = useState<DesignId>(DEFAULT_DESIGN);

  // ---- notch font ----

  const [font, setFont] = useState<string>("pixel");

  // ---- local AI (model download) ----

  const [aiStatus, setAiStatus] = useState<LocalAiStatus | null>(null);

  // ---- Persian model (Nava), downloaded separately ----

  const [navaStatus, setNavaStatus] = useState<NavaStatus | null>(null);
  const [navaConfirmDelete, setNavaConfirmDelete] = useState(false);

  // ========================================
  // LOAD DATA
  // ========================================

  const apply = (result: AccountsState) => {
    setAccounts(result.accounts);
    setActiveId(result.activeAccountId);
  };

  useEffect(() => {
    const api = voca();

    if (!api) return;

    // Accounts
    api.getAccounts().then(apply).catch(console.error);

    // History
    api.getHistory().then(setHistory).catch(console.error);

    // Config
    api
      .getConfig()
      .then((config: any) => {
        setSaveToFile(!!config.saveHistoryToFile);

        setPrimaryLanguage(config.primaryLanguage ?? "auto");
        setSecondaryLanguage(config.secondaryLanguage ?? "none");
      })
      .catch(console.error);

    // Available languages
    api
      .getLanguageOptions()
      .then((options: LanguageOption[]) => {
        setLanguageOptions(options);
      })
      .catch(console.error);

    // Live history updates
    const off = api.onHistoryUpdated((list: HistoryItem[]) => {
      setHistory([...list]);
    });

    return () => {
      if (typeof off === "function") off();
    };
  }, []);

  // Escape closes the clear-history modal
  useEffect(() => {
    if (!confirmClearOpen) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirmClearOpen(false);
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [confirmClearOpen]);

  // Design: read the saved choice, and stay in sync if another window
  // (e.g. the setup window) changes it.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DESIGN_STORAGE_KEY);

      if (isDesignId(saved)) setDesign(saved);
    } catch {
      // storage unavailable: keep the default design
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key === DESIGN_STORAGE_KEY && isDesignId(event.newValue)) {
        setDesign(event.newValue);
      }
    };

    window.addEventListener("storage", onStorage);

    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Font: read the saved choice and follow changes from the setup window.
  useEffect(() => {
    const read = (id: string | null) => {
      setFont(id && id in FONT_CSS_VARS ? id : "pixel");
    };

    try {
      read(localStorage.getItem(FONT_STORAGE_KEY));
    } catch {
      read(null);
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key === FONT_STORAGE_KEY) read(event.newValue);
    };

    window.addEventListener("storage", onStorage);

    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Local AI: poll the status. Fast while downloading, slow otherwise.
  // If main.js is older than this page, aiStatus stays null and the card hides.
  useEffect(() => {
    const api = voca();

    if (!api?.getLocalAiStatus) return;

    let cancelled = false;
    let timer: number | undefined;

    async function refresh() {
      try {
        const status: LocalAiStatus = await api.getLocalAiStatus();

        if (cancelled) return;

        setAiStatus(status);

        timer = window.setTimeout(
          refresh,
          status.download.state === "downloading" ? 500 : 5000,
        );
      } catch {
        // main.js does not have the local AI handlers yet
      }
    }

    refresh();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // Persian model: poll the status. Fast while downloading, slow otherwise.
  // If main.js is older than this page, navaStatus stays null and the card hides.
  useEffect(() => {
    const api = voca();

    if (!api?.getNavaStatus) return;

    let cancelled = false;
    let timer: number | undefined;

    async function refresh() {
      try {
        const status: NavaStatus = await api.getNavaStatus();

        if (cancelled) return;

        setNavaStatus(status);

        timer = window.setTimeout(
          refresh,
          status.state === "downloading" ? 500 : 5000,
        );
      } catch {
        // main.js does not have the Persian model handlers yet
      }
    }

    refresh();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // Apply the chosen font to the whole page, including the clear-history modal.
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--notch-font",
      FONT_CSS_VARS[font] ?? FONT_CSS_VARS.pixel,
    );
  }, [font]);

  // ========================================
  // DESIGN FUNCTIONS
  // ========================================

  // Same key setup uses. The notch window picks it up live through the
  // "storage" event, so no restart is needed.
  const chooseDesign = (id: DesignId) => {
    setDesign(id);

    try {
      localStorage.setItem(DESIGN_STORAGE_KEY, id);
    } catch (error) {
      console.error("Failed to save design:", error);
    }
  };

  // ========================================
  // FONT FUNCTIONS
  // ========================================

  // Setting state updates this window. The "storage" event only fires in
  // other windows, so it can't do that here.
  const chooseFont = (id: string) => {
    setFont(id);

    try {
      localStorage.setItem(FONT_STORAGE_KEY, id);
    } catch (error) {
      console.error("Failed to save font:", error);
    }
  };

  // ========================================
  // LANGUAGE FUNCTIONS
  // ========================================

  const choosePrimary = (value: string) => {
    setPrimaryLanguage(value);

    if (value === "auto" || value === secondaryLanguage) {
      setSecondaryLanguage("none");
    }

    setLanguageSaved(false);
  };

  const chooseSecondary = (value: string) => {
    setSecondaryLanguage(value);
    setLanguageSaved(false);
  };

  const saveLanguages = async () => {
    try {
      setSavingLanguages(true);

      await voca().setLanguagePrefs(primaryLanguage, secondaryLanguage);

      setLanguageSaved(true);
    } catch (error) {
      console.error("Failed to save language preferences:", error);
      setLanguageSaved(false);
    } finally {
      setSavingLanguages(false);
    }
  };

  // ========================================
  // HISTORY FUNCTIONS
  // ========================================

  const copy = async (item: HistoryItem) => {
    let textArea: HTMLTextAreaElement | null = null;

    try {
      textArea = document.createElement("textarea");

      textArea.value = item.text;
      textArea.style.position = "fixed";
      textArea.style.opacity = "0";
      textArea.style.pointerEvents = "none";

      document.body.appendChild(textArea);

      textArea.select();
      textArea.setSelectionRange(0, textArea.value.length);

      const success = document.execCommand("copy");

      if (!success) throw new Error("Copy failed");

      setCopiedId(item.id);

      setTimeout(() => {
        setCopiedId((current) => (current === item.id ? null : current));
      }, 1200);
    } catch (error) {
      console.error("Failed to copy:", error);
    } finally {
      textArea?.remove();
    }
  };

  const startModelDownload = async () => {
    try {
      setAiStatus(await voca().downloadLocalAi());
    } catch (error) {
      console.error("Failed to start the download:", error);
    }
  };

  const cancelModelDownload = async () => {
    try {
      setAiStatus(await voca().cancelLocalAiDownload());
    } catch (error) {
      console.error("Failed to cancel the download:", error);
    }
  };

  const navaAction = async (run: () => Promise<NavaStatus>) => {
    try {
      const status = await run();
      setNavaStatus(status);
      setNavaConfirmDelete(false);
    } catch (error) {
      console.error("Persian model action failed:", error);

      try {
        setNavaStatus(await voca().getNavaStatus());
      } catch (refreshError) {
        console.error("Could not refresh Persian model status:", refreshError);
      }
    }
  };

  const navaPercent =
    navaStatus && navaStatus.total > 0
      ? Math.min(100, (navaStatus.received / navaStatus.total) * 100)
      : 0;

  const navaPill = (() => {
    if (!navaStatus) return { label: "", tone: "idle" };
    if (navaStatus.state === "downloading")
      return { label: "Downloading", tone: "busy" };
    if (navaStatus.installed) return { label: "Installed", tone: "ok" };
    if (navaStatus.state === "error") return { label: "Failed", tone: "error" };
    return { label: "Not installed", tone: "idle" };
  })();

  // Label for the status pill. Ready only when the server answers.
  const aiLabel = (() => {
    if (!aiStatus) return "";
    if (aiStatus.download.state === "downloading") return "Downloading";
    if (!aiStatus.modelInstalled) return "Not installed";
    if (aiStatus.state === "ready") return "Ready";
    if (aiStatus.state === "starting") return "Starting";
    if (aiStatus.state === "error") return "Error";
    return "Off";
  })();

  const fmt = (time: number) =>
    new Date(time).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

  // ========================================
  // RENDER
  // ========================================

  return (
    <>
      <main className="dashboard">
        <div className="topbar">
          {" "}
          <h1 className="title ">Home</h1>
          <div className="btn-container">
            <button
              type="button"
              className="accessibility-btn"
              aria-label="Note taker"
              title="Note taker"
              onClick={() => router.push("/notetaker")}
            >
              <NotebookText color="#2d2d2d" aria-hidden />
            </button>
            <button
              type="button"
              className="accessibility-btn setting"
              aria-label="Settings"
              title="Settings"
              onClick={() => router.push("/accessability")}
            >
              <Settings color="#2d2d2d" aria-hidden />
            </button>
          </div>
        </div>
        {/* =========================================
          RECENT DICTATIONS
      ========================================= */}

        <section className="dashboard-card">
          <div className="dashboard-header">
            <h2>Recent dictations</h2>

            <button
              className="dashboard-btn"
              disabled={history.length === 0}
              onClick={() => setConfirmClearOpen(true)}
            >
              Clear
            </button>
          </div>

          {history.length === 0 && (
            <div className="history-empty">
              Nothing yet. Hold your trigger key and speak.
            </div>
          )}

          <div className="history-list">
            {history.map((item) => (
              <div className="history-item" key={item.id}>
                <span className="history-time">{fmt(item.at)}</span>

                <span className="history-text">{item.text}</span>

                <button
                  className={`copy-btn ${copiedId === item.id ? "copied" : ""}`}
                  onClick={() => copy(item)}
                  aria-label="Copy dictation"
                  title="Copy"
                >
                  {copiedId === item.id ? (
                    <CopyCheck size={18} />
                  ) : (
                    <Copy size={18} />
                  )}
                </button>
              </div>
            ))}
          </div>

          <div className="history-settings">
            <label className="history-save-label">
              <input
                type="checkbox"
                checked={saveToFile}
                onChange={async (event) => {
                  const enabled = event.target.checked;

                  setSaveToFile(enabled);
                  await voca().setSaveHistory(enabled);
                }}
              />
              Also save dictations to a .md file
            </label>

            <button
              className="dashboard-btn"
              onClick={() => voca().openHistoryFolder()}
            >
              Open folder
            </button>
          </div>

          <p className="history-note">
            Saved as one file per day in Documents/Voca. Off by default. Your
            most recent dictations are loaded from these files when the app
            starts. Clearing the list also erases the contents of these files.
          </p>
        </section>

        {/* =========================================
          PERSIAN MODEL (downloaded on demand)
      ========================================= */}

        {navaStatus && (
          <section className="dashboard-card">
            <div className="dashboard-header">
              <h2>Persian model</h2>

              <span className={`nava-pill nava-pill-${navaPill.tone}`}>
                {navaPill.label}
              </span>
            </div>

            <p className="nava-description">
              Nava is a speech model for Persian, about 530 MB. It is downloaded
              only when you need it, so the app stays small. Other languages
              work without it.
            </p>

            {navaStatus.state === "downloading" && (
              <div
                className="nava-progress"
                role="progressbar"
                aria-valuenow={Math.round(navaPercent)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="nava-progress-track">
                  <div
                    className="nava-progress-fill"
                    style={{ width: `${navaPercent}%` }}
                  />
                </div>

                <span className="nava-progress-text">
                  {navaStatus.total > 0
                    ? `${formatMegabytes(navaStatus.received)} of ${formatMegabytes(navaStatus.total)}`
                    : "Connecting..."}
                </span>
              </div>
            )}

            {navaStatus.state === "error" && navaStatus.error && (
              <p className="nava-error" role="alert">
                {navaStatus.error}
              </p>
            )}

            <div className="nava-actions">
              {!navaStatus.installed && navaStatus.state === "downloading" && (
                <button
                  className="dashboard-btn"
                  onClick={() => navaAction(() => voca().cancelNavaDownload())}
                >
                  Cancel
                </button>
              )}

              {!navaStatus.installed && navaStatus.state !== "downloading" && (
                <button
                  className="dashboard-btn primary"
                  onClick={() => navaAction(() => voca().downloadNava())}
                >
                  {navaStatus.state === "error"
                    ? "Try again"
                    : "Download (530 MB)"}
                </button>
              )}
              {navaStatus.installed && !navaConfirmDelete && (
                <button
                  className="dashboard-btn danger"
                  onClick={() => setNavaConfirmDelete(true)}
                >
                  Delete model
                </button>
              )}

              {navaStatus.installed && navaConfirmDelete && (
                <>
                  <button
                    className="dashboard-btn"
                    onClick={() => setNavaConfirmDelete(false)}
                  >
                    Keep
                  </button>

                  <button
                    className="dashboard-btn danger"
                    onClick={() => navaAction(() => voca().deleteNavaModel())}
                  >
                    Delete permanently
                  </button>
                </>
              )}
            </div>

            <p className="nava-hint">
              {navaStatus.installed
                ? "Installed. Voca uses it automatically when Persian is the dictation language."
                : "Download it once. Dictation in Persian needs it; you can keep using other languages without it."}
            </p>
          </section>
        )}

        {/* =========================================
          SETUP
      ========================================= */}

        <section className="dashboard-card">
          <div className="dashboard-actions">
            <button
              className="dashboard-btn"
              onClick={() => voca().openSetupWindow()}
            >
              Re-run setup
            </button>

            {/* <button
              className="dashboard-btn"
              onClick={async () => {
                await voca().resetSetup();

                alert("Setup reset. Setup will open next time you start Voca.");
              }}
            >
              Reset setup (testing)
            </button> */}
          </div>
        </section>
      </main>

      {confirmClearOpen && (
        <div
          className="modal-overlay"
          onClick={() => setConfirmClearOpen(false)}
        >
          <div
            className="modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="clear-modal-title"
            aria-describedby="clear-modal-text"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-icon" aria-hidden>
              <AlertTriangle size={20} />
            </div>

            <h3 id="clear-modal-title" className="modal-title">
              Clear all dictation history?
            </h3>

            <p id="clear-modal-text" className="modal-text">
              This removes everything in the list and erases the contents of the
              saved .md files in Documents/Voca. The files themselves stay. This
              can&apos;t be undone.
            </p>

            <div className="modal-actions">
              <button
                className="dashboard-btn"
                onClick={() => setConfirmClearOpen(false)}
                autoFocus
              >
                Cancel
              </button>
              <button
                className="dashboard-btn danger"
                onClick={async () => {
                  setConfirmClearOpen(false);
                  setHistory(await voca().clearHistory());
                }}
              >
                Clear history
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
