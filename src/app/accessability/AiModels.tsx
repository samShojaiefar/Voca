"use client";

import { useCallback, useEffect, useState } from "react";
import "./ai-models.css";

type Model = {
  id: string;
  installed: boolean;
  bundled?: boolean;
  state: string;
  received: number;
  total: number;
  error: string | null;
};

const SPEECH: Record<string, [string, string]> = {
  "ggml-tiny-q5_1.bin": ["Tiny", "Fastest, lowest accuracy · about 31 MB"],
  "ggml-base-q5_1.bin": ["Base", "Balanced speed and accuracy · about 57 MB"],
  "ggml-small.bin": ["Small", "Most accurate, slower · about 465 MB"],
  "ggml-nava-q5_0.bin": ["Nava", "Persian only, used automatically · about 530 MB"],
};

const voca = () => (window as any).voca;
const mb = (bytes: number) => `${Math.round(bytes / 1048576)} MB`;

export default function AiModels() {
  const [speech, setSpeech] = useState<Model[]>([]);
  const [writer, setWriter] = useState<Model | null>(null);
  const [selected, setSelected] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!voca()?.getSpeechModels) return;
    const [list, ai, config] = await Promise.all([
      voca().getSpeechModels(),
      voca().getLocalAiStatus(),
      voca().getConfig(),
    ]);
    setSpeech(list);
    setSelected(config.model || "ggml-base-q5_1.bin");
    setWriter({
      id: "qwen",
      installed: ai.modelInstalled,
      state: ai.download.state,
      received: ai.download.received,
      total: ai.download.total,
      error: ai.download.error,
    });
  }, []);

  useEffect(() => {
    refresh().catch(console.error);
    const timer = window.setInterval(() => refresh().catch(console.error), 1000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const act = async (model: Model, action: "download" | "cancel" | "delete") => {
    try {
      if (model.id !== "qwen") {
        await voca().speechModelAction(model.id, action);
      } else if (action === "download") {
        await voca().downloadLocalAi();
      } else if (action === "cancel") {
        await voca().cancelLocalAiDownload();
      } else {
        await voca().deleteLocalAiModel();
      }
      setConfirmId(null);
      await refresh();
    } catch (error) {
      console.error("Model action failed:", error);
    }
  };

  const row = (model: Model, name: string, detail: string) => {
    const busy = model.state === "downloading";
    const percent = model.total ? Math.min(100, (model.received / model.total) * 100) : 0;
    const inUse = model.id === selected;

    return (
      <li className="aim-row" key={model.id}>
        <div className="aim-info">
          <strong>{name}</strong>
          <span>{detail}</span>
        </div>

        <div className="aim-actions">
          {busy ? (
            <button className="dashboard-btn" onClick={() => act(model, "cancel")}>Cancel</button>
          ) : !model.installed ? (
            <button className="dashboard-btn primary" onClick={() => act(model, "download")}>
              {model.error ? "Try again" : "Download"}
            </button>
          ) : confirmId === model.id ? (
            <>
              <button className="dashboard-btn" onClick={() => setConfirmId(null)}>Keep</button>
              <button className="dashboard-btn danger" onClick={() => act(model, "delete")}>Delete</button>
            </>
          ) : (
            <>
              {model.id !== "qwen" && model.id !== "ggml-nava-q5_0.bin" && (
                <button
                  className="dashboard-btn"
                  disabled={inUse}
                  onClick={async () => {
                    await voca().setModel(model.id);
                    await refresh();
                  }}
                >
                  {inUse ? "In use" : "Use"}
                </button>
              )}
              {model.bundled ? (
                <span className="aim-note">Included</span>
              ) : (
                <button className="dashboard-btn" onClick={() => setConfirmId(model.id)}>Delete</button>
              )}
            </>
          )}
        </div>

        {busy && (
          <div className="aim-progress">
            <progress max={100} value={model.total ? percent : undefined} aria-label={`Downloading ${name}`} />
            <span>{model.total ? `${mb(model.received)} of ${mb(model.total)}` : "Starting…"}</span>
          </div>
        )}
        {model.error && <p className="aim-error" role="alert">{model.error}</p>}
      </li>
    );
  };

  if (!writer) return null;

  return (
    <section className="dashboard-card">
      <div className="dashboard-header">
        <h2>AI models</h2>
      </div>
      <p className="aim-intro">Download once. Everything runs on your computer.</p>

      <h3 className="aim-group">Speech to text</h3>
      <ul className="aim-list">
        {speech.map((m) => row(m, ...(SPEECH[m.id] ?? [m.id, ""])))}
      </ul>

      <h3 className="aim-group">Writing assistant</h3>
      <ul className="aim-list">{row(writer, "Qwen3 0.6B", "Local AI for Note Taker")}</ul>
    </section>
  );
}
