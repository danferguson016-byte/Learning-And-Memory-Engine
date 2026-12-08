import type { OptionLetter, Stage7CStemSpec } from "./stage7DecisionBank";

/* -------------------------------------------------------------------------- */
/* 1. 9-Subscale Balanced Likert Inventory (54 Core + 6 Validity = 60 Items)  */
/* -------------------------------------------------------------------------- */

export type InventorySubscale =
  | "TASK_INITIATION"
  | "SUSTAINED_VIGILANCE"
  | "METACOGNITIVE_CALIBRATION"
  | "ACTIVE_RETRIEVAL"
  | "DISTRIBUTED_INTERLEAVING"
  | "INTERFERENCE_HYGIENE"
  | "EXAM_AUTONOMIC_COMPOSURE"
  | "QUALIFIER_PRECISION"
  | "SENSORY_GATING";

export type ValidityItemKind =
  | "VALIDITY_INFREQ_1"
  | "VALIDITY_ATTN_1"
  | "VALIDITY_SYN_A"
  | "VALIDITY_INFREQ_2"
  | "VALIDITY_ATTN_2"
  | "VALIDITY_SYN_B";

export interface InventoryItemSpec {
  itemId: string;
  page: 1 | 2 | 3 | 4 | 5 | 6;
  indexOnPage: number; // 1..10
  globalIndex: number; // 1..60
  subscale: InventorySubscale | ValidityItemKind;
  isValidity: boolean;
  isReverse: boolean;
  expectedAttentionValue?: number; // 4 for ATTN_1, 2 for ATTN_2
  prompt: string;
}

export const INVENTORY_SUBSCALES: readonly InventorySubscale[] = [
  "TASK_INITIATION",
  "SUSTAINED_VIGILANCE",
  "METACOGNITIVE_CALIBRATION",
  "ACTIVE_RETRIEVAL",
  "DISTRIBUTED_INTERLEAVING",
  "INTERFERENCE_HYGIENE",
  "EXAM_AUTONOMIC_COMPOSURE",
  "QUALIFIER_PRECISION",
  "SENSORY_GATING",
] as const;

export const LIKERT_LABELS: readonly { value: 1 | 2 | 3 | 4 | 5; short: string; full: string }[] = [
  { value: 1, short: "1", full: "Strongly Disagree" },
  { value: 2, short: "2", full: "Disagree" },
  { value: 3, short: "3", full: "Neutral" },
  { value: 4, short: "4", full: "Agree" },
  { value: 5, short: "5", full: "Strongly Agree" },
] as const;

// Exact 3 Forward + 3 Reverse items per subscale (54 core items, 100% domain-general)
const CORE_BY_SUBSCALE: Record<
  InventorySubscale,
  readonly { isReverse: boolean; prompt: string }[]
> = {
  TASK_INITIATION: [
    {
      isReverse: false,
      prompt: "When a complex study block is scheduled, I begin the first concrete step within two minutes of sitting down.",
    },
    {
      isReverse: true,
      prompt: "Before opening challenging technical material, I frequently spend twenty minutes tidying tabs or reorganizing lists.",
    },
    {
      isReverse: false,
      prompt: "After a brief unexpected interruption, I re-enter the exact analytical thread I paused without losing momentum.",
    },
    {
      isReverse: true,
      prompt: "If a reading or problem set feels mentally heavy at the start, I usually postpone it until a later block.",
    },
    {
      isReverse: false,
      prompt: "I break ambiguous learning goals into an immediate ten-minute first action so hesitation never stalls my session.",
    },
    {
      isReverse: true,
      prompt: "Once an unexpected break pulls me away from a hard task, I struggle to restart until much later in the day.",
    },
  ],
  SUSTAINED_VIGILANCE: [
    {
      isReverse: true,
      prompt: "During slow, repetitive monitoring tasks, my mind routinely drifts off for several seconds before I notice.",
    },
    {
      isReverse: false,
      prompt: "I maintain steady concentration across thirty minutes of dense expository reading without rereading whole paragraphs.",
    },
    {
      isReverse: true,
      prompt: "Even when I intend to stay sharp, my accuracy dips noticeably during long low-stimulation work blocks.",
    },
    {
      isReverse: false,
      prompt: "I notice subtle lapses in attention early and reset my posture and gaze before errors accumulate.",
    },
    {
      isReverse: true,
      prompt: "When text lacks dramatic visual cues, my eyes frequently skim forward while my thoughts wander elsewhere.",
    },
    {
      isReverse: false,
      prompt: "My pace and precision remain consistent from the opening five minutes to the final stretch of a demanding task.",
    },
  ],
  METACOGNITIVE_CALIBRATION: [
    {
      isReverse: false,
      prompt: "Before an assessment, I can accurately predict which specific concepts I will blank on without hints.",
    },
    {
      isReverse: true,
      prompt: "When a page of notes looks clear and familiar as I reread it, I assume I will recall it cleanly on a test.",
    },
    {
      isReverse: false,
      prompt: "I treat effortless recognition of a term as weaker evidence of mastery than explaining its mechanism unassisted.",
    },
    {
      isReverse: true,
      prompt: "I am often surprised after an exam to discover that questions I felt highly confident about were actually wrong.",
    },
    {
      isReverse: false,
      prompt: "When allocating limited review time, I prioritize the exact weak topics I struggled to retrieve rather than comfortable ones.",
    },
    {
      isReverse: true,
      prompt: "During revision, I spend extra time polishing topics I already understand well because reviewing them feels reassuring.",
    },
  ],
  ACTIVE_RETRIEVAL: [
    {
      isReverse: true,
      prompt: "My primary method for preparing for a major test is rereading highlighted chapters and neatly rewritten summaries.",
    },
    {
      isReverse: false,
      prompt: "I regularly test myself on a blank sheet of paper before checking reference material to expose real memory gaps.",
    },
    {
      isReverse: true,
      prompt: "I avoid answering practice questions until I have reviewed my notes enough times to get nearly all of them right.",
    },
    {
      isReverse: false,
      prompt: "When learning a new causal system, I close the diagram and try to redraw or explain every step from memory.",
    },
    {
      isReverse: true,
      prompt: "Copying key definitions verbatim into fresh notebooks is how I spend most of my exam preparation hours.",
    },
    {
      isReverse: false,
      prompt: "I deliberately attempt difficult recall prompts before seeing the solution because struggling first strengthens later memory.",
    },
  ],
  DISTRIBUTED_INTERLEAVING: [
    {
      isReverse: false,
      prompt: "I schedule shorter review sessions spread across several days rather than completing all practice in one marathon block.",
    },
    {
      isReverse: true,
      prompt: "I prefer to drill twenty identical problems of one type in a row before moving on to the next category.",
    },
    {
      isReverse: false,
      prompt: "When preparing for cumulative exams, I deliberately mix confusable problem formats within the same practice set.",
    },
    {
      isReverse: true,
      prompt: "Most of my intensive review for a major evaluation happens in long concentrated sessions during the final forty-eight hours.",
    },
    {
      isReverse: false,
      prompt: "I revisit older concepts after a multi-day delay even when new material feels more urgent.",
    },
    {
      isReverse: true,
      prompt: "Switching back and forth between distinct problem rules feels too messy, so I finish one chapter completely before touching another.",
    },
  ],
  INTERFERENCE_HYGIENE: [
    {
      isReverse: true,
      prompt: "After studying two closely related frameworks back-to-back, I frequently blend their rules together later.",
    },
    {
      isReverse: false,
      prompt: "When two concepts share similar terminology, I explicitly list the exact boundary where one ends and the other begins.",
    },
    {
      isReverse: true,
      prompt: "I jump directly from one dense topic into a similar second topic with zero mental pause or contrast summary.",
    },
    {
      isReverse: false,
      prompt: "I build short buffer breaks between overlapping study blocks so earlier details do not bleed into new ones.",
    },
    {
      isReverse: true,
      prompt: "When a new rule updates or contradicts an older habit, the older association still hijacks my recall under stress.",
    },
    {
      isReverse: false,
      prompt: "Before starting a new unit, I clear lingering notes and mentally label the context so memory traces stay cleanly separated.",
    },
  ],
  EXAM_AUTONOMIC_COMPOSURE: [
    {
      isReverse: false,
      prompt: "When a visible countdown timer ticks down during a test, my reading speed and reasoning remain calm and methodical.",
    },
    {
      isReverse: true,
      prompt: "Seeing a tight time limit makes my heart race and pushes me to click answers before checking every detail.",
    },
    {
      isReverse: false,
      prompt: "If I hit an unexpectedly difficult question early in an exam, I reset calmly without letting frustration spill into later items.",
    },
    {
      isReverse: true,
      prompt: "Under high-stakes time pressure, my working memory feels noticeably tighter than it does during untimed practice.",
    },
    {
      isReverse: false,
      prompt: "I maintain the same structured elimination steps during graded timed exams as I use during relaxed study sessions.",
    },
    {
      isReverse: true,
      prompt: "Falling slightly behind schedule on an assessment triggers a rush of panic that degrades my accuracy on straightforward items.",
    },
  ],
  QUALIFIER_PRECISION: [
    {
      isReverse: true,
      prompt: "I occasionally choose an option that fits the general topic while missing a reversing word such as EXCEPT or NOT.",
    },
    {
      isReverse: false,
      prompt: "Before inspecting answer choices, I consciously verify logical qualifiers like ONLY IF, FIRST, or BOTH.",
    },
    {
      isReverse: true,
      prompt: "When an option sounds reassuringly familiar, I sometimes lock it in without verifying whether both clauses hold.",
    },
    {
      isReverse: false,
      prompt: "I explicitly test each candidate choice against the exact boundary condition stated in the question stem.",
    },
    {
      isReverse: true,
      prompt: "Under fast pacing, I tend to skim past subtle priority or threshold words at the end of a prompt.",
    },
    {
      isReverse: false,
      prompt: "When two answer options look plausible, I re-check the stem's exact constraint rather than trusting my first gut impression.",
    },
  ],
  SENSORY_GATING: [
    {
      isReverse: false,
      prompt: "I can hold multi-step calculations in working memory smoothly even when steady ambient noise is present nearby.",
    },
    {
      isReverse: true,
      prompt: "Visual clutter, sidebars, or moving screen notifications rapidly disrupt my train of thought during complex reasoning.",
    },
    {
      isReverse: false,
      prompt: "Background chatter or humming equipment rarely slows my reading comprehension once I lock onto a task.",
    },
    {
      isReverse: true,
      prompt: "Even mild background sounds force me to restart mental sequences from the beginning.",
    },
    {
      isReverse: false,
      prompt: "I can focus narrowly on a central problem window without being pulled off-track by surrounding text or visual activity.",
    },
    {
      isReverse: true,
      prompt: "I require a completely silent, stripped-down visual environment to avoid losing track of sequential details.",
    },
  ],
};

const VALIDITY_BY_PAGE: Record<
  1 | 2 | 3 | 4 | 5 | 6,
  {
    subscale: ValidityItemKind;
    prompt: string;
    expectedAttentionValue?: number;
  }
> = {
  1: {
    subscale: "VALIDITY_INFREQ_1",
    prompt:
      "I routinely memorize four-hundred-page technical books word-for-word after glancing through them once.",
  },
  2: {
    subscale: "VALIDITY_ATTN_1",
    prompt:
      "To confirm attentive reading on this page, please select Agree (4) for this item.",
    expectedAttentionValue: 4,
  },
  3: {
    subscale: "VALIDITY_SYN_A",
    prompt:
      "Before finishing a study session, I close my notes and test whether I can reconstruct the core steps from memory.",
  },
  4: {
    subscale: "VALIDITY_INFREQ_2",
    prompt:
      "At no point in my life have I ever misplaced an object, forgotten a detail, or misread a single word.",
  },
  5: {
    subscale: "VALIDITY_ATTN_2",
    prompt: "For response-quality calibration on this row, please select Disagree (2).",
    expectedAttentionValue: 2,
  },
  6: {
    subscale: "VALIDITY_SYN_B",
    prompt:
      "At the end of a study block, I put away my materials and check if I can write out the main mechanism unassisted.",
  },
};

/**
 * Builds the 60-item inventory (6 Pages x 10 Items).
 * Each page contains all 9 subscales rotated (zero adjacent same-subscale items)
 * plus 1 embedded validity item inserted at slot 5 (0-indexed 4) or slot 6 (0-indexed 5).
 */
function buildInventory60(): readonly InventoryItemSpec[] {
  const pages: Array<1 | 2 | 3 | 4 | 5 | 6> = [1, 2, 3, 4, 5, 6];
  const items: InventoryItemSpec[] = [];
  let globalCounter = 0;

  for (const page of pages) {
    const pageIdx = page - 1; // 0..5
    // Rotate subscale ordering across pages so adjacent pages never even share boundary subscales
    const rotatedSubscales = INVENTORY_SUBSCALES.map(
      (_, i) => INVENTORY_SUBSCALES[(i + pageIdx * 2) % INVENTORY_SUBSCALES.length]
    );
    const validitySpec = VALIDITY_BY_PAGE[page];
    const insertPos = page % 2 === 1 ? 4 : 5; // 5th or 6th item on the page

    let coreCursor = 0;
    for (let slot = 0; slot < 10; slot++) {
      globalCounter += 1;
      if (slot === insertPos) {
        items.push({
          itemId: validitySpec.subscale,
          page,
          indexOnPage: slot + 1,
          globalIndex: globalCounter,
          subscale: validitySpec.subscale,
          isValidity: true,
          isReverse: false,
          expectedAttentionValue: validitySpec.expectedAttentionValue,
          prompt: validitySpec.prompt,
        });
      } else {
        const sub = rotatedSubscales[coreCursor++];
        const coreSpec = CORE_BY_SUBSCALE[sub][pageIdx];
        items.push({
          itemId: `INV_${sub}_${page}`,
          page,
          indexOnPage: slot + 1,
          globalIndex: globalCounter,
          subscale: sub,
          isValidity: false,
          isReverse: coreSpec.isReverse,
          prompt: coreSpec.prompt,
        });
      }
    }
  }

  return items;
}

export const STAGE8A_INVENTORY_60: readonly InventoryItemSpec[] = buildInventory60();

/* -------------------------------------------------------------------------- */
/* 2. Exact Fixed-Point-Free Derangements (!4 = 9) for Stage 8C Retest        */
/* -------------------------------------------------------------------------- */

export const DERANGEMENTS_4: readonly [number, number, number, number][] = [
  [1, 0, 3, 2],
  [1, 2, 3, 0],
  [1, 3, 0, 2],
  [2, 0, 3, 1],
  [2, 3, 0, 1],
  [2, 3, 1, 0],
  [3, 0, 1, 2],
  [3, 2, 0, 1],
  [3, 2, 1, 0],
];

const OPTION_LETTERS: readonly OptionLetter[] = ["A", "B", "C", "D"] as const;

export interface DerangedStemSpec extends Stage7CStemSpec {
  originalCorrectOption: OptionLetter;
  originalLureOption: OptionLetter;
  derangementIndex: number;
  derangementMap: readonly [number, number, number, number];
}

/**
 * Permutes a Stage 7C stem's 4 options [A, B, C, D] using DERANGEMENTS_4[idx % 9]
 * so ZERO options remain in their original Stage 7C quadrant.
 * newOptions[newIdx] = origOptions[perm[newIdx]] (since perm[i] !== i for all i).
 */
export function derangeStemForRetest(
  stem: Stage7CStemSpec,
  itemIdx: number,
  seed: number
): DerangedStemSpec {
  const derIdx = (((itemIdx + Math.floor(seed)) % DERANGEMENTS_4.length) + DERANGEMENTS_4.length) % DERANGEMENTS_4.length;
  const perm = DERANGEMENTS_4[derIdx];

  const origArr: readonly string[] = [
    stem.options.A,
    stem.options.B,
    stem.options.C,
    stem.options.D,
  ];
  const origCorrectIdx = OPTION_LETTERS.indexOf(stem.correctOption);
  const origLureIdx = OPTION_LETTERS.indexOf(stem.heuristicLureOption);

  const newOptions: Record<OptionLetter, string> = {
    A: origArr[perm[0]],
    B: origArr[perm[1]],
    C: origArr[perm[2]],
    D: origArr[perm[3]],
  };

  // Find new slot index where original correct and original lure landed
  const newCorrectIdx = perm.indexOf(origCorrectIdx);
  const newLureIdx = perm.indexOf(origLureIdx);

  return {
    ...stem,
    options: newOptions,
    correctOption: OPTION_LETTERS[newCorrectIdx],
    heuristicLureOption: OPTION_LETTERS[newLureIdx],
    originalCorrectOption: stem.correctOption,
    originalLureOption: stem.heuristicLureOption,
    derangementIndex: derIdx,
    derangementMap: perm,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. Spearman Rank Correlation Helper (Tie-Aware)                            */
/* -------------------------------------------------------------------------- */

function assignAverageRanks(values: number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) {
      j += 1;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].i] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

export function computeSpearmanRho(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  const rx = assignAverageRanks(xs.slice(0, n));
  const ry = assignAverageRanks(ys.slice(0, n));
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = rx[i] - mx;
    const dy = ry[i] - my;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX <= 1e-12 || denY <= 1e-12) return 0;
  return Number((num / Math.sqrt(denX * denY)).toFixed(4));
}
