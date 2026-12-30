/**
 * Grades, speeds and picks from @handy-computer/models (the same catalog as
 * src-tauri/src/catalog/catalog.json).
 */
import {
  accuracyGrade,
  bestScore,
  catalog,
  languageIdentity,
  modelMatchesLanguage,
  type CatalogModel,
  type MachineTier,
} from "@handy-computer/models";
import type { GradeLetter } from "@/components/shared/GradeChip";

export type { CatalogModel, MachineTier };

const M = catalog.methodology;

/** Models the package doesn't curate, added to Voca's list. */
const EXTRA_MODELS: Record<string, string> = {
  "whisper-base": "Small and fast, many languages. Makes more mistakes.",
  "whisper-tiny": "Smallest Whisper. Very fast, lowest accuracy.",
};


/** Nava: Persian-only Whisper fine-tune, GGUF build for transcribe-cpp. */
export const NAVA: CatalogModel = {
  id: "nava-q5",
  name: "Nava (Persian)",
  description:
    "Persian (Farsi) only. Writes Persian text without punctuation. Not for other languages.",
  repository: "Nimruz/Nava-ggml",
  revision: "951384a35bede19abe233f2a6fb58b373ac41f79",
  previousRevisions: [],
  license: "mit",
  family: "whisper",
  parameters: "809M",
  languages: ["fa"],
  capabilities: {
    streaming: false,
    translate: false,
    languageDetection: false,
    timestamps: false,
    diarize: false,
  },
  streaming: null,
  translation: null,
  timestampGranularities: [],
  maxAudioSeconds: null,
  longFormStrategy: "chunked-unbounded",
  quant: "Q8_0",
  role: "asr",
  curated: true,
  minEngine: "0.2.4",
  files: {
    Q8_0: {
      filename: "nava-Q8_0.gguf",
      size: 886000000,
      sha256: "d0c0513aa2811e3be10db15751ee16861f7496b2191199e02cef5647fc2307a5",
    },
  },
} as unknown as CatalogModel;

/** Curated speech models. */
export const CURATED_ASR: CatalogModel[] = [
  ...catalog.curatedModels.filter((m) => m.role === "asr"),
  NAVA,
  ...Object.entries(EXTRA_MODELS).flatMap(([id, description]) => {
    const model = catalog.getModel(id);
    return model ? [{ ...model, curated: true, description }] : [];
  }),
];

/** Measurements for models the package doesn't grade yet (Persian Nava: FLEURS 8.7%, grade B). */
const LOCAL_RESULTS: Record<string, Record<string, number>> = {
  "nava-q5": { fa: 8.7 },
};

/** Measured word (or character) error for one language, in percent. */
export const errorFor = (
  model: CatalogModel,
  language: string,
): number | undefined => {
  const code = languageIdentity(language);
  return (
    catalog.data.results[model.id]?.accuracy[code]?.error ??
    LOCAL_RESULTS[model.id]?.[code]
  );
};

export interface Grade {
  letter: GradeLetter;
  /** "A+", "B−"; "—" when the model doesn't speak it, "?" when unmeasured. */
  label: string;
  unsupported?: boolean;
}

/**
 * Max error % per grade (F beyond D). Keep in sync with the package's
 * ACCURACY_CEILINGS, which it doesn't export.
 */
export const GRADE_CEILINGS = { A: 5, B: 10, C: 20, D: 30 } as const;

// The package writes the minus as a hyphen; the design sets a real minus.
const minus = (label: string) => label.replace("-", "−");

export const gradeFor = (model: CatalogModel, language: string): Grade => {
  if (!modelMatchesLanguage(model, language))
    return { letter: "none", label: "—", unsupported: true };
  const grade = catalog.languageAccuracyGrade(model, language);
  if (grade) return { letter: grade.letter, label: minus(grade.label) };
  // Not graded by the package: use Voca's own measurement, if there is one.
  const error = errorFor(model, language);
  return error == null
    ? { letter: "none", label: "?" }
    : gradeForError(error);
};

/** The grade for an error in percent (an average over several languages). */
export const gradeForError = (error: number): Grade => {
  const grade = accuracyGrade(error);
  return { letter: grade.letter, label: minus(grade.label) };
};

/** Seconds after a 30-second dictation, on this machine's tier. */
/**
 * Speed as processing seconds per 30-second dictation. Nava isn't benchmarked
 * yet, so it borrows Whisper Large v3 Turbo's measured speed (same architecture).
 */
const LOCAL_PERFORMANCE: Record<string, { accelerated: number; cpu: number }> = {
  "nava-q5": { accelerated: 3.095, cpu: 1.43 },
};

export const waitFor = (
  model: CatalogModel,
  tier: MachineTier,
): number | undefined => {
  const xrt =
    catalog.data.results[model.id]?.performance[tier] ??
    LOCAL_PERFORMANCE[model.id]?.[tier];
  return xrt ? catalog.data.methodology.dictationSeconds / xrt : undefined;
};

/** Several languages: the geometric mean of their errors. */
export const geoMean = (xs: number[]) =>
  Math.exp(xs.reduce((a, x) => a + Math.log(x), 0) / xs.length);

/** No curated model hears this language well (under 20% errors). */
export const isWeakLanguage = (language: string): boolean => {
  const errors = CURATED_ASR.filter((m) => modelMatchesLanguage(m, language))
    .map((m) => errorFor(m, language))
    .filter((e): e is number => e != null);
  return !errors.length || Math.min(...errors) >= M.maxLanguageErrorPercent;
};

/* ---------------- the picks ---------------- */

/** Recommended, Faster, More accurate: always in this order. */
export type PickRole = "pick" | "faster" | "accurate";
const ROLE_ORDER: PickRole[] = ["pick", "faster", "accurate"];

interface ModelPick {
  model: CatalogModel;
  role: PickRole;
}

// A model the package gives several roles shows the strongest: Recommended,
// then Faster (true against Recommended), then More accurate.
const PACKAGE_ROLES = [
  ["best", "pick"],
  ["fast", "faster"],
  ["accurate", "accurate"],
] as const;

/** The package's picks for these languages, one per model, limited to `offered`. */
export const picksFor = (
  languages: string[],
  offered: (model: CatalogModel) => boolean,
): ModelPick[] => {
  const packagePicks = packageRecommendations(languages, offered);
  // Persian-only users get Nava as the Recommended pick.
  const farsiOnly =
    languages.length > 0 &&
    languages.every((l) => modelMatchesLanguage(NAVA, l));
  if (!farsiOnly || !offered(NAVA)) return packagePicks;
  return [
    { model: NAVA, role: "pick" },
    ...packagePicks.filter(
      (p) => p.role !== "pick" && p.model.id !== NAVA.id,
    ),
  ];
};

const packageRecommendations = (
  languages: string[],
  offered: (model: CatalogModel) => boolean,
): ModelPick[] =>
  catalog
    .recommend(languages)
    .filter((r) => offered(r.model))
    .map((r) => {
      const role = PACKAGE_ROLES.find(([p]) => r.roles.includes(p))?.[1];
      return role ? { model: r.model, role } : null;
    })
    .filter((p): p is ModelPick => p !== null)
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));

/** Usable models for these languages, ordered by the package's overall cost on this tier. */
const rankFor = (
  languages: string[],
  tier: MachineTier,
  models: CatalogModel[],
): Map<string, number> => {
  const scored = models
    .map((model) => {
      if (!languages.every((l) => modelMatchesLanguage(model, l))) return null;
      const errors = languages.map((l) => errorFor(model, l));
      if (errors.some((e) => e == null)) return null;
      const wait = waitFor(model, tier);
      if (wait == null) return null;
      const error = geoMean(errors as number[]);
      const worst = Math.max(...(errors as number[]));
      return {
        model,
        worst,
        cost: bestScore(M, {
          error,
          worstError: worst,
          waitSeconds: wait,
          streaming: model.capabilities.streaming,
        }),
      };
    })
    .filter((s) => s !== null);
  const eligible = scored.filter((s) => s.worst <= M.maxLanguageErrorPercent);
  const pool = (eligible.length ? eligible : scored).sort(
    (a, b) => a.cost - b.cost,
  );
  return new Map(pool.map((s, i) => [s.model.id, i]));
};

/* ---------------- the full list ---------------- */

export interface ModelRow {
  model: CatalogModel;
  /** Its role when it's one of the picks. */
  role: PickRole | null;
  /** Your languages it doesn't speak. */
  missing: string[];
  /** Average error over your languages, when every one is measured. */
  error: number | null;
  wait: number | undefined;
}

interface ModelGroups {
  /** The picks, in order. */
  picks: ModelRow[];
  /** The rest that speak every one of your languages, best value first. */
  others: ModelRow[];
  /** Models missing one of your languages: fewest missing, then accuracy. */
  partial: ModelRow[];
}

export const groupModels = (
  languages: string[],
  tier: MachineTier,
  models: CatalogModel[],
  picks: ModelPick[],
): ModelGroups => {
  const roles = new Map(picks.map((p) => [p.model.id, p.role]));
  const rank = rankFor(languages, tier, models);
  const rows: ModelRow[] = models.map((model) => {
    const errors = languages.map((l) => errorFor(model, l));
    return {
      model,
      role: roles.get(model.id) ?? null,
      missing: languages.filter((l) => !modelMatchesLanguage(model, l)),
      error: errors.every((e) => e != null)
        ? geoMean(errors as number[])
        : null,
      wait: waitFor(model, tier),
    };
  });
  const score = (r: ModelRow) => rank.get(r.model.id) ?? 100 + (r.error ?? 99);
  return {
    picks: picks
      .map((p) => rows.find((r) => r.model.id === p.model.id))
      .filter((r): r is ModelRow => !!r),
    others: rows
      .filter((r) => !r.role && !r.missing.length)
      .sort((a, b) => score(a) - score(b)),
    partial: rows
      .filter((r) => !r.role && r.missing.length)
      .sort(
        (a, b) =>
          a.missing.length - b.missing.length ||
          (a.error ?? 99) - (b.error ?? 99),
      ),
  };
};

/* ---------------- speed on this computer (Try it) ---------------- */

/** Slower than the overall pick's budget; takes under 5 s aren't judged. */
export const isTooSlow = (speechSeconds: number, waitSeconds: number) =>
  speechSeconds >= 5 &&
  speechSeconds / Math.max(waitSeconds, 0.05) <
    M.dictationSeconds / M.overallMaxWaitSeconds;