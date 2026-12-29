"use client";

import { useCallback, useEffect, useState } from "react";
import { SiDeepseek, SiMeta, SiGoogle, SiQwen } from "react-icons/si";
import { TbBrain, TbMicrophone } from "react-icons/tb";
import "./ai-models.css";
import { FcGoogle } from "react-icons/fc";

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

type WriterInfo = { name: string; detail: string; logo: "qwen" | "deepseek" | "llama" | "gemma" };

 const WRITERS: Record<string, WriterInfo> = {
  "Qwen3-4B-Q4_K_M.gguf": { name: "Qwen3 4B", detail: "Good all-rounder · about 2.5 GB", logo: "qwen" },
  "Qwen3.5-2B-Q4_K_M.gguf": { name: "Qwen3.5 2B", detail: "Notes on an 8 GB computer · about 1.3 GB", logo: "qwen" },
  "Qwen3.5-9B-Q4_K_M.gguf": { name: "Qwen3.5 9B", detail: "Best summaries, needs 16 GB RAM · about 5.7 GB", logo: "qwen" },
  "Qwen3.5-4B-Q4_K_M.gguf": { name: "Qwen3.5 4B", detail: "Newer, needs a recent llama.cpp · about 2.7 GB", logo: "qwen" },
  "DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf": { name: "DeepSeek R1 1.5B", detail: "Thinks first, so replies are slower · about 1.1 GB", logo: "deepseek" },
  "Llama-3.2-3B-Instruct-Q4_K_M.gguf": { name: "Llama 3.2 3B", detail: "Light and quick · about 2 GB", logo: "llama" },
  "gemma-3-4b-it-Q4_K_M.gguf": { name: "Gemma 3 4B", detail: "Strong with many languages · about 2.5 GB", logo: "gemma" },
};

function ModelLogo({ kind }: { kind: WriterInfo["logo"] }) {
  const iconProps = { size: 25, "aria-hidden": true as const };

  switch (kind) {
    case "qwen":
      return <SiQwen {...iconProps} color="#6D5CE8" />;
    case "deepseek":
      return <SiDeepseek {...iconProps} color="#4B9CE2" />;
    case "llama":
      return <SiMeta {...iconProps} color="#0D60D8" />;
    case "gemma":
      return <FcGoogle {...iconProps} />;
  }
}

const voca = () => (window as any).voca;
const mb = (bytes: number) => `${Math.round(bytes / 1048576)} MB`;

export default function AiModels() {
  const [speech, setSpeech] = useState<Model[]>([]);
  const [writer, setWriter] = useState<Model | null>(null);
  const [selected, setSelected] = useState("");
  const [aiModel, setAiModel] = useState("");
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
    setAiModel(config.aiModel || "");
    setWriter({
      id: "qwen",
      installed: ai.defaultInstalled,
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

  const row = (model: Model, name: string, detail: string, logo?: WriterInfo["logo"]) => {
    const busy = model.state === "downloading";
    const percent = model.total ? Math.min(100, (model.received / model.total) * 100) : 0;
    const isWriter = model.id === "qwen" || model.id in WRITERS;
    // With no downloaded pick, the app falls back to the default writer.
    const picked = speech.some((m) => m.id === aiModel && m.installed) ? aiModel : "qwen";
    const inUse = model.id === (isWriter ? picked : selected);

    return (
      <li className="aim-row" key={model.id}>
          {logo ? (
             <div className="aim-model-logo" aria-hidden="true">
            <ModelLogo kind={logo} /></div>
          ) : model.id === "qwen" ? (
            <div className="aim-model-logo" aria-hidden="true">
            <ModelLogo kind="qwen" /></div>
          ) : (
           ""
          )}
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
              {model.id !== "ggml-nava-q5_0.bin" && (
                <button
                  className="dashboard-btn"
                  disabled={inUse}
                  onClick={async () => {
                    if (isWriter) await voca().setAiModel(model.id);
                    else await voca().setModel(model.id);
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
        {speech.filter((m) => m.id in SPEECH).map((m) => row(m, ...(SPEECH[m.id] ?? [m.id, ""])))}
      </ul>

      <h3 className="aim-group">Writing assistant</h3>
      <ul className="aim-list">
        {row(writer, "Qwen3 0.6B", "Default, smallest · Local AI for Note Taker")}
        {speech.filter((m) => m.id in WRITERS).map((m) => {
          const info = WRITERS[m.id];
          return row(m, info.name, info.detail, info.logo);
        })}
      </ul>
    </section>
  );
}
