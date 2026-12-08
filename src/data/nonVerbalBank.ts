/**
 * Gate-3 Verified Non-Verbal Retention Buffer Stimulus Bank
 * - Zero English words or pronounceable labels inside active stimuli (protects phonological loop)
 * - Equal-perimeter (P = 240.0 px exact) CPT polygon geometry & 192-trial ISI palindrome scheduler
 * - Exact Kessels (2000) 9-block Corsi coordinates & 24 disjoint crossing-equated sequences
 * - Unified 2D Shepard Confusable-Pair Astroid-Orbital Glyph generator
 */

export interface Point2D {
  x: number;
  y: number;
}

function makeSeededRng(seed: number): () => number {
  let s = ((Math.imul(seed + 31, 2654435761) ^ 0x85ebca6b) >>> 0) || 1;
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

function gaussianRng(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/* -------------------------------------------------------------------------- */
/* 1. Equal-Perimeter (P = 240.0 px exact) CPT Polygon Geometry & Scheduler   */
/* -------------------------------------------------------------------------- */

export type CptGoShapeId = "QUAD_SQUARE" | "QUAD_DIAMOND" | "QUAD_RHOMBUS_V" | "QUAD_RHOMBUS_H";
export type CptNoGoShapeId = "TRI_0" | "TRI_90" | "TRI_180" | "TRI_270";
export type CptShapeId = CptGoShapeId | CptNoGoShapeId;

const HALF_DIAG_QUAD = 60 / Math.SQRT2; // 42.4264 px -> side 60.0 px, P = 240.0 px
const HALF_SIDE_SQUARE = 30.0; // side 60.0 px, P = 240.0 px (45 deg rotation of diamond)
const RHOMBUS_DX = 60 * Math.sin((32 * Math.PI) / 180);
const RHOMBUS_DY = 60 * Math.cos((32 * Math.PI) / 180);
const TRI_CIRCUMRADIUS = 80 / Math.sqrt(3); // side 80.0 px, P = 240.0 px

function buildEquilateralTriangle(rotDeg: number): Point2D[] {
  const pts: Point2D[] = [];
  for (let k = 0; k < 3; k++) {
    const rad = ((rotDeg - 90 + k * 120) * Math.PI) / 180;
    pts.push({
      x: TRI_CIRCUMRADIUS * Math.cos(rad),
      y: TRI_CIRCUMRADIUS * Math.sin(rad),
    });
  }
  return pts;
}

export const CPT_GO_SHAPES: readonly CptGoShapeId[] = [
  "QUAD_SQUARE",
  "QUAD_DIAMOND",
  "QUAD_RHOMBUS_V",
  "QUAD_RHOMBUS_H",
];

export const CPT_NOGO_SHAPES: readonly CptNoGoShapeId[] = [
  "TRI_0",
  "TRI_90",
  "TRI_180",
  "TRI_270",
];

export const CPT_SHAPE_VERTICES: Record<CptShapeId, readonly Point2D[]> = {
  // 4-sided Go quadrilaterals (side = 60.0 px, perimeter = 240.0 px)
  QUAD_SQUARE: [
    { x: -HALF_SIDE_SQUARE, y: -HALF_SIDE_SQUARE },
    { x: HALF_SIDE_SQUARE, y: -HALF_SIDE_SQUARE },
    { x: HALF_SIDE_SQUARE, y: HALF_SIDE_SQUARE },
    { x: -HALF_SIDE_SQUARE, y: HALF_SIDE_SQUARE },
  ],
  QUAD_DIAMOND: [
    { x: 0, y: -HALF_DIAG_QUAD },
    { x: HALF_DIAG_QUAD, y: 0 },
    { x: 0, y: HALF_DIAG_QUAD },
    { x: -HALF_DIAG_QUAD, y: 0 },
  ],
  QUAD_RHOMBUS_V: [
    { x: 0, y: -RHOMBUS_DY },
    { x: RHOMBUS_DX, y: 0 },
    { x: 0, y: RHOMBUS_DY },
    { x: -RHOMBUS_DX, y: 0 },
  ],
  QUAD_RHOMBUS_H: [
    { x: 0, y: -RHOMBUS_DX },
    { x: RHOMBUS_DY, y: 0 },
    { x: 0, y: RHOMBUS_DX },
    { x: -RHOMBUS_DY, y: 0 },
  ],
  // 3-sided No-Go equilateral triangles (side = 80.0 px, perimeter = 240.0 px)
  TRI_0: buildEquilateralTriangle(0),
  TRI_90: buildEquilateralTriangle(90),
  TRI_180: buildEquilateralTriangle(180),
  TRI_270: buildEquilateralTriangle(270),
};

export type CptIsiRegime = "FAST" | "SLOW";

export const CPT_ISI_PALINDROME: readonly CptIsiRegime[] = [
  "FAST",
  "SLOW",
  "SLOW",
  "FAST",
  "FAST",
  "SLOW",
  "SLOW",
  "FAST",
] as const;

export const CPT_SHAPE_DURATION_MS = 250;
export const CPT_ISI_CONFIG: Record<
  CptIsiRegime,
  { isiBlankMs: number; soaMs: number; censoringHorizonMs: number }
> = {
  FAST: { isiBlankMs: 900, soaMs: 1150, censoringHorizonMs: 1270 },
  SLOW: { isiBlankMs: 2000, soaMs: 2250, censoringHorizonMs: 2370 },
};

export interface CptScheduledTrial {
  scheduleIndex: number; // 0..195 (4 burn-in + 192 scored)
  scoredTrialIndex: number | null; // 1..192 for scored trials, null for burn-in
  subBlock: number; // 0 for burn-in, 1..8 for scored
  isBurnIn: boolean;
  isGo: boolean;
  shapeId: CptShapeId;
  isiRegime: CptIsiRegime;
  soaMs: number;
  isiBlankMs: number;
  censoringHorizonMs: number;
  goRunLength: number; // 1..k on Go trials, k on No-Go trials
  jitterX: number; // +-14 px around (440, 260)
  jitterY: number;
  triggersInterruptionAfter: 1 | 2 | null; // 1 after scored trial 48, 2 after scored trial 144
  postInterruptionLagIndex: 1 | 2 | 3 | 4 | undefined; // tagged on scored trials 49..52 & 145..148
}

/**
 * Builds the 4 burn-in + 192 scored CPT trial schedule following the exact
 * ["FAST","SLOW","SLOW","FAST","FAST","SLOW","SLOW","FAST"] palindrome and
 * 6-run set k in [1, 1, 2, 3, 4, 7] per 24-trial sub-block.
 */
export function buildCptSchedule(seed: number): CptScheduledTrial[] {
  const rng = makeSeededRng(seed * 131 + 7);
  const trials: CptScheduledTrial[] = [];

  const jitter = () => Number(((rng() * 2 - 1) * 14).toFixed(1));
  let goPickIdx = 0;
  let noGoPickIdx = 0;
  let goDeck = shuffleWithRng(CPT_GO_SHAPES, rng);
  let noGoDeck = shuffleWithRng(CPT_NOGO_SHAPES, rng);

  const nextGoShape = (): CptGoShapeId => {
    if (goPickIdx >= goDeck.length) {
      goDeck = shuffleWithRng(CPT_GO_SHAPES, rng);
      goPickIdx = 0;
    }
    return goDeck[goPickIdx++];
  };

  const nextNoGoShape = (): CptNoGoShapeId => {
    if (noGoPickIdx >= noGoDeck.length) {
      noGoDeck = shuffleWithRng(CPT_NOGO_SHAPES, rng);
      noGoPickIdx = 0;
    }
    return noGoDeck[noGoPickIdx++];
  };

  // 4 warm-up burn-in trials (3 Go + 1 No-Go, FAST ISI)
  const burnInPattern: Array<{ isGo: boolean; runLen: number }> = [
    { isGo: true, runLen: 1 },
    { isGo: true, runLen: 2 },
    { isGo: false, runLen: 2 },
    { isGo: true, runLen: 1 },
  ];

  burnInPattern.forEach((b) => {
    const cfg = CPT_ISI_CONFIG.FAST;
    trials.push({
      scheduleIndex: trials.length,
      scoredTrialIndex: null,
      subBlock: 0,
      isBurnIn: true,
      isGo: b.isGo,
      shapeId: b.isGo ? nextGoShape() : nextNoGoShape(),
      isiRegime: "FAST",
      soaMs: cfg.soaMs,
      isiBlankMs: cfg.isiBlankMs,
      censoringHorizonMs: cfg.censoringHorizonMs,
      goRunLength: b.runLen,
      jitterX: jitter(),
      jitterY: jitter(),
      triggersInterruptionAfter: null,
      postInterruptionLagIndex: undefined,
    });
  });

  // 8 sub-blocks x 24 scored trials = 192 scored trials (144 Go / 48 No-Go)
  const runTemplate = [1, 1, 2, 3, 4, 7] as const;
  let scoredCounter = 0;

  for (let sb = 0; sb < 8; sb++) {
    const regime = CPT_ISI_PALINDROME[sb];
    const cfg = CPT_ISI_CONFIG[regime];
    const shuffledRuns = shuffleWithRng(runTemplate, rng);

    for (const k of shuffledRuns) {
      for (let g = 1; g <= k; g++) {
        scoredCounter += 1;
        const postLag =
          scoredCounter >= 49 && scoredCounter <= 52
            ? ((scoredCounter - 48) as 1 | 2 | 3 | 4)
            : scoredCounter >= 145 && scoredCounter <= 148
              ? ((scoredCounter - 144) as 1 | 2 | 3 | 4)
              : undefined;

        trials.push({
          scheduleIndex: trials.length,
          scoredTrialIndex: scoredCounter,
          subBlock: sb + 1,
          isBurnIn: false,
          isGo: true,
          shapeId: nextGoShape(),
          isiRegime: regime,
          soaMs: cfg.soaMs,
          isiBlankMs: cfg.isiBlankMs,
          censoringHorizonMs: cfg.censoringHorizonMs,
          goRunLength: g,
          jitterX: jitter(),
          jitterY: jitter(),
          triggersInterruptionAfter: scoredCounter === 48 ? 1 : scoredCounter === 144 ? 2 : null,
          postInterruptionLagIndex: postLag,
        });
      }

      // 1 No-Go equilateral triangle terminating the run of length k
      scoredCounter += 1;
      const postLag =
        scoredCounter >= 49 && scoredCounter <= 52
          ? ((scoredCounter - 48) as 1 | 2 | 3 | 4)
          : scoredCounter >= 145 && scoredCounter <= 148
            ? ((scoredCounter - 144) as 1 | 2 | 3 | 4)
            : undefined;

      trials.push({
        scheduleIndex: trials.length,
        scoredTrialIndex: scoredCounter,
        subBlock: sb + 1,
        isBurnIn: false,
        isGo: false,
        shapeId: nextNoGoShape(),
        isiRegime: regime,
        soaMs: cfg.soaMs,
        isiBlankMs: cfg.isiBlankMs,
        censoringHorizonMs: cfg.censoringHorizonMs,
        goRunLength: k,
        jitterX: jitter(),
        jitterY: jitter(),
        triggersInterruptionAfter: scoredCounter === 48 ? 1 : scoredCounter === 144 ? 2 : null,
        postInterruptionLagIndex: postLag,
      });
    }
  }

  return trials;
}

export function drawCptPolygon(
  ctx: CanvasRenderingContext2D,
  shapeId: CptShapeId,
  cx: number,
  cy: number,
  strokeStyle: string
): void {
  const verts = CPT_SHAPE_VERTICES[shapeId];
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(verts[0].x, verts[0].y);
  for (let i = 1; i < verts.length; i++) {
    ctx.lineTo(verts[i].x, verts[i].y);
  }
  ctx.closePath();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 3.5;
  ctx.lineJoin = "miter";
  ctx.miterLimit = 10;
  ctx.stroke();
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 2. Exact Kessels (2000) 9-Block Corsi Coordinates & 24 Disjoint Sequences  */
/* -------------------------------------------------------------------------- */

export const CORSI_BLOCK_SIZE = 54;

export const CORSI_CENTERS: readonly (readonly [number, number])[] = [
  [482.5, 403.75],
  [257.5, 381.25],
  [595.0, 325.0],
  [347.5, 302.5],
  [505.0, 257.5],
  [628.75, 190.0],
  [223.75, 167.5],
  [358.75, 100.0],
  [493.75, 122.5],
] as const;

export const CORSI_FORWARD: Readonly<Record<number, readonly [readonly number[], readonly number[]]>> = {
  3: [
    [1, 8, 7],
    [8, 2, 3],
  ],
  4: [
    [0, 4, 5, 1],
    [1, 4, 8, 6],
  ],
  5: [
    [4, 0, 8, 5, 1],
    [8, 6, 7, 5, 0],
  ],
  6: [
    [8, 3, 5, 0, 7, 6],
    [4, 6, 3, 2, 8, 0],
  ],
  7: [
    [0, 8, 2, 5, 7, 1, 4],
    [2, 6, 4, 0, 7, 8, 5],
  ],
  8: [
    [6, 0, 7, 8, 1, 4, 5, 2],
    [4, 8, 5, 6, 3, 0, 7, 1],
  ],
};

export const CORSI_BACKWARD: Readonly<Record<number, readonly [readonly number[], readonly number[]]>> = {
  2: [
    [3, 2],
    [0, 5],
  ],
  3: [
    [3, 7, 5],
    [4, 0, 7],
  ],
  4: [
    [5, 2, 1, 0],
    [0, 4, 7, 2],
  ],
  5: [
    [3, 2, 0, 7, 5],
    [1, 4, 8, 5, 6],
  ],
  6: [
    [2, 6, 1, 8, 4, 3],
    [1, 2, 0, 7, 6, 8],
  ],
  7: [
    [0, 6, 7, 2, 8, 5, 3],
    [1, 0, 3, 8, 4, 6, 5],
  ],
};

export const CORSI_DEMO_FORWARD: readonly number[] = [3, 7];
export const CORSI_DEMO_BACKWARD: readonly number[] = [4, 1];

/* -------------------------------------------------------------------------- */
/* 3. Unified 2D Shepard Confusable-Pair Astroid-Orbital Glyph Generator      */
/* -------------------------------------------------------------------------- */

export type GlyphFamilyId = "B1" | "B2" | "I1" | "I2";
export type GlyphPairCondition = "BLOCKED_PAIR" | "INTERLEAVED_PAIR";
export type DockPosition = "TOP" | "RIGHT" | "BOTTOM" | "LEFT";

export interface GlyphExemplarParams {
  stimulusId: string;
  familyId: GlyphFamilyId;
  pairCondition: GlyphPairCondition;
  siblingFamilyId: GlyphFamilyId;
  u: number;
  v: number;
  globalRotationRad: number;
  nuisanceTicks: 0 | 5 | 6 | 7;
  isEffortAnchor: boolean;
}

export interface GlyphStudyTrial extends GlyphExemplarParams {
  studyIndex: number; // 1..24
  halfIndex: 1 | 2; // 1 = first 12 trials, 2 = second 12 trials
  halfCondition: GlyphPairCondition;
}

export interface GlyphTransferTrial extends GlyphExemplarParams {
  transferIndex: number; // 1..18
}

export interface GlyphInductionSchedule {
  centroids: Record<GlyphFamilyId, { u: number; v: number; angleRad: number }>;
  dockMapping: Record<DockPosition, GlyphFamilyId>;
  familyToDock: Record<GlyphFamilyId, DockPosition>;
  firstStudyHalf: GlyphPairCondition;
  secondStudyHalf: GlyphPairCondition;
  studyTrials: GlyphStudyTrial[];
  transferTrials: GlyphTransferTrial[];
}

export const GLYPH_DOCK_COORDS: Record<DockPosition, Point2D> = {
  // Symmetric 90-degree Equal-Chord Diamond (chord = 180.0 px from center (440, 260))
  TOP: { x: 440, y: 80 },
  RIGHT: { x: 620, y: 260 },
  BOTTOM: { x: 440, y: 440 },
  LEFT: { x: 260, y: 260 },
};

const FAMILY_SIBLING: Record<GlyphFamilyId, GlyphFamilyId> = {
  B1: "B2",
  B2: "B1",
  I1: "I2",
  I2: "I1",
};

const FAMILY_CONDITION: Record<GlyphFamilyId, GlyphPairCondition> = {
  B1: "BLOCKED_PAIR",
  B2: "BLOCKED_PAIR",
  I1: "INTERLEAVED_PAIR",
  I2: "INTERLEAVED_PAIR",
};

export function buildGlyphInductionSchedule(seed: number): GlyphInductionSchedule {
  const rng = makeSeededRng(seed * 251 + 19);
  const baseRot = (seed % 4) * (Math.PI / 4);
  const deg = Math.PI / 180;

  const centroidAngles: Record<GlyphFamilyId, number> = {
    B1: baseRot + 18 * deg,
    B2: baseRot - 18 * deg,
    I1: baseRot + 162 * deg,
    I2: baseRot - 162 * deg,
  };

  const centroids: Record<GlyphFamilyId, { u: number; v: number; angleRad: number }> = {
    B1: {
      u: Math.cos(centroidAngles.B1),
      v: Math.sin(centroidAngles.B1),
      angleRad: centroidAngles.B1,
    },
    B2: {
      u: Math.cos(centroidAngles.B2),
      v: Math.sin(centroidAngles.B2),
      angleRad: centroidAngles.B2,
    },
    I1: {
      u: Math.cos(centroidAngles.I1),
      v: Math.sin(centroidAngles.I1),
      angleRad: centroidAngles.I1,
    },
    I2: {
      u: Math.cos(centroidAngles.I2),
      v: Math.sin(centroidAngles.I2),
      angleRad: centroidAngles.I2,
    },
  };

  const allFamilies: GlyphFamilyId[] = ["B1", "B2", "I1", "I2"];

  const nearestFamily = (u: number, v: number): GlyphFamilyId => {
    let best: GlyphFamilyId = "B1";
    let bestDist = Infinity;
    for (const fam of allFamilies) {
      const c = centroids[fam];
      const d = Math.hypot(u - c.u, v - c.v);
      if (d < bestDist) {
        bestDist = d;
        best = fam;
      }
    }
    return best;
  };

  const sampleExemplar = (
    familyId: GlyphFamilyId,
    tag: string,
    isEffortAnchor: boolean
  ): GlyphExemplarParams => {
    const c = centroids[familyId];
    let u = c.u;
    let v = c.v;

    if (!isEffortAnchor) {
      for (let attempt = 0; attempt < 60; attempt++) {
        const candU = c.u + gaussianRng(rng) * 0.2;
        const candV = c.v + gaussianRng(rng) * 0.2;
        if (nearestFamily(candU, candV) === familyId) {
          u = candU;
          v = candV;
          break;
        }
      }
    }

    const tickOptions: readonly (5 | 6 | 7)[] = [5, 6, 7];
    const nuisanceTicks = tickOptions[Math.floor(rng() * 3)];

    return {
      stimulusId: `${tag}_${familyId}`,
      familyId,
      pairCondition: FAMILY_CONDITION[familyId],
      siblingFamilyId: FAMILY_SIBLING[familyId],
      u: Number(u.toFixed(4)),
      v: Number(v.toFixed(4)),
      globalRotationRad: 0, // upright: no random rotation
      nuisanceTicks: 0, // no decoy outer ticks
      isEffortAnchor,
    };
  };

  // Permute dock assignment deterministically by seed
  const docks: DockPosition[] = ["TOP", "RIGHT", "BOTTOM", "LEFT"];
  const permFams = shuffleWithRng(allFamilies, rng);
  const dockMapping = {
    TOP: permFams[0],
    RIGHT: permFams[1],
    BOTTOM: permFams[2],
    LEFT: permFams[3],
  } as Record<DockPosition, GlyphFamilyId>;

  const familyToDock = {} as Record<GlyphFamilyId, DockPosition>;
  for (const d of docks) {
    familyToDock[dockMapping[d]] = d;
  }

  // Blocked half: 6 B1 -> 6 B2
  const blockedSeq: GlyphFamilyId[] = [
    "B1", "B1", "B1", "B1", "B1", "B1",
    "B2", "B2", "B2", "B2", "B2", "B2",
  ];

  // Interleaved half: 6 I1 & 6 I2 with max consecutive run <= 2
  let interleavedSeq: GlyphFamilyId[] = [
    "I1", "I2", "I1", "I2", "I2", "I1",
    "I2", "I1", "I1", "I2", "I1", "I2",
  ];
  for (let attempt = 0; attempt < 100; attempt++) {
    const cand = shuffleWithRng<GlyphFamilyId>(
      ["I1", "I1", "I1", "I1", "I1", "I1", "I2", "I2", "I2", "I2", "I2", "I2"],
      rng
    );
    let maxRun = 1;
    let cur = 1;
    for (let i = 1; i < cand.length; i++) {
      if (cand[i] === cand[i - 1]) {
        cur += 1;
        if (cur > maxRun) maxRun = cur;
      } else {
        cur = 1;
      }
    }
    if (maxRun <= 2) {
      interleavedSeq = cand;
      break;
    }
  }

  const blockedFirst = seed % 2 === 0;
  const firstStudyHalf: GlyphPairCondition = blockedFirst ? "BLOCKED_PAIR" : "INTERLEAVED_PAIR";
  const secondStudyHalf: GlyphPairCondition = blockedFirst ? "INTERLEAVED_PAIR" : "BLOCKED_PAIR";

  const firstSeq = blockedFirst ? blockedSeq : interleavedSeq;
  const secondSeq = blockedFirst ? interleavedSeq : blockedSeq;

  const studyTrials: GlyphStudyTrial[] = [
    ...firstSeq.map((fam, idx) => ({
      ...sampleExemplar(fam, `STU_H1_${idx + 1}`, false),
      studyIndex: idx + 1,
      halfIndex: 1 as const,
      halfCondition: firstStudyHalf,
    })),
    ...secondSeq.map((fam, idx) => ({
      ...sampleExemplar(fam, `STU_H2_${idx + 1}`, false),
      studyIndex: idx + 13,
      halfIndex: 2 as const,
      halfCondition: secondStudyHalf,
    })),
  ];

  // 18 Zero-Feedback Transfer trials: 16 Novel (4 per family) + 2 Effort Anchors (0.0 noise)
  const rawTransfer: GlyphExemplarParams[] = [
    ...Array.from({ length: 4 }, (_, k) => sampleExemplar("B1", `TRF_N_${k + 1}`, false)),
    ...Array.from({ length: 4 }, (_, k) => sampleExemplar("B2", `TRF_N_${k + 1}`, false)),
    ...Array.from({ length: 4 }, (_, k) => sampleExemplar("I1", `TRF_N_${k + 1}`, false)),
    ...Array.from({ length: 4 }, (_, k) => sampleExemplar("I2", `TRF_N_${k + 1}`, false)),
    sampleExemplar(seed % 2 === 0 ? "B1" : "B2", "TRF_ANCHOR_B", true),
    sampleExemplar(seed % 2 === 0 ? "I1" : "I2", "TRF_ANCHOR_I", true),
  ];

  const transferTrials: GlyphTransferTrial[] = shuffleWithRng(rawTransfer, rng).map(
    (ex, idx) => ({
      ...ex,
      transferIndex: idx + 1,
    })
  );

  return {
    centroids,
    dockMapping,
    familyToDock,
    firstStudyHalf,
    secondStudyHalf,
    studyTrials,
    transferTrials,
  };
}

/**
 * Renders a continuous non-verbal Astroid-Orbital Geometric Figure onto a 2D Canvas.
 * - `u` modulates 4-fold inner curve pinch vs. rounded superellipse swell + core proportion
 * - `v` modulates dual satellite radial offset & phase relative to the directional anchor notch
 * - `globalRotationRad` removes fixed-orientation shortcuts
 * - `nuisanceTicks` in {5, 6, 7} adds irrelevant outer ticks preventing counting shortcuts
 */
export function drawAstroidOrbitalGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  params: { u: number; v: number; globalRotationRad: number; nuisanceTicks: 0 | 5 | 6 | 7 },
  palette: { stroke: string; accent: string; muted: string; fill: string }
): void {
  const uNorm = Math.max(-1.4, Math.min(1.4, params.u));
  const vNorm = Math.max(-1.4, Math.min(1.4, params.v));

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(params.globalRotationRad);

  // Outer dashed orbital frame + nuisance ticks {5, 6, 7}
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.strokeStyle = palette.muted;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  for (let k = 0; k < params.nuisanceTicks; k++) {
    const a = (k * Math.PI * 2) / params.nuisanceTicks;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (radius - 3.5), Math.sin(a) * (radius - 3.5));
    ctx.lineTo(Math.cos(a) * (radius + 3.5), Math.sin(a) * (radius + 3.5));
    ctx.strokeStyle = palette.muted;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Primary directional anchor notch on outer ring (angle 0 in local frame)
  ctx.beginPath();
  ctx.moveTo(radius - 7, -4);
  ctx.lineTo(radius + 1, 0);
  ctx.lineTo(radius - 7, 4);
  ctx.closePath();
  ctx.fillStyle = palette.stroke;
  ctx.fill();

  // Continuous 4-fold inner Astroid-Superellipse curve modulated by `u`
  // u < 0 => pinched inward star-astroid; u > 0 => rounded outward cushion
  const pinchDepth = 0.24 - uNorm * 0.16; // ~0.04 (swollen) to ~0.46 (pinched)
  const coreRadius = radius * (0.56 + uNorm * 0.06);

  ctx.beginPath();
  const steps = 96;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const r = coreRadius * (1 + pinchDepth * Math.cos(4 * t));
    const px = r * Math.cos(t);
    const py = r * Math.sin(t);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = palette.fill;
  ctx.fill();
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Inner crossbar echo scaled by u
  const innerBar = radius * (0.19 + (uNorm + 1.4) * 0.06);
  ctx.beginPath();
  ctx.moveTo(-innerBar, 0);
  ctx.lineTo(innerBar, 0);
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Dual orbital satellites modulated continuously by `v` (phase angle + radial offset)
  const satPhase1 = 0.65 + vNorm * 0.62; // radians relative to anchor notch
  const satPhase2 = Math.PI + satPhase1 * 0.78;
  const satRad1 = radius * (0.74 + vNorm * 0.1);
  const satRad2 = radius * (0.74 - vNorm * 0.08);
  const satSize1 = Math.max(3.5, radius * 0.115);
  const satSize2 = Math.max(2.8, radius * 0.085);

  const s1x = Math.cos(satPhase1) * satRad1;
  const s1y = Math.sin(satPhase1) * satRad1;
  const s2x = Math.cos(satPhase2) * satRad2;
  const s2y = Math.sin(satPhase2) * satRad2;

  // Tether chord connecting primary satellite to center
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(s1x, s1y);
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Primary solid satellite node
  ctx.beginPath();
  ctx.arc(s1x, s1y, satSize1, 0, Math.PI * 2);
  ctx.fillStyle = palette.accent;
  ctx.fill();

  // Secondary hollow satellite node
  ctx.beginPath();
  ctx.arc(s2x, s2y, satSize2, 0, Math.PI * 2);
  ctx.fillStyle = palette.fill;
  ctx.fill();
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.restore();
}
