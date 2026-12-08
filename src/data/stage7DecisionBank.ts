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
  "Space, Touch & Dress: Nonverbal Messages in Personal Training";

export const STAGE7A_PARAGRAPHS: readonly ReadingParagraphSpec[] = [
  {
    id: "P1",
    index: 0,
    column: "LEFT",
    wordCount: 60,
    sentences: 3,
    syllables: 99,
    fkGrade: 11.68,
    text: "Personal trainers always manage space, because clients read distance as meaning. Researchers describe four zones: intimate contact goes up to roughly half a metre, personal space runs just over one metre, social distance spans about three and a half metres, and public distance stretches toward seven and a half. Crossing a boundary uninvited can feel quite threatening to most people.",
  },
  {
    id: "P2",
    index: 1,
    column: "LEFT",
    wordCount: 60,
    sentences: 3,
    syllables: 99,
    fkGrade: 11.68,
    text: "Touch is a powerful coaching tool, yet it demands careful permission from every client you train. Trainers should always ask before touching and wait for a clear yes, then watch for signals such as pulling away or reduced eye contact. Concern can intensify when trainer and client are of opposite sexes, so respectful, explicit communication protects trust between both people.",
  },
  {
    id: "P3",
    index: 2,
    column: "LEFT",
    wordCount: 60,
    sentences: 3,
    syllables: 99,
    fkGrade: 11.68,
    text: "Clothing signals wealth, education, trust, and social position before anyone speaks. In one study, more than eight in ten walkers followed a well-dressed person who crossed against a wait signal, but fewer than half followed someone in lower-status clothing. Trainers therefore balance gym-ready attire against a professional appearance, since first looks shape how much a new client will trust them.",
  },
  {
    id: "P4",
    index: 3,
    column: "RIGHT",
    wordCount: 60,
    sentences: 3,
    syllables: 99,
    fkGrade: 11.68,
    text: "Good posture can be learned with the SOLER acronym: face the person squarely, adopt an open posture, lean toward them, maintain eye contact, and appear calm and relaxed. These behaviors signal interest and safety to the client you serve. Trainers also check perceptions by assessing context, using past experience, seeing multiple signs, and confirming each reading aloud with the client.",
  },
  {
    id: "P5",
    index: 4,
    column: "RIGHT",
    wordCount: 60,
    sentences: 3,
    syllables: 99,
    fkGrade: 11.68,
    text: "Body signals are powerful but unclear, because a wink, a smile, or hair twirling can carry several meanings. When words and body language contradict each other, listeners tend to believe the body. Competent trainers therefore combine multiple cues, interpret them within context, and then test any conclusion by asking the client directly before they decide just what to do next.",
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
      "According to the passage, how far does personal space extend before social distance begins?",
    options: {
      A: "Roughly half a metre from the other person's body.",
      B: "Just over one metre from the other person's body.",
      C: "About three and a half metres across the room.",
      D: "Close to seven and a half metres in public.",
    },
    correctOption: "B",
  },
  {
    id: "R_Q2",
    category: "LITERAL_DETAIL",
    targetParagraphs: "P3",
    question:
      "In the pedestrian study, what share of walkers followed the well-dressed person who crossed against the wait signal?",
    options: {
      A: "Fewer than half of all the pedestrians observed.",
      B: "Exactly half of everyone who was crossing the street.",
      C: "Roughly one in four of the pedestrians observed.",
      D: "More than eight in ten of the pedestrians observed.",
    },
    correctOption: "D",
  },
  {
    id: "R_Q3",
    category: "LITERAL_DETAIL",
    targetParagraphs: "P2",
    question:
      "What does the passage say a trainer should do before touching a client?",
    options: {
      A: "Ask first, then wait for a clear yes.",
      B: "Watch silently until the client reaches out first.",
      C: "Explain the benefits of touch during the warm-up.",
      D: "Touch lightly once to test the client's reaction.",
    },
    correctOption: "A",
  },
  {
    id: "R_Q4",
    category: "CROSS_PARAGRAPH_SYNTHESIS",
    targetParagraphs: "P1 + P2",
    question:
      "How do the passage's ideas about personal space and touch combine to guide a trainer?",
    options: {
      A: "Touch stays in public distance, so permission matters little in practice.",
      B: "Clients prefer social distance, so touch should always be avoided entirely.",
      C: "Touch enters personal space, so permission and watching cues protect comfort.",
      D: "Intimate distance is automatic, so trainers should skip asking about touch.",
    },
    correctOption: "C",
  },
  {
    id: "R_Q5",
    category: "CROSS_PARAGRAPH_SYNTHESIS",
    targetParagraphs: "P3 + P4",
    question:
      "Which linked advice follows from the clothing study and the SOLER behaviors?",
    options: {
      A: "Appearance and posture both shape first impressions, so trainers manage them deliberately.",
      B: "Attire alone decides trust, so posture and eye contact can be ignored.",
      C: "Posture alone decides trust, so clothing choices are irrelevant at work.",
      D: "Impressions form slowly over months, so first looks hardly matter.",
    },
    correctOption: "A",
  },
  {
    id: "R_Q6",
    category: "CROSS_PARAGRAPH_SYNTHESIS",
    targetParagraphs: "P2 + P4 + P5",
    question:
      "Which reasoning best explains why trainers confirm their readings aloud with clients?",
    options: {
      A: "Spoken words always carry the real meaning, so signals need no checking.",
      B: "Clients dislike silent trainers, so verbal checks simply fill awkward pauses.",
      C: "Perception checks replace posture and eye contact, which are optional skills.",
      D: "Signals like pulling away are ambiguous, so asking confirms the meaning.",
    },
    correctOption: "D",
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
    stem: "Rule: When greeting a new client, smile and introduce yourself FIRST, then ask about goals, and finally explain the session plan. What should the trainer do FIRST?",
    options: {
      A: "Explain how the first session will run.",
      B: "Ask what the client hopes to achieve.",
      C: "Smile and introduce yourself by name.",
      D: "Show the client where the equipment sits.",
    },
    correctOption: "C",
    heuristicLureOption: "B",
    debriefExplanation:
      "The rule puts the smile and introduction FIRST. Asking about goals (B) is a real step, but it comes second.",
  },
  {
    stimulusId: "PRAC_02",
    block: "PRAC",
    timePressured: false,
    isBurnIn: true,
    qualifierFamily: "POLARITY_EXCEPT",
    stem: "Rule: Warm-up questions may cover goals, injuries, and weekly schedule, but never a client's income or private finances. Every question below is allowed EXCEPT which one?",
    options: {
      A: "What injuries should I know about?",
      B: "How much money do you earn yearly?",
      C: "Which days can you train weekly?",
      D: "What goal matters most to you?",
    },
    correctOption: "B",
    heuristicLureOption: "A",
    debriefExplanation:
      "EXCEPT reverses the target: you need the question that is NOT allowed. Income is banned, while injuries, schedule, and goals are all permitted.",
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
    qualifierFamily: "PRIORITY_FIRST",
    stem: "Rule: Before adjusting a client's squat by hand, a trainer must ask permission FIRST, then explain the correction, and finally touch the area. What must the trainer do FIRST?",
    options: {
      A: "Explain how the corrected squat should feel.",
      B: "Ask the client for clear permission to touch.",
      C: "Place a hand on the client's lower back.",
      D: "Demonstrate the correct squat position yourself.",
    },
    correctOption: "B",
    heuristicLureOption: "A",
    debriefExplanation:
      "The rule puts permission FIRST. Explaining the correction (A) is a valid second step, which traps fast readers, but touch and explanation both wait for a clear yes.",
  },
  {
    stimulusId: "STEM_02",
    block: "A1",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "POLARITY_EXCEPT",
    stem: "Rule: A closing summary may include agreed goals, progress made, and next steps, but never new criticisms. Every item below belongs in a closing summary EXCEPT which one?",
    options: {
      A: "A reminder of the goals both people agreed.",
      B: "A short note on this week's progress.",
      C: "A clear list of next-session steps.",
      D: "A brand-new complaint about the client's attitude.",
    },
    correctOption: "D",
    heuristicLureOption: "B",
    debriefExplanation:
      "EXCEPT asks for the item that does NOT belong. Goals, progress, and next steps are all allowed, but a brand-new criticism is the one thing the rule bans.",
  },
  {
    stimulusId: "STEM_03",
    block: "A1",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "BOUNDARY_ONLY_IF",
    stem: "Rule: A client may reschedule a session free of charge ONLY IF notice is given at least twenty-four hours before the start. Which request will be approved free of charge?",
    options: {
      A: "A text sent thirty hours before the planned start.",
      B: "A call made twelve hours before the planned start.",
      C: "A message sent six hours before the planned start.",
      D: "An email sent twenty hours before the planned start.",
    },
    correctOption: "A",
    heuristicLureOption: "D",
    debriefExplanation:
      "ONLY IF sets a strict boundary of twenty-four hours or more. Twenty hours (D) feels close, but it still falls short of the required notice.",
  },
  {
    stimulusId: "STEM_04",
    block: "A1",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "CONJUNCTIVE_BOTH",
    stem: "Rule: A statement counts as I-language ONLY WHEN it names BOTH the speaker's feeling AND the specific behavior that caused it. Which statement qualifies?",
    options: {
      A: "I feel upset because everybody ignores me lately.",
      B: "You skipped our last two sessions without calling.",
      C: "I feel worried because you skipped sessions without calling.",
      D: "I think skipped sessions show your lack of effort.",
    },
    correctOption: "C",
    heuristicLureOption: "A",
    debriefExplanation:
      "BOTH requires a feeling and a specific behavior together. Option A has a feeling but no specific behavior, and option B has a behavior but no feeling.",
  },
  /* ----------------------------- BLOCK B1 (Pressured) ----------------------------- */
  {
    stimulusId: "STEM_05",
    block: "B1",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "CONJUNCTIVE_BOTH",
    stem: "Rule: A perception check needs BOTH a stated fact AND a question asking whether your interpretation is right. Which statement is a complete perception check?",
    options: {
      A: "You missed two sessions, and I wonder if motivation slipped; am I right?",
      B: "You missed two sessions, so you obviously lost all of your motivation.",
      C: "Why are you always so unmotivated about your training these days?",
      D: "I noticed that you seem somewhat different today in some way.",
    },
    correctOption: "A",
    heuristicLureOption: "B",
    debriefExplanation:
      "BOTH means fact plus question. Option B states a fact but treats the interpretation as truth, so it never asks whether the reading is correct.",
  },
  {
    stimulusId: "STEM_06",
    block: "B1",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "PRIORITY_FIRST",
    stem: "Rule: When a client seems upset, a trainer should stop and listen FIRST, then paraphrase what was said, and only afterward offer advice. What should the trainer do FIRST?",
    options: {
      A: "Offer a practical suggestion for the problem.",
      B: "Restate the client's words in new phrasing.",
      C: "Stop talking and listen to the whole story.",
      D: "Reassure the client that everything will improve.",
    },
    correctOption: "C",
    heuristicLureOption: "B",
    debriefExplanation:
      "The rule puts listening FIRST. Paraphrasing (B) is a correct later step, but you cannot restate a story you have not yet heard.",
  },
  {
    stimulusId: "STEM_07",
    block: "B1",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "BOUNDARY_ONLY_IF",
    stem: "Rule: A trainer may text a client outside business hours ONLY IF the message is a schedule change sent before eight in the evening. Which message is allowed?",
    options: {
      A: "A motivational quote sent at seven that evening.",
      B: "A schedule change sent at nine that evening.",
      C: "A nutrition tip sent at half past six.",
      D: "A schedule change sent at half past seven.",
    },
    correctOption: "D",
    heuristicLureOption: "B",
    debriefExplanation:
      "ONLY IF sets two limits: it must be a schedule change AND sent before eight. Nine in the evening (B) is the right content but the wrong time.",
  },
  {
    stimulusId: "STEM_08",
    block: "B1",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "POLARITY_EXCEPT",
    stem: "Rule: Strong listeners use eye contact, nodding, brief feedback, and paraphrasing, but never interrupt with their own stories. Each behavior below shows strong listening EXCEPT which one?",
    options: {
      A: "Nodding while the client describes the injury.",
      B: "Cutting in to tell a similar personal story.",
      C: "Restating the client's concern in fresh words.",
      D: "Meeting the client's eyes during the explanation.",
    },
    correctOption: "B",
    heuristicLureOption: "A",
    debriefExplanation:
      "EXCEPT reverses the target. Nodding, paraphrasing, and eye contact all show strong listening, whereas interrupting with your own story is the one banned behavior.",
  },
  /* ----------------------------- BLOCK B2 (Pressured) ----------------------------- */
  {
    stimulusId: "STEM_09",
    block: "B2",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "BOUNDARY_ONLY_IF",
    stem: "Rule: A trainer may accept a new client ONLY IF a signed waiver arrives before the first session begins. Which situation permits the trainer to accept the client?",
    options: {
      A: "Waiver promised by email after the first session.",
      B: "Waiver signed ten minutes after the session starts.",
      C: "Verbal agreement to sign the waiver next week.",
      D: "Waiver signed and returned the evening before session one.",
    },
    correctOption: "D",
    heuristicLureOption: "A",
    debriefExplanation:
      "ONLY IF requires the signed waiver before the first session begins. A promise to send it later (A) sounds cooperative but misses the boundary.",
  },
  {
    stimulusId: "STEM_10",
    block: "B2",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "POLARITY_EXCEPT",
    stem: "Rule: Collaborative conflict steps include defining the problem, setting a meeting time, naming shared goals, and following up, but never dropping the issue. All below follow the rule EXCEPT which one?",
    options: {
      A: "Booking a quiet meeting time with the client.",
      B: "Dropping the issue once the solution is agreed.",
      C: "Naming goals both people want to reach.",
      D: "Describing the problem without blaming anyone.",
    },
    correctOption: "B",
    heuristicLureOption: "A",
    debriefExplanation:
      "EXCEPT asks for the step that breaks the rule. Dropping the issue skips the follow-up step, while scheduling, naming goals, and neutral description all fit collaboration.",
  },
  {
    stimulusId: "STEM_11",
    block: "B2",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "CONJUNCTIVE_BOTH",
    stem: "Rule: A trainer's introduction earns full rapport credit ONLY IF it includes BOTH a friendly greeting AND a brief question about the client's goals. Which introduction earns full credit?",
    options: {
      A: "A hello followed by a long equipment tour.",
      B: "A question about goals without any greeting.",
      C: "A warm hello followed by asking about goals.",
      D: "A handshake and a quiet nod only.",
    },
    correctOption: "C",
    heuristicLureOption: "B",
    debriefExplanation:
      "BOTH means two parts together. A goals question without a greeting (B) has only half of the requirement.",
  },
  {
    stimulusId: "STEM_12",
    block: "B2",
    timePressured: true,
    isBurnIn: false,
    qualifierFamily: "PRIORITY_FIRST",
    stem: "Rule: Under the permission protocol, a trainer must read the client's body language FIRST, then ask a clarifying question, and finally adjust the exercise. What must happen FIRST?",
    options: {
      A: "Observe the client's posture and facial expression.",
      B: "Ask whether the client feels any discomfort.",
      C: "Lower the weight on the barbell immediately.",
      D: "Describe the exercise change to the client.",
    },
    correctOption: "A",
    heuristicLureOption: "B",
    debriefExplanation:
      "The rule places observation FIRST. Asking about discomfort (B) is the second step, and adjusting the exercise comes last.",
  },
  /* ----------------------------- BLOCK A2 (Untimed) ----------------------------- */
  {
    stimulusId: "STEM_13",
    block: "A2",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "POLARITY_EXCEPT",
    stem: "Rule: I-language describes behavior and feelings without accusing, so blaming statements, absolutes, and mind-reading are not allowed. Every statement below follows the rule EXCEPT which one?",
    options: {
      A: "I feel frustrated when sessions begin late.",
      B: "I noticed three missed workouts this month.",
      C: "You always show up late because you do not care.",
      D: "I am concerned about your recovery this week.",
    },
    correctOption: "C",
    heuristicLureOption: "B",
    debriefExplanation:
      "EXCEPT asks for the statement that breaks the rule. The absolute always plus the mind-reading claim that you do not care make option C accusing.",
  },
  {
    stimulusId: "STEM_14",
    block: "A2",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "CONJUNCTIVE_BOTH",
    stem: "Rule: A refund is approved ONLY WHEN the client cancels BOTH the training package AND the nutrition add-on within ten days of purchase. Which request is approved?",
    options: {
      A: "Cancels both the package and the add-on on day eight.",
      B: "Cancels only the package on day five.",
      C: "Cancels both items on day twelve after purchase.",
      D: "Cancels only the add-on on day three.",
    },
    correctOption: "A",
    heuristicLureOption: "B",
    debriefExplanation:
      "BOTH requires cancelling the package and the add-on, and doing it within ten days. Option B is early but cancels only one item.",
  },
  {
    stimulusId: "STEM_15",
    block: "A2",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "PRIORITY_FIRST",
    stem: "Rule: In a conflict, a trainer should choose a calm time and place FIRST, then describe the issue using I statements, and finally invite a solution. What should the trainer do FIRST?",
    options: {
      A: "Describe the issue using I statements.",
      B: "Pick a calm, private time and place.",
      C: "Invite the client to suggest a solution.",
      D: "List every past disagreement for context.",
    },
    correctOption: "B",
    heuristicLureOption: "A",
    debriefExplanation:
      "The rule puts choosing a calm time and place FIRST. Describing the issue (A) is correct but second, and inviting a solution comes last.",
  },
  {
    stimulusId: "STEM_16",
    block: "A2",
    timePressured: false,
    isBurnIn: false,
    qualifierFamily: "BOUNDARY_ONLY_IF",
    stem: "Rule: A client may borrow a gym towel ONLY IF the towel is returned to the front desk within two hours. Which situation follows the rule?",
    options: {
      A: "Returned to the locker room after three hours.",
      B: "Returned to the front desk the next morning.",
      C: "Returned to a friend within the same hour.",
      D: "Returned to the front desk after ninety minutes.",
    },
    correctOption: "D",
    heuristicLureOption: "C",
    debriefExplanation:
      "ONLY IF needs both the right place (front desk) and the right time (within two hours). Option C is fast but returns the towel to the wrong person.",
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
