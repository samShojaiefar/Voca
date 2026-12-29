"use client";

// Presentational step components. They only receive props: no window.voca,
// no localStorage, no effects. All behaviour comes from useSetup().
// (LanguageSelect keeps purely local UI state: open / query / highlighted row.)

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import logo from "@/app/assets/logo.png";
import { CheckIcon, PermissionIcon } from "./SetupIcons";
import { formatKey } from "@/lib/keys";
import {
  DESIGNS,
  DOT_STEPS,
  FONTS,
  dotIndexForStep,
  type Step,
} from "./setup.types";
import type { SetupState } from "./useSetup";
import {
  AudioLines,
  BookOpen,
  ChevronDown,
  Globe,
  Keyboard,
  Mic,
  PersonStanding,
  Search,
  Smile,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

export function StepDots({ step }: { step: Step }) {
  const current = dotIndexForStep(step);
  const total = DOT_STEPS.length;
  const position = Math.min(Math.max(current, 0) + 1, total);

  return (
    <div
      className="step-dots"
      role="img"
      aria-label={`Step ${position} of ${total}`}
    >
      {DOT_STEPS.map((dotStep, index) => {
        let className = "step-dot";

        if (index === current) {
          className += " step-dot-active";
        } else if (index < current) {
          className += " step-dot-done";
        }

        return <span key={dotStep} className={className} />;
      })}
    </div>
  );
}

export function LoadingCard() {
  return (
    <main className="setup-page">
      <div className="setup-card">
        <div className="setup-logo">
          <Image src={logo} alt="Voca logo" width={150} priority />
        </div>

        <p className="setup-hint">Loading Voca…</p>
      </div>
    </main>
  );
}

type StepNavProps = {
  onBack?: () => void;
  onNext?: () => void;
  nextLabel: string;
  backDisabled?: boolean;
  nextDisabled?: boolean;
  /** Focus the primary button when the step appears (default true). */
  primaryAutoFocus?: boolean;
  /** Enter = primary, Esc = Back when focus isn't in a field (default true). */
  shortcuts?: boolean;
};

function StepActions({
  onBack,
  onNext,
  nextLabel,
  backDisabled,
  nextDisabled,
  primaryAutoFocus = true,
  shortcuts = true,
}: StepNavProps) {
  const latest = useRef({ onBack, onNext, backDisabled, nextDisabled });
  latest.current = { onBack, onNext, backDisabled, nextDisabled };

  useEffect(() => {
    if (!shortcuts) return;

    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;

      const target = e.target as HTMLElement | null;
      const { onBack, onNext, backDisabled, nextDisabled } = latest.current;

      if (e.key === "Escape") {
        if (target?.closest("input, textarea, select, [role='combobox']")) {
          return;
        }
        if (onBack && !backDisabled) onBack();
      } else if (e.key === "Enter") {
        // Focused buttons already handle Enter themselves.
        if (target && target !== document.body) return;
        if (onNext && !nextDisabled) onNext();
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcuts]);

  return (
    <div className="step-actions">
      {onBack && (
        <button
          type="button"
          className="back-btn"
          onClick={onBack}
          disabled={backDisabled}
        >
          ← Back
        </button>
      )}

      <button
        type="button"
        className="finish-btn"
        onClick={onNext}
        disabled={nextDisabled}
        autoFocus={primaryAutoFocus}
      >
        <span> {nextLabel}</span>
      </button>
    </div>
  );
}

// Radio-group wrapper for the design / font cards: arrow keys move the
// selection (like native radios) and only the selected card is a tab stop.
function RadioCards({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (!keys.includes(e.key)) return;

    const radios = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'),
    );
    const i = radios.indexOf(document.activeElement as HTMLElement);
    if (i === -1) return;

    e.preventDefault();

    let next = i;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      next = (i + 1) % radios.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      next = (i - 1 + radios.length) % radios.length;
    } else if (e.key === "Home") {
      next = 0;
    } else {
      next = radios.length - 1;
    }

    radios[next].focus();
    radios[next].click();
  }

  return (
    <div
      className="design-list"
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}

const MENU_MAX_H = 290; // search row + 220px list + borders

// "Español" -> "espanol": lets "espa" and "españ" both match.
function normalize(s: string) {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

// The language's own name (فارسی, 日本語, español) from the browser's
// built-in data; null for ids that aren't language codes ("auto", "none").
function nativeName(id: string): string | null {
  try {
    const name = new Intl.DisplayNames([id], { type: "language" }).of(id);
    return name && name.toLowerCase() !== id.toLowerCase() ? name : null;
  } catch {
    return null;
  }
}

function LanguageSelect<T extends string>({
  value,
  options,
  onChange,
  disabled,
  label,
  describedBy,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (id: T) => void;
  disabled?: boolean;
  label: string;
  describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [flip, setFlip] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const selected = options.find((o) => o.id === value);

  const entries = useMemo(
    () => options.map((o) => ({ o, native: nativeName(o.id) })),
    [options],
  );

  // Prefix matches first, then word-prefix, then substring; matches the
  // English label or the native name, ignoring diacritics.
  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return entries;

    const scored: [number, (typeof entries)[number]][] = [];

    for (const e of entries) {
      const hay = [e.o.label, e.native ?? ""].filter(Boolean).map(normalize);
      let score = -1;

      if (hay.some((h) => h.startsWith(q))) score = 0;
      else if (
        hay.some((h) => h.split(/[\s\-(]+/).some((w) => w.startsWith(q)))
      ) {
        score = 1;
      } else if (hay.some((h) => h.includes(q))) score = 2;

      if (score >= 0) scored.push([score, e]);
    }

    return scored.sort((a, b) => a[0] - b[0]).map(([, e]) => e);
  }, [entries, query]);

  function openMenu() {
    if (disabled) return;

    // Flip upward when there isn't room below the trigger.
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const below = window.innerHeight - rect.bottom;
      setFlip(below < MENU_MAX_H && rect.top > below);
    }

    setQuery("");
    setActive(
      Math.max(
        0,
        options.findIndex((o) => o.id === value),
      ),
    );
    setOpen(true);
  }

  // restoreFocus: Escape / choosing put focus back on the trigger; blur
  // passes false so it never steals focus from wherever the user went.
  function closeMenu(restoreFocus: boolean) {
    if (restoreFocus) triggerRef.current?.focus();
    setOpen(false);
    setQuery("");
  }

  function choose(id: T) {
    onChange(id);
    closeMenu(true);
  }

  // Keep the highlighted row visible (keyboard navigation).
  useEffect(() => {
    if (!open) return;
    document
      .getElementById(`${listId}-${active}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

  function handleTriggerKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) openMenu();
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // Persian / Japanese / Chinese IME: Enter and arrows belong to the IME.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(Math.max(filtered.length - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[active]) choose(filtered[active].o.id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    }
  }

  return (
    <div
      ref={rootRef}
      className={"lang-select" + (disabled ? " lang-select-disabled" : "")}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) {
          closeMenu(false);
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="lang-select-trigger"
        disabled={disabled}
        aria-label={`${label}: ${selected?.label ?? "none selected"}`}
        aria-describedby={describedBy}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        <span>{selected?.label ?? "Select…"}</span>
        <ChevronDown size={16} />
      </button>

      {open && (
        <div
          className={"lang-select-menu" + (flip ? " lang-select-menu-up" : "")}
        >
          <div className="lang-select-search">
            <Search size={14} color="#000" aria-hidden />
            <input
              autoFocus
              type="text"
              role="combobox"
              aria-label={`Search ${label.toLowerCase()}`}
              aria-expanded={true}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={
                filtered.length > 0 ? `${listId}-${active}` : undefined
              }
              value={query}
              placeholder="Search languages…"
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={handleKeyDown}
            />
          </div>

          <ul
            id={listId}
            className="lang-select-list"
            role="listbox"
            aria-label={label}
          >
            {filtered.length === 0 ? (
              <li className="lang-select-empty">No languages found</li>
            ) : (
              filtered.map(({ o, native }, i) => (
                <li
                  key={o.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={o.id === value}
                  className={
                    "lang-select-option" +
                    (i === active ? " lang-select-option-active" : "") +
                    (o.id === value ? " lang-select-option-selected" : "")
                  }
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => {
                    if (active !== i) setActive(i);
                  }}
                  onClick={() => choose(o.id)}
                >
                  {o.label}
                  {native && (
                    <span className="lang-select-native" lang={o.id} dir="auto">
                      {native}
                    </span>
                  )}
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

export function WelcomeStep({ onNext }: { onNext: () => void }) {
  return (
    <>
      <div className="setup-logo">
        <Image src={logo} alt="Voca logo" width={150} priority />
      </div>

      <h1 className="setup-title">Set up Voca</h1>

      <p className="setup-subtitle">
        Let&apos;s get your voice shortcut configured in a couple of steps.
      </p>

      <StepActions onNext={onNext} nextLabel="Next" />
    </>
  );
}

export function PermissionsStep({
  permissions,
  onBack,
  onNext,
}: {
  permissions: SetupState["permissions"];
  onBack: () => void;
  onNext: () => void;
}) {
  const { loaded, required, items, grantedCount } = permissions;

  return (
    <>
      <h1 className="setup-title">Grant permissions</h1>

      <p className="setup-subtitle">
        Voca needs a few permissions to hear you and type for you. Your voice is
        transcribed on this device.
      </p>

      {!loaded ? (
        <p className="setup-hint">Checking permissions…</p>
      ) : required ? (
        <>
          <div className="permission-progress" role="status" aria-live="polite">
            <div className="permission-progress-track">
              <div
                className="permission-progress-fill"
                style={{ width: `${(grantedCount / items.length) * 100}%` }}
              />
            </div>

            <span className="permission-progress-label">
              {grantedCount} of {items.length} granted
            </span>
          </div>

          <div className="permission-list">
            {items.map((item) => (
              <div
                key={item.id}
                className={
                  "permission-row" +
                  (item.granted ? " permission-row-granted" : "")
                }
              >
                <span className="permission-icon">
                  <PermissionIcon id={item.id} />
                </span>

                <div className="permission-info">
                  <span className="permission-name">{item.name}</span>
                  <span className="permission-desc">{item.desc}</span>
                </div>

                {item.granted ? (
                  <span className="permission-status permission-status-granted">
                    <CheckIcon />
                    Granted
                  </span>
                ) : (
                  <button
                    type="button"
                    className="permission-open-btn"
                    disabled={item.busy}
                    onClick={item.onAction}
                  >
                    {item.actionLabel}
                  </button>
                )}
              </div>
            ))}
          </div>

          {!permissions.inputMonitoringGranted && (
            <p className="permission-note">
              After turning on Input Monitoring, press your trigger key once
              anywhere. That&apos;s how Voca confirms it.
            </p>
          )}

          {permissions.justGranted && (
            <p className="permission-note">
              Just allowed something in Settings? If it doesn&apos;t show up
              here, quit and reopen Voca.
            </p>
          )}
        </>
      ) : (
        <div className="">
          {/* <div className="icon-container">
            <div className="iconaccess">
              <Mic color="#6599C6" />
            </div>
            <div className="iconaccess">
              <AudioLines color="#6599C6" />
            </div>
            <div className="iconaccess">
              <Keyboard color="#6599C6" />
            </div>
          </div> */}
          <div className="permission-empty">
            <CheckIcon />
            <p>Nothing to allow on this system. You&apos;re good to go.</p>
          </div>
        </div>
      )}

      <StepActions
        onBack={onBack}
        onNext={onNext}
        nextLabel="Continue →"
        nextDisabled={!permissions.canContinue}
      />
    </>
  );
}

export function CurrentKeyStep({
  currentKey,
  saving,
  onChangeKey,
  onBack,
  onNext,
}: {
  currentKey: string;
  saving: boolean;
  onChangeKey: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <>
      <h1 className="setup-title">Your trigger key</h1>

      <p className="setup-subtitle">Hold this key down to bring up Voca.</p>

      <div className="current-key-display">
        <div className="keyboard-key key">
          <kbd>{formatKey(currentKey)}</kbd>
        </div>
      </div>

      <button type="button" className="change-key-btn" onClick={onChangeKey}>
        Want to change key?
      </button>

      <StepActions
        onBack={onBack}
        onNext={onNext}
        nextLabel="Continue →"
        backDisabled={saving}
        nextDisabled={saving}
      />
    </>
  );
}

export function ChangeKeyStep({
  selectedKey,
  saving,
  onBack,
  onSave,
}: {
  selectedKey: SetupState["selectedKey"];
  saving: boolean;
  onBack: () => void;
  onSave: () => void;
}) {
  return (
    <>
      <h1 className="setup-title">Choose your trigger key</h1>

      <p className="setup-subtitle">Press any key on your keyboard.</p>

      <div className="key-detection-area">
        <div
          className={
            selectedKey ? "keyboard-key detected" : "keyboard-key listening"
          }
        >
          {selectedKey ? (
            selectedKey.label
          ) : (
            <span className="key-placeholder">?</span>
          )}
        </div>

        <p className="setup-hint">
          {selectedKey ? "Key detected" : "Waiting for a key…"}
        </p>
      </div>

      <StepActions
        onBack={onBack}
        onNext={onSave}
        nextLabel={saving ? "Saving…" : "Save →"}
        backDisabled={saving}
        nextDisabled={!selectedKey || saving}
        shortcuts={false}
      />
    </>
  );
}

export function LanguageStep({
  languages,
  saving,
  onBack,
  onNext,
}: {
  languages: SetupState["languages"];
  saving: boolean;
  onBack: () => void;
  onNext: () => void;
}) {
  const { options, primary, secondary } = languages;
  const primaryIsAuto = primary === "auto";

  const secondaryOptions = [
    { id: "none" as const, label: "None" },
    ...options.filter((l) => l.id !== "auto" && l.id !== primary),
  ];

  return (
    <>
      <h1 className="setup-title">Choose languages</h1>

      <p className="setup-subtitle">
        Voca uses your primary language. Add a secondary language and press Ctrl
        + Shift + L any time to switch between the two.
      </p>

      <p className="lang-section-title">Primary language</p>

      <LanguageSelect
        label="Primary language"
        value={primary}
        options={options}
        onChange={languages.choosePrimary}
      />

      <p className="lang-section-title">Secondary language (optional)</p>

      <LanguageSelect
        label="Secondary language"
        value={secondary}
        options={secondaryOptions}
        onChange={languages.chooseSecondary}
        disabled={primaryIsAuto}
        describedBy={primaryIsAuto ? "secondary-lang-hint" : undefined}
      />

      {primaryIsAuto && (
        <p id="secondary-lang-hint" className="lang-hint">
          Choose a primary language first
        </p>
      )}

      <StepActions
        onBack={onBack}
        onNext={onNext}
        nextLabel={saving ? "Saving…" : "Continue →"}
        backDisabled={saving}
        nextDisabled={saving}
      />
    </>
  );
}

export function DesignStep({
  design,
  onBack,
  onNext,
}: {
  design: SetupState["design"];
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <>
      <h1 className="setup-title">Choose a design</h1>

      <p className="setup-subtitle">
        Pick how the Voca notch looks while you dictate. You&apos;ll pick a font
        next.
      </p>

      <RadioCards label="Notch design">
        {DESIGNS.map((d) => (
          <button
            key={d.id}
            type="button"
            role="radio"
            aria-checked={design.selected === d.id}
            tabIndex={
              design.selected === d.id ||
              !DESIGNS.some((x) => x.id === design.selected)
                ? 0
                : -1
            }
            className={
              "model-option design-option" +
              (design.selected === d.id ? " model-option-selected" : "")
            }
            onClick={() => design.choose(d.id)}
          >
            <span className="design-preview" aria-hidden>
              <span className={"dp-pill dp-pill-" + d.id}>
                <span className="dp-bars">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              </span>
            </span>

            <span className="design-meta">
              <span className="model-info">
                <span className="model-name">{d.label}</span>
                <span className="model-desc">{d.desc}</span>
              </span>

              <span className="model-radio" />
            </span>
          </button>
        ))}
      </RadioCards>

      <StepActions onBack={onBack} onNext={onNext} nextLabel="Continue →" />
    </>
  );
}

export function FontStep({
  font,
  onBack,
  onNext,
}: {
  font: SetupState["font"];
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <>
      <h1 className="setup-title">Choose a font</h1>

      <p className="setup-subtitle">
        Pick the font for the text shown in the Voca notch.
      </p>

      <RadioCards label="Notch font">
        {FONTS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={font.selected === f.id}
            tabIndex={
              font.selected === f.id ||
              !FONTS.some((x) => x.id === font.selected)
                ? 0
                : -1
            }
            className={
              "model-option design-option" +
              (font.selected === f.id ? " model-option-selected" : "")
            }
            onClick={() => font.choose(f.id)}
          >
            <span className="design-preview font-preview" aria-hidden>
              <span style={{ fontFamily: f.cssVar + ", sans-serif" }}>
                Voca
              </span>
            </span>

            <span className="design-meta">
              <span className="model-info">
                <span className="model-name">{f.label}</span>
                <span className="model-desc">{f.desc}</span>
              </span>

              <span className="model-radio" />
            </span>
          </button>
        ))}
      </RadioCards>

      <StepActions onBack={onBack} onNext={onNext} nextLabel="Continue →" />
    </>
  );
}

export function TestStep({
  currentKey,
  showLanguageSwitchHint,
  test,
  saving,
  onBack,
  onFinish,
}: {
  currentKey: string;
  showLanguageSwitchHint: boolean;
  test: SetupState["test"];
  saving: boolean;
  onBack: () => void;
  onFinish: () => void;
}) {
  const worked = test.text.trim().length > 0;

  return (
    <>
      <h1 className="setup-title">Try it out</h1>

      <p className="setup-subtitle">
        Hold <kbd className="keycap">{formatKey(currentKey)}</kbd> and speak.
      </p>

      <div className="test-layout">
        <div className="test-field">
          <textarea
            ref={test.inputRef}
            className="test-input"
            value={test.text}
            onChange={(e) => test.setText(e.target.value)}
            placeholder="Your words will show up here"
            rows={4}
            aria-label="Dictation test area"
          />

          <span
            className={"test-pill " + (worked ? "test-pill-ok" : "")}
            role="status"
            aria-live="polite"
          >
            <span className="test-pill-dot" />
            {worked ? "Working" : "Listening for you"}
          </span>
        </div>

        <p className="test-hint">
          Try saying “emoji heart”, or just say a sentence.
          {showLanguageSwitchHint && (
            <>
              {" "}
              Switch languages with <kbd className="keycap keycap-sm">Ctrl</kbd>{" "}
              <kbd className="keycap keycap-sm">Shift</kbd>{" "}
              <kbd className="keycap keycap-sm">L</kbd>.
            </>
          )}
        </p>
      </div>

      <StepActions
        onBack={onBack}
        onNext={onFinish}
        nextLabel={saving ? "Finishing…" : "Finish setup"}
        backDisabled={saving}
        nextDisabled={saving}
        primaryAutoFocus={false}
      />
    </>
  );
}

export function DoneStep({
  currentKey,
  onClose,
}: {
  currentKey: string;
  onClose: () => void;
}) {
  return (
    <>
      <div className="setup-logo">
        <Image src={logo} alt="Voca logo" width={150} />
      </div>

      <h1 className="setup-title">You&apos;re all set</h1>

      <p className="setup-subtitle">Voca is ready to use.</p>

      <div className="final-key">
        <span>Trigger key</span>

        <div className="keyboard-key small">
          <kbd>{formatKey(currentKey)}</kbd>
        </div>
      </div>

      <StepActions onNext={onClose} nextLabel="Finish" />
    </>
  );
}

export function LocalAiStep({
  localAi,
  onBack,
  onNext,
}: {
  localAi: SetupState["localAi"];
  onBack: () => void;
  onNext: () => void;
}) {
  const { installed, downloading, error, download, cancel } = localAi;

  const primaryLabel = installed
    ? "Continue →"
    : downloading
      ? "Continue while downloading →"
      : "Skip for now";

  return (
    <>
      <h1 className="setup-title">Note Taker AI</h1>

      <p className="setup-subtitle">
        An optional AI model that runs entirely on your computer.
        It can summarize transcripts, create task lists, and answer
        questions about your notes.

        <br />
        <br />

 Nothing leaves your device!
      </p>

      <div className="ai-card">
        {installed ? (
          <p className="ai-status is-ok">
            <CheckIcon />
            AI model installed
          </p>
        ) : downloading ? (
          <>
            <p className="ai-status">
              Downloading AI model...
            </p>

            <button
              type="button"
              className="text-btn"
              onClick={cancel}
            >
              Cancel download
            </button>
          </>
        ) : (
          <button
            type="button"
            className="ai-download"
            onClick={download}
          >
            Download model
          </button>
        )}

        {error && (
          <p className="step-note" role="alert">
            {error}
          </p>
        )}
      </div>
      <p className="step-note">
        button download Qwen3 0.6B
      </p>
      <p className="step-note">
        You can download other models from Accessibility.
      </p>

      <StepActions
        onBack={onBack}
        onNext={onNext}
        nextLabel={primaryLabel}
        backDisabled={downloading}
      />
    </>
  );
}
