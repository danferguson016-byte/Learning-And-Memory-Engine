export const DEFAULT_DATAPIPE_EXPERIMENT_ID = "UVxkScfsYKj2";

export const STORAGE_KEY = "SM_BATTERY_GATE6_V1";
export const DATAPIPE_ID_STORAGE_KEY = "SM_DATAPIPE_EXPERIMENT_ID_V1";
export const THEME_STORAGE_KEY = "SM_THEME_PREF_V1";

export interface StageDefinition {
  id: number;
  shortLabel: string;
  title: string;
  subtitle: string;
  durationMin: number;
  day: 1 | 2;
  inCvltRetentionZone: boolean;
  restCheckpointAfter: boolean;
  midStageRestCheckpoint: boolean;
  implemented: boolean;
  specSummary: string;
  paradigms: string[];
  estimatedTrials: number;
}

export const STAGES: StageDefinition[] = [
  {
    id: 0,
    shortLabel: "0 · Intake",
    title: "Stage 0: Hardware Calibration & Session Intake",
    subtitle: "Display timing audit, acoustic & speech calibration, and acute session ecology",
    durationMin: 3,
    day: 1,
    inCvltRetentionZone: false,
    restCheckpointAfter: false,
    midStageRestCheckpoint: false,
    implemented: true,
    specSummary:
      "50-frame JIT-warmed display refresh probe, iframe-safe browser zoom gate, dynamic-2^p Hermitian IFFT pink-noise loudness calibration, GC-safe TTS rate check, and acute/habitual ecology intake.",
    paradigms: ["intake_calibration"],
    estimatedTrials: 0,
  },
  {
    id: 1,
    shortLabel: "1 · Motor",
    title: "Stage 1: ISO 9241-411 Motor & Typing Baseline",
    subtitle: "40-trial 2x2 factorial Fitts ring and 28-word prefix-aligned typing covariate",
    durationMin: 3,
    day: 1,
    inCvltRetentionZone: false,
    restCheckpointAfter: false,
    midStageRestCheckpoint: false,
    implemented: true,
    specSummary:
      "Part 1A: 40 valid ballistic clicks across 10 stratified 4-cell mini-blocks (D ∈ {100, 200} px × W ∈ {20, 44} px) with hit-gated home center and bounce/gross-slip re-queueing. Part 1B: 196-char typing covariate scored via Semi-Global Prefix-Free DP.",
    paradigms: ["fitts_iso_ring", "typing_covariate"],
    estimatedTrials: 41,
  },
  {
    id: 2,
    shortLabel: "2 · Encoding",
    title: "Stage 2: Strategic Verbal Learning & Interference Encoding",
    subtitle: "CVLT-style multi-trial semantic list learning, List B interference, and short-delay probes",
    durationMin: 7.5,
    day: 1,
    inCvltRetentionZone: true,
    restCheckpointAfter: false,
    midStageRestCheckpoint: false,
    implemented: false,
    specSummary:
      "5 learning trials of 16 categorized domain-general concepts (4 semantic clusters), proactive/retroactive List B interference (2 shared + 2 unshared categories), and immediate free/cued recall. Opens the Continuous CVLT Retention Zone (Stages 2–5).",
    paradigms: ["cvlt_learning", "cvlt_list_b", "cvlt_short_delay"],
    estimatedTrials: 128,
  },
  {
    id: 3,
    shortLabel: "3 · Vigilance",
    title: "Stage 3: Phasic Attention, SART & Interruption Recovery",
    subtitle: "Sustained response inhibition, variable-ISI lapse censoring, and acoustic masking comparison",
    durationMin: 6.5,
    day: 1,
    inCvltRetentionZone: true,
    restCheckpointAfter: false,
    midStageRestCheckpoint: false,
    implemented: false,
    specSummary:
      "Go/No-Go sustained attention with controlled go-run lengths, dual ISI regimes (fast/slow), calibrated pink-noise vs. silence blocks, isolated censored lapse detection, and post-interruption recovery lag tracking.",
    paradigms: ["sart_vigilance", "interruption_recovery"],
    estimatedTrials: 160,
  },
  {
    id: 4,
    shortLabel: "4 · WM Span",
    title: "Stage 4: Complex Working Memory & Dual-Task Binding",
    subtitle: "Operation span with adaptive math deadlines and partial-credit unit (PCU) scoring",
    durationMin: 7.5,
    day: 1,
    inCvltRetentionZone: true,
    restCheckpointAfter: false,
    midStageRestCheckpoint: false,
    implemented: false,
    specSummary:
      "Set sizes 3–6 interleaved with secondary verification arithmetic under individualized adaptive deadlines, logging PCU proportions, secondary math accuracy, and burn-in/post-error spillover flags.",
    paradigms: ["complex_ospan"],
    estimatedTrials: 72,
  },
  {
    id: 5,
    shortLabel: "5 · Delay Recall",
    title: "Stage 5: 20-Minute Delayed Retrieval & Source Recognition",
    subtitle: "Long-delay free/cued recall, intrusion subtyping, and 4-way signal-detection recognition",
    durationMin: 5.5,
    day: 1,
    inCvltRetentionZone: true,
    restCheckpointAfter: true,
    midStageRestCheckpoint: false,
    implemented: false,
    specSummary:
      "Closes the Continuous CVLT Retention Zone (~20 min lag): delayed free recall, semantic-cued recall, hook-rescued recovery, and yes/no recognition decomposing targets vs. List B, semantic, and novel lures with calibrated confidence.",
    paradigms: ["cvlt_long_delay", "cvlt_recognition"],
    estimatedTrials: 64,
  },
  {
    id: 6,
    shortLabel: "6 · Exam Arch",
    title: "Stage 6: Exam-Architecture Reasoning & Foveal Hover Diagnostics",
    subtitle: "MouseView blur(9px) stem/option inspection, qualifier traps, and answer-revision kinematics",
    durationMin: 22,
    day: 1,
    inCvltRetentionZone: false,
    restCheckpointAfter: false,
    midStageRestCheckpoint: true,
    implemented: false,
    specSummary:
      "Domain-general deductive & quantitative 4AFC items under MouseView blur(9px) uniform-height cards (min-height 116px, >=300ms dwell gate), contrasting untimed vs. adaptive time pressure with a scheduled 90-second mid-Stage 6 Rest Checkpoint.",
    paradigms: ["exam_arch_untimed", "exam_arch_pressured"],
    estimatedTrials: 48,
  },
  {
    id: 7,
    shortLabel: "7 · Transfer",
    title: "Stage 7: Elaborative Encoding Modes & Multi-Format Transfer",
    subtitle: "Passive re-read vs. active retrieval-hook generation and Tier-1/Tier-2 transfer probes",
    durationMin: 9.5,
    day: 1,
    inCvltRetentionZone: false,
    restCheckpointAfter: false,
    midStageRestCheckpoint: false,
    implemented: false,
    specSummary:
      "Within-subject comparison of encoding modalities (visual text, calibrated TTS audio, active hook generation) tested via verbatim free explanation (Tier 1 & Tier 2 rubrics) and near/far 4AFC transfer with fluency-illusion calibration.",
    paradigms: ["encoding_study", "transfer_probe"],
    estimatedTrials: 44,
  },
  {
    id: 8,
    shortLabel: "8 · Triage",
    title: "Stage 8: Metacognitive Triage & Restudy Allocation",
    subtitle: "Weak-item prioritization, confidence calibration, and study-budget allocation under constraint",
    durationMin: 5.5,
    day: 1,
    inCvltRetentionZone: false,
    restCheckpointAfter: false,
    midStageRestCheckpoint: false,
    implemented: false,
    specSummary:
      "Participants rank-order 4-item mastery sets for limited restudy slots, capturing composite mastery rank, weak-item triage accuracy, Murphy Brier calibration, and effort-anchor verification.",
    paradigms: ["metacog_triage"],
    estimatedTrials: 32,
  },
  {
    id: 9,
    shortLabel: "9 · Complete",
    title: "Stage 9: Day-1 Completion & Telemetry Synchronization Hub",
    subtitle: "Encrypted DataPipe archival, Day-2 checksummed return token, and clinician telemetry audit",
    durationMin: 1,
    day: 1,
    inCvltRetentionZone: false,
    restCheckpointAfter: false,
    midStageRestCheckpoint: false,
    implemented: true,
    specSummary:
      "Empowering participant completion hub with zero diagnostic exposure, sequential sparse JSON + Tidy CSV DataPipe synchronization, ad-blocker direct download fallback, checksummed Day-2 return token, and Coach-only ISO motor & CSV inspector.",
    paradigms: ["completion_sync"],
    estimatedTrials: 0,
  },
  {
    id: 10,
    shortLabel: "10 · 24h Vault",
    title: "Stage 10: 24-Hour Post-Sleep Consolidation Vault",
    subtitle: "Overnight retention audit, sleep quality capture, and Day-2 consolidation sync",
    durationMin: 6,
    day: 2,
    inCvltRetentionZone: false,
    restCheckpointAfter: false,
    midStageRestCheckpoint: false,
    implemented: false,
    specSummary:
      "Accessed via FNV-1a checksummed Day-2 Return Link/Code after overnight sleep. Captures sleep hours and awakenings prior to 24h delayed recall, hook-verified transfer, and Day-2 DataPipe archival.",
    paradigms: ["followup_24h_recall", "followup_24h_transfer"],
    estimatedTrials: 48,
  },
];

export const DAY1_TOTAL_DURATION_MIN = STAGES.filter((s) => s.day === 1).reduce(
  (acc, s) => acc + s.durationMin,
  0
);

export function getStageById(id: number): StageDefinition {
  return STAGES.find((s) => s.id === id) ?? STAGES[0];
}
