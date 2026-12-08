import type { MotorBaseline, ReturnTokenPayload } from "../types/telemetry";

/* -------------------------------------------------------------------------- */
/* 1. 16-Bit FNV-1a Checksummed Base64URL Return Token                        */
/* -------------------------------------------------------------------------- */

export function fnv1a16(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const folded = ((hash >>> 16) ^ (hash & 0xffff)) & 0xffff;
  return folded.toString(16).padStart(4, "0");
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(b64url: string): string {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeReturnToken(data: ReturnTokenPayload): string {
  const compact = JSON.stringify({
    v: 1,
    u: data.u,
    c: data.c,
    s: data.s,
    t: data.t,
    m: data.m,
    l: data.l,
  });
  const encoded = toBase64Url(compact);
  const checksum = fnv1a16(encoded);
  return `${encoded}.${checksum}`;
}

export function decodeReturnToken(
  rawToken: string
): { valid: true; payload: ReturnTokenPayload } | { valid: false; error: string } {
  const cleaned = rawToken.trim();
  const parts = cleaned.split(".");
  if (parts.length !== 2) {
    return { valid: false, error: "Invalid return code format (missing checksum separator)." };
  }
  const [encoded, suppliedChecksum] = parts;
  if (!encoded || !/^[0-9a-fA-F]{4}$/.test(suppliedChecksum)) {
    return { valid: false, error: "Malformed checksum in return code." };
  }

  const expected = fnv1a16(encoded);
  if (expected !== suppliedChecksum.toLowerCase()) {
    return {
      valid: false,
      error: "Checksum mismatch — please check that the entire return code was copied accurately.",
    };
  }

  try {
    const json = fromBase64Url(encoded);
    const parsed = JSON.parse(json) as Partial<ReturnTokenPayload>;
    if (
      parsed.v !== 1 ||
      typeof parsed.u !== "string" ||
      parsed.u.length < 4 ||
      typeof parsed.s !== "number" ||
      parsed.s < 0 ||
      parsed.s > 3 ||
      typeof parsed.t !== "number"
    ) {
      return { valid: false, error: "Return code payload failed schema validation." };
    }
    return {
      valid: true,
      payload: {
        v: 1,
        u: parsed.u,
        c: typeof parsed.c === "string" ? parsed.c : "SM-01",
        s: parsed.s,
        t: parsed.t,
        m: typeof parsed.m === "number" ? parsed.m : 35,
        l: typeof parsed.l === "number" ? parsed.l : 0,
      },
    };
  } catch {
    return { valid: false, error: "Unable to decode return code payload." };
  }
}

/* -------------------------------------------------------------------------- */
/* 2. Semi-Global Prefix-Free Typing Alignment DP                             */
/* -------------------------------------------------------------------------- */

export interface TypingScoreResult {
  gross_wpm: number;
  net_wpm: number;
  accuracy_pct: number;
  active_elapsed_ms: number;
  matches: number;
  edits: number;
  aligned_prefix_len: number;
  interkey_median_ms: number;
  backspace_rate: number;
  early_completed: boolean;
}

/**
 * Semi-Global Prefix-Free Typing Alignment DP:
 * - Tracks optimal (edits, -matches) across ALL target prefixes so untyped trailing text costs zero.
 * - Uses (lastKeyMs - firstKeyMs) ONLY on early completion (>= 85% target length + Enter),
 *   else enforces the full 18.0s (18000ms) cap.
 * - net_wpm = ((matches * acc) / 5) / mins, gated at acc >= 0.60.
 */
export function scoreTypingPassage(params: {
  typedText: string;
  targetText: string;
  firstKeyPerfMs: number | null;
  lastKeyPerfMs: number | null;
  submittedEarlyByEnter: boolean;
  interkeyIntervalsMs: number[];
  backspaceCount: number;
  totalKeystrokes: number;
  capMs?: number;
}): TypingScoreResult {
  const capMs = params.capMs ?? 18000;
  const typed = params.typedText.replace(/\s+/g, " ").trim().toLowerCase();
  const target = params.targetText.replace(/\s+/g, " ").trim().toLowerCase();

  const m = typed.length;
  const n = target.length;

  // DP arrays tracking best (edits, matches) across row i
  let prevEdits = new Int32Array(n + 1);
  let prevMatches = new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) {
    prevEdits[j] = j;
    prevMatches[j] = 0;
  }

  for (let i = 1; i <= m; i++) {
    const currEdits = new Int32Array(n + 1);
    const currMatches = new Int32Array(n + 1);
    currEdits[0] = i;
    currMatches[0] = 0;

    const tc = typed.charCodeAt(i - 1);

    for (let j = 1; j <= n; j++) {
      const isMatch = tc === target.charCodeAt(j - 1);

      // Candidate 1: Diagonal (match or substitution)
      let bestE = prevEdits[j - 1] + (isMatch ? 0 : 1);
      let bestM = prevMatches[j - 1] + (isMatch ? 1 : 0);

      // Candidate 2: Insertion in typed text (extra char)
      const insE = prevEdits[j] + 1;
      const insM = prevMatches[j];
      if (insE < bestE || (insE === bestE && insM > bestM)) {
        bestE = insE;
        bestM = insM;
      }

      // Candidate 3: Deletion from target prefix (skipped char)
      const delE = currEdits[j - 1] + 1;
      const delM = currMatches[j - 1];
      if (delE < bestE || (delE === bestE && delM > bestM)) {
        bestE = delE;
        bestM = delM;
      }

      currEdits[j] = bestE;
      currMatches[j] = bestM;
    }

    prevEdits = currEdits;
    prevMatches = currMatches;
  }

  // Semi-global prefix scan: pick minimum (edits, -matches) across ALL j in [0..n]
  let bestEdits = Number.MAX_SAFE_INTEGER;
  let bestMatches = -1;
  let bestPrefixLen = 0;
  for (let j = 0; j <= n; j++) {
    const e = prevEdits[j];
    const mat = prevMatches[j];
    if (e < bestEdits || (e === bestEdits && mat > bestMatches)) {
      bestEdits = e;
      bestMatches = mat;
      bestPrefixLen = j;
    }
  }

  const earlyCompleted =
    params.submittedEarlyByEnter &&
    m >= Math.ceil(0.85 * n) &&
    params.firstKeyPerfMs !== null &&
    params.lastKeyPerfMs !== null &&
    params.lastKeyPerfMs > params.firstKeyPerfMs;

  const activeElapsedMs = earlyCompleted
    ? Math.min(capMs, Math.max(1000, params.lastKeyPerfMs! - params.firstKeyPerfMs!))
    : capMs;

  const mins = activeElapsedMs / 60000;
  const denom = Math.max(1, bestMatches + bestEdits);
  const acc = m === 0 ? 0 : Math.min(1, Math.max(0, bestMatches / denom));

  const grossWpm = m === 0 ? 0 : m / 5 / mins;
  const netWpm = acc >= 0.6 ? (bestMatches * acc) / 5 / mins : 0;

  const validIki = params.interkeyIntervalsMs
    .filter((v) => Number.isFinite(v) && v > 0 && v < 4000)
    .sort((a, b) => a - b);
  const ikiMid = Math.floor(validIki.length / 2);
  const interkeyMedianMs =
    validIki.length === 0
      ? 0
      : validIki.length % 2 === 0
        ? (validIki[ikiMid - 1] + validIki[ikiMid]) / 2
        : validIki[ikiMid];

  const backspaceRate =
    params.totalKeystrokes > 0 ? params.backspaceCount / params.totalKeystrokes : 0;

  return {
    gross_wpm: Number(grossWpm.toFixed(1)),
    net_wpm: Number(netWpm.toFixed(1)),
    accuracy_pct: Number((acc * 100).toFixed(1)),
    active_elapsed_ms: Math.round(activeElapsedMs),
    matches: bestMatches,
    edits: bestEdits,
    aligned_prefix_len: bestPrefixLen,
    interkey_median_ms: Number(interkeyMedianMs.toFixed(1)),
    backspace_rate: Number(backspaceRate.toFixed(4)),
    early_completed: earlyCompleted,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. Damerau-Levenshtein with Denylist Guard                                 */
/* -------------------------------------------------------------------------- */

export function damerauLevenshteinDistance(aRaw: string, bRaw: string): number {
  const a = aRaw.trim().toLowerCase();
  const b = bRaw.trim().toLowerCase();
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const d: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, d[i - 2][j - 2] + 1);
      }
      d[i][j] = val;
    }
  }
  return d[m][n];
}

export function damerauLevenshteinWithDenylist(
  response: string,
  target: string,
  denylist: string[] = [],
  maxEdits = 1
): { matched: boolean; distance: number; typoCorrected: boolean; blockedByDenylist: boolean } {
  const normResp = response.trim().toLowerCase();
  const normTarget = target.trim().toLowerCase();

  if (normResp === normTarget) {
    return { matched: true, distance: 0, typoCorrected: false, blockedByDenylist: false };
  }

  for (const denied of denylist) {
    if (normResp === denied.trim().toLowerCase()) {
      return { matched: false, distance: Infinity, typoCorrected: false, blockedByDenylist: true };
    }
  }

  const dist = damerauLevenshteinDistance(normResp, normTarget);
  const allowed = normTarget.length >= 6 ? maxEdits : Math.min(maxEdits, 1);
  if (dist <= allowed) {
    return { matched: true, distance: dist, typoCorrected: dist > 0, blockedByDenylist: false };
  }
  return { matched: false, distance: dist, typoCorrected: false, blockedByDenylist: false };
}

/* -------------------------------------------------------------------------- */
/* 4. Zero-Safe CVLT Semantic Clustering (R <= 1 Guard)                       */
/* -------------------------------------------------------------------------- */

export function computeCvltClustering(
  recalledCategories: string[],
  itemsPerCategory = 4,
  totalListSize = 16
): { observedClusters: number; expectedChance: number; listBasedIndex: number } {
  const R = recalledCategories.length;
  if (R <= 1) {
    return { observedClusters: 0, expectedChance: 0, listBasedIndex: 0 };
  }

  let observed = 0;
  for (let i = 1; i < R; i++) {
    if (recalledCategories[i] === recalledCategories[i - 1]) {
      observed += 1;
    }
  }

  const expectedChance =
    totalListSize > 1 ? ((R - 1) * (itemsPerCategory - 1)) / (totalListSize - 1) : 0;

  return {
    observedClusters: observed,
    expectedChance: Number(expectedChance.toFixed(3)),
    listBasedIndex: Number((observed - expectedChance).toFixed(3)),
  };
}

/* -------------------------------------------------------------------------- */
/* 5. 4-Way Decomposed d' (Signal Detection Theory, Log-Linear Adjusted)      */
/* -------------------------------------------------------------------------- */

function inverseNormalCdf(p: number): number {
  const clamped = Math.min(0.999999, Math.max(0.000001, p));
  // Beasley-Springer-Moro rational approximation
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
    -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
    -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416,
  ];

  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

export interface DecomposedDPrimeResult {
  dPrimeTotal: number;
  dPrimeSourceListB: number;
  dPrimeSemanticLure: number;
  dPrimeNovelLure: number;
  criterionC: number;
  hitRate: number;
}

export function decomposedDPrime(counts: {
  targetHits: number;
  targetTotal: number;
  listBFa: number;
  listBTotal: number;
  semanticFa: number;
  semanticTotal: number;
  novelFa: number;
  novelTotal: number;
}): DecomposedDPrimeResult {
  // Hautus (1995) log-linear 0.5 adjustment prevents +/- Infinity
  const rate = (k: number, n: number) => (k + 0.5) / (Math.max(0, n) + 1);

  const hr = rate(counts.targetHits, counts.targetTotal);
  const faAll = rate(
    counts.listBFa + counts.semanticFa + counts.novelFa,
    counts.listBTotal + counts.semanticTotal + counts.novelTotal
  );
  const faListB = rate(counts.listBFa, counts.listBTotal);
  const faSemantic = rate(counts.semanticFa, counts.semanticTotal);
  const faNovel = rate(counts.novelFa, counts.novelTotal);

  const zH = inverseNormalCdf(hr);
  const zAll = inverseNormalCdf(faAll);

  return {
    dPrimeTotal: Number((zH - zAll).toFixed(3)),
    dPrimeSourceListB: Number((zH - inverseNormalCdf(faListB)).toFixed(3)),
    dPrimeSemanticLure: Number((zH - inverseNormalCdf(faSemantic)).toFixed(3)),
    dPrimeNovelLure: Number((zH - inverseNormalCdf(faNovel)).toFixed(3)),
    criterionC: Number((-0.5 * (zH + zAll)).toFixed(3)),
    hitRate: Number(hr.toFixed(3)),
  };
}

/* -------------------------------------------------------------------------- */
/* 6. Seconds-Locked (rt_sec = rt_ms / 1000, s = 1.0) Chance-Safe EZ-DDM      */
/* -------------------------------------------------------------------------- */

export interface EzDdmResult {
  drift_v: number;
  boundary_a: number;
  non_decision_t0: number;
  valid: boolean;
}

export function computeEzDdm(
  pcRaw: number,
  meanCorrectRtMs: number,
  varCorrectRtMs2: number,
  chanceFloor = 0.5
): EzDdmResult {
  // Seconds-locked units with s = 1.0
  const s = 1.0;
  const s2 = s * s;
  const mrtSec = meanCorrectRtMs / 1000;
  const vrtSec2 = varCorrectRtMs2 / 1_000_000;

  if (!Number.isFinite(pcRaw) || !Number.isFinite(mrtSec) || !Number.isFinite(vrtSec2)) {
    return { drift_v: 0, boundary_a: 0, non_decision_t0: 0, valid: false };
  }
  if (pcRaw <= chanceFloor + 0.01 || vrtSec2 <= 1e-6 || mrtSec <= 0.05) {
    return { drift_v: 0, boundary_a: 0, non_decision_t0: 0, valid: false };
  }

  const pc = Math.min(0.99, Math.max(chanceFloor + 0.015, pcRaw));
  const L = Math.log(pc / (1 - pc));
  const x = L * (L * pc * pc - L * pc + pc - 0.5) / vrtSec2;
  if (!Number.isFinite(x) || x <= 0) {
    return { drift_v: 0, boundary_a: 0, non_decision_t0: 0, valid: false };
  }

  const v = Math.sign(pc - 0.5) * s * Math.pow(x, 0.25);
  const a = (s2 * L) / v;
  const y = (-v * a) / s2;
  const mdt = (a / (2 * v)) * ((1 - Math.exp(y)) / (1 + Math.exp(y)));
  const t0 = Math.max(0.05, mrtSec - mdt);

  return {
    drift_v: Number(v.toFixed(4)),
    boundary_a: Number(a.toFixed(4)),
    non_decision_t0: Number(t0.toFixed(4)),
    valid: Number.isFinite(v) && Number.isFinite(a) && Number.isFinite(t0),
  };
}

/* -------------------------------------------------------------------------- */
/* 7. Zero-Variance-Safe OLS Regression                                       */
/* -------------------------------------------------------------------------- */

export interface OlsResult {
  intercept: number;
  slope: number;
  r2: number;
}

export function safeOlsRegression(xs: number[], ys: number[]): OlsResult {
  const n = Math.min(xs.length, ys.length);
  if (n === 0) return { intercept: 0, slope: 0, r2: 0 };

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let ssX = 0;
  let ssY = 0;
  let ssXY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    ssX += dx * dx;
    ssY += dy * dy;
    ssXY += dx * dy;
  }

  if (ssX <= 1e-12) {
    return {
      intercept: Number(meanY.toFixed(3)),
      slope: 0,
      r2: 0,
    };
  }

  const slope = ssXY / ssX;
  const intercept = meanY - slope * meanX;
  const r2 = ssY > 1e-12 ? Math.min(1, Math.max(0, (ssXY * ssXY) / (ssX * ssY))) : 0;

  return {
    intercept: Number(intercept.toFixed(3)),
    slope: Number(slope.toFixed(3)),
    r2: Number(r2.toFixed(4)),
  };
}

/* -------------------------------------------------------------------------- */
/* 8. Murphy Brier Decomposition & Untrimmed RT Quantiles                     */
/* -------------------------------------------------------------------------- */

export interface MurphyBrierResult {
  brier: number;
  reliability: number;
  resolution: number;
  uncertainty: number;
}

export function computeMurphyBrier(
  confidencesPct: number[],
  outcomes01: number[],
  bins = 10
): MurphyBrierResult {
  const n = Math.min(confidencesPct.length, outcomes01.length);
  if (n === 0) {
    return { brier: 0, reliability: 0, resolution: 0, uncertainty: 0 };
  }

  const binSumsF = new Array<number>(bins).fill(0);
  const binSumsO = new Array<number>(bins).fill(0);
  const binCounts = new Array<number>(bins).fill(0);

  let brierSum = 0;
  let baseSum = 0;

  for (let i = 0; i < n; i++) {
    const f = Math.min(1, Math.max(0, confidencesPct[i] / 100));
    const o = outcomes01[i] > 0 ? 1 : 0;
    brierSum += (f - o) * (f - o);
    baseSum += o;

    const bIdx = Math.min(bins - 1, Math.floor(f * bins));
    binSumsF[bIdx] += f;
    binSumsO[bIdx] += o;
    binCounts[bIdx] += 1;
  }

  const oBar = baseSum / n;
  let rel = 0;
  let res = 0;
  for (let k = 0; k < bins; k++) {
    if (binCounts[k] === 0) continue;
    const fk = binSumsF[k] / binCounts[k];
    const ok = binSumsO[k] / binCounts[k];
    rel += (binCounts[k] / n) * (fk - ok) * (fk - ok);
    res += (binCounts[k] / n) * (ok - oBar) * (ok - oBar);
  }

  const uncertainty = oBar * (1 - oBar);
  return {
    brier: Number((brierSum / n).toFixed(4)),
    reliability: Number(rel.toFixed(4)),
    resolution: Number(res.toFixed(4)),
    uncertainty: Number(uncertainty.toFixed(4)),
  };
}

export interface RtQuantiles {
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  mean: number;
  sd: number;
  iqr: number;
}

export function computeRtQuantiles(rawRts: number[]): RtQuantiles {
  const sorted = rawRts.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) {
    return { p10: 0, p25: 0, p50: 0, p75: 0, p90: 0, mean: 0, sd: 0, iqr: 0 };
  }

  const quantile = (q: number) => {
    const pos = (n - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  };

  const mean = sorted.reduce((acc, v) => acc + v, 0) / n;
  const variance =
    n > 1 ? sorted.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / (n - 1) : 0;

  const p25 = quantile(0.25);
  const p75 = quantile(0.75);

  return {
    p10: Number(quantile(0.1).toFixed(1)),
    p25: Number(p25.toFixed(1)),
    p50: Number(quantile(0.5).toFixed(1)),
    p75: Number(p75.toFixed(1)),
    p90: Number(quantile(0.9).toFixed(1)),
    mean: Number(mean.toFixed(1)),
    sd: Number(Math.sqrt(variance).toFixed(1)),
    iqr: Number((p75 - p25).toFixed(1)),
  };
}

/* -------------------------------------------------------------------------- */
/* 9. ISO 9241-411 2x2 Factorial Fitts Metrics Calculator                     */
/* -------------------------------------------------------------------------- */

export interface FittsValidObservation {
  cellIndex: number; // 0:(100,20), 1:(100,44), 2:(200,20), 3:(200,44)
  dPx: number;
  wPx: number;
  mtMs: number;
  eX: number; // signed projection error along movement axis (d_x - D); negative = undershoot
  eY: number; // orthogonal scatter
  hit: boolean;
  mdPx: number;
  mdOverChord: number;
}

export const FITTS_CELLS: ReadonlyArray<{ cellIndex: number; dPx: number; wPx: number; label: string }> = [
  { cellIndex: 0, dPx: 100, wPx: 20, label: "D=100, W=20" },
  { cellIndex: 1, dPx: 100, wPx: 44, label: "D=100, W=44" },
  { cellIndex: 2, dPx: 200, wPx: 20, label: "D=200, W=20" },
  { cellIndex: 3, dPx: 200, wPx: 44, label: "D=200, W=44" },
];

export function computeIsoFittsMetrics(
  observations: FittsValidObservation[],
  requeueCount: number
): Partial<MotorBaseline> {
  const cellWe1d: number[] = [];
  const cellSigma2d: number[] = [];
  const cellUndershoot: number[] = [];
  const cellTpNom: number[] = [];
  const cellTpIso: number[] = [];
  const cellIdsIso: number[] = [];
  const cellMeanMts: number[] = [];

  for (const cell of FITTS_CELLS) {
    const group = observations.filter((o) => o.cellIndex === cell.cellIndex);
    const n = group.length;
    if (n === 0) {
      cellWe1d.push(0);
      cellSigma2d.push(0);
      cellUndershoot.push(0);
      continue;
    }

    const meanEx = group.reduce((s, o) => s + o.eX, 0) / n;
    const meanEy = group.reduce((s, o) => s + o.eY, 0) / n;
    const meanMtMs = group.reduce((s, o) => s + o.mtMs, 0) / n;

    // Centroid-centered SD_x and SD_y
    const varX =
      n > 1 ? group.reduce((s, o) => s + (o.eX - meanEx) * (o.eX - meanEx), 0) / (n - 1) : 1;
    const varY =
      n > 1 ? group.reduce((s, o) => s + (o.eY - meanEy) * (o.eY - meanEy), 0) / (n - 1) : 1;

    const sdX = Math.max(0.5, Math.sqrt(varX));
    const sdY = Math.max(0.5, Math.sqrt(varY));

    const we1d = 4.1327 * sdX;
    const sigma2d = Math.sqrt(sdX * sdX + sdY * sdY);
    const dEff = Math.max(12, cell.dPx + meanEx);

    const idNom = Math.log2(cell.dPx / cell.wPx + 1);
    const idIso = Math.log2(dEff / we1d + 1);
    const meanMtSec = Math.max(0.12, meanMtMs / 1000);

    cellWe1d.push(Number(we1d.toFixed(2)));
    cellSigma2d.push(Number(sigma2d.toFixed(2)));
    cellUndershoot.push(Number(meanEx.toFixed(2)));
    cellTpNom.push(idNom / meanMtSec);
    cellTpIso.push(idIso / meanMtSec);
    cellIdsIso.push(idIso);
    cellMeanMts.push(meanMtMs);
  }

  const meanArr = (arr: number[]) =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

  const ols = safeOlsRegression(cellIdsIso, cellMeanMts);
  const totalValid = observations.length;
  const misses = observations.filter((o) => !o.hit).length;
  const meanAbsMdPx =
    totalValid > 0 ? observations.reduce((s, o) => s + Math.abs(o.mdPx), 0) / totalValid : 0;
  const meanMdOverD =
    totalValid > 0 ? observations.reduce((s, o) => s + o.mdOverChord, 0) / totalValid : 0;

  return {
    fitts_nominal_tp_bps: Number(meanArr(cellTpNom).toFixed(3)),
    fitts_iso_tp_1d_bps: Number(meanArr(cellTpIso).toFixed(3)),
    cell_we_1d_px: cellWe1d,
    cell_sigma_2d_px: cellSigma2d,
    cell_undershoot_bias_px: cellUndershoot,
    mean_undershoot_bias_px: Number(meanArr(cellUndershoot).toFixed(2)),
    fitts_intercept_a_ms: Number(ols.intercept.toFixed(1)),
    fitts_slope_b_ms_bit: Number(ols.slope.toFixed(1)),
    baseline_md_px: Number(meanAbsMdPx.toFixed(2)),
    baseline_md_over_d: Number(meanMdOverD.toFixed(4)),
    fitts_miss_rate: totalValid > 0 ? Number((misses / totalValid).toFixed(4)) : 0,
    fitts_requeue_count: requeueCount,
  };
}
