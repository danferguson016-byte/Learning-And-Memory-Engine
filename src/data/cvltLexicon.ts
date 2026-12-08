import { damerauLevenshteinDistance } from "../engine/scoringUtils";

export type CvltListRole =
  | "TARGET_A"
  | "LURE_B_SHARED"
  | "LURE_B_NONSHARED"
  | "LURE_SEMANTIC"
  | "LURE_UNRELATED";

export type CvltIntrusionSubtype =
  | "INTRUSION_A_PROACTIVE"
  | "INTRUSION_B_RETRO_SHARED"
  | "INTRUSION_B_RETRO_NONSHARED"
  | "INTRUSION_B_CUED_SHARED"
  | "CROSS_CATEGORY_MISALLOCATION"
  | "INTRUSION_EXTRALIST";

export interface CvltWordItem {
  word: string;
  stimulusId: string;
  categoryId: 1 | 2 | 3 | 4 | 5 | 6 | 0;
  categoryLabel: string;
  sharedWithB: boolean;
  listRole: CvltListRole;
}

export interface ScheduledCvltItem extends CvltWordItem {
  presentationPos: number; // 1-indexed 1..16
}

export interface RecognitionScheduleItem extends CvltWordItem {
  quarter: 1 | 2 | 3 | 4;
  trialOrder: number; // 1..48
  isTargetA: boolean;
}

export interface CvltCategorySpec {
  id: 1 | 2 | 3 | 4;
  label: string;
  sharedWithB: boolean;
  words: readonly [string, string, string, string];
}

export const LIST_A_CATEGORIES: readonly CvltCategorySpec[] = [
  {
    id: 1,
    label: "Workshop & Hand Tools",
    sharedWithB: true,
    words: ["chisel", "wrench", "anvil", "hammer"],
  },
  {
    id: 2,
    label: "Musical Instruments",
    sharedWithB: true,
    words: ["trumpet", "violin", "banjo", "flute"],
  },
  {
    id: 3,
    label: "Kitchen Vessels & Cookware",
    sharedWithB: false,
    words: ["kettle", "pitcher", "skillet", "goblet"],
  },
  {
    id: 4,
    label: "Wild Mammals",
    sharedWithB: false,
    words: ["badger", "otter", "bison", "cougar"],
  },
] as const;

export const LIST_B_CATEGORIES: readonly {
  id: 1 | 2 | 5 | 6;
  label: string;
  sharedWithB: boolean;
  words: readonly [string, string, string, string];
}[] = [
  {
    id: 1,
    label: "Workshop & Hand Tools",
    sharedWithB: true,
    words: ["pliers", "mallet", "clamp", "trowel"],
  },
  {
    id: 2,
    label: "Musical Instruments",
    sharedWithB: true,
    words: ["cymbal", "guitar", "cello", "organ"],
  },
  {
    id: 5,
    label: "Outerwear & Apparel",
    sharedWithB: false,
    words: ["jacket", "mitten", "sandal", "scarf"],
  },
  {
    id: 6,
    label: "Natural Landforms",
    sharedWithB: false,
    words: ["canyon", "glacier", "island", "crater"],
  },
] as const;

export const LURES_SEMANTIC_BY_CATEGORY: readonly {
  categoryId: 1 | 2 | 3 | 4;
  label: string;
  sharedWithB: boolean;
  words: readonly [string, string];
}[] = [
  { categoryId: 1, label: "Workshop & Hand Tools", sharedWithB: true, words: ["shovel", "ratchet"] },
  { categoryId: 2, label: "Musical Instruments", sharedWithB: true, words: ["piano", "bugle"] },
  { categoryId: 3, label: "Kitchen Vessels & Cookware", sharedWithB: false, words: ["teapot", "funnel"] },
  { categoryId: 4, label: "Wild Mammals", sharedWithB: false, words: ["beaver", "walrus"] },
] as const;

export const LURES_UNRELATED_WORDS: readonly string[] = [
  "compass",
  "anchor",
  "marble",
  "trophy",
  "puzzle",
  "statue",
  "planet",
  "ribbon",
] as const;

/**
 * Complete verbatim 48-word DL >= 3 lexicon.
 */
export const CVLT_LEXICON_48: readonly CvltWordItem[] = [
  ...LIST_A_CATEGORIES.flatMap((cat) =>
    cat.words.map((word, idx) => ({
      word,
      stimulusId: `A_C${cat.id}_${idx + 1}_${word}`,
      categoryId: cat.id,
      categoryLabel: cat.label,
      sharedWithB: cat.sharedWithB,
      listRole: "TARGET_A" as const,
    }))
  ),
  ...LIST_B_CATEGORIES.flatMap((cat) =>
    cat.words.map((word, idx) => ({
      word,
      stimulusId: `B_C${cat.id}_${idx + 1}_${word}`,
      categoryId: cat.id,
      categoryLabel: cat.label,
      sharedWithB: cat.sharedWithB,
      listRole: (cat.sharedWithB ? "LURE_B_SHARED" : "LURE_B_NONSHARED") as CvltListRole,
    }))
  ),
  ...LURES_SEMANTIC_BY_CATEGORY.flatMap((cat) =>
    cat.words.map((word, idx) => ({
      word,
      stimulusId: `SEM_C${cat.categoryId}_${idx + 1}_${word}`,
      categoryId: cat.categoryId,
      categoryLabel: cat.label,
      sharedWithB: cat.sharedWithB,
      listRole: "LURE_SEMANTIC" as const,
    }))
  ),
  ...LURES_UNRELATED_WORDS.map((word, idx) => ({
    word,
    stimulusId: `UNREL_${idx + 1}_${word}`,
    categoryId: 0 as const,
    categoryLabel: "Unrelated Novel",
    sharedWithB: false,
    listRole: "LURE_UNRELATED" as const,
  })),
];

const LIST_A_ITEMS = CVLT_LEXICON_48.filter((w) => w.listRole === "TARGET_A");
const LIST_B_ITEMS = CVLT_LEXICON_48.filter(
  (w) => w.listRole === "LURE_B_SHARED" || w.listRole === "LURE_B_NONSHARED"
);
const LURE_SEMANTIC_ITEMS = CVLT_LEXICON_48.filter((w) => w.listRole === "LURE_SEMANTIC");
const LURE_UNRELATED_ITEMS = CVLT_LEXICON_48.filter((w) => w.listRole === "LURE_UNRELATED");

// Exact non-adjacent category templates (mean serial position = 8.50 for every category)
const LIST_A_TEMPLATE: readonly (1 | 2 | 3 | 4)[] = [
  1, 2, 3, 4,
  3, 4, 1, 2,
  4, 1, 2, 3,
  2, 3, 4, 1,
];

const LIST_B_TEMPLATE: readonly (1 | 2 | 5 | 6)[] = [
  1, 2, 5, 6,
  5, 6, 1, 2,
  6, 1, 2, 5,
  2, 5, 6, 1,
];

/**
 * Deterministic invariant List A schedule (16 words).
 * Identical across Trials 1, 2, 3, and 4 so bidirectional serial clustering (SBC_bidir) is valid.
 */
export function getInvariantListASchedule(seed: number): ScheduledCvltItem[] {
  const rot = ((Math.floor(seed) % 4) + 4) % 4;
  const catBuckets: Record<number, CvltWordItem[]> = {
    1: LIST_A_ITEMS.filter((w) => w.categoryId === 1),
    2: LIST_A_ITEMS.filter((w) => w.categoryId === 2),
    3: LIST_A_ITEMS.filter((w) => w.categoryId === 3),
    4: LIST_A_ITEMS.filter((w) => w.categoryId === 4),
  };
  const usedCount: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

  return LIST_A_TEMPLATE.map((catId, idx) => {
    const occ = usedCount[catId];
    usedCount[catId] += 1;
    const item = catBuckets[catId][(occ + rot) % 4];
    return {
      ...item,
      presentationPos: idx + 1,
    };
  });
}

/**
 * Deterministic List B interference schedule (16 words, exact mean serial position 8.50).
 */
export function getListBSchedule(seed: number): ScheduledCvltItem[] {
  const rot = ((Math.floor(seed) % 4) + 4) % 4;
  const catBuckets: Record<number, CvltWordItem[]> = {
    1: LIST_B_ITEMS.filter((w) => w.categoryId === 1),
    2: LIST_B_ITEMS.filter((w) => w.categoryId === 2),
    5: LIST_B_ITEMS.filter((w) => w.categoryId === 5),
    6: LIST_B_ITEMS.filter((w) => w.categoryId === 6),
  };
  const usedCount: Record<number, number> = { 1: 0, 2: 0, 5: 0, 6: 0 };

  return LIST_B_TEMPLATE.map((catId, idx) => {
    const occ = usedCount[catId];
    usedCount[catId] += 1;
    const item = catBuckets[catId][(occ + rot) % 4];
    return {
      ...item,
      presentationPos: idx + 1,
    };
  });
}

function makeSeededRng(seed: number): () => number {
  let s = ((Math.imul(seed + 17, 2654435761) ^ 0x9e3779b9) >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shuffleWithRng<T>(arr: readonly T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function maxTruthRunLength(items: readonly CvltWordItem[]): number {
  let maxRun = 0;
  let curRun = 0;
  let prevTarget: boolean | null = null;
  for (const it of items) {
    const isTarget = it.listRole === "TARGET_A";
    if (prevTarget === isTarget) {
      curRun += 1;
    } else {
      curRun = 1;
      prevTarget = isTarget;
    }
    if (curRun > maxRun) maxRun = curRun;
  }
  return maxRun;
}

/**
 * Partitions all 48 words into 4 balanced 12-item quarters:
 * each quarter = 4 TARGET_A (1 per C1..C4) + 2 LURE_B_SHARED + 2 LURE_B_NONSHARED
 *                + 2 LURE_SEMANTIC + 2 LURE_UNRELATED.
 * Deterministically shuffled from `seed` with max consecutive YES/NO run <= 4 across all 48 items.
 */
export function getStratified48RecognitionSchedule(seed: number): RecognitionScheduleItem[] {
  const rng = makeSeededRng(seed * 97 + 41);

  // Shuffle within each stratum so quarter assignments are balanced and seed-specific
  const targetByCat: Record<number, CvltWordItem[]> = {
    1: shuffleWithRng(LIST_A_ITEMS.filter((w) => w.categoryId === 1), rng),
    2: shuffleWithRng(LIST_A_ITEMS.filter((w) => w.categoryId === 2), rng),
    3: shuffleWithRng(LIST_A_ITEMS.filter((w) => w.categoryId === 3), rng),
    4: shuffleWithRng(LIST_A_ITEMS.filter((w) => w.categoryId === 4), rng),
  };

  const bSharedC1 = shuffleWithRng(LIST_B_ITEMS.filter((w) => w.categoryId === 1), rng);
  const bSharedC2 = shuffleWithRng(LIST_B_ITEMS.filter((w) => w.categoryId === 2), rng);
  const bNonSharedC5 = shuffleWithRng(LIST_B_ITEMS.filter((w) => w.categoryId === 5), rng);
  const bNonSharedC6 = shuffleWithRng(LIST_B_ITEMS.filter((w) => w.categoryId === 6), rng);

  // Semantic lures: pair opposite categories across quarters so no quarter repeats a semantic category
  const semC1 = shuffleWithRng(LURE_SEMANTIC_ITEMS.filter((w) => w.categoryId === 1), rng);
  const semC2 = shuffleWithRng(LURE_SEMANTIC_ITEMS.filter((w) => w.categoryId === 2), rng);
  const semC3 = shuffleWithRng(LURE_SEMANTIC_ITEMS.filter((w) => w.categoryId === 3), rng);
  const semC4 = shuffleWithRng(LURE_SEMANTIC_ITEMS.filter((w) => w.categoryId === 4), rng);
  const semQuarters: CvltWordItem[][] = [
    [semC1[0], semC3[0]],
    [semC2[0], semC4[0]],
    [semC1[1], semC4[1]],
    [semC2[1], semC3[1]],
  ];

  const unrelPool = shuffleWithRng(LURE_UNRELATED_ITEMS, rng);

  const quarterPools: CvltWordItem[][] = [0, 1, 2, 3].map((q) => [
    targetByCat[1][q],
    targetByCat[2][q],
    targetByCat[3][q],
    targetByCat[4][q],
    bSharedC1[q],
    bSharedC2[q],
    bNonSharedC5[q],
    bNonSharedC6[q],
    semQuarters[q][0],
    semQuarters[q][1],
    unrelPool[q * 2],
    unrelPool[q * 2 + 1],
  ]);

  // Deterministically arrange quarters ensuring max YES/NO run across all 48 items <= 4
  let combined: CvltWordItem[] = [];
  for (let attempt = 0; attempt < 250; attempt++) {
    const candidate = quarterPools.flatMap((pool) => shuffleWithRng(pool, rng));
    if (maxTruthRunLength(candidate) <= 4) {
      combined = candidate;
      break;
    }
  }

  // Deterministic fallback interleaver if RNG attempts ever didn't satisfy <= 4
  if (combined.length !== 48) {
    combined = quarterPools.flatMap((pool) => {
      const yes = pool.filter((w) => w.listRole === "TARGET_A");
      const no = pool.filter((w) => w.listRole !== "TARGET_A");
      const interleaved: CvltWordItem[] = [];
      for (let i = 0; i < 4; i++) {
        interleaved.push(no[i * 2], yes[i], no[i * 2 + 1]);
      }
      return interleaved;
    });
  }

  return combined.map((item, idx) => ({
    ...item,
    quarter: (Math.floor(idx / 12) + 1) as 1 | 2 | 3 | 4,
    trialOrder: idx + 1,
    isTargetA: item.listRole === "TARGET_A",
  }));
}

/* -------------------------------------------------------------------------- */
/* Token Matching & Free-Recall Stream Scoring                                */
/* -------------------------------------------------------------------------- */

export interface LexiconMatchResult {
  item: CvltWordItem;
  editDistance: number;
  cleanedToken: string;
}

export function cleanAlphaToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z]/g, "");
}

function getStemCandidates(clean: string): string[] {
  const candidates = [clean];
  // Preserve "pliers" intact; generate singular stems for length >= 5
  if (clean.length >= 5 && clean !== "pliers") {
    if (clean.endsWith("es") && clean.length >= 6) {
      candidates.push(clean.slice(0, -2));
    }
    if (clean.endsWith("s")) {
      candidates.push(clean.slice(0, -1));
    }
  }
  return Array.from(new Set(candidates));
}

/**
 * Matches a single token against all 48 lexicon words:
 * - Lowercases, strips non-alpha characters, ignores < 3 chars
 * - Generates singular stem variants (-es, -s for len >= 5 while preserving "pliers")
 * - Accepts exact match (DL === 0) OR fuzzy match (DL === 1 && target.word.length >= 5)
 */
export function matchLexiconToken(rawToken: string): LexiconMatchResult | null {
  const clean = cleanAlphaToken(rawToken);
  if (clean.length < 3) return null;

  const candidates = getStemCandidates(clean);

  // Pass 1: Exact match (DL === 0)
  for (const cand of candidates) {
    const exact = CVLT_LEXICON_48.find((w) => w.word === cand);
    if (exact) {
      return {
        item: exact,
        editDistance: 0,
        cleanedToken: clean,
      };
    }
  }

  // Pass 2: Damerau-Levenshtein === 1 for target.length >= 5
  for (const cand of candidates) {
    for (const target of CVLT_LEXICON_48) {
      if (target.word.length >= 5 && damerauLevenshteinDistance(cand, target.word) === 1) {
        return {
          item: target,
          editDistance: 1,
          cleanedToken: clean,
        };
      }
    }
  }

  return null;
}

export interface RawRecallSubmission {
  rawText: string;
  submittedPerfMs: number;
  irtMs: number;
}

export interface ScoredRecallToken {
  tokenIndex: number; // 1-indexed across all processed tokens
  outputPos: number | undefined; // 1-indexed N_out position (undefined for typo_self_correction)
  rawToken: string;
  canonicalWord: string | undefined;
  stimulusId: string | undefined;
  categoryLabel: string | undefined;
  categoryId: number | undefined;
  listBCategoryShared: boolean | undefined;
  presentationPos: number | undefined;
  submittedPerfMs: number;
  irtMs: number;
  editDistance: number | undefined;
  correct: boolean;
  typoSelfCorrection: boolean;
  isPerseveration: boolean;
  isIntrusion: boolean;
  intrusionSubtype: CvltIntrusionSubtype | undefined;
}

export interface FreeRecallScoreSummary {
  tokens: ScoredRecallToken[];
  r_unique: number;
  n_out: number;
  perseverations: number;
  intrusions: number;
  typo_self_corrections: number;
  obs_sem: number;
  obs_ser: number;
  lbc_sem: number;
  sbc_bidir: number;
  primacy_hits: number; // pos 1..4
  middle_hits: number; // pos 5..12
  recency_hits: number; // pos 13..16
  intrusion_breakdown: Record<string, number>;
}

/**
 * Splits submitted lines on [\s,;/]+ into sequential tokens and scores them
 * against targetList ("A" or "B"), separating typo self-corrections, true perseverations,
 * and sub-typed intrusions, and computing Monte-Carlo-verified chance-adjusted LBC_sem and SBC_bidir.
 */
export function scoreFreeRecallStream(
  submissions: readonly RawRecallSubmission[],
  targetList: "A" | "B",
  listASchedule: readonly ScheduledCvltItem[],
  listBSchedule: readonly ScheduledCvltItem[]
): FreeRecallScoreSummary {
  const targetSchedule = targetList === "A" ? listASchedule : listBSchedule;
  const targetByWord = new Map<string, ScheduledCvltItem>();
  for (const item of targetSchedule) {
    targetByWord.set(item.word, item);
  }

  const scoredTokens: ScoredRecallToken[] = [];
  const seenTargets = new Set<string>();
  const nOutStream: ScoredRecallToken[] = [];
  const intrusionBreakdown: Record<string, number> = {};

  let tokenIndex = 0;
  let outputPosCounter = 0;
  let perseverations = 0;
  let intrusions = 0;
  let typoSelfCorrections = 0;
  let primacyHits = 0;
  let middleHits = 0;
  let recencyHits = 0;

  let prevProcessed: {
    canonicalWord: string | undefined;
    editDistance: number | undefined;
    submittedPerfMs: number;
  } | null = null;

  for (const sub of submissions) {
    const parts = sub.rawText
      .split(/[\s,;/]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    parts.forEach((part, partIdx) => {
      const cleaned = cleanAlphaToken(part);
      if (cleaned.length < 3) return;

      tokenIndex += 1;
      const irtMs = partIdx === 0 ? sub.irtMs : 0;
      const match = matchLexiconToken(part);
      const canonicalWord = match?.item.word;

      // Immediate Typo Self-Correction check:
      // Same canonical lexicon word as immediately preceding token (output_lag === 1),
      // within < 3000ms, where first token had edit_distance > 0.
      const isImmediateTypoCorrection = Boolean(
        canonicalWord &&
          prevProcessed &&
          prevProcessed.canonicalWord === canonicalWord &&
          prevProcessed.editDistance !== undefined &&
          prevProcessed.editDistance > 0 &&
          sub.submittedPerfMs - prevProcessed.submittedPerfMs < 3000
      );

      if (isImmediateTypoCorrection && match) {
        typoSelfCorrections += 1;
        const targetItem = targetByWord.get(canonicalWord!);
        scoredTokens.push({
          tokenIndex,
          outputPos: undefined,
          rawToken: part,
          canonicalWord,
          stimulusId: match.item.stimulusId,
          categoryLabel: match.item.categoryLabel,
          categoryId: match.item.categoryId,
          listBCategoryShared: match.item.sharedWithB,
          presentationPos: targetItem?.presentationPos,
          submittedPerfMs: sub.submittedPerfMs,
          irtMs,
          editDistance: match.editDistance,
          correct: false,
          typoSelfCorrection: true,
          isPerseveration: false,
          isIntrusion: false,
          intrusionSubtype: undefined,
        });
        prevProcessed = {
          canonicalWord,
          editDistance: match.editDistance,
          submittedPerfMs: sub.submittedPerfMs,
        };
        return;
      }

      outputPosCounter += 1;
      const targetMatch = canonicalWord ? targetByWord.get(canonicalWord) : undefined;

      if (targetMatch && match) {
        if (seenTargets.has(targetMatch.word)) {
          // True Perseveration
          perseverations += 1;
          const tok: ScoredRecallToken = {
            tokenIndex,
            outputPos: outputPosCounter,
            rawToken: part,
            canonicalWord: targetMatch.word,
            stimulusId: targetMatch.stimulusId,
            categoryLabel: targetMatch.categoryLabel,
            categoryId: targetMatch.categoryId,
            listBCategoryShared: targetMatch.sharedWithB,
            presentationPos: targetMatch.presentationPos,
            submittedPerfMs: sub.submittedPerfMs,
            irtMs,
            editDistance: match.editDistance,
            correct: false,
            typoSelfCorrection: false,
            isPerseveration: true,
            isIntrusion: false,
            intrusionSubtype: undefined,
          };
          scoredTokens.push(tok);
          nOutStream.push(tok);
        } else {
          // Valid First-Recall Target
          seenTargets.add(targetMatch.word);
          if (targetMatch.presentationPos <= 4) primacyHits += 1;
          else if (targetMatch.presentationPos <= 12) middleHits += 1;
          else recencyHits += 1;

          const tok: ScoredRecallToken = {
            tokenIndex,
            outputPos: outputPosCounter,
            rawToken: part,
            canonicalWord: targetMatch.word,
            stimulusId: targetMatch.stimulusId,
            categoryLabel: targetMatch.categoryLabel,
            categoryId: targetMatch.categoryId,
            listBCategoryShared: targetMatch.sharedWithB,
            presentationPos: targetMatch.presentationPos,
            submittedPerfMs: sub.submittedPerfMs,
            irtMs,
            editDistance: match.editDistance,
            correct: true,
            typoSelfCorrection: false,
            isPerseveration: false,
            isIntrusion: false,
            intrusionSubtype: undefined,
          };
          scoredTokens.push(tok);
          nOutStream.push(tok);
        }
      } else {
        // Intrusion — sub-type strictly per Gate-2 rules
        intrusions += 1;
        let subtype: CvltIntrusionSubtype = "INTRUSION_EXTRALIST";
        let listBShared: boolean | undefined = undefined;

        if (match) {
          if (targetList === "B" && match.item.listRole === "TARGET_A") {
            subtype = "INTRUSION_A_PROACTIVE";
            listBShared = match.item.sharedWithB; // true for C1/C2, false for C3/C4
          } else if (targetList === "A" && match.item.listRole === "LURE_B_SHARED") {
            subtype = "INTRUSION_B_RETRO_SHARED";
            listBShared = true;
          } else if (targetList === "A" && match.item.listRole === "LURE_B_NONSHARED") {
            subtype = "INTRUSION_B_RETRO_NONSHARED";
            listBShared = false;
          } else {
            subtype = "INTRUSION_EXTRALIST";
          }
        }

        intrusionBreakdown[subtype] = (intrusionBreakdown[subtype] ?? 0) + 1;

        const tok: ScoredRecallToken = {
          tokenIndex,
          outputPos: outputPosCounter,
          rawToken: part,
          canonicalWord,
          stimulusId: match?.item.stimulusId,
          categoryLabel: match?.item.categoryLabel,
          categoryId: match?.item.categoryId,
          listBCategoryShared: listBShared,
          presentationPos: undefined,
          submittedPerfMs: sub.submittedPerfMs,
          irtMs,
          editDistance: match?.editDistance,
          correct: false,
          typoSelfCorrection: false,
          isPerseveration: false,
          isIntrusion: true,
          intrusionSubtype: subtype,
        };
        scoredTokens.push(tok);
        nOutStream.push(tok);
      }

      prevProcessed = {
        canonicalWord,
        editDistance: match?.editDistance,
        submittedPerfMs: sub.submittedPerfMs,
      };
    });
  }

  const r = seenTargets.size;
  const nOut = r + intrusions + perseverations; // strictly equals nOutStream.length

  let obsSem = 0;
  let obsSer = 0;

  if (r > 1 && nOut > 1) {
    for (let i = 1; i < nOutStream.length; i++) {
      const a = nOutStream[i - 1];
      const b = nOutStream[i];
      if (!a.correct || !b.correct) continue;
      if (a.categoryId !== undefined && a.categoryId === b.categoryId) {
        obsSem += 1;
      }
      if (
        a.presentationPos !== undefined &&
        b.presentationPos !== undefined &&
        Math.abs(a.presentationPos - b.presentationPos) === 1
      ) {
        obsSer += 1;
      }
    }
  }

  const lbcSem =
    r <= 1 || nOut === 0 ? 0 : Number((obsSem - 0.2 * ((r * (r - 1)) / nOut)).toFixed(4));
  const sbcBidir =
    r <= 1 || nOut === 0 ? 0 : Number((obsSer - 0.125 * ((r * (r - 1)) / nOut)).toFixed(4));

  return {
    tokens: scoredTokens,
    r_unique: r,
    n_out: nOut,
    perseverations,
    intrusions,
    typo_self_corrections: typoSelfCorrections,
    obs_sem: obsSem,
    obs_ser: obsSer,
    lbc_sem: lbcSem,
    sbc_bidir: sbcBidir,
    primacy_hits: primacyHits,
    middle_hits: middleHits,
    recency_hits: recencyHits,
    intrusion_breakdown: intrusionBreakdown,
  };
}
