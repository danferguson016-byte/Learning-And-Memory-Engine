import type { TrialRecord } from "../types/telemetry";

/* -------------------------------------------------------------------------- */
/* Seeded Deterministic PRNG Helpers                                          */
/* -------------------------------------------------------------------------- */

function makeSeededRng(seed: number): () => number {
  let s = ((Math.imul(seed + 97, 2654435761) ^ 0x9e3779b9) >>> 0) || 1;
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

/* -------------------------------------------------------------------------- */
/* PART 7A: Equated 5-Paragraph Expository Passage & 6 4AFC Questions         */
/* (Exact 60 words, 3 sentences, 99 syllables, FK_Grade = 11.68 per paragraph)*/
/* -------------------------------------------------------------------------- */

export interface ReadingParagraphSpec {
  id: "P1" | "P2" | "P3" | "P4" | "P5";
  index: number; // 0..4
  column: "LEFT" | "RIGHT";
  wordCount: 60;
  sentences: 3;
  syllables: 99;
  fkGrade: 11.68;
  text: string;
}

export const STAGE7A_PASSAGE_TITLE =
  "Subterranean Aqueducts, Wind-Tower Cellars & Radiative Ice Chambers";

export const STAGE7A_PARAGRAPHS: readonly ReadingParagraphSpec[] = [
  {
    id: "P1",
    index: 0,
    column: "LEFT",
    wordCount: 60,
    sentences: 3,
    syllables: 99,
    fkGrade: 11.68,
    text: "Across dry mountain basins, early builders carved buried channels that carried snowmelt over thirty miles without surface pumps or open sunlight. Workers sank stone access shafts at regular spacing to hoist loose gravel upward and draw fresh air deep underground. By grading tunnel floors at gentle slopes, crews prevented rapid erosion while guiding clean water toward distant walled valley orchards.",
  },
  {
    id: "P2",
    index: 1,
    column: "LEFT",
    wordCount: 60,
    sentences: 3,
    syllables: 99,
    fkGrade: 11.68,
    text: "Unlike exposed canals baked by desert sun, thick bedrock layers buffered seasonal warmth across those shaded conduits throughout blazing summer weather. Water reaching village outlets emerged near twelve degrees Celsius even when midday desert temperatures climbed past forty degrees outside. Settlements routed streams beneath stone cellars first, where rising cool air vented through tall wind towers to chill upper chambers.",
  },
  {
    id: "P3",
    index: 2,
    column: "LEFT",
    wordCount: 60,
    sentences: 3,
    syllables: 99,
    fkGrade: 11.68,
    text: "Winter storage required a reverse thermal method inside massive domed ice chambers constructed directly beside those shaded village outlet basins. On cloudless winter evenings, masons flooded broad shallow ponds less than ten centimeters deep behind tall southern mudbrick shadow barriers. Clear dry night skies allowed stored pond warmth to radiate upward, freezing thin surface ice sheets even above zero degrees.",
  },
  {
    id: "P4",
    index: 3,
    column: "RIGHT",
    wordCount: 60,
    sentences: 3,
    syllables: 99,
    fkGrade: 11.68,
    text: "Before morning sunlight warmed the basin floor, crews harvested those brittle ice plates and packed alternating layers with dry woven straw. Because trapped air pockets inside fibrous straw resist inward heat transfer, stored ice reserves survived nearly seven full summer months. A narrow bottom drain pipe steadily carried trace meltwater outward so pooled liquid never accelerated melting across lower tiers.",
  },
  {
    id: "P5",
    index: 4,
    column: "RIGHT",
    wordCount: 60,
    sentences: 3,
    syllables: 99,
    fkGrade: 11.68,
    text: "Modern passive cooling designers still study how those linked civic networks balanced gentle flow, night sky cooling, and porous straw shields. Yet the entire system turned fragile whenever rapid town growth lowered hillside springs or heavy carts compacted protective topsoil overhead. Once mountain water dropped below intake sills, both summer room cooling and winter ice harvests failed across whole districts.",
  },
] as const;

export type OptionLetter = "A" | "B" | "C" | "D";

export interface ReadingQuestionSpec {
  id: "R_Q1" | "R_Q2" | "R_Q3" | "R_Q4" | "R_Q5" | "R_Q6";
  category: "LITERAL_DETAIL" | "CROSS_PARAGRAPH_SYNTHESIS";
  targetParagraphs: string;
  question: string;
  options: Record<OptionLetter, string>;
  correctOption: OptionLetter;
}

export const STAGE7A_QUESTIONS: readonly ReadingQuestionSpec[] = [
  {
    id: "R_Q1",
    category: "LITERAL_DETAIL",
    targetParagraphs: "P1",
    question:
      "According to the passage, what dual purpose did the evenly spaced vertical stone access shafts serve along the buried channels?",
    options: {
      A: "Collecting winter storm runoff from dry hillsides while filtering fine clay silt before orchard delivery.",
      B: "Hoisting loose excavated gravel upward during construction while drawing fresh ventilation air deep underground.",
      C: "Housing wooden mechanical paddle pumps while supporting vaulted stone bridges across wide desert ravines.",
      D: "Measuring seasonal snowmelt velocity while diverting excess floodwater away from terraced valley settlements.",
    },
    correctOption: "B",
  },
  {
    id: "R_Q2",
    category: "LITERAL_DETAIL",
    targetParagraphs: "P3",
    question:
      "How did masons configure the winter freezing ponds constructed beside the village outlet basins?",
    options: {
      A: "Deep circular stone cisterns excavated beneath shaded north-facing limestone cliffs to trap dense cold air.",
      B: "Elevated wooden troughs mounted atop tall mudbrick towers to maximize dry nighttime wind evaporation.",
      C: "Narrow stepped gravel trenches lined with woven straw mats to prevent seepage into surrounding bedrock.",
      D: "Broad shallow ponds under ten centimeters deep positioned behind tall southern mudbrick shadow barriers.",
    },
    correctOption: "D",
  },
  {
    id: "R_Q3",
    category: "LITERAL_DETAIL",
    targetParagraphs: "P4",
    question:
      "Why did builders install a narrow drain pipe along the bottom of the domed winter ice chambers?",
    options: {
      A: "To carry trace meltwater steadily outward so pooled liquid would never accelerate melting across lower tiers.",
      B: "To circulate chilled subterranean stream water upward through fibrous straw layers during peak summer heat.",
      C: "To vent humid afternoon air rapidly outward before condensation could dampen the protective mudbrick dome.",
      D: "To divert early morning basin runoff directly into nearby orchard irrigation ditches during spring thaw.",
    },
    correctOption: "A",
  },
  {
    id: "R_Q4",
    category: "CROSS_PARAGRAPH_SYNTHESIS",
    targetParagraphs: "P1 + P2",
    question:
      "Why did mountain snowmelt still emerge near twelve degrees Celsius during desert afternoons exceeding forty degrees?",
    options: {
      A: "Rapid downward tunnel gradients accelerated water velocity enough to finish the thirty-mile journey before noon.",
      B: "Continuous evaporation through open stone shafts chilled the moving stream before it entered village cellars.",
      C: "Gently graded subterranean channels traveled beneath thick heat-buffering bedrock instead of exposed surface canals.",
      D: "Submerged winter ice reserves packed along intake sills pre-cooled incoming snowmelt prior to summer flow.",
    },
    correctOption: "C",
  },
  {
    id: "R_Q5",
    category: "CROSS_PARAGRAPH_SYNTHESIS",
    targetParagraphs: "P3 + P4",
    question:
      "Which linked sequence allowed harvested winter ice to endure nearly seven summer months despite freezing above zero degrees?",
    options: {
      A: "Shaded cellar wind towers chilled pond water overnight, followed by deep bedrock compression and clay sealing.",
      B: "Cloudless night radiative cooling froze thin sheets, paired with pre-dawn straw insulation and continuous drainage.",
      C: "High-altitude snowmelt arrived pre-frozen at village outlets, followed by layered gravel shielding and sealed domes.",
      D: "Southern mudbrick barriers redirected winter gales across deep basins, paired with compacted topsoil thermal caps.",
    },
    correctOption: "B",
  },
  {
    id: "R_Q6",
    category: "CROSS_PARAGRAPH_SYNTHESIS",
    targetParagraphs: "P2 + P3 + P5",
    question:
      "Why did declining hillside water tables collapse both summer room cooling and winter ice harvests across whole districts?",
    options: {
      A: "Once water fell below intake sills, subterranean flow vanished for both cellar wind towers and outlet freezing ponds.",
      B: "Lower spring pressure caused ungraded tunnel walls to erode rapidly, filling stone shafts with compacted gravel.",
      C: "Dry mountain basins lost cloudless night radiative cooling whenever nearby valley orchards stopped evaporating water.",
      D: "Heavy carts crushed southern shadow walls above the domed chambers, exposing cellar streams directly to desert sun.",
    },
    correctOption: "A",
  },
] as const;

/* -------------------------------------------------------------------------- */
/* PART 7B: Iso-Luminant 20Hz Vogel-Phyllotaxis Dot 2AFC Generator            */
/* -------------------------------------------------------------------------- */

export const DOT_APERTURE_BG = "#18201D";
export const DOT_APERTURE_CX = 440;
export const DOT_APERTURE_CY = 260;
export const DOT_APERTURE_RADIUS = 156;

// Exact WCAG Iso-Luminant (Y = 0.4153, Contrast = 7.37:1) & Equal-Area (63.62 px^2)
export const DOT_CYAN_HEX = "#58B6EB";
export const DOT_CYAN_RADIUS = 4.5; // pi * 4.5^2 = 63.617 px^2
export const DOT_AMBER_HEX = "#EF9A18";
export const DOT_AMBER_HALF_DIAG = 5.64; // 2 * 5.64^2 = 63.619 px^2

export const DOT_TOTAL_COUNT = 120;
export const DOT_FRAME_INTERVAL_MS = 50; // 20 Hz
export const DOT_TRIAL_CAP_MS = 2500;
export const DOT_ITI_MS = 450;

export type DotKind = "CYAN" | "AMBER";
export type DotCoherenceBand = "LOW" | "HIGH" | "EFFORT_ANCHOR";

export interface DotSamplePoint {
  x: number;
  y: number;
  kind: DotKind;
}

// Precompute 136 Vogel golden-angle spiral base sites inside R = 145px
// Area per site ~ 485 px^2 -> spacing ~ 22px; with +/-2.2px jitter min_dist > 15.5px
// Max reach from center: 145 + 2.2 + 5.64 = 152.84px < 156px aperture radius
const VOGEL_SITE_COUNT = 136;
const VOGEL_BASE_RADIUS = 145;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const VOGEL_BASE_SITES: ReadonlyArray<{ x: number; y: number }> = Array.from(
  { length: VOGEL_SITE_COUNT },
  (_, k) => {
    const r = VOGEL_BASE_RADIUS * Math.sqrt((k + 0.5) / VOGEL_SITE_COUNT);
    const theta = k * GOLDEN_ANGLE;
    return {
      x: r * Math.cos(theta),
      y: r * Math.sin(theta),
    };
  }
);

/**
 * O(N) non-overlapping 20Hz Vogel-Phyllotaxis frame sampler:
 * Random rotation alpha in [0, 2pi), random reflection {-1, 1}, uniform +-2.2px jitter,
 * and without-replacement sampling of 120 of 136 sites (zero overlap, zero motion vectors).
 */
export function sampleVogelDotFrame(
  majorityKind: DotKind,
  majorityCount: number,
  rng: () => number = Math.random
): DotSamplePoint[] {
  const alpha = rng() * Math.PI * 2;
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);
  const reflectX = rng() < 0.5 ? 1 : -1;

  // Partial Fisher-Yates to sample 120 site indices without replacement in O(N)
  const indices = new Uint16Array(VOGEL_SITE_COUNT);
  for (let i = 0; i < VOGEL_SITE_COUNT; i++) indices[i] = i;

  const points: DotSamplePoint[] = new Array(DOT_TOTAL_COUNT);
  const minorityKind: DotKind = majorityKind === "CYAN" ? "AMBER" : "CYAN";

  for (let i = 0; i < DOT_TOTAL_COUNT; i++) {
    const j = i + Math.floor(rng() * (VOGEL_SITE_COUNT - i));
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;

    const base = VOGEL_BASE_SITES[indices[i]];
    const rx = base.x * reflectX;
    const ry = base.y;
    const rotX = rx * cosA - ry * sinA;
    const rotY = rx * sinA + ry * cosA;

    const jx = (rng() * 2 - 1) * 2.2;
    const jy = (rng() * 2 - 1) * 2.2;

    points[i] = {
      x: DOT_APERTURE_CX + rotX + jx,
      y: DOT_APERTURE_CY + rotY + jy,
      kind: i < majorityCount ? majorityKind : minorityKind,
    };
  }

  return points;
}

export interface Dot2AFCTrialSpec {
  trialIndex: number; // 1..72
  halfBlock: 1 | 2;
  trialInHalf: number; // 1..36
  majorityKind: DotKind;
  majorityCount: number; // 66 (LOW 55.0%), 77 (HIGH 64.2%), 110 (ANCHOR 91.7%)
  coherenceBand: DotCoherenceBand;
  isBurnIn: boolean;
  isEffortAnchor: boolean;
  correctKey: "KeyF" | "KeyJ";
}

export interface Dot2AFCSchedule {
  half1Mapping: { KeyF: DotKind; KeyJ: DotKind };
  half2Mapping: { KeyF: DotKind; KeyJ: DotKind };
  half1: Dot2AFCTrialSpec[];
  half2: Dot2AFCTrialSpec[];
}

function buildHalfBlockTrials(
  halfBlock: 1 | 2,
  mapping: { KeyF: DotKind; KeyJ: DotKind },
  rng: () => number
): Dot2AFCTrialSpec[] {
  const keyFor = (kind: DotKind): "KeyF" | "KeyJ" => (mapping.KeyF === kind ? "KeyF" : "KeyJ");

  // 2 Burn-in trials (1 Cyan, 1 Amber, HIGH 77:43)
  const burnKinds = shuffleWithRng<DotKind>(["CYAN", "AMBER"], rng);
  const burnIns = burnKinds.map((kind) => ({
    majorityKind: kind,
    majorityCount: 77,
    coherenceBand: "HIGH" as DotCoherenceBand,
    isBurnIn: true,
    isEffortAnchor: false,
  }));

  // 32 Main (16 LOW 66:54 [8C/8A] + 16 HIGH 77:43 [8C/8A]) + 2 Effort Anchors (110:10 [1C/1A])
  const pool: Array<{
    majorityKind: DotKind;
    majorityCount: number;
    coherenceBand: DotCoherenceBand;
    isBurnIn: boolean;
    isEffortAnchor: boolean;
  }> = [];

  for (let i = 0; i < 8; i++) {
    pool.push({
      majorityKind: "CYAN",
      majorityCount: 66,
      coherenceBand: "LOW",
      isBurnIn: false,
      isEffortAnchor: false,
    });
    pool.push({
      majorityKind: "AMBER",
      majorityCount: 66,
      coherenceBand: "LOW",
      isBurnIn: false,
      isEffortAnchor: false,
    });
    pool.push({
      majorityKind: "CYAN",
      majorityCount: 77,
      coherenceBand: "HIGH",
      isBurnIn: false,
      isEffortAnchor: false,
    });
    pool.push({
      majorityKind: "AMBER",
      majorityCount: 77,
      coherenceBand: "HIGH",
      isBurnIn: false,
      isEffortAnchor: false,
    });
  }
  pool.push({
    majorityKind: "CYAN",
    majorityCount: 110,
    coherenceBand: "EFFORT_ANCHOR",
    isBurnIn: false,
    isEffortAnchor: true,
  });
  pool.push({
    majorityKind: "AMBER",
    majorityCount: 110,
    coherenceBand: "EFFORT_ANCHOR",
    isBurnIn: false,
    isEffortAnchor: true,
  });

  // Shuffle with strict max side run <= 3 across all 36 trials (including burn-in transition)
  let bestMain = shuffleWithRng(pool, rng);
  const checkValidRun = (cand: typeof pool) => {
    const seq = [...burnIns, ...cand];
    let run = 1;
    for (let i = 1; i < seq.length; i++) {
      if (seq[i].majorityKind === seq[i - 1].majorityKind) {
        run += 1;
        if (run > 3) return false;
      } else {
        run = 1;
      }
    }
    return true;
  };

  for (let attempt = 0; attempt < 200; attempt++) {
    const cand = shuffleWithRng(pool, rng);
    if (checkValidRun(cand)) {
      bestMain = cand;
      break;
    }
  }

  // Deterministic repair pass in the unlikely event all 200 shuffles had a 4-run
  if (!checkValidRun(bestMain)) {
    const combined = [...burnIns, ...bestMain];
    for (let i = 3; i < combined.length; i++) {
      if (
        combined[i].majorityKind === combined[i - 1].majorityKind &&
        combined[i].majorityKind === combined[i - 2].majorityKind &&
        combined[i].majorityKind === combined[i - 3].majorityKind
      ) {
        const swapIdx = combined.findIndex(
          (item, idx) => idx > i && item.majorityKind !== combined[i].majorityKind
        );
        if (swapIdx > i) {
          const t = combined[i];
          combined[i] = combined[swapIdx];
          combined[swapIdx] = t;
        }
      }
    }
    bestMain = combined.slice(2);
  }

  const all36 = [...burnIns, ...bestMain];
  const offset = halfBlock === 1 ? 0 : 36;
  return all36.map((item, idx) => ({
    trialIndex: offset + idx + 1,
    halfBlock,
    trialInHalf: idx + 1,
    majorityKind: item.majorityKind,
    majorityCount: item.majorityCount,
    coherenceBand: item.coherenceBand,
    isBurnIn: item.isBurnIn,
    isEffortAnchor: item.isEffortAnchor,
    correctKey: keyFor(item.majorityKind),
  }));
}

export function buildDot2AFCSchedule(seed: number): Dot2AFCSchedule {
  const rng = makeSeededRng(seed * 733 + 19);
  const evenSeed = ((Math.floor(seed) % 2) + 2) % 2 === 0;
  const half1Mapping: { KeyF: DotKind; KeyJ: DotKind } = evenSeed
    ? { KeyF: "CYAN", KeyJ: "AMBER" }
    : { KeyF: "AMBER", KeyJ: "CYAN" };
  const half2Mapping: { KeyF: DotKind; KeyJ: DotKind } = {
    KeyF: half1Mapping.KeyJ,
    KeyJ: half1Mapping.KeyF,
  };

  return {
    half1Mapping,
    half2Mapping,
    half1: buildHalfBlockTrials(1, half1Mapping, rng),
    half2: buildHalfBlockTrials(2, half2Mapping, rng),
  };
}

/* -------------------------------------------------------------------------- */
/* PART 7C: 18 Orthogonal ABBA Exam-Qualifier 4AFC Stems (2 Prac + 16 Scored) */
/* -------------------------------------------------------------------------- */

export type QualifierFamily =
  | "POLARITY_EXCEPT"
  | "BOUNDARY_ONLY_IF"
  | "PRIORITY_FIRST"
  | "CONJUNCTIVE_BOTH";

export type AbbaBlock = "PRAC" | "A1" | "B1" | "B2" | "A2";

export interface Stage7CStemSpec {
  stimulusId: string; // PRAC_01..PRAC_02, STEM_01..STEM_16
  block: AbbaBlock;
  timePressured: boolean;
  isBurnIn: boolean;
  qualifierFamily: QualifierFamily;
  stem: string;
  stemWordCount: number;
  options: Record<OptionLetter, string>;
  correctOption: OptionLetter;
  heuristicLureOption: OptionLetter;
  debriefExplanation: string;
}

function buildVerbatimStem(
  spec: Omit<Stage7CStemSpec, "stemWordCount">
): Stage7CStemSpec {
  const wordCount = spec.stem.trim().split(/\s+/).filter(Boolean).length;
  return {
    ...spec,
    stemWordCount: wordCount,
  };
}

const RAW_PRACTICE_STEMS: readonly Omit<Stage7CStemSpec, "stemWordCount">[] = [
  {
    stimulusId: "PRAC_01",
    block: "PRAC",
    timePressured: false,
    isBurnIn: true,
    qualifierFamily: "PRIORITY_FIRST",
    stem: "Rule: When an icy sidewalk spill happens outside a store, staff must block off the slick patch with cones FIRST, then salt the ice, and finally log the report. Which step comes FIRST?",
    options: {
      A: "Spread rock salt evenly across the entire frozen entrance walkway.",
      B: "Set bright warning cones around the slippery patch of sidewalk.",
      C: "Write down the exact time inside the store incident binder.",
      D: "Mop up melted slush near the front door entrance mat.",
    },
    correctOption: "B",
    heuristicLureOption: "A",
    debriefExplanation:
      "The rule explicitly places setting warning cones FIRST to stop anyone else from slipping. Salting the ice or filing the report happens only after the hazard is blocked off.",
  },
  {
    stimulusId: "PRAC_02",
    block: "PRAC",
    timePressured: false,
    isBurnIn: true,
    qualifierFamily: "POLARITY_EXCEPT",
    stem: "Rule: Free evening street parking applies on Sundays, on statutory holidays, and after 6:00 PM on weekdays, but meters stay enforced all Saturday. Drivers park free during all times below EXCEPT which one?",
    options: {
      A: "Pulling into a downtown metered spot at 7:00 PM Tuesday.",
      B: "Parking along a main street meter all afternoon on Sunday.",
      C: "Leaving a car at a downtown meter at 2:00 PM Saturday.",
      D: "Stopping at a metered curb space during a Monday holiday.",
    },
    correctOption: "C",
    heuristicLureOption: "A",
    debriefExplanation:
      "Because the question asks EXCEPT, you must pick the time that is NOT free. Meters stay enforced all Saturday, whereas weekday evenings, Sundays, and holidays are all free.",
  },
];

// 16 Scored Stems: A1 (4 Untimed) -> B1 (4 Pressured) -> B2 (4 Pressured) -> A2 (4 Untimed)
const RAW_SCORED_STEMS: readonly Omit<Stage7CStemSpec, "stemWordCount">[] = [
  /* ----------------------------- BLOCK A1 (Untimed) ----------------------------- */
  {
    stimulusId: "STEM_01",
    block: "A1",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "POLARITY_EXCEPT",
    stem: "Rule: An airline allows one free carry-on bag, a small coat, and an umbrella at the gate, but charges a fee for any sports gear. All items below board free EXCEPT which one?",
    options: {
      A: "A padded hardshell tennis racket case carried onto the plane.",
      B: "A compact wheeled cabin suitcase placed in the overhead bin.",
      C: "A folded winter rain jacket draped over the passenger's arm.",
      D: "A collapsible travel umbrella tucked beside the window seat.",
    },
    correctOption: "A",
    heuristicLureOption: "B",
    debriefExplanation:
      "The qualifier EXCEPT reverses the target: you need the item that DOES cost a fee. Sports gear like a tennis case incurs a charge, while suitcases, coats, and umbrellas board free.",
  },
  {
    stimulusId: "STEM_02",
    block: "A1",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "BOUNDARY_ONLY_IF",
    stem: "Rule: A hardware shop refunds an opened power drill ONLY WHEN it is returned within fourteen days inside its original molded case. Under which situation below will the clerk approve a refund?",
    options: {
      A: "Returned after twenty days inside its clean original molded case.",
      B: "Brought back ten days later inside its original molded case.",
      C: "Returned three days later packed inside a plain cardboard box.",
      D: "Brought back next morning with the receipt but no outer case.",
    },
    correctOption: "B",
    heuristicLureOption: "D",
    debriefExplanation:
      "ONLY WHEN sets two strict boundaries: fourteen days or less AND the original molded case. Returning it next morning without the case (D) still fails the strict case requirement.",
  },
  {
    stimulusId: "STEM_03",
    block: "A1",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "PRIORITY_FIRST",
    stem: "Rule: If cooking oil catches fire in a pan, turn off the stove burner FIRST, slide a metal lid over the pan second, and never pour water. What must you do FIRST?",
    options: {
      A: "Carry the smoking skillet quickly toward the kitchen sink drain.",
      B: "Slide a flat metal lid gently across the flaming skillet.",
      C: "Switch the stove burner dial completely off to cut heat.",
      D: "Open the back kitchen window wide to clear dark smoke.",
    },
    correctOption: "C",
    heuristicLureOption: "B",
    debriefExplanation:
      "Sliding a metal lid over the pan (B) is a valid second action, which traps fast readers, but the rule states you must switch off the burner FIRST.",
  },
  {
    stimulusId: "STEM_04",
    block: "A1",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "CONJUNCTIVE_BOTH",
    stem: "Rule: A pharmacy releases a restricted refill ONLY when the person picking it up shows BOTH government photo ID AND the patient's birth date. Which visitor below can pick up the refill?",
    options: {
      A: "A spouse showing a driver's license and the paper receipt.",
      B: "A neighbor stating the birth date and home street address.",
      C: "A parent showing a credit card with the matching surname.",
      D: "A brother showing his passport and stating the birth date.",
    },
    correctOption: "D",
    heuristicLureOption: "A",
    debriefExplanation:
      "BOTH requires two items together: government photo ID plus the patient's birth date. Showing a driver's license with a receipt (A) misses the birth-date requirement.",
  },

  /* ----------------------------- BLOCK B1 (Pressured) --------------------------- */
  {
    stimulusId: "STEM_05",
    block: "B1",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "POLARITY_EXCEPT",
    stem: "Rule: A library quiet room permits bottled water, laptops on mute, and whisper-free group notes, but bans hot takeout food. Every activity below is allowed inside the quiet room EXCEPT which one?",
    options: {
      A: "Typing lecture summaries on a laptop with speakers muted.",
      B: "Eating a warm toasted sandwich wrapped in deli foil paper.",
      C: "Drinking cold tap water from a sealed metal travel bottle.",
      D: "Sharing a handwritten outline silently across the study table.",
    },
    correctOption: "B",
    heuristicLureOption: "C",
    debriefExplanation:
      "Under time pressure, readers often click a clearly permitted rule match like bottled water (C). EXCEPT asks for the banned behavior: bringing hot takeout food.",
  },
  {
    stimulusId: "STEM_06",
    block: "B1",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "BOUNDARY_ONLY_IF",
    stem: "Rule: A city snow-tow crew waives the impound fee ONLY WHEN a parked car broke down and the owner called dispatch before midnight. Which driver below qualifies for a waived fee?",
    options: {
      A: "A driver whose stalled car was reported at 1:00 AM.",
      B: "A shopper who called dispatch at 9:00 PM for convenience.",
      C: "A commuter whose dead battery was reported at 10:30 PM.",
      D: "A resident displaying a valid winter street parking permit.",
    },
    correctOption: "C",
    heuristicLureOption: "A",
    debriefExplanation:
      "ONLY WHEN demands an actual vehicle breakdown reported before midnight. Calling at 1:00 AM for a stalled car (A) satisfies the breakdown rule but misses the midnight cutoff.",
  },
  {
    stimulusId: "STEM_07",
    block: "B1",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "PRIORITY_FIRST",
    stem: "Rule: Before waxing a wooden table, wipe away loose dust with a damp cloth FIRST, let the wood dry ten minutes, then buff thin paste wax. Which action happens FIRST?",
    options: {
      A: "Wait ten full minutes while the tabletop air-dries cleanly.",
      B: "Polish the corners briskly using a dry microfiber buffing pad.",
      C: "Rub a thin coat of paste wax along the wood grain.",
      D: "Clear surface dust off the wood using a damp cloth.",
    },
    correctOption: "D",
    heuristicLureOption: "C",
    debriefExplanation:
      "Applying paste wax (C) is the main goal of the task, which draws rushed clicks, but the sequence requires wiping away loose dust with a damp cloth FIRST.",
  },
  {
    stimulusId: "STEM_08",
    block: "B1",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "CONJUNCTIVE_BOTH",
    stem: "Rule: A hotel grants free 2:00 PM late checkout ONLY if a guest stays BOTH three or more nights AND books directly on the hotel website. Which guest below gets free late checkout?",
    options: {
      A: "A four-night guest who reserved directly on the hotel site.",
      B: "A five-night guest who booked through a discount travel app.",
      C: "A two-night guest who reserved directly on the hotel site.",
      D: "A loyalty member staying one night on a corporate voucher.",
    },
    correctOption: "A",
    heuristicLureOption: "B",
    debriefExplanation:
      "BOTH conditions must be met simultaneously. Staying five nights via a discount app (B) exceeds the night count but fails the direct-website booking rule.",
  },

  /* ----------------------------- BLOCK B2 (Pressured) --------------------------- */
  {
    stimulusId: "STEM_09",
    block: "B2",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "POLARITY_EXCEPT",
    stem: "Rule: An apartment parcel locker accepts padded mailers, shoeboxes, and grocery totes, but rejects leaking liquids or unboxed tires. The locker system accepts all deliveries below EXCEPT which package?",
    options: {
      A: "A taped cardboard shoebox delivered by an afternoon courier.",
      B: "A cushioned paper mailer holding two paperback study guides.",
      C: "A loose rubber winter tire rolled in without a carton.",
      D: "A sealed canvas grocery tote filled with dry pantry goods.",
    },
    correctOption: "C",
    heuristicLureOption: "D",
    debriefExplanation:
      "EXCEPT requires identifying the rejected delivery. Loose unboxed tires (C) are explicitly barred, whereas shoeboxes, mailers, and dry grocery totes (D) are all accepted.",
  },
  {
    stimulusId: "STEM_10",
    block: "B2",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "BOUNDARY_ONLY_IF",
    stem: "Rule: A movie theater replaces spilled popcorn free ONLY WHEN the tub is more than half full and brought back before previews end. Which customer below gets a free refill?",
    options: {
      A: "A viewer bringing an empty crushed tub during opening previews.",
      B: "A patron bringing a nearly full tub halfway through the film.",
      C: "A guest requesting a fresh tub after the closing credits.",
      D: "A teen bringing a three-quarters-full tub during the second trailer.",
    },
    correctOption: "D",
    heuristicLureOption: "B",
    debriefExplanation:
      "ONLY WHEN enforces both boundaries: over half full AND before previews end. Returning a nearly full tub mid-movie (B) fails the timing boundary.",
  },
  {
    stimulusId: "STEM_11",
    block: "B2",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "PRIORITY_FIRST",
    stem: "Rule: When jump-starting a dead car battery, clamp the red cable onto the dead positive terminal FIRST, connect the booster positive second, and ground last. Which clamp attaches FIRST?",
    options: {
      A: "Clip the red clamp onto the dead battery's positive post.",
      B: "Attach the black clamp onto an unpainted metal engine bracket.",
      C: "Clip the black clamp onto the booster car's negative post.",
      D: "Attach the red clamp onto the running car's positive post.",
    },
    correctOption: "A",
    heuristicLureOption: "D",
    debriefExplanation:
      "Both A and D use the red positive clamp, tempting rushed readers into D, but the rule states the dead battery's positive post must be clamped FIRST.",
  },
  {
    stimulusId: "STEM_12",
    block: "B2",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "CONJUNCTIVE_BOTH",
    stem: "Rule: A dog daycare admits a new dog ONLY when the owner brings BOTH proof of rabies shots AND a flat quick-release collar. Which dog below can enter daycare today?",
    options: {
      A: "A terrier wearing a flat collar whose shot record is home.",
      B: "A beagle wearing a flat collar with stamped rabies papers.",
      C: "A husky with stamped rabies papers wearing a metal choke chain.",
      D: "A poodle with a trainer note wearing a padded rope harness.",
    },
    correctOption: "B",
    heuristicLureOption: "C",
    debriefExplanation:
      "BOTH items are mandatory at drop-off. The husky with stamped rabies papers (C) satisfies vaccination proof but wears a metal chain instead of a flat quick-release collar.",
  },

  /* ----------------------------- BLOCK A2 (Untimed) ----------------------------- */
  {
    stimulusId: "STEM_13",
    block: "A2",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "POLARITY_EXCEPT",
    stem: "Rule: A monthly transit pass covers city buses, light-rail trains, and harbor ferries, but excludes airport express coaches. Commuters can ride every service below with that pass EXCEPT which one?",
    options: {
      A: "Boarding a crosstown light-rail train during morning rush hour.",
      B: "Riding the passenger harbor ferry across the bay at noon.",
      C: "Transferring between two neighborhood city buses after midnight.",
      D: "Taking the nonstop express coach directly to the airport terminal.",
    },
    correctOption: "D",
    heuristicLureOption: "A",
    debriefExplanation:
      "EXCEPT flips polarity toward the excluded route. Light-rail trains (A), ferries, and city buses are covered, whereas nonstop airport express coaches are excluded.",
  },
  {
    stimulusId: "STEM_14",
    block: "A2",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "BOUNDARY_ONLY_IF",
    stem: "Rule: A bike-share dock ends your rental timer ONLY WHEN the front wheel locks in and the post flashes solid green. Which rider below has stopped their billing timer?",
    options: {
      A: "A cyclist whose front wheel latched with a solid green light.",
      B: "A rider who leaned the bike beside a full station rack.",
      C: "A commuter whose wheel pushed in while yellow lights blinked.",
      D: "A tourist who tapped end-ride inside the phone map screen.",
    },
    correctOption: "A",
    heuristicLureOption: "C",
    debriefExplanation:
      "Pushing the wheel in while yellow lights blink (C) feels almost complete, but ONLY WHEN requires both mechanical latching and a solid green post light.",
  },
  {
    stimulusId: "STEM_15",
    block: "A2",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "PRIORITY_FIRST",
    stem: "Rule: Before repainting a peeling porch rail, unplug nearby outdoor lights FIRST, scrape loose paint flakes second, and roll primer third. Which task must the painter complete FIRST?",
    options: {
      A: "Scrape curled old paint flakes off the wooden handrail posts.",
      B: "Disconnect the outdoor string lights plugged along the railing.",
      C: "Brush weatherproof gray primer across bare wooden rail spots.",
      D: "Lay a canvas drop cloth flat across the front porch steps.",
    },
    correctOption: "B",
    heuristicLureOption: "A",
    debriefExplanation:
      "Scraping peeling flakes (A) is the first hands-on prep step people picture for painting, yet the safety rule requires unplugging nearby outdoor lights FIRST.",
  },
  {
    stimulusId: "STEM_16",
    block: "A2",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "CONJUNCTIVE_BOTH",
    stem: "Rule: A community pool lets children swim without an adult in deep lanes ONLY if they pass BOTH a two-lap test AND a one-minute float. Which swimmer qualifies?",
    options: {
      A: "A child who swam four strong laps but skipped the float.",
      B: "A swimmer who floated two minutes and swam half a lap.",
      C: "A preteen who completed two full laps and floated one minute.",
      D: "A diver wearing swim goggles who sprinted one fast pool lap.",
    },
    correctOption: "C",
    heuristicLureOption: "D",
    debriefExplanation:
      "BOTH standards must be completed in full. Swimming four laps without floating (A) or sprinting one fast lap (D) fails the dual deep-lane requirement.",
  },
];

export const STAGE7C_PRACTICE_STEMS: readonly Stage7CStemSpec[] =
  RAW_PRACTICE_STEMS.map(buildVerbatimStem);

export const STAGE7C_SCORED_STEMS: readonly Stage7CStemSpec[] =
  RAW_SCORED_STEMS.map(buildVerbatimStem);

export const STAGE7C_ALL_STEMS: readonly Stage7CStemSpec[] = [
  ...STAGE7C_PRACTICE_STEMS,
  ...STAGE7C_SCORED_STEMS,
];

/**
 * Deterministically selects the top 8 hypercorrection / fragile-hit review targets
 * from the 16 scored STEM_01..STEM_16 rows (guaranteed 8 unique stimulus_ids even at
 * 16/16 ceiling or 0/16 floor). Exported directly for Stage 8C retest import.
 */
export function select8HypercorrectionTargets(scoredRows: TrialRecord[]): string[] {
  const scoredById = new Map<string, TrialRecord>();
  for (const row of scoredRows) {
    if (
      row.stimulus_id &&
      row.stimulus_id.startsWith("STEM_") &&
      !row.is_burn_in
    ) {
      scoredById.set(row.stimulus_id, row);
    }
  }

  // Ensure all 16 scored stems participate even if a partial dataset was passed
  const candidates: TrialRecord[] = STAGE7C_SCORED_STEMS.map((spec, idx) => {
    const existing = scoredById.get(spec.stimulusId);
    if (existing) return existing;
    return {
      session_uid: "",
      counterbalance_seed: 0,
      is_synthetic: false,
      stage_id: 7,
      paradigm: "STEM_4AFC",
      trial_index: idx + 1,
      stimulus_id: spec.stimulusId,
      correct: 1,
      confidence_pct: 50,
      changed_answer: false,
      lure_oscillations: 0,
      choice_deliberation_ms: 0,
    };
  });

  candidates.sort((a, b) => {
    const aCorr = a.correct ? 1 : 0;
    const bCorr = b.correct ? 1 : 0;
    if (aCorr !== bCorr) return aCorr - bCorr; // 1. Errors first

    const aConf = a.confidence_pct ?? 50;
    const bConf = b.confidence_pct ?? 50;
    const aConfKey = aCorr === 0 ? -aConf : aConf; // 2. High-conf errors first, then low-conf fragile hits
    const bConfKey = bCorr === 0 ? -bConf : bConf;
    if (aConfKey !== bConfKey) return aConfKey - bConfKey;

    const aChanged = a.changed_answer ? 1 : 0;
    const bChanged = b.changed_answer ? 1 : 0;
    if (aChanged !== bChanged) return -aChanged - -bChanged; // 3. Changed answers prioritized

    const aOsc = a.lure_oscillations ?? 0;
    const bOsc = b.lure_oscillations ?? 0;
    if (aOsc !== bOsc) return -aOsc - -bOsc; // 4. Higher lure oscillations prioritized

    const aDelib = a.choice_deliberation_ms ?? 0;
    const bDelib = b.choice_deliberation_ms ?? 0;
    if (aDelib !== bDelib) return -aDelib - -bDelib; // 5. Longer deliberation prioritized

    return (a.stimulus_id ?? "").localeCompare(b.stimulus_id ?? "");
  });

  return candidates.slice(0, 8).map((r) => r.stimulus_id!);
}
