import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildStage6OspanBank,
  buildStage6Schedule,
  OSPAN_CONSONANTS,
  scoreThreeSlotRecall,
  type OspanConsonant,
  type OspanMiniBlockSpec,
  type ScheduledStage6Cell,
  type SensoryCondition,
  type Stage6Format,
  type Stage6Hook,
  type Stage6Mode,
} from "../../data/stage6CrossoverBank";
import {
  cancelTts,
  ensureResumed,
  playPinkNoise,
  stopPinkNoise,
  waitForTtsVoices,
} from "../../engine/audioEngine";
import { useInputArmingDelay } from "../../engine/timingLoop";
import type { StageProps, TrialRecord } from "../../types/telemetry";
import { ProbabilityBar } from "../ui/ProbabilityBar";
import { RecallInput } from "../ui/RecallInput";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Eye,
  FastForward,
  Headphones,
  Layers,
  PauseCircle,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";

/* -------------------------------------------------------------------------- */
/* Constants & Module-Scoped GC-Safe Speech Utterance Pin                     */
/* -------------------------------------------------------------------------- */

const CARD_DURATION_MS = 26_000;
const COLD_PRETEST_SPLIT_MS = 8_000;
const ACTIVE_RECALL_SPLIT_MS = 14_000;
const LETTER_DISPLAY_MS = 1_000;
const PINK_WASHOUT_MS = 20_000;
const REST_CHECKPOINT_TOTAL_SEC = 90;
const REST_CHECKPOINT_EARLY_SEC = 20;
const DEFAULT_ADAPTIVE_DEADLINE_MS = 3_800;
const WARMUP_HARD_CAP_MS = 8_000;

// Pin active utterance at module scope to prevent V8 GC from cutting off Web Speech mid-sentence
let pinnedStage6Utterance: SpeechSynthesisUtterance | null = null;

type Stage6Phase =
  | "BRIEFING"
  | "C1_STUDY"
  | "C1_OSPAN_WARMUP_INTRO"
  | "C1_OSPAN_WARMUP"
  | "C1_OSPAN"
  | "C1_TEST"
  | "REST_CHECKPOINT_B"
  | "C2_STUDY"
  | "C2_OSPAN"
  | "C2_TEST";

type OspanSubPhase = "BLOCK_READY" | "MATH" | "LETTER" | "RECALL" | "WASHOUT";
type TestStep = 1 | 2 | 3 | 4;

interface EncodingSlotTelemetry {
  effectiveFormat: string;
  studyEndEpochMs: number;
  pretestChoice?: string;
  pretestCorrect?: boolean;
  pretestRtMs?: number;
  stemClozeInputs?: [string, string, string];
  stemClozeScore?: number;
  teachBackText?: string;
}

const HOOK_OPTIONS: ReadonlyArray<{ id: Stage6Hook; title: string; subtitle: string }> = [
  {
    id: "LEXICAL_ACRONYM",
    title: "Lexical Acronym",
    subtitle: "A 3-letter word cue mapping the three key terms",
  },
  {
    id: "CAUSAL_WHY_CHAIN",
    title: "Causal Why-Chain",
    subtitle: "A step-by-step physical rationale linking cause to safeguard",
  },
  {
    id: "ACTION_ANALOGY",
    title: "Action Analogy",
    subtitle: "An everyday physical comparison mirroring the mechanism",
  },
  {
    id: "SPATIAL_QUADRANT",
    title: "Spatial Quadrant",
    subtitle: "A directional mental map (e.g., Bottom → Center → Top)",
  },
];

const CROWDING_PARAGRAPHS: readonly string[] = [
  "Hydrodynamic manifold telemetry indicates that laminar boundary layers transition to turbulent shear regimes whenever Reynolds thresholds exceed critical viscosity ratios across converging aperture ducts. Calibration technicians inspect piezoresistive strain gauges along secondary bulkheads to verify zero-drift baselines prior to diurnal thermal cycling.",
  "Stratigraphic core logs from continental shelf basins document alternating carbonate laminae and fine-grained terrigenous silt beds deposited during Holocene sea-level oscillations. Micro-paleontological assemblages within each horizon establish chronostratigraphic tie points for regional subsidence models.",
  "Optical interferometry benches utilize low-expansion borosilicate spacers and multi-layer dielectric mirrors to suppress phase jitter below nanometer tolerances. Feedback servomechanisms continuously adjust piezoelectric actuators to compensate for ambient barometric density shifts inside the enclosure.",
  "Grid-scale synchronous condensers supply rotational inertia and reactive power stabilization during transient feeder faults across high-voltage transmission corridors. Automated protective relays sample three-phase phasor angles at sub-millisecond intervals to isolate faulted busbars without cascading frequency collapse.",
];

const CROWDING_TICKERS: readonly string[] = [
  "DELTA-BUS 04: 49.98 Hz | FLUX 1.042 | PHASE +0.18° | CAL NOMINAL",
  "MANIFOLD B-12: 101.34 kPa | FLOW 0.87 L/s | DRIFT -0.02% | LOCKED",
  "OPTIC BENCH 09: 632.8 nm | JITTER 0.41 nm | SERVO 98.4% | ACTIVE",
  "CORE LOG 77-A: 14.22 m | DENSITY 2.61 g/cm³ | POROSITY 11.4% | OK",
  "RELAY NODE 18: 230.4 kV | PF 0.994 | LATENCY 0.62 ms | STANDBY",
  "THERMAL LOOP 3: 294.1 K | GRADIENT 0.08 K/m | VALVE 44% | STEADY",
];

function formatLabel(fmt: Stage6Format | "PROGRESSIVE_REVEAL"): string {
  switch (fmt) {
    case "LINEAR_PROSE":
      return "Linear Prose";
    case "FLOWCHART_SCHEMATIC":
      return "Flowchart Schematic";
    case "CONTRAST_MATRIX_2X2":
      return "2×2 Contrast Matrix";
    case "BIMODAL_AUDIO_VISUAL":
      return "Bimodal Audio-Visual";
    case "PROGRESSIVE_REVEAL":
      return "Progressive Visual Reveal";
  }
}

function modeLabel(mode: Stage6Mode): string {
  switch (mode) {
    case "PURE_PASSIVE":
      return "Pure Study";
    case "COLD_PRETEST":
      return "Cold Pretest → Study";
    case "STEM_CLOZE":
      return "Study → Stem Cloze";
    case "TEACH_BACK":
      return "Study → One-Line Teach-Back";
  }
}

function sensoryLabel(cond: SensoryCondition): { title: string; detail: string } {
  switch (cond) {
    case "QUIET":
      return {
        title: "Quiet Acoustic Baseline",
        detail: "Silent room condition with a clean visual field.",
      };
    case "PINK_NOISE":
      return {
        title: "Broadband Pink Noise",
        detail:
          "Calibrated 1/f pink noise plays continuously during this mini-block, followed by a mandatory 20-second silent acoustic washout.",
      };
    case "VISUAL_CROWDING":
      return {
        title: "Visual Crowding Field",
        detail:
          "Silent audio with dense peripheral technical text and live status tickers surrounding the central task aperture.",
      };
  }
}

function makeFirstLetterStem(anchor: string): string {
  const clean = anchor.trim();
  if (clean.length <= 1) return clean;
  return `${clean[0]}${"_".repeat(Math.max(4, clean.length - 1))}`;
}

function computeAdaptiveDeadline(rts: number[]): number {
  const valid = rts.filter((rt) => Number.isFinite(rt) && rt >= 250 && rt <= WARMUP_HARD_CAP_MS);
  if (valid.length === 0) return DEFAULT_ADAPTIVE_DEADLINE_MS;
  const mean = valid.reduce((acc, v) => acc + v, 0) / valid.length;
  const variance =
    valid.length > 1
      ? valid.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / (valid.length - 1)
      : 400 * 400;
  const sd = Math.sqrt(variance);
  const raw = Math.round(mean + 2.5 * sd);
  return Math.min(5000, Math.max(2800, raw));
}

function meanOf(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((acc, v) => acc + v, 0) / nums.length;
}

/* -------------------------------------------------------------------------- */
/* Stage 6 Component                                                          */
/* -------------------------------------------------------------------------- */

export const Stage6_CrossoverSensoryGate: React.FC<StageProps> = ({
  payload,
  onSaveStageTrials,
  onCompleteStage,
  coachMode = false,
}) => {
  const seed = payload.meta.counterbalance_seed;
  const sessionUid = payload.meta.session_uid;
  const studyCode = payload.intake.study_code || "SM-01";
  const ttsVerified = payload.meta.tts_verified;
  const calibratedTtsRate = payload.meta.calibrated_tts_rate || 1.05;
  const ttsVoiceName = payload.meta.tts_voice_name || "";
  const calibratedGain = payload.meta.audio_calibrated_gain ?? 0.35;

  const schedule = useMemo(() => buildStage6Schedule(seed), [seed]);
  const ospanBank = useMemo(() => buildStage6OspanBank(seed), [seed]);
  const briefingArmed = useInputArmingDelay(450);

  // Top-level state machine
  const [phase, setPhase] = useState<Stage6Phase>("BRIEFING");

  // Phase A (Study) state
  const [studyPosInCycle, setStudyPosInCycle] = useState(0); // 0..7
  const [studyElapsedMs, setStudyElapsedMs] = useState(0);
  const [pretestSelection, setPretestSelection] = useState<string | null>(null);
  const [pretestRtMs, setPretestRtMs] = useState<number | null>(null);
  const [stemInputs, setStemInputs] = useState<[string, string, string]>(["", "", ""]);
  const [teachBackInput, setTeachBackInput] = useState("");
  const studyStartPerfRef = useRef<number>(0);
  const ttsStartedForSlotRef = useRef<number | null>(null);
  const ttsCancelledAt14ForSlotRef = useRef<number | null>(null);
  const stemInputsRef = useRef<[string, string, string]>(["", "", ""]);
  const teachBackRef = useRef<string>("");
  const pretestSelectionRef = useRef<string | null>(null);
  const pretestRtRef = useRef<number | null>(null);
  const encodingTelemetryRef = useRef<Record<number, EncodingSlotTelemetry>>({});
  const voicesCacheRef = useRef<SpeechSynthesisVoice[]>([]);

  // Phase B (OSPAN) state
  const [warmupIdx, setWarmupIdx] = useState(0); // 0..3
  const [warmupElapsedMs, setWarmupElapsedMs] = useState(0);
  const warmupRtsRef = useRef<number[]>([]);
  const [adaptiveDeadlineMs, setAdaptiveDeadlineMs] = useState(DEFAULT_ADAPTIVE_DEADLINE_MS);

  const [miniBlockPosInCycle, setMiniBlockPosInCycle] = useState(0); // 0..2
  const [ospanSubPhase, setOspanSubPhase] = useState<OspanSubPhase>("BLOCK_READY");
  const [setPosInBlock, setSetPosInBlock] = useState(0); // 0..2
  const [itemPosInSet, setItemPosInSet] = useState(0); // 0..setSize-1
  const [mathElapsedMs, setMathElapsedMs] = useState(0);
  const [washoutRemainingMs, setWashoutRemainingMs] = useState(PINK_WASHOUT_MS);
  const [selectedLetters, setSelectedLetters] = useState<string[]>([]);
  const [actualAudioState, setActualAudioState] = useState<string>("silent");
  const [tickerIdx, setTickerIdx] = useState(0);

  // Running Unsworth math accuracy tracker (non-blocking)
  const [mathStats, setMathStats] = useState<{ correct: number; total: number }>({
    correct: 0,
    total: 0,
  });
  const mathOnsetPerfRef = useRef<number>(0);
  const mathAnsweredLockRef = useRef<boolean>(false);
  const setMathCorrectCountRef = useRef<number>(0);
  const setTimeoutsCountRef = useRef<number>(0);
  const recallOnsetPerfRef = useRef<number>(0);

  // Phase C (4-Step Test Staircase) state
  const [testPosInCycle, setTestPosInCycle] = useState(0); // 0..7
  const [testStep, setTestStep] = useState<TestStep>(1);
  const [tier1Inputs, setTier1Inputs] = useState<[string, string, string]>(["", "", ""]);
  const [tier1Confidence, setTier1Confidence] = useState<number | null>(null);
  const [tier1ScoreResult, setTier1ScoreResult] = useState<{
    slotScores: [0 | 1, 0 | 1, 0 | 1];
    totalScore: number;
  }>({ slotScores: [0, 0, 0], totalScore: 0 });
  const [chosenHook, setChosenHook] = useState<Stage6Hook | null>(null);
  const [tier2Inputs, setTier2Inputs] = useState<[string, string, string]>(["", "", ""]);
  const [tier2ScoreResult, setTier2ScoreResult] = useState<{
    slotScores: [0 | 1, 0 | 1, 0 | 1];
    totalScore: number;
  }>({ slotScores: [0, 0, 0], totalScore: 0 });
  const [transferChoiceKey, setTransferChoiceKey] = useState<"A" | "B" | "C" | "D" | null>(null);
  const testStartEpochRef = useRef<number>(Date.now());
  const testStepOnsetPerfRef = useRef<number>(performance.now());
  const stepRtsRef = useRef<{ s1: number; s2: number; s3: number }>({ s1: 0, s2: 0, s3: 0 });

  // Mid-stage Rest Checkpoint B state
  const [restElapsedSec, setRestElapsedSec] = useState(0);
  const restStartPerfRef = useRef<number>(0);

  // Accumulated telemetry rows across Cycle 1 + Cycle 2
  const systemRowsRef = useRef<TrialRecord[]>([]);
  const ospanSetRowsRef = useRef<TrialRecord[]>([]);
  const ospanMathRowsRef = useRef<TrialRecord[]>([]);
  const mathTrialCounterRef = useRef<number>(0);
  const setTrialCounterRef = useRef<number>(0);
  const hasFinalizedRef = useRef<boolean>(false);

  // Keep live refs synchronized for auto-flush on 26.0s boundary
  useEffect(() => {
    stemInputsRef.current = stemInputs;
  }, [stemInputs]);
  useEffect(() => {
    teachBackRef.current = teachBackInput;
  }, [teachBackInput]);
  useEffect(() => {
    pretestSelectionRef.current = pretestSelection;
  }, [pretestSelection]);
  useEffect(() => {
    pretestRtRef.current = pretestRtMs;
  }, [pretestRtMs]);

  // Preload Web Speech voices once + strict cleanup on unmount
  useEffect(() => {
    let active = true;
    waitForTtsVoices(800).then((voices) => {
      if (active) voicesCacheRef.current = voices;
    });
    return () => {
      active = false;
      cancelTts();
      pinnedStage6Utterance = null;
      stopPinkNoise();
    };
  }, []);

  // Visual crowding 1.2 Hz (833 ms) peripheral ticker
  const activeMiniBlocks: OspanMiniBlockSpec[] =
    phase === "C2_OSPAN" ? ospanBank.cycle2MiniBlocks : ospanBank.cycle1MiniBlocks;
  const currentMiniBlock: OspanMiniBlockSpec | undefined = activeMiniBlocks[miniBlockPosInCycle];
  const isVisualCrowdingActive =
    (phase === "C1_OSPAN" || phase === "C2_OSPAN") &&
    currentMiniBlock?.sensoryCondition === "VISUAL_CROWDING" &&
    (ospanSubPhase === "MATH" || ospanSubPhase === "LETTER" || ospanSubPhase === "RECALL");

  useEffect(() => {
    if (!isVisualCrowdingActive) return;
    const id = window.setInterval(() => {
      setTickerIdx((prev) => (prev + 1) % CROWDING_TICKERS.length);
    }, 833);
    return () => window.clearInterval(id);
  }, [isVisualCrowdingActive]);

  // Helper: speak 35-word system prose with GC-pinned SpeechSynthesisUtterance
  const speakSystemProse = useCallback(
    (text: string) => {
      if (!ttsVerified || typeof window === "undefined" || !("speechSynthesis" in window)) {
        return;
      }
      cancelTts();
      try {
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = Math.min(1.65, Math.max(0.85, calibratedTtsRate));
        utter.pitch = 1.0;
        utter.volume = 1.0;

        const voices =
          voicesCacheRef.current.length > 0
            ? voicesCacheRef.current
            : window.speechSynthesis.getVoices();
        if (voices.length > 0) {
          const matched =
            voices.find((v) => ttsVoiceName && ttsVoiceName.startsWith(v.name)) ||
            voices.find((v) => v.lang.toLowerCase().startsWith("en") && v.default) ||
            voices.find((v) => v.lang.toLowerCase().startsWith("en")) ||
            voices[0];
          if (matched) utter.voice = matched;
        }
        utter.onend = () => {
          if (pinnedStage6Utterance === utter) pinnedStage6Utterance = null;
        };
        utter.onerror = () => {
          if (pinnedStage6Utterance === utter) pinnedStage6Utterance = null;
        };
        pinnedStage6Utterance = utter;
        window.speechSynthesis.speak(utter);
      } catch {
        pinnedStage6Utterance = null;
      }
    },
    [calibratedTtsRate, ttsVerified, ttsVoiceName]
  );

  // Active study cell
  const activeStudyCycle: 1 | 2 = phase === "C2_STUDY" ? 2 : 1;
  const activeStudySlotIndex = activeStudyCycle === 1 ? studyPosInCycle : 8 + studyPosInCycle;
  const currentStudyCell: ScheduledStage6Cell | undefined =
    phase === "C1_STUDY" || phase === "C2_STUDY" ? schedule[activeStudySlotIndex] : undefined;

  // Helper: advance study card and flush encoding telemetry
  const finishCurrentStudyCard = useCallback(
    (cell: ScheduledStage6Cell, cycle: 1 | 2, posInCycle: number) => {
      cancelTts();
      pinnedStage6Utterance = null;

      const effectiveFormat =
        cell.assignedFormat === "BIMODAL_AUDIO_VISUAL" && !ttsVerified
          ? "PROGRESSIVE_REVEAL"
          : cell.assignedFormat;

      const record: EncodingSlotTelemetry = {
        effectiveFormat,
        studyEndEpochMs: Date.now(),
      };

      if (cell.encodingMode === "COLD_PRETEST") {
        const picked = pretestSelectionRef.current;
        const opt = cell.coldPretestOptions.find((o) => o.label === picked);
        record.pretestChoice = picked ?? "NO_RESPONSE";
        record.pretestCorrect = Boolean(opt?.isCorrect);
        record.pretestRtMs = pretestRtRef.current ?? undefined;
      } else if (cell.encodingMode === "STEM_CLOZE") {
        const inputs = [...stemInputsRef.current] as [string, string, string];
        const scored = scoreThreeSlotRecall(inputs, cell.system.anchors);
        record.stemClozeInputs = inputs;
        record.stemClozeScore = scored.totalScore;
      } else if (cell.encodingMode === "TEACH_BACK") {
        record.teachBackText = teachBackRef.current.trim();
      }

      encodingTelemetryRef.current[cell.slotIndex] = record;

      // Reset transient per-card inputs
      setPretestSelection(null);
      setPretestRtMs(null);
      setStemInputs(["", "", ""]);
      setTeachBackInput("");
      setStudyElapsedMs(0);

      if (posInCycle + 1 < 8) {
        setStudyPosInCycle(posInCycle + 1);
      } else if (cycle === 1) {
        setWarmupIdx(0);
        setWarmupElapsedMs(0);
        warmupRtsRef.current = [];
        setPhase("C1_OSPAN_WARMUP_INTRO");
      } else {
        setMiniBlockPosInCycle(0);
        setOspanSubPhase("BLOCK_READY");
        setSetPosInBlock(0);
        setItemPosInSet(0);
        setPhase("C2_OSPAN");
      }
    },
    [ttsVerified]
  );

  // Study card 26.0s high-precision rAF clock + TTS scheduling & 14.0s cutoff
  useEffect(() => {
    if ((phase !== "C1_STUDY" && phase !== "C2_STUDY") || !currentStudyCell) return;

    const cycle: 1 | 2 = phase === "C1_STUDY" ? 1 : 2;
    const slotIdx = currentStudyCell.slotIndex;
    const isBimodalLive =
      currentStudyCell.assignedFormat === "BIMODAL_AUDIO_VISUAL" && ttsVerified;
    const isColdPretest = currentStudyCell.encodingMode === "COLD_PRETEST";
    const hasActiveRecallSplit =
      currentStudyCell.encodingMode === "STEM_CLOZE" ||
      currentStudyCell.encodingMode === "TEACH_BACK";

    studyStartPerfRef.current = performance.now();
    ttsStartedForSlotRef.current = null;
    ttsCancelledAt14ForSlotRef.current = null;
    setStudyElapsedMs(0);

    // Start TTS immediately at t=0 for Bimodal cards unless Cold Pretest delays study until t=8.0s
    if (isBimodalLive && !isColdPretest) {
      ttsStartedForSlotRef.current = slotIdx;
      speakSystemProse(currentStudyCell.system.prose35);
    }

    let rafId = 0;
    let completed = false;

    const tick = () => {
      if (completed) return;
      const elapsed = performance.now() - studyStartPerfRef.current;

      // Cold Pretest Bimodal starts TTS right at 8.0s when full card reveals
      if (
        isBimodalLive &&
        isColdPretest &&
        elapsed >= COLD_PRETEST_SPLIT_MS &&
        ttsStartedForSlotRef.current !== slotIdx
      ) {
        ttsStartedForSlotRef.current = slotIdx;
        speakSystemProse(currentStudyCell.system.prose35);
      }

      // STEM_CLOZE / TEACH_BACK must cancel TTS strictly at 14.0s
      if (
        hasActiveRecallSplit &&
        elapsed >= ACTIVE_RECALL_SPLIT_MS &&
        ttsCancelledAt14ForSlotRef.current !== slotIdx
      ) {
        ttsCancelledAt14ForSlotRef.current = slotIdx;
        cancelTts();
        pinnedStage6Utterance = null;
      }

      if (elapsed >= CARD_DURATION_MS) {
        completed = true;
        finishCurrentStudyCard(currentStudyCell, cycle, studyPosInCycle);
        return;
      }

      setStudyElapsedMs(elapsed);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      completed = true;
      cancelAnimationFrame(rafId);
      cancelTts();
      pinnedStage6Utterance = null;
    };
  }, [
    phase,
    studyPosInCycle,
    currentStudyCell,
    ttsVerified,
    speakSystemProse,
    finishCurrentStudyCard,
  ]);

  /* ------------------------------------------------------------------------ */
  /* Phase B: OSPAN Warm-Up & Sensory Mini-Block Logic                        */
  /* ------------------------------------------------------------------------ */

  const recordWarmupResponse = useCallback(
    (answeredTrue: boolean | null, rtMs: number, osRtMs: number | undefined, timedOut: boolean) => {
      if (mathAnsweredLockRef.current) return;
      mathAnsweredLockRef.current = true;

      const eq = ospanBank.warmupEquations[warmupIdx];
      const isCorrect = !timedOut && answeredTrue !== null && answeredTrue === eq.isTrue;
      mathTrialCounterRef.current += 1;

      if (!timedOut) {
        warmupRtsRef.current.push(rtMs);
      }

      ospanMathRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 6,
        paradigm: "OSPAN_MATH",
        block: "WARMUP",
        trial_index: mathTrialCounterRef.current,
        stimulus_id: eq.equationId,
        condition: "QUIET",
        actual_audio_state: "silent",
        is_burn_in: true,
        adaptive_deadline_ms: WARMUP_HARD_CAP_MS,
        deadline_exceeded: timedOut,
        timeout_flag: timedOut,
        onset_perf_ms: Number(mathOnsetPerfRef.current.toFixed(2)),
        response_perf_ms: Number((mathOnsetPerfRef.current + rtMs).toFixed(2)),
        rt_ms: Number(rtMs.toFixed(2)),
        os_rt_ms: osRtMs,
        response_value: timedOut ? "TIMEOUT" : answeredTrue ? "TRUE" : "FALSE",
        correct: isCorrect ? 1 : 0,
        secondary_math_correct: isCorrect ? 1 : 0,
      });

      if (warmupIdx + 1 < ospanBank.warmupEquations.length) {
        setWarmupIdx(warmupIdx + 1);
      } else {
        const computedDeadline = computeAdaptiveDeadline(warmupRtsRef.current);
        setAdaptiveDeadlineMs(computedDeadline);
        setMiniBlockPosInCycle(0);
        setOspanSubPhase("BLOCK_READY");
        setSetPosInBlock(0);
        setItemPosInSet(0);
        setPhase("C1_OSPAN");
      }
    },
    [ospanBank.warmupEquations, seed, sessionUid, studyCode, warmupIdx]
  );

  // Warm-up rAF timer & keyboard listener
  useEffect(() => {
    if (phase !== "C1_OSPAN_WARMUP") return;
    mathAnsweredLockRef.current = false;
    mathOnsetPerfRef.current = performance.now();
    setWarmupElapsedMs(0);

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "KeyF" || e.code === "KeyJ" || e.code === "Space") {
        e.preventDefault();
      }
      if (e.repeat || mathAnsweredLockRef.current) return;
      if (e.code !== "KeyF" && e.code !== "KeyJ") return;
      const now = performance.now();
      const rt = Math.max(0, now - mathOnsetPerfRef.current);
      const rawOs = typeof e.timeStamp === "number" ? e.timeStamp - mathOnsetPerfRef.current : NaN;
      const osRt =
        Number.isFinite(rawOs) && rawOs >= 0 && Math.abs(rawOs - rt) < 5000
          ? Number(rawOs.toFixed(2))
          : undefined;
      recordWarmupResponse(e.code === "KeyF", rt, osRt, false);
    };

    window.addEventListener("keydown", onKeyDown, { passive: false });

    let rafId = 0;
    const tick = () => {
      if (mathAnsweredLockRef.current) return;
      const elapsed = performance.now() - mathOnsetPerfRef.current;
      if (elapsed >= WARMUP_HARD_CAP_MS) {
        recordWarmupResponse(null, WARMUP_HARD_CAP_MS, undefined, true);
        return;
      }
      setWarmupElapsedMs(elapsed);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      cancelAnimationFrame(rafId);
    };
  }, [phase, warmupIdx, recordWarmupResponse]);

  // Begin Sensory Mini-Block (must be triggered by explicit user click for Web Audio unlock)
  const handleStartSensoryMiniBlock = async () => {
    if (!currentMiniBlock) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const state = await ensureResumed();
    let loggedAudio = `${state}:silent`;

    if (currentMiniBlock.sensoryCondition === "PINK_NOISE") {
      const res = await playPinkNoise(calibratedGain, { loop: true });
      loggedAudio = `${res.state}:pink_gain_${calibratedGain.toFixed(2)}`;
    } else {
      stopPinkNoise();
    }

    setActualAudioState(loggedAudio);
    setSetPosInBlock(0);
    setItemPosInSet(0);
    setMathElapsedMs(0);
    setSelectedLetters([]);
    setMathCorrectCountRef.current = 0;
    setTimeoutsCountRef.current = 0;
    setOspanSubPhase("MATH");
  };

  const currentOspanSet = currentMiniBlock?.sets[setPosInBlock];
  const currentOspanItem = currentOspanSet?.items[itemPosInSet];

  // Record active OSPAN math response
  const recordActiveMathResponse = useCallback(
    (answeredTrue: boolean | null, rtMs: number, osRtMs: number | undefined, timedOut: boolean) => {
      if (mathAnsweredLockRef.current || !currentMiniBlock || !currentOspanSet || !currentOspanItem) {
        return;
      }
      mathAnsweredLockRef.current = true;

      const eq = currentOspanItem.equation;
      const isCorrect = !timedOut && answeredTrue !== null && answeredTrue === eq.isTrue;
      mathTrialCounterRef.current += 1;

      if (isCorrect) setMathCorrectCountRef.current += 1;
      if (timedOut) setTimeoutsCountRef.current += 1;

      setMathStats((prev) => ({
        correct: prev.correct + (isCorrect ? 1 : 0),
        total: prev.total + 1,
      }));

      ospanMathRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 6,
        paradigm: "OSPAN_MATH",
        block: `C${currentMiniBlock.cycle}_MB${currentMiniBlock.miniBlockIndex + 1}_S${setPosInBlock + 1}`,
        trial_index: mathTrialCounterRef.current,
        presentation_pos: itemPosInSet + 1,
        set_size: currentOspanSet.setSize,
        stimulus_id: eq.equationId,
        condition: currentMiniBlock.sensoryCondition,
        actual_audio_state: actualAudioState,
        is_burn_in: false,
        adaptive_deadline_ms: adaptiveDeadlineMs,
        deadline_exceeded: timedOut,
        timeout_flag: timedOut,
        onset_perf_ms: Number(mathOnsetPerfRef.current.toFixed(2)),
        response_perf_ms: Number((mathOnsetPerfRef.current + rtMs).toFixed(2)),
        rt_ms: Number(rtMs.toFixed(2)),
        os_rt_ms: osRtMs,
        response_value: timedOut ? "TIMEOUT" : answeredTrue ? "TRUE" : "FALSE",
        correct: isCorrect ? 1 : 0,
        secondary_math_correct: isCorrect ? 1 : 0,
      });

      setOspanSubPhase("LETTER");
    },
    [
      actualAudioState,
      adaptiveDeadlineMs,
      currentMiniBlock,
      currentOspanItem,
      currentOspanSet,
      itemPosInSet,
      seed,
      sessionUid,
      setPosInBlock,
      studyCode,
    ]
  );

  // Active OSPAN Math timer + F/J keyboard listener
  useEffect(() => {
    if ((phase !== "C1_OSPAN" && phase !== "C2_OSPAN") || ospanSubPhase !== "MATH") return;
    mathAnsweredLockRef.current = false;
    mathOnsetPerfRef.current = performance.now();
    setMathElapsedMs(0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "KeyF" || e.code === "KeyJ" || e.code === "Space") {
        e.preventDefault();
      }
      if (e.repeat || mathAnsweredLockRef.current) return;
      if (e.code !== "KeyF" && e.code !== "KeyJ") return;
      const now = performance.now();
      const rt = Math.max(0, now - mathOnsetPerfRef.current);
      const rawOs = typeof e.timeStamp === "number" ? e.timeStamp - mathOnsetPerfRef.current : NaN;
      const osRt =
        Number.isFinite(rawOs) && rawOs >= 0 && Math.abs(rawOs - rt) < 5000
          ? Number(rawOs.toFixed(2))
          : undefined;
      recordActiveMathResponse(e.code === "KeyF", rt, osRt, false);
    };

    window.addEventListener("keydown", onKeyDown, { passive: false });

    let rafId = 0;
    const tick = () => {
      if (mathAnsweredLockRef.current) return;
      const elapsed = performance.now() - mathOnsetPerfRef.current;
      if (elapsed >= adaptiveDeadlineMs) {
        recordActiveMathResponse(null, adaptiveDeadlineMs, undefined, true);
        return;
      }
      setMathElapsedMs(elapsed);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      cancelAnimationFrame(rafId);
    };
  }, [
    phase,
    ospanSubPhase,
    miniBlockPosInCycle,
    setPosInBlock,
    itemPosInSet,
    adaptiveDeadlineMs,
    recordActiveMathResponse,
  ]);

  // Active OSPAN 1000ms Consonant Presentation
  useEffect(() => {
    if ((phase !== "C1_OSPAN" && phase !== "C2_OSPAN") || ospanSubPhase !== "LETTER") return;
    if (!currentOspanSet) return;

    const startPerf = performance.now();
    let rafId = 0;
    const tick = () => {
      if (performance.now() - startPerf >= LETTER_DISPLAY_MS) {
        if (itemPosInSet + 1 < currentOspanSet.setSize) {
          setItemPosInSet(itemPosInSet + 1);
          setOspanSubPhase("MATH");
        } else {
          setSelectedLetters([]);
          recallOnsetPerfRef.current = performance.now();
          setOspanSubPhase("RECALL");
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [phase, ospanSubPhase, currentOspanSet, itemPosInSet]);

  // Advance after completing an OSPAN Mini-Block (or after Pink Noise 20s Washout)
  const advanceAfterMiniBlock = useCallback(() => {
    stopPinkNoise();
    const cycle: 1 | 2 = phase === "C2_OSPAN" ? 2 : 1;
    if (miniBlockPosInCycle + 1 < 3) {
      setMiniBlockPosInCycle(miniBlockPosInCycle + 1);
      setSetPosInBlock(0);
      setItemPosInSet(0);
      setOspanSubPhase("BLOCK_READY");
    } else {
      // Transition to Phase C (Matched-Order 4-Step Tests)
      setTestPosInCycle(0);
      setTestStep(1);
      setTier1Inputs(["", "", ""]);
      setTier1Confidence(null);
      setChosenHook(null);
      setTier2Inputs(["", "", ""]);
      setTransferChoiceKey(null);
      testStartEpochRef.current = Date.now();
      testStepOnsetPerfRef.current = performance.now();
      stepRtsRef.current = { s1: 0, s2: 0, s3: 0 };
      setPhase(cycle === 1 ? "C1_TEST" : "C2_TEST");
    }
  }, [miniBlockPosInCycle, phase]);

  // Mandatory 20.0s Silent Acoustic Washout timer after PINK_NOISE mini-block
  useEffect(() => {
    if ((phase !== "C1_OSPAN" && phase !== "C2_OSPAN") || ospanSubPhase !== "WASHOUT") return;
    stopPinkNoise();
    const startPerf = performance.now();
    setWashoutRemainingMs(PINK_WASHOUT_MS);

    let rafId = 0;
    const tick = () => {
      const elapsed = performance.now() - startPerf;
      const remaining = Math.max(0, PINK_WASHOUT_MS - elapsed);
      setWashoutRemainingMs(remaining);
      if (remaining <= 0) {
        advanceAfterMiniBlock();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [phase, ospanSubPhase, advanceAfterMiniBlock]);

  // Submit OSPAN serial recall set
  const handleSubmitOspanRecall = () => {
    if (!currentMiniBlock || !currentOspanSet) return;
    const nowPerf = performance.now();
    const rtMs = Math.max(0, nowPerf - recallOnsetPerfRef.current);

    const targets = currentOspanSet.items.map((it) => it.letter);
    const padded = Array.from({ length: currentOspanSet.setSize }, (_, i) => selectedLetters[i] ?? "?");
    let exactMatches = 0;
    for (let i = 0; i < targets.length; i++) {
      if (padded[i] === targets[i]) exactMatches += 1;
    }

    const pcu = Number((exactMatches / currentOspanSet.setSize).toFixed(4));
    const mathAcc = Number((setMathCorrectCountRef.current / currentOspanSet.setSize).toFixed(4));
    setTrialCounterRef.current += 1;

    ospanSetRowsRef.current.push({
      session_uid: sessionUid,
      study_code: studyCode,
      counterbalance_seed: seed,
      is_synthetic: false,
      stage_id: 6,
      paradigm: "OSPAN_SET",
      block: `C${currentMiniBlock.cycle}_MB${currentMiniBlock.miniBlockIndex + 1}`,
      trial_index: setTrialCounterRef.current,
      set_size: currentOspanSet.setSize,
      stimulus_id: `OSPAN_C${currentMiniBlock.cycle}_MB${currentMiniBlock.miniBlockIndex + 1}_S${setPosInBlock + 1}`,
      condition: currentMiniBlock.sensoryCondition,
      actual_audio_state: actualAudioState,
      adaptive_deadline_ms: adaptiveDeadlineMs,
      deadline_exceeded: setTimeoutsCountRef.current > 0,
      onset_perf_ms: Number(recallOnsetPerfRef.current.toFixed(2)),
      response_perf_ms: Number(nowPerf.toFixed(2)),
      rt_ms: Number(rtMs.toFixed(2)),
      response_value: padded.join(""),
      correct: exactMatches === currentOspanSet.setSize ? 1 : 0,
      pcu_proportion: pcu,
      secondary_math_correct: mathAcc,
      extra_json: JSON.stringify({
        cycle: currentMiniBlock.cycle,
        mini_block: currentMiniBlock.miniBlockIndex + 1,
        target_letters: targets.join(""),
        recalled_letters: padded.join(""),
        exact_matches: exactMatches,
        set_math_correct: setMathCorrectCountRef.current,
        set_timeouts: setTimeoutsCountRef.current,
      }),
    });

    setMathCorrectCountRef.current = 0;
    setTimeoutsCountRef.current = 0;
    setSelectedLetters([]);

    if (setPosInBlock + 1 < currentMiniBlock.sets.length) {
      setSetPosInBlock(setPosInBlock + 1);
      setItemPosInSet(0);
      setOspanSubPhase("MATH");
    } else if (currentMiniBlock.sensoryCondition === "PINK_NOISE") {
      // Mandatory immediate stop + 20.0s silent acoustic washout
      stopPinkNoise();
      setOspanSubPhase("WASHOUT");
    } else {
      advanceAfterMiniBlock();
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Mid-Stage 90-Second Rest Checkpoint B                                    */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    if (phase !== "REST_CHECKPOINT_B") return;
    stopPinkNoise();
    cancelTts();
    restStartPerfRef.current = performance.now();
    setRestElapsedSec(0);

    const id = window.setInterval(() => {
      const sec = Math.floor((performance.now() - restStartPerfRef.current) / 1000);
      setRestElapsedSec(sec);
    }, 250);
    return () => window.clearInterval(id);
  }, [phase]);

  const handleStartCycle2 = () => {
    setStudyPosInCycle(0);
    setStudyElapsedMs(0);
    setPretestSelection(null);
    setPretestRtMs(null);
    setStemInputs(["", "", ""]);
    setTeachBackInput("");
    setPhase("C2_STUDY");
  };

  /* ------------------------------------------------------------------------ */
  /* Phase C: Matched-Order Zero-Feedback 4-Step Test Staircase               */
  /* ------------------------------------------------------------------------ */

  const activeTestCycle: 1 | 2 = phase === "C2_TEST" ? 2 : 1;
  const activeTestSlotIndex = activeTestCycle === 1 ? testPosInCycle : 8 + testPosInCycle;
  const currentTestCell: ScheduledStage6Cell | undefined =
    phase === "C1_TEST" || phase === "C2_TEST" ? schedule[activeTestSlotIndex] : undefined;

  const finalizeAndSaveStage6 = useCallback(() => {
    if (hasFinalizedRef.current) return;
    hasFinalizedRef.current = true;
    stopPinkNoise();
    cancelTts();

    const sysRows = systemRowsRef.current;
    const setRows = ospanSetRowsRef.current;
    const mathRows = ospanMathRowsRef.current;

    const overallT1 = meanOf(sysRows.map((r) => r.tier1_score_0_3 ?? 0));
    const overallT2 = meanOf(sysRows.map((r) => r.tier2_score_0_3 ?? 0));
    const overallTransfer = meanOf(sysRows.map((r) => Number(r.transfer_4afc_correct ?? 0)));

    const computeFactorStats = (
      levels: readonly string[],
      getter: (r: TrialRecord) => string | undefined
    ) => {
      const out: Record<
        string,
        {
          n: number;
          mean_tier1: number;
          mean_tier2: number;
          mean_transfer: number;
          mean_rescued: number;
          tier1_multiplier: number;
        }
      > = {};
      for (const lvl of levels) {
        const subset = sysRows.filter((r) => getter(r) === lvl);
        const m1 = meanOf(subset.map((r) => r.tier1_score_0_3 ?? 0));
        const m2 = meanOf(subset.map((r) => r.tier2_score_0_3 ?? 0));
        const mt = meanOf(subset.map((r) => Number(r.transfer_4afc_correct ?? 0)));
        const mr = meanOf(subset.map((r) => r.hook_rescued_count ?? 0));
        out[lvl] = {
          n: subset.length,
          mean_tier1: Number(m1.toFixed(3)),
          mean_tier2: Number(m2.toFixed(3)),
          mean_transfer: Number(mt.toFixed(3)),
          mean_rescued: Number(mr.toFixed(3)),
          tier1_multiplier: overallT1 > 0 ? Number((m1 / overallT1).toFixed(3)) : 1.0,
        };
      }
      return out;
    };

    const formatStats = computeFactorStats(
      ["LINEAR_PROSE", "FLOWCHART_SCHEMATIC", "CONTRAST_MATRIX_2X2", "BIMODAL_AUDIO_VISUAL"],
      (r) => r.assigned_oa_format
    );
    const modeStats = computeFactorStats(
      ["PURE_PASSIVE", "COLD_PRETEST", "STEM_CLOZE", "TEACH_BACK"],
      (r) => r.encoding_mode
    );
    const hookStats = computeFactorStats(
      ["LEXICAL_ACRONYM", "CAUSAL_WHY_CHAIN", "ACTION_ANALOGY", "SPATIAL_QUADRANT"],
      (r) => r.retrieval_hook_type
    );

    const sensoryPcu = (cond: SensoryCondition) =>
      meanOf(setRows.filter((r) => r.condition === cond).map((r) => r.pcu_proportion ?? 0));
    const sensoryMath = (cond: SensoryCondition) =>
      meanOf(
        mathRows
          .filter((r) => !r.is_burn_in && r.condition === cond)
          .map((r) => Number(r.secondary_math_correct ?? 0))
      );

    const quietPcu = sensoryPcu("QUIET");
    const pinkPcu = sensoryPcu("PINK_NOISE");
    const crowdingPcu = sensoryPcu("VISUAL_CROWDING");

    const quietMath = sensoryMath("QUIET");
    const pinkMath = sensoryMath("PINK_NOISE");
    const crowdingMath = sensoryMath("VISUAL_CROWDING");

    const activeMathRows = mathRows.filter((r) => !r.is_burn_in);
    const overallMathAcc = meanOf(activeMathRows.map((r) => Number(r.secondary_math_correct ?? 0)));
    const overallPcu = meanOf(setRows.map((r) => r.pcu_proportion ?? 0));

    const summaryRow: TrialRecord = {
      session_uid: sessionUid,
      study_code: studyCode,
      counterbalance_seed: seed,
      is_synthetic: false,
      stage_id: 6,
      paradigm: "STAGE6_SUMMARY",
      block: "SUMMARY",
      trial_index: 1,
      adaptive_deadline_ms: adaptiveDeadlineMs,
      pcu_proportion: Number(overallPcu.toFixed(4)),
      secondary_math_correct: Number(overallMathAcc.toFixed(4)),
      tier1_score_0_3: Number(overallT1.toFixed(3)),
      tier2_score_0_3: Number(overallT2.toFixed(3)),
      hook_rescued_count: Number((overallT2 - overallT1).toFixed(3)),
      transfer_4afc_correct: Number(overallTransfer.toFixed(3)),
      extra_json: JSON.stringify({
        oa_design: "GF4_OA_16_5_4_2",
        tts_verified: ttsVerified,
        adaptive_deadline_ms: adaptiveDeadlineMs,
        unsworth_math_pct: Number((overallMathAcc * 100).toFixed(1)),
        unsworth_threshold_met: overallMathAcc >= 0.85,
        format_multipliers: formatStats,
        mode_multipliers: modeStats,
        hook_multipliers: hookStats,
        sensory_ospan: {
          quiet_pcu: Number(quietPcu.toFixed(4)),
          pink_noise_pcu: Number(pinkPcu.toFixed(4)),
          visual_crowding_pcu: Number(crowdingPcu.toFixed(4)),
          pink_minus_quiet_pcu: Number((pinkPcu - quietPcu).toFixed(4)),
          crowding_minus_quiet_pcu: Number((crowdingPcu - quietPcu).toFixed(4)),
          quiet_math: Number(quietMath.toFixed(4)),
          pink_noise_math: Number(pinkMath.toFixed(4)),
          visual_crowding_math: Number(crowdingMath.toFixed(4)),
          pink_minus_quiet_math: Number((pinkMath - quietMath).toFixed(4)),
          crowding_minus_quiet_math: Number((crowdingMath - quietMath).toFixed(4)),
        },
      }),
    };

    onSaveStageTrials(6, "CROSSOVER_SYSTEM", sysRows);
    onSaveStageTrials(6, "OSPAN_SET", setRows);
    onSaveStageTrials(6, "OSPAN_MATH", mathRows);
    onSaveStageTrials(6, "STAGE6_SUMMARY", [summaryRow]);
    onCompleteStage();
  }, [
    adaptiveDeadlineMs,
    onCompleteStage,
    onSaveStageTrials,
    seed,
    sessionUid,
    studyCode,
    ttsVerified,
  ]);

  const handleStep1Continue = () => {
    if (!currentTestCell || tier1Confidence === null) return;
    const now = performance.now();
    stepRtsRef.current.s1 = Math.max(0, now - testStepOnsetPerfRef.current);
    const scored = scoreThreeSlotRecall(tier1Inputs, currentTestCell.system.anchors);
    setTier1ScoreResult(scored);
    setTier2Inputs([...tier1Inputs] as [string, string, string]);
    testStepOnsetPerfRef.current = now;
    setTestStep(2);
  };

  const handleStep2SelectHook = (hook: Stage6Hook) => {
    const now = performance.now();
    stepRtsRef.current.s2 = Math.max(0, now - testStepOnsetPerfRef.current);
    setChosenHook(hook);
    testStepOnsetPerfRef.current = now;
    setTestStep(3);
  };

  const handleStep3Continue = () => {
    if (!currentTestCell) return;
    const now = performance.now();
    stepRtsRef.current.s3 = Math.max(0, now - testStepOnsetPerfRef.current);
    const scored = scoreThreeSlotRecall(tier2Inputs, currentTestCell.system.anchors);
    setTier2ScoreResult(scored);
    testStepOnsetPerfRef.current = now;
    setTestStep(4);
  };

  const handleStep4Submit = () => {
    if (!currentTestCell || !transferChoiceKey) return;
    const now = performance.now();
    const s4Rt = Math.max(0, now - testStepOnsetPerfRef.current);
    const totalRt = stepRtsRef.current.s1 + stepRtsRef.current.s2 + stepRtsRef.current.s3 + s4Rt;

    const encMeta = encodingTelemetryRef.current[currentTestCell.slotIndex];
    const studyEndEpoch = encMeta?.studyEndEpochMs ?? testStartEpochRef.current;
    const retentionLagMin = Number(
      Math.max(0, (testStartEpochRef.current - studyEndEpoch) / 60_000).toFixed(3)
    );

    const hookVerified = chosenHook === currentTestCell.retrievalHook;
    const rescuedCount = tier2ScoreResult.totalScore - tier1ScoreResult.totalScore;
    const chosenTransferOpt = currentTestCell.transferOptions.find(
      (o) => o.key === transferChoiceKey
    );
    const transferCorrect = chosenTransferOpt?.isCorrect ? 1 : 0;

    const effectiveFormat =
      encMeta?.effectiveFormat ??
      (currentTestCell.assignedFormat === "BIMODAL_AUDIO_VISUAL" && !ttsVerified
        ? "PROGRESSIVE_REVEAL"
        : currentTestCell.assignedFormat);

    systemRowsRef.current.push({
      session_uid: sessionUid,
      study_code: studyCode,
      counterbalance_seed: seed,
      is_synthetic: false,
      stage_id: 6,
      paradigm: "CROSSOVER_SYSTEM",
      block: currentTestCell.quarter,
      trial_index: currentTestCell.slotIndex + 1,
      presentation_pos: currentTestCell.slotIndex + 1,
      stimulus_id: currentTestCell.system.systemId,
      condition: `CYCLE_${currentTestCell.cycle}`,
      assigned_oa_format: currentTestCell.assignedFormat,
      format_code: effectiveFormat,
      encoding_mode: currentTestCell.encodingMode,
      retrieval_hook_type: currentTestCell.retrievalHook,
      retention_lag_min: retentionLagMin,
      onset_perf_ms: Number(testStepOnsetPerfRef.current.toFixed(2)),
      response_perf_ms: Number(now.toFixed(2)),
      rt_ms: Number(totalRt.toFixed(2)),
      response_value: transferChoiceKey,
      verbatim_text: `T1: ${tier1Inputs.join(" | ")} || T2: ${tier2Inputs.join(" | ")}`,
      correct: transferCorrect,
      tier1_score_0_3: tier1ScoreResult.totalScore,
      tier2_score_0_3: tier2ScoreResult.totalScore,
      hook_rescued_count: rescuedCount,
      hook_verified: hookVerified,
      transfer_4afc_correct: transferCorrect,
      confidence_pct: tier1Confidence ?? undefined,
      chance_floor_pct: 0,
      extra_json: JSON.stringify({
        cycle: currentTestCell.cycle,
        quarter: currentTestCell.quarter,
        pos_in_quarter: currentTestCell.posInQuarter,
        tier1_slots: tier1ScoreResult.slotScores,
        tier2_slots: tier2ScoreResult.slotScores,
        chosen_hook: chosenHook,
        hook_verified_num: hookVerified ? 1 : 0,
        step_rts_ms: {
          s1: Math.round(stepRtsRef.current.s1),
          s2: Math.round(stepRtsRef.current.s2),
          s3: Math.round(stepRtsRef.current.s3),
          s4: Math.round(s4Rt),
        },
        encoding_meta: encMeta
          ? {
              pretest_choice: encMeta.pretestChoice,
              pretest_correct: encMeta.pretestCorrect,
              pretest_rt_ms: encMeta.pretestRtMs,
              stem_cloze_score: encMeta.stemClozeScore,
              teach_back_len: encMeta.teachBackText?.length ?? 0,
            }
          : undefined,
      }),
    });

    // Advance to next system in cycle, Rest B, or final save
    if (testPosInCycle + 1 < 8) {
      setTestPosInCycle(testPosInCycle + 1);
      setTestStep(1);
      setTier1Inputs(["", "", ""]);
      setTier1Confidence(null);
      setChosenHook(null);
      setTier2Inputs(["", "", ""]);
      setTransferChoiceKey(null);
      testStartEpochRef.current = Date.now();
      testStepOnsetPerfRef.current = performance.now();
      stepRtsRef.current = { s1: 0, s2: 0, s3: 0 };
    } else if (activeTestCycle === 1) {
      setPhase("REST_CHECKPOINT_B");
    } else {
      finalizeAndSaveStage6();
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Coach Mode Fast-Forward Helpers                                          */
  /* ------------------------------------------------------------------------ */

  const handleCoachFastForwardStudyCycle = () => {
    const cycle: 1 | 2 = phase === "C1_STUDY" ? 1 : 2;
    cancelTts();
    pinnedStage6Utterance = null;
    const baseOffset = cycle === 1 ? 0 : 8;
    const nowEpoch = Date.now();
    for (let i = studyPosInCycle; i < 8; i++) {
      const c = schedule[baseOffset + i];
      const eff =
        c.assignedFormat === "BIMODAL_AUDIO_VISUAL" && !ttsVerified
          ? "PROGRESSIVE_REVEAL"
          : c.assignedFormat;
      encodingTelemetryRef.current[c.slotIndex] = {
        effectiveFormat: eff,
        studyEndEpochMs: nowEpoch - (8 - i) * 26_000,
      };
    }
    setPretestSelection(null);
    setPretestRtMs(null);
    setStemInputs(["", "", ""]);
    setTeachBackInput("");
    if (cycle === 1) {
      setWarmupIdx(0);
      setWarmupElapsedMs(0);
      warmupRtsRef.current = [];
      setPhase("C1_OSPAN_WARMUP_INTRO");
    } else {
      setMiniBlockPosInCycle(0);
      setOspanSubPhase("BLOCK_READY");
      setSetPosInBlock(0);
      setItemPosInSet(0);
      setPhase("C2_OSPAN");
    }
  };

  const handleCoachFastForwardWarmup = () => {
    for (let i = warmupIdx; i < ospanBank.warmupEquations.length; i++) {
      const eq = ospanBank.warmupEquations[i];
      mathTrialCounterRef.current += 1;
      const syntheticRt = 1950 + i * 110;
      warmupRtsRef.current.push(syntheticRt);
      ospanMathRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 6,
        paradigm: "OSPAN_MATH",
        block: "WARMUP",
        trial_index: mathTrialCounterRef.current,
        stimulus_id: eq.equationId,
        condition: "QUIET",
        actual_audio_state: "silent",
        is_burn_in: true,
        adaptive_deadline_ms: WARMUP_HARD_CAP_MS,
        deadline_exceeded: false,
        timeout_flag: false,
        rt_ms: syntheticRt,
        response_value: eq.isTrue ? "TRUE" : "FALSE",
        correct: 1,
        secondary_math_correct: 1,
      });
    }
    setAdaptiveDeadlineMs(computeAdaptiveDeadline(warmupRtsRef.current));
    setMiniBlockPosInCycle(0);
    setOspanSubPhase("BLOCK_READY");
    setSetPosInBlock(0);
    setItemPosInSet(0);
    setPhase("C1_OSPAN");
  };

  const handleCoachFastForwardMiniBlock = () => {
    stopPinkNoise();
    if (ospanSubPhase === "WASHOUT") {
      advanceAfterMiniBlock();
      return;
    }
    if (!currentMiniBlock) return;

    const startSet = ospanSubPhase === "BLOCK_READY" ? 0 : setPosInBlock;
    for (let sIdx = startSet; sIdx < currentMiniBlock.sets.length; sIdx++) {
      const setSpec = currentMiniBlock.sets[sIdx];
      const startItem =
        ospanSubPhase === "BLOCK_READY" || sIdx > setPosInBlock
          ? 0
          : ospanSubPhase === "RECALL"
            ? setSpec.setSize
            : ospanSubPhase === "LETTER"
              ? itemPosInSet + 1
              : itemPosInSet;

      let addedCorrect = 0;
      for (let itIdx = startItem; itIdx < setSpec.items.length; itIdx++) {
        const it = setSpec.items[itIdx];
        mathTrialCounterRef.current += 1;
        const ok = (mathTrialCounterRef.current % 10) !== 0; // ~90% math acc
        if (ok) addedCorrect += 1;
        ospanMathRowsRef.current.push({
          session_uid: sessionUid,
          study_code: studyCode,
          counterbalance_seed: seed,
          is_synthetic: false,
          stage_id: 6,
          paradigm: "OSPAN_MATH",
          block: `C${currentMiniBlock.cycle}_MB${currentMiniBlock.miniBlockIndex + 1}_S${sIdx + 1}`,
          trial_index: mathTrialCounterRef.current,
          presentation_pos: itIdx + 1,
          set_size: setSpec.setSize,
          stimulus_id: it.equation.equationId,
          condition: currentMiniBlock.sensoryCondition,
          actual_audio_state: actualAudioState,
          is_burn_in: false,
          adaptive_deadline_ms: adaptiveDeadlineMs,
          deadline_exceeded: false,
          timeout_flag: false,
          rt_ms: 1850,
          response_value: ok === it.equation.isTrue ? "TRUE" : "FALSE",
          correct: ok ? 1 : 0,
          secondary_math_correct: ok ? 1 : 0,
        });
      }

      const itemsAdded = setSpec.items.length - startItem;
      if (itemsAdded > 0) {
        setMathStats((prev) => ({
          correct: prev.correct + addedCorrect,
          total: prev.total + itemsAdded,
        }));
      }

      const totalMathCorrectInSet =
        sIdx === setPosInBlock && ospanSubPhase !== "BLOCK_READY"
          ? setMathCorrectCountRef.current + addedCorrect
          : addedCorrect;

      setTrialCounterRef.current += 1;
      const targets = setSpec.items.map((x) => x.letter);
      const exactMatches = Math.max(1, setSpec.setSize - (currentMiniBlock.sensoryCondition === "QUIET" ? 0 : 1));
      const pcu = Number((exactMatches / setSpec.setSize).toFixed(4));

      ospanSetRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 6,
        paradigm: "OSPAN_SET",
        block: `C${currentMiniBlock.cycle}_MB${currentMiniBlock.miniBlockIndex + 1}`,
        trial_index: setTrialCounterRef.current,
        set_size: setSpec.setSize,
        stimulus_id: `OSPAN_C${currentMiniBlock.cycle}_MB${currentMiniBlock.miniBlockIndex + 1}_S${sIdx + 1}`,
        condition: currentMiniBlock.sensoryCondition,
        actual_audio_state: actualAudioState,
        adaptive_deadline_ms: adaptiveDeadlineMs,
        deadline_exceeded: false,
        rt_ms: 3100,
        response_value: targets.join(""),
        correct: exactMatches === setSpec.setSize ? 1 : 0,
        pcu_proportion: pcu,
        secondary_math_correct: Number((totalMathCorrectInSet / setSpec.setSize).toFixed(4)),
        extra_json: JSON.stringify({
          cycle: currentMiniBlock.cycle,
          mini_block: currentMiniBlock.miniBlockIndex + 1,
          target_letters: targets.join(""),
          recalled_letters: targets.join(""),
          exact_matches: exactMatches,
          coach_fast_forward: true,
        }),
      });
    }

    setMathCorrectCountRef.current = 0;
    setTimeoutsCountRef.current = 0;
    advanceAfterMiniBlock();
  };

  const handleCoachFastForwardTestCycle = () => {
    const cycle: 1 | 2 = phase === "C1_TEST" ? 1 : 2;
    const baseOffset = cycle === 1 ? 0 : 8;
    const nowEpoch = Date.now();

    for (let i = testPosInCycle; i < 8; i++) {
      const c = schedule[baseOffset + i];
      const encMeta = encodingTelemetryRef.current[c.slotIndex];
      const studyEnd = encMeta?.studyEndEpochMs ?? nowEpoch - 240_000;
      const lagMin = Number(Math.max(0.5, (nowEpoch - studyEnd) / 60_000).toFixed(3));
      const t1 = (c.slotIndex % 3) + 1;
      const t2 = Math.min(3, t1 + (c.slotIndex % 2));
      const eff =
        encMeta?.effectiveFormat ??
        (c.assignedFormat === "BIMODAL_AUDIO_VISUAL" && !ttsVerified
          ? "PROGRESSIVE_REVEAL"
          : c.assignedFormat);

      systemRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 6,
        paradigm: "CROSSOVER_SYSTEM",
        block: c.quarter,
        trial_index: c.slotIndex + 1,
        presentation_pos: c.slotIndex + 1,
        stimulus_id: c.system.systemId,
        condition: `CYCLE_${c.cycle}`,
        assigned_oa_format: c.assignedFormat,
        format_code: eff,
        encoding_mode: c.encodingMode,
        retrieval_hook_type: c.retrievalHook,
        retention_lag_min: lagMin,
        rt_ms: 14_200,
        response_value: "A",
        verbatim_text: `T1: ${c.system.anchors[0].anchor} | ${c.system.anchors[1].anchor} | || T2: ${c.system.anchors.map((a) => a.anchor).join(" | ")}`,
        correct: 1,
        tier1_score_0_3: t1,
        tier2_score_0_3: t2,
        hook_rescued_count: t2 - t1,
        hook_verified: true,
        transfer_4afc_correct: 1,
        confidence_pct: 72,
        chance_floor_pct: 0,
        extra_json: JSON.stringify({
          cycle: c.cycle,
          quarter: c.quarter,
          coach_fast_forward: true,
        }),
      });
    }

    if (cycle === 1) {
      setPhase("REST_CHECKPOINT_B");
    } else {
      finalizeAndSaveStage6();
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Render Helpers for Phase A Format Representations                        */
  /* ------------------------------------------------------------------------ */

  const renderFormatBody = (
    cell: ScheduledStage6Cell,
    effectiveFormat: Stage6Format | "PROGRESSIVE_REVEAL",
    studyWindowElapsedMs: number
  ) => {
    const sys = cell.system;

    if (effectiveFormat === "LINEAR_PROSE") {
      return (
        <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-6 py-6">
          <p className="font-serif text-lg sm:text-xl leading-relaxed text-[var(--sm-ink)]">
            {sys.prose35}
          </p>
        </div>
      );
    }

    if (effectiveFormat === "CONTRAST_MATRIX_2X2") {
      const cells2x2 = [
        { label: "1. Trigger Threshold", value: sys.matrix2x2.triggerThreshold },
        { label: "2. Mechanical Action", value: sys.matrix2x2.mechanicalAction },
        { label: "3. Output Medium", value: sys.matrix2x2.outputMedium },
        { label: "4. Prevented Failure", value: sys.matrix2x2.preventedFailure },
      ];
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {cells2x2.map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 flex flex-col justify-between"
            >
              <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] mb-2">
                {item.label}
              </div>
              <div className="font-serif text-base text-[var(--sm-ink)] leading-snug">
                {item.value}
              </div>
            </div>
          ))}
        </div>
      );
    }

    // FLOWCHART_SCHEMATIC, BIMODAL_AUDIO_VISUAL, or PROGRESSIVE_REVEAL fallback
    const isProgressive = effectiveFormat === "PROGRESSIVE_REVEAL";
    const showStep2 = !isProgressive || studyWindowElapsedMs >= 3200;
    const showStep3 = !isProgressive || studyWindowElapsedMs >= 6400;

    return (
      <div className="space-y-3">
        {effectiveFormat === "BIMODAL_AUDIO_VISUAL" && (
          <div className="flex items-center gap-2 text-xs font-mono text-[var(--sm-forest)] bg-[var(--sm-muted)] border border-[var(--sm-border)] rounded-lg px-3 py-2">
            <Volume2 className="w-4 h-4 shrink-0" />
            <span>
              Spoken narration active at calibrated rate ({calibratedTtsRate.toFixed(2)}×) — follow
              the causal schematic below.
            </span>
          </div>
        )}
        {effectiveFormat === "PROGRESSIVE_REVEAL" && (
          <div className="flex items-center gap-2 text-xs font-mono text-[var(--sm-ochre)] bg-[var(--sm-muted)] border border-[var(--sm-border)] rounded-lg px-3 py-2">
            <Eye className="w-4 h-4 shrink-0" />
            <span>
              Progressive step-by-step visual reveal (speech synthesis unverified fallback).
            </span>
          </div>
        )}

        <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-5">
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-3">
            <div className="rounded-lg border-2 border-[var(--sm-forest)]/45 bg-[var(--sm-card)] p-4">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--sm-forest)] mb-1">
                1 · Trigger
              </div>
              <div className="font-serif text-base text-[var(--sm-ink)] leading-snug">
                {sys.flowchart.triggerNode}
              </div>
            </div>

            <div className="flex justify-center text-[var(--sm-forest)]">
              <ArrowRight className="w-5 h-5 rotate-90 md:rotate-0" />
            </div>

            <div
              className={`rounded-lg border-2 border-[var(--sm-sage)]/55 bg-[var(--sm-card)] p-4 transition-opacity duration-300 ${
                showStep2 ? "opacity-100" : "opacity-20"
              }`}
            >
              <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--sm-sage)] mb-1">
                2 · Mechanism
              </div>
              <div className="font-serif text-base text-[var(--sm-ink)] leading-snug">
                {showStep2 ? sys.flowchart.mechanismNode : "Revealing next step…"}
              </div>
            </div>

            <div className="flex justify-center text-[var(--sm-forest)]">
              <ArrowRight className="w-5 h-5 rotate-90 md:rotate-0" />
            </div>

            <div
              className={`rounded-lg border-2 border-[var(--sm-ochre)]/55 bg-[var(--sm-card)] p-4 transition-opacity duration-300 ${
                showStep3 ? "opacity-100" : "opacity-20"
              }`}
            >
              <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--sm-ochre)] mb-1">
                3 · Outcome & Safeguard
              </div>
              <div className="font-serif text-base text-[var(--sm-ink)] leading-snug">
                {showStep3 ? sys.flowchart.outcomeNode : "Revealing final safeguard…"}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  /* ------------------------------------------------------------------------ */
  /* Unified Coach Top-Right Stepper Handlers                                 */
  /* ------------------------------------------------------------------------ */

  const handleCoachNextStep = () => {
    if (phase === "BRIEFING") {
      setStudyPosInCycle(0);
      setStudyElapsedMs(0);
      setPhase("C1_STUDY");
      return;
    }
    if ((phase === "C1_STUDY" || phase === "C2_STUDY") && currentStudyCell) {
      finishCurrentStudyCard(currentStudyCell, currentStudyCell.cycle, studyPosInCycle);
      return;
    }
    if (phase === "C1_OSPAN_WARMUP_INTRO") {
      setWarmupIdx(0);
      setWarmupElapsedMs(0);
      setPhase("C1_OSPAN_WARMUP");
      return;
    }
    if (phase === "C1_OSPAN_WARMUP") {
      const eq = ospanBank.warmupEquations[warmupIdx];
      if (eq) {
        recordWarmupResponse(eq.isTrue, 1850, undefined, false);
      }
      return;
    }
    if (phase === "C1_OSPAN" || phase === "C2_OSPAN") {
      if (ospanSubPhase === "BLOCK_READY") {
        void handleStartSensoryMiniBlock();
        return;
      }
      if (ospanSubPhase === "MATH" && currentOspanItem) {
        recordActiveMathResponse(currentOspanItem.equation.isTrue, 1750, undefined, false);
        return;
      }
      if (ospanSubPhase === "LETTER" && currentOspanSet) {
        if (itemPosInSet + 1 < currentOspanSet.setSize) {
          setItemPosInSet(itemPosInSet + 1);
          setOspanSubPhase("MATH");
        } else {
          setSelectedLetters([]);
          recallOnsetPerfRef.current = performance.now();
          setOspanSubPhase("RECALL");
        }
        return;
      }
      if (ospanSubPhase === "RECALL") {
        handleSubmitOspanRecall();
        return;
      }
      if (ospanSubPhase === "WASHOUT") {
        advanceAfterMiniBlock();
        return;
      }
    }
    if ((phase === "C1_TEST" || phase === "C2_TEST") && currentTestCell) {
      if (testStep === 1) {
        const now = performance.now();
        stepRtsRef.current.s1 = Math.max(0, now - testStepOnsetPerfRef.current);
        const scored = scoreThreeSlotRecall(tier1Inputs, currentTestCell.system.anchors);
        setTier1ScoreResult(scored);
        setTier2Inputs([...tier1Inputs] as [string, string, string]);
        if (tier1Confidence === null) setTier1Confidence(70);
        testStepOnsetPerfRef.current = now;
        setTestStep(2);
        return;
      }
      if (testStep === 2) {
        handleStep2SelectHook(currentTestCell.retrievalHook);
        return;
      }
      if (testStep === 3) {
        handleStep3Continue();
        return;
      }
      if (testStep === 4) {
        const correctOpt =
          currentTestCell.transferOptions.find((o) => o.isCorrect) ??
          currentTestCell.transferOptions[0];
        const keyToUse = transferChoiceKey ?? correctOpt.key;
        const now = performance.now();
        const s4Rt = Math.max(0, now - testStepOnsetPerfRef.current);
        const totalRt = stepRtsRef.current.s1 + stepRtsRef.current.s2 + stepRtsRef.current.s3 + s4Rt;
        const encMeta = encodingTelemetryRef.current[currentTestCell.slotIndex];
        const studyEndEpoch = encMeta?.studyEndEpochMs ?? testStartEpochRef.current;
        const retentionLagMin = Number(
          Math.max(0, (testStartEpochRef.current - studyEndEpoch) / 60_000).toFixed(3)
        );
        const hookVerified = (chosenHook ?? currentTestCell.retrievalHook) === currentTestCell.retrievalHook;
        const rescuedCount = tier2ScoreResult.totalScore - tier1ScoreResult.totalScore;
        const chosenOpt = currentTestCell.transferOptions.find((o) => o.key === keyToUse);
        const transferCorrect = chosenOpt?.isCorrect ? 1 : 0;
        const effectiveFormat =
          encMeta?.effectiveFormat ??
          (currentTestCell.assignedFormat === "BIMODAL_AUDIO_VISUAL" && !ttsVerified
            ? "PROGRESSIVE_REVEAL"
            : currentTestCell.assignedFormat);

        systemRowsRef.current.push({
          session_uid: sessionUid,
          study_code: studyCode,
          counterbalance_seed: seed,
          is_synthetic: false,
          stage_id: 6,
          paradigm: "CROSSOVER_SYSTEM",
          block: currentTestCell.quarter,
          trial_index: currentTestCell.slotIndex + 1,
          presentation_pos: currentTestCell.slotIndex + 1,
          stimulus_id: currentTestCell.system.systemId,
          condition: `CYCLE_${currentTestCell.cycle}`,
          assigned_oa_format: currentTestCell.assignedFormat,
          format_code: effectiveFormat,
          encoding_mode: currentTestCell.encodingMode,
          retrieval_hook_type: currentTestCell.retrievalHook,
          retention_lag_min: retentionLagMin,
          rt_ms: Number(totalRt.toFixed(2)),
          response_value: keyToUse,
          verbatim_text: `T1: ${tier1Inputs.join(" | ")} || T2: ${tier2Inputs.join(" | ")}`,
          correct: transferCorrect,
          tier1_score_0_3: tier1ScoreResult.totalScore,
          tier2_score_0_3: tier2ScoreResult.totalScore,
          hook_rescued_count: rescuedCount,
          hook_verified: hookVerified,
          transfer_4afc_correct: transferCorrect,
          confidence_pct: tier1Confidence ?? 70,
          chance_floor_pct: 0,
          extra_json: JSON.stringify({ cycle: currentTestCell.cycle, coach_step: true }),
        });

        if (testPosInCycle + 1 < 8) {
          setTestPosInCycle(testPosInCycle + 1);
          setTestStep(1);
          setTier1Inputs(["", "", ""]);
          setTier1Confidence(null);
          setChosenHook(null);
          setTier2Inputs(["", "", ""]);
          setTransferChoiceKey(null);
          testStartEpochRef.current = Date.now();
          testStepOnsetPerfRef.current = performance.now();
          stepRtsRef.current = { s1: 0, s2: 0, s3: 0 };
        } else if (activeTestCycle === 1) {
          setPhase("REST_CHECKPOINT_B");
        } else {
          finalizeAndSaveStage6();
        }
        return;
      }
    }
    if (phase === "REST_CHECKPOINT_B") {
      handleStartCycle2();
    }
  };

  const handleCoachJumpSubPhase = () => {
    if (phase === "BRIEFING") {
      setStudyPosInCycle(0);
      setStudyElapsedMs(0);
      setPhase("C1_STUDY");
      return;
    }
    if (phase === "C1_STUDY" || phase === "C2_STUDY") {
      handleCoachFastForwardStudyCycle();
      return;
    }
    if (phase === "C1_OSPAN_WARMUP_INTRO" || phase === "C1_OSPAN_WARMUP") {
      handleCoachFastForwardWarmup();
      return;
    }
    if (phase === "C1_OSPAN" || phase === "C2_OSPAN") {
      handleCoachFastForwardMiniBlock();
      return;
    }
    if (phase === "C1_TEST" || phase === "C2_TEST") {
      handleCoachFastForwardTestCycle();
      return;
    }
    if (phase === "REST_CHECKPOINT_B") {
      handleStartCycle2();
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Phase Views                                                              */
  /* ------------------------------------------------------------------------ */

  const renderPhaseView = () => {
  if (phase === "BRIEFING") {
    return (
      <section className="max-w-3xl mx-auto">
        <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
          <div className="space-y-2 border-b border-[var(--sm-border)] pb-5">
            <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
              Part 6 of 9 · about 21 minutes, plus a 90-second rest
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--sm-ink)]">
              Learning From Different Formats
            </h1>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              This part looks at how well you learn and remember new information when it is shown in different ways (text, diagrams, tables, audio), and how background sound and a busy screen affect you.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 space-y-1.5">
              <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                Step 1 · Study cards (26 seconds each)
              </div>
              <p className="text-sm text-[var(--sm-ink)] leading-snug">
                Study 8 short topics per round. Each one appears as text, a diagram, a table or audio, with a small task to do while you study.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 space-y-1.5">
              <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                Step 2 · Math while remembering letters
              </div>
              <p className="text-sm text-[var(--sm-ink)] leading-snug">
                Decide if each quick math equation is true (press <span className="font-mono">F</span>) or false (press <span className="font-mono">J</span>) while you hold a set of letters in order in your head. You will do this in quiet, with background noise, and with a busy screen.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 space-y-1.5">
              <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                Step 3 · Memory check (4 questions per topic)
              </div>
              <p className="text-sm text-[var(--sm-ink)] leading-snug">
                For each topic: write what you remember, name the memory trick you used, try again with a small hint, then answer one practical question. You will not be told how you are doing along the way. That is on purpose.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-muted)] px-5 py-4 text-sm text-[var(--sm-ink-secondary)] flex items-start gap-3">
            <Headphones className="w-5 h-5 text-[var(--sm-forest)] shrink-0 mt-0.5" />
            <div>
              You will do <strong>round 1</strong>, take a <strong>90-second rest</strong>, then do <strong>round 2</strong>. Keep your headphones or speakers ready.
            </div>
          </div>

          <div role="note" className="rounded-lg border border-[var(--sm-sage)] px-4 py-3 text-sm text-[var(--sm-ink)]" style={{ background: "rgba(63, 122, 92, 0.10)" }}>
            <strong className="text-[var(--sm-forest)]">Safe Pause Point.</strong> Your progress is saved. Before starting this part, feel free to take 1–2 minutes for water, the restroom, or stretching.
          </div>

          <p className="text-sm text-[var(--sm-ink-secondary)]">
            It is completely okay if the timer runs out. Anything you have typed is saved automatically.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
              Setup #{seed} · {ttsVerified ? "Voice ready" : "On-screen text mode (voice not available)"}
            </span>
            <button
              type="button"
              disabled={!briefingArmed}
              onClick={() => {
                setStudyPosInCycle(0);
                setStudyElapsedMs(0);
                setPhase("C1_STUDY");
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 transition-opacity cursor-pointer"
            >
              <span>{"Start round 1"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Phase A Render: System Encoding Card (26.0s Hairline Clock)              */
  /* ------------------------------------------------------------------------ */

  if ((phase === "C1_STUDY" || phase === "C2_STUDY") && currentStudyCell) {
    const cycle = currentStudyCell.cycle;
    const progressPct = Math.min(100, (studyElapsedMs / CARD_DURATION_MS) * 100);
    const remainingSec = Math.max(0, (CARD_DURATION_MS - studyElapsedMs) / 1000);

    const effectiveFormat: Stage6Format | "PROGRESSIVE_REVEAL" =
      currentStudyCell.assignedFormat === "BIMODAL_AUDIO_VISUAL" && !ttsVerified
        ? "PROGRESSIVE_REVEAL"
        : currentStudyCell.assignedFormat;

    const isPretestWindow =
      currentStudyCell.encodingMode === "COLD_PRETEST" && studyElapsedMs < COLD_PRETEST_SPLIT_MS;
    const isActiveRecallWindow =
      (currentStudyCell.encodingMode === "STEM_CLOZE" ||
        currentStudyCell.encodingMode === "TEACH_BACK") &&
      studyElapsedMs >= ACTIVE_RECALL_SPLIT_MS;

    const studyWindowElapsedMs =
      currentStudyCell.encodingMode === "COLD_PRETEST"
        ? Math.max(0, studyElapsedMs - COLD_PRETEST_SPLIT_MS)
        : studyElapsedMs;

    const chosenPretestObj = currentStudyCell.coldPretestOptions.find(
      (o) => o.label === pretestSelection
    );

    return (
      <section className="max-w-4xl mx-auto space-y-4">
        {/* Top Metadata & Hairline 26.0s Progress */}
        <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
          <div className="h-1.5 w-full bg-[var(--sm-muted)]">
            <div
              className="h-full bg-[var(--sm-forest)] transition-none"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="px-6 py-4 border-b border-[var(--sm-border)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                Cycle {cycle} · Phase A Study · System {studyPosInCycle + 1} of 8
              </span>
              <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
                {formatLabel(effectiveFormat)} · {modeLabel(currentStudyCell.encodingMode)}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 font-mono tabular-nums text-sm font-semibold text-[var(--sm-ink)]">
                <Clock className="w-4 h-4 text-[var(--sm-forest)]" />
                <span>{remainingSec.toFixed(1)}s</span>
              </div>
              {coachMode && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => finishCurrentStudyCard(currentStudyCell, cycle, studyPosInCycle)}
                    className="inline-flex items-center gap-1 rounded border border-[var(--sm-ochre)]/50 bg-[var(--sm-muted)] px-2.5 py-1 text-xs font-mono text-[var(--sm-ochre)] hover:opacity-90 cursor-pointer"
                  >
                    <FastForward className="w-3.5 h-3.5" />
                    <span>Next Card</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCoachFastForwardStudyCycle}
                    className="inline-flex items-center gap-1 rounded border border-[var(--sm-ochre)]/50 bg-[var(--sm-muted)] px-2.5 py-1 text-xs font-mono text-[var(--sm-ochre)] hover:opacity-90 cursor-pointer"
                  >
                    <FastForward className="w-3.5 h-3.5" />
                    <span>Skip Cycle Study</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {/* System Title */}
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-[var(--sm-ink)]">
                {currentStudyCell.system.title}
              </h2>
              {isPretestWindow && (
                <span className="text-xs font-mono uppercase tracking-wider text-[var(--sm-ochre)]">
                  Predict first ({Math.max(0, (COLD_PRETEST_SPLIT_MS - studyElapsedMs) / 1000).toFixed(1)}s
                  until reveal)
                </span>
              )}
              {!isPretestWindow &&
                (currentStudyCell.encodingMode === "STEM_CLOZE" ||
                  currentStudyCell.encodingMode === "TEACH_BACK") &&
                !isActiveRecallWindow && (
                  <span className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                    Encode now · Recall check in{" "}
                    {Math.max(0, (ACTIVE_RECALL_SPLIT_MS - studyElapsedMs) / 1000).toFixed(1)}s
                  </span>
                )}
              {isActiveRecallWindow && (
                <span className="text-xs font-mono uppercase tracking-wider text-[var(--sm-ochre)]">
                  Active retrieval window · Auto-advances at 0.0s
                </span>
              )}
            </div>

            {/* Mode Branch 1: COLD_PRETEST (0..8s) */}
            {isPretestWindow && (
              <div className="space-y-4">
                <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-5">
                  <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-ochre)] mb-2">
                    Cold Prediction (8.0s)
                  </div>
                  <p className="font-serif text-lg text-[var(--sm-ink)]">
                    {currentStudyCell.system.coldPretest.prompt}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5">
                  {currentStudyCell.coldPretestOptions.map((opt) => {
                    const selected = pretestSelection === opt.label;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          setPretestSelection(opt.label);
                          setPretestRtMs(Math.round(studyElapsedMs));
                        }}
                        className={`text-left rounded-xl border px-5 py-3.5 text-sm sm:text-base transition-colors cursor-pointer ${
                          selected
                            ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/12 text-[var(--sm-ink)] font-medium"
                            : "border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)] hover:border-[var(--sm-forest)]/60"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Mode Branch 2: Active Study View (PURE_PASSIVE 0..26s, COLD_PRETEST 8..26s, STEM_CLOZE / TEACH_BACK 0..14s) */}
            {!isPretestWindow && !isActiveRecallWindow && (
              <div className="space-y-5">
                {currentStudyCell.encodingMode === "COLD_PRETEST" && (
                  <div className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-muted)] px-4 py-3 text-xs sm:text-sm text-[var(--sm-ink-secondary)]">
                    <span className="font-semibold text-[var(--sm-ink)]">Prediction Contrast: </span>
                    {pretestSelection ? (
                      <>
                        You predicted <em>“{pretestSelection}”</em> —{" "}
                        {chosenPretestObj?.isCorrect
                          ? "matched the actual mechanism below."
                          : "compare your prediction against the actual mechanism below."}
                      </>
                    ) : (
                      "No prediction selected — examine the actual mechanism below."
                    )}
                  </div>
                )}

                {renderFormatBody(currentStudyCell, effectiveFormat, studyWindowElapsedMs)}

                {/* Memory Hook Footer */}
                <div className="rounded-xl border border-[var(--sm-forest)]/30 bg-[var(--sm-muted)] px-5 py-4">
                  <div className="flex items-start gap-3">
                    <Layers className="w-4 h-4 text-[var(--sm-forest)] shrink-0 mt-1" />
                    <p className="text-sm sm:text-base font-medium text-[var(--sm-ink)] leading-snug">
                      {currentStudyCell.system.hookFooters[currentStudyCell.retrievalHook]}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Mode Branch 3: STEM_CLOZE (14..26s) */}
            {isActiveRecallWindow && currentStudyCell.encodingMode === "STEM_CLOZE" && (
              <div className="space-y-4">
                <p className="text-sm text-[var(--sm-ink-secondary)]">
                  Complete the three anchor terms from memory before the timer reaches zero (saved
                  automatically at 0.0s):
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {(["1. Trigger", "2. Mechanism", "3. Outcome"] as const).map((slotLbl, idx) => {
                    const anchor = currentStudyCell.system.anchors[idx].anchor;
                    return (
                      <div key={slotLbl} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-mono">
                          <span className="text-[var(--sm-ink-secondary)]">{slotLbl}</span>
                          <span className="text-[var(--sm-forest)] font-semibold">
                            {makeFirstLetterStem(anchor)}
                          </span>
                        </div>
                        <RecallInput
                          value={stemInputs[idx]}
                          autoFocus={idx === 0}
                          placeholder={`${anchor[0]}…`}
                          ariaLabel={`Stem cloze ${slotLbl}`}
                          onChange={(val) => {
                            const next = [...stemInputs] as [string, string, string];
                            next[idx] = val;
                            setStemInputs(next);
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Mode Branch 4: TEACH_BACK (14..26s) */}
            {isActiveRecallWindow && currentStudyCell.encodingMode === "TEACH_BACK" && (
              <div className="space-y-3">
                <label className="block text-sm font-medium text-[var(--sm-ink)]">
                  In one phrase, explain how this system protects itself:
                </label>
                <RecallInput
                  value={teachBackInput}
                  onChange={setTeachBackInput}
                  autoFocus
                  placeholder="Type a concise one-line explanation (auto-saved at 0.0s)..."
                  ariaLabel="One-line teach-back explanation"
                />
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Phase B Warm-Up Intro & 4 Warm-Up Math Equations                         */
  /* ------------------------------------------------------------------------ */

  if (phase === "C1_OSPAN_WARMUP_INTRO") {
    return (
      <section className="max-w-2xl mx-auto">
        <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-8 space-y-6">
          <div className="space-y-2 border-b border-[var(--sm-border)] pb-4">
            <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
              Cycle 1 · Phase B · Sensory Working-Memory Gate
            </div>
            <h2 className="font-serif text-2xl font-bold text-[var(--sm-ink)]">
              Quick Math Speed Calibration (4 Equations)
            </h2>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              Before the letter-memory sets begin, verify 4 quick arithmetic equations so we can
              tailor your individual response deadline. Press{" "}
              <kbd className="px-1.5 py-0.5 rounded border border-[var(--sm-border)] bg-[var(--sm-muted)] font-mono text-xs text-[var(--sm-ink)]">
                F
              </kbd>{" "}
              for <strong>TRUE</strong> or{" "}
              <kbd className="px-1.5 py-0.5 rounded border border-[var(--sm-border)] bg-[var(--sm-muted)] font-mono text-xs text-[var(--sm-ink)]">
                J
              </kbd>{" "}
              for <strong>FALSE</strong> (or click the buttons).
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {coachMode && (
              <button
                type="button"
                onClick={handleCoachFastForwardWarmup}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sm-ochre)]/50 bg-[var(--sm-muted)] px-3.5 py-2 text-xs font-mono text-[var(--sm-ochre)] cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                <span>Fast-Forward Warm-Up (Coach)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setWarmupIdx(0);
                setWarmupElapsedMs(0);
                setPhase("C1_OSPAN_WARMUP");
              }}
              className="ml-auto inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
            >
              <span>Start 4-Item Warm-Up</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (phase === "C1_OSPAN_WARMUP") {
    const eq = ospanBank.warmupEquations[warmupIdx];
    const barPct = Math.min(100, (warmupElapsedMs / WARMUP_HARD_CAP_MS) * 100);

    return (
      <section className="max-w-2xl mx-auto">
        <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
          <div className="h-1.5 w-full bg-[var(--sm-muted)]">
            <div className="h-full bg-[var(--sm-forest)]" style={{ width: `${barPct}%` }} />
          </div>
          <div className="p-7 sm:p-9 space-y-7 text-center">
            <div className="flex items-center justify-between text-xs font-mono text-[var(--sm-ink-secondary)]">
              <span>MATH CALIBRATION · {warmupIdx + 1} / 4</span>
              {coachMode && (
                <button
                  type="button"
                  onClick={handleCoachFastForwardWarmup}
                  className="text-[var(--sm-ochre)] hover:underline cursor-pointer"
                >
                  ⚡ Skip Warm-Up
                </button>
              )}
            </div>

            <div className="py-6 font-mono text-3xl sm:text-4xl font-bold tracking-tight text-[var(--sm-ink)]">
              {eq.expression}
            </div>

            <div className="grid grid-cols-2 gap-4 max-w-md mx-auto">
              <button
                type="button"
                onClick={() => {
                  const rt = Math.max(0, performance.now() - mathOnsetPerfRef.current);
                  recordWarmupResponse(true, rt, undefined, false);
                }}
                className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-5 py-4 text-base font-semibold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] cursor-pointer"
              >
                TRUE <span className="font-mono text-xs text-[var(--sm-forest)] ml-1">[F]</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const rt = Math.max(0, performance.now() - mathOnsetPerfRef.current);
                  recordWarmupResponse(false, rt, undefined, false);
                }}
                className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-5 py-4 text-base font-semibold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] cursor-pointer"
              >
                FALSE <span className="font-mono text-xs text-[var(--sm-forest)] ml-1">[J]</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Phase B Active Sensory OSPAN Mini-Blocks (Q-P-V | V-P-Q + 20s Washout)   */
  /* ------------------------------------------------------------------------ */

  if ((phase === "C1_OSPAN" || phase === "C2_OSPAN") && currentMiniBlock) {
    const cycle = currentMiniBlock.cycle;
    const condMeta = sensoryLabel(currentMiniBlock.sensoryCondition);
    const mathAccPct =
      mathStats.total > 0 ? Math.round((mathStats.correct / mathStats.total) * 100) : 100;
    const showUnsworthWarning = mathStats.total >= 4 && mathAccPct < 85;

    // 1. Mini-Block Ready Gate (Explicit Gesture Audio Unlock)
    if (ospanSubPhase === "BLOCK_READY") {
      return (
        <section className="max-w-2xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="space-y-2 border-b border-[var(--sm-border)] pb-4">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                Cycle {cycle} · Sensory Mini-Block {miniBlockPosInCycle + 1} of 3
              </div>
              <h2 className="font-serif text-2xl font-bold text-[var(--sm-ink)]">
                {condMeta.title}
              </h2>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                {condMeta.detail}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 text-sm text-[var(--sm-ink-secondary)] space-y-1.5">
              <div>
                • You will complete <strong>3 letter sets</strong> (lengths 3, 4, and 5) interleaved
                with timed math verifications (deadline{" "}
                <span className="font-mono text-[var(--sm-ink)]">
                  {(adaptiveDeadlineMs / 1000).toFixed(2)}s
                </span>
                ).
              </div>
              <div>
                • Press <span className="font-mono font-semibold text-[var(--sm-ink)]">F</span> for
                TRUE, <span className="font-mono font-semibold text-[var(--sm-ink)]">J</span> for
                FALSE, then remember each consonant in exact order.
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              {coachMode && (
                <button
                  type="button"
                  onClick={handleCoachFastForwardMiniBlock}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sm-ochre)]/50 bg-[var(--sm-muted)] px-3.5 py-2 text-xs font-mono text-[var(--sm-ochre)] cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5" />
                  <span>Fast-Forward Mini-Block (Coach)</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleStartSensoryMiniBlock}
                className="ml-auto inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
              >
                {currentMiniBlock.sensoryCondition === "PINK_NOISE" ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <ArrowRight className="w-4 h-4" />
                )}
                <span>Begin Sensory Mini-Block</span>
              </button>
            </div>
          </div>
        </section>
      );
    }

    // 2. Mandatory 20.0s Silent Acoustic Washout after PINK_NOISE
    if (ospanSubPhase === "WASHOUT") {
      const washoutPct = Math.min(100, ((PINK_WASHOUT_MS - washoutRemainingMs) / PINK_WASHOUT_MS) * 100);
      return (
        <section className="max-w-2xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
            <div className="h-1.5 w-full bg-[var(--sm-muted)]">
              <div className="h-full bg-[var(--sm-sage)]" style={{ width: `${washoutPct}%` }} />
            </div>
            <div className="p-8 sm:p-10 text-center space-y-5">
              <VolumeX className="w-10 h-10 mx-auto text-[var(--sm-forest)]" />
              <div className="space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                  Mandatory Acoustic Reset
                </div>
                <h2 className="font-serif text-2xl font-bold text-[var(--sm-ink)]">
                  Silent Washout Interval
                </h2>
                <p className="text-sm text-[var(--sm-ink-secondary)] max-w-md mx-auto">
                  Broadband pink noise has stopped. Rest your ears quietly for 20 seconds so
                  auditory adaptation resets cleanly before the next block.
                </p>
              </div>
              <div className="font-mono tabular-nums text-4xl font-bold text-[var(--sm-forest)]">
                {(washoutRemainingMs / 1000).toFixed(1)}s
              </div>
              {coachMode && (
                <button
                  type="button"
                  onClick={advanceAfterMiniBlock}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sm-ochre)]/50 bg-[var(--sm-muted)] px-3.5 py-2 text-xs font-mono text-[var(--sm-ochre)] cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5" />
                  <span>Skip Washout (Coach)</span>
                </button>
              )}
            </div>
          </div>
        </section>
      );
    }

    // 3. Core OSPAN Task Aperture (MATH, LETTER, or RECALL)
    const renderApertureContent = () => {
      if (ospanSubPhase === "MATH" && currentOspanItem && currentOspanSet) {
        const deadlinePct = Math.min(100, (mathElapsedMs / adaptiveDeadlineMs) * 100);
        return (
          <div className="flex flex-col justify-between h-full w-full">
            <div className="h-1 w-full bg-[var(--sm-muted)] rounded-full overflow-hidden">
              <div className="h-full bg-[var(--sm-forest)]" style={{ width: `${deadlinePct}%` }} />
            </div>
            <div className="text-center py-4">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--sm-ink-secondary)] mb-2">
                Set {setPosInBlock + 1}/3 · Item {itemPosInSet + 1}/{currentOspanSet.setSize}
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-bold text-[var(--sm-ink)]">
                {currentOspanItem.equation.expression}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  const rt = Math.max(0, performance.now() - mathOnsetPerfRef.current);
                  recordActiveMathResponse(true, rt, undefined, false);
                }}
                className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] py-2.5 text-sm font-semibold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] cursor-pointer"
              >
                TRUE <span className="font-mono text-xs text-[var(--sm-forest)]">[F]</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const rt = Math.max(0, performance.now() - mathOnsetPerfRef.current);
                  recordActiveMathResponse(false, rt, undefined, false);
                }}
                className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] py-2.5 text-sm font-semibold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] cursor-pointer"
              >
                FALSE <span className="font-mono text-xs text-[var(--sm-forest)]">[J]</span>
              </button>
            </div>
          </div>
        );
      }

      if (ospanSubPhase === "LETTER" && currentOspanItem) {
        return (
          <div className="flex flex-col items-center justify-center h-full w-full">
            <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--sm-ink-secondary)] mb-2">
              Remember Letter
            </div>
            <div className="font-serif text-6xl font-bold text-[var(--sm-forest)] tracking-wider select-none">
              {currentOspanItem.letter}
            </div>
          </div>
        );
      }

      if (ospanSubPhase === "RECALL" && currentOspanSet) {
        const setSize = currentOspanSet.setSize;
        const isFull = selectedLetters.length >= setSize;
        return (
          <div className="space-y-4 w-full">
            <div className="text-center space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                Recall {setSize} Letters in Exact Serial Order
              </div>
              <div className="flex items-center justify-center gap-2">
                {Array.from({ length: setSize }).map((_, idx) => {
                  const val = selectedLetters[idx];
                  return (
                    <div
                      key={idx}
                      className={`w-10 h-10 rounded-lg border flex items-center justify-center font-mono text-lg font-bold ${
                        val
                          ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/12 text-[var(--sm-ink)]"
                          : "border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink-secondary)]/45"
                      }`}
                    >
                      {val ?? idx + 1}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 4 x 3 Consonant Grid */}
            <div className="grid grid-cols-4 gap-2">
              {OSPAN_CONSONANTS.map((ltr: OspanConsonant) => {
                const alreadyUsed = selectedLetters.includes(ltr);
                return (
                  <button
                    key={ltr}
                    type="button"
                    disabled={isFull || alreadyUsed}
                    onClick={() => setSelectedLetters((prev) => [...prev, ltr])}
                    className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] py-2 font-mono text-base font-bold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] disabled:opacity-35 cursor-pointer"
                  >
                    {ltr}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={isFull}
                onClick={() => setSelectedLetters((prev) => [...prev, "?"])}
                className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-muted)] px-3 py-2 text-xs font-mono font-semibold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] disabled:opacity-40 cursor-pointer"
              >
                [ ? / Blank Position ]
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={selectedLetters.length === 0}
                  onClick={() => setSelectedLetters([])}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-card)] px-3 py-2 text-xs font-mono text-[var(--sm-ink-secondary)] hover:text-[var(--sm-ink)] disabled:opacity-40 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  onClick={handleSubmitOspanRecall}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--sm-forest)] px-4 py-2 text-xs font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Submit</span>
                </button>
              </div>
            </div>
          </div>
        );
      }

      return null;
    };

    return (
      <section className="max-w-5xl mx-auto space-y-4">
        {/* Top Status Strip with Non-Blocking Unsworth >=85% Math Accuracy Badge */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] px-5 py-3">
          <div className="flex items-center gap-3 text-xs font-mono">
            <span className="font-semibold text-[var(--sm-forest)] uppercase">
              Cycle {cycle} · Mini-Block {miniBlockPosInCycle + 1}/3 · {condMeta.title}
            </span>
            {currentMiniBlock.sensoryCondition === "PINK_NOISE" && (
              <span className="inline-flex items-center gap-1 text-[var(--sm-sage)]">
                <Volume2 className="w-3.5 h-3.5" />
                <span>Pink Noise Active</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-mono tabular-nums ${
                showUnsworthWarning
                  ? "border-[var(--sm-ochre)] bg-[var(--sm-ochre)]/10 text-[var(--sm-ochre)] font-semibold"
                  : "border-[var(--sm-border)] bg-[var(--sm-muted)] text-[var(--sm-ink-secondary)]"
              }`}
            >
              {showUnsworthWarning && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
              <span>
                Math Accuracy: {mathAccPct}%
                {showUnsworthWarning ? " · Keep math accuracy >= 85%" : ""}
              </span>
            </div>

            {coachMode && (
              <button
                type="button"
                onClick={handleCoachFastForwardMiniBlock}
                className="inline-flex items-center gap-1 rounded border border-[var(--sm-ochre)]/50 bg-[var(--sm-muted)] px-2.5 py-1 text-xs font-mono text-[var(--sm-ochre)] cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                <span>Skip Mini-Block</span>
              </button>
            )}
          </div>
        </div>

        {/* Visual Crowding Field vs Clean Quiet/Pink Card */}
        {isVisualCrowdingActive ? (
          <div className="relative rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-muted)] p-4 sm:p-5 overflow-hidden select-none">
            {/* Peripheral 1.2 Hz Status Ticker (Top) */}
            <div className="font-mono text-[11px] tracking-tight text-[var(--sm-ink-secondary)]/80 border-b border-[var(--sm-border)] pb-1.5 mb-2 flex items-center justify-between gap-4 overflow-hidden whitespace-nowrap">
              <span>{CROWDING_TICKERS[tickerIdx]}</span>
              <span className="hidden sm:inline">
                {CROWDING_TICKERS[(tickerIdx + 2) % CROWDING_TICKERS.length]}
              </span>
            </div>

            {/* Dense Multi-Column Technical Prose Surround */}
            <div className="relative min-h-[420px] flex items-center justify-center">
              <div
                aria-hidden="true"
                className="absolute inset-0 grid grid-cols-2 sm:grid-cols-3 gap-3 text-[11px] leading-[1.35] font-serif text-[var(--sm-ink-secondary)]/75 pointer-events-none overflow-hidden"
              >
                {CROWDING_PARAGRAPHS.map((p, i) => (
                  <div key={i} className="space-y-2">
                    <p>{p}</p>
                    <p>{CROWDING_PARAGRAPHS[(i + 1) % CROWDING_PARAGRAPHS.length]}</p>
                  </div>
                ))}
              </div>

              {/* Clean Central Aperture (360 x 220 px for Math/Letter; crisp 380px box for Recall) */}
              <div
                className={`relative z-10 rounded-xl border-2 border-[var(--sm-forest)] bg-[var(--sm-card)] shadow-lg p-5 flex items-center justify-center ${
                  ospanSubPhase === "RECALL"
                    ? "w-full max-w-[390px] min-h-[300px]"
                    : "w-[360px] h-[220px] max-w-full"
                }`}
              >
                {renderApertureContent()}
              </div>
            </div>

            {/* Peripheral 1.2 Hz Status Ticker (Bottom) */}
            <div className="font-mono text-[11px] tracking-tight text-[var(--sm-ink-secondary)]/80 border-t border-[var(--sm-border)] pt-1.5 mt-2 flex items-center justify-between gap-4 overflow-hidden whitespace-nowrap">
              <span>{CROWDING_TICKERS[(tickerIdx + 1) % CROWDING_TICKERS.length]}</span>
              <span className="hidden sm:inline">
                {CROWDING_TICKERS[(tickerIdx + 4) % CROWDING_TICKERS.length]}
              </span>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-10 flex items-center justify-center min-h-[340px]">
            <div className="w-full max-w-md min-h-[220px] flex items-center justify-center">
              {renderApertureContent()}
            </div>
          </div>
        )}
      </section>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Phase C: Matched-Order Zero-Feedback 4-Step Test Staircase               */
  /* ------------------------------------------------------------------------ */

  if ((phase === "C1_TEST" || phase === "C2_TEST") && currentTestCell) {
    const cycle = currentTestCell.cycle;

    return (
      <section className="max-w-3xl mx-auto">
        <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--sm-border)] flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
              Cycle {cycle} · Phase C Retrieval · System {testPosInCycle + 1} of 8 · Step {testStep}{" "}
              of 4
            </div>
            {coachMode && (
              <button
                type="button"
                onClick={handleCoachFastForwardTestCycle}
                className="inline-flex items-center gap-1 rounded border border-[var(--sm-ochre)]/50 bg-[var(--sm-muted)] px-2.5 py-1 text-xs font-mono text-[var(--sm-ochre)] cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                <span>Fast-Forward Cycle Tests</span>
              </button>
            )}
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div className="border-b border-[var(--sm-border)] pb-4">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-ink-secondary)]">
                System Title
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--sm-ink)] mt-1">
                {currentTestCell.system.title}
              </h2>
            </div>

            {/* STEP 1: Tier 1 Pure Uncued Free Recall */}
            {testStep === 1 && (
              <div className="space-y-6">
                <p className="text-sm text-[var(--sm-ink-secondary)]">
                  Recall as much as you can about this system from memory (leave any blank if you do
                  not recall it). No correctness feedback will be shown.
                </p>

                <div className="space-y-4">
                  {(["1. Trigger", "2. Mechanism", "3. Outcome"] as const).map((lbl, idx) => (
                    <div key={lbl} className="space-y-1.5">
                      <label className="block text-sm font-medium text-[var(--sm-ink)]">
                        {lbl}
                      </label>
                      <RecallInput
                        value={tier1Inputs[idx]}
                        autoFocus={idx === 0}
                        placeholder={`Type ${lbl.slice(3).toLowerCase()} term or phrase...`}
                        ariaLabel={`Tier 1 ${lbl}`}
                        onChange={(val) => {
                          const next = [...tier1Inputs] as [string, string, string];
                          next[idx] = val;
                          setTier1Inputs(next);
                        }}
                      />
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-[var(--sm-border)]">
                  <ProbabilityBar
                    chanceFloorPct={0}
                    value={tier1Confidence}
                    onChange={setTier1Confidence}
                    label="How likely is it that your recall above captures this system accurately?"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={tier1Confidence === null}
                    onClick={handleStep1Continue}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer"
                  >
                    <span>Continue to Step 2</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: Tier 2A Spontaneous Hook Verification */}
            {testStep === 2 && (
              <div className="space-y-5">
                <p className="text-base font-medium text-[var(--sm-ink)]">
                  Which memory hook type was paired with <strong>{currentTestCell.system.title}</strong>{" "}
                  during study?
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {HOOK_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleStep2SelectHook(opt.id)}
                      className="text-left rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 hover:border-[var(--sm-forest)] transition-colors cursor-pointer space-y-1"
                    >
                      <div className="font-semibold text-sm sm:text-base text-[var(--sm-ink)]">
                        {opt.title}
                      </div>
                      <div className="text-xs text-[var(--sm-ink-secondary)] leading-snug">
                        {opt.subtitle}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* STEP 3: Tier 2B Target-Free Cue-Assisted Rescue */}
            {testStep === 3 && (
              <div className="space-y-6">
                <div className="rounded-xl border border-[var(--sm-forest)]/40 bg-[var(--sm-muted)] p-5 space-y-1.5">
                  <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                    Target-Free Memory Cue
                  </div>
                  <p className="font-serif text-base sm:text-lg text-[var(--sm-ink)] leading-relaxed">
                    {currentTestCell.system.tier2bTargetFreeCues[currentTestCell.retrievalHook]}
                  </p>
                </div>

                <p className="text-sm text-[var(--sm-ink-secondary)]">
                  If this cue unlocks any missing details, update or add to your 3 slots below (or
                  leave them unchanged):
                </p>

                <div className="space-y-4">
                  {(["1. Trigger", "2. Mechanism", "3. Outcome"] as const).map((lbl, idx) => (
                    <div key={lbl} className="space-y-1.5">
                      <label className="block text-sm font-medium text-[var(--sm-ink)]">
                        {lbl}
                      </label>
                      <RecallInput
                        value={tier2Inputs[idx]}
                        autoFocus={idx === 0}
                        placeholder={`Update ${lbl.slice(3).toLowerCase()} if rescued...`}
                        ariaLabel={`Tier 2B ${lbl}`}
                        onChange={(val) => {
                          const next = [...tier2Inputs] as [string, string, string];
                          next[idx] = val;
                          setTier2Inputs(next);
                        }}
                      />
                    </div>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleStep3Continue}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
                  >
                    <span>Continue to Applied Transfer</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 4: Tier 3 Applied 4AFC Transfer */}
            {testStep === 4 && (
              <div className="space-y-5">
                <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-5">
                  <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] mb-1.5">
                    Applied Scenario Check
                  </div>
                  <p className="font-serif text-base sm:text-lg text-[var(--sm-ink)] leading-relaxed">
                    {currentTestCell.system.transfer4afc.question}
                  </p>
                </div>

                <div className="space-y-2.5">
                  {currentTestCell.transferOptions.map((opt) => {
                    const selected = transferChoiceKey === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setTransferChoiceKey(opt.key)}
                        className={`w-full text-left rounded-xl border px-4 py-3.5 flex items-start gap-3 transition-colors cursor-pointer ${
                          selected
                            ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/12 text-[var(--sm-ink)] font-medium"
                            : "border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)] hover:border-[var(--sm-forest)]/60"
                        }`}
                      >
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[var(--sm-muted)] text-[var(--sm-forest)] shrink-0 mt-0.5">
                          {opt.key}
                        </span>
                        <span className="text-sm sm:text-base leading-snug">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    disabled={!transferChoiceKey}
                    onClick={handleStep4Submit}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer"
                  >
                    <span>
                      {testPosInCycle + 1 < 8
                        ? "Confirm & Next System"
                        : activeTestCycle === 1
                          ? "Complete Cycle 1 → Rest Checkpoint B"
                          : "Complete Stage 6"}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Mid-Stage 90-Second Rest Checkpoint B                                    */
  /* ------------------------------------------------------------------------ */

  const restRemainingSec = Math.max(0, REST_CHECKPOINT_TOTAL_SEC - restElapsedSec);
  const earlyUnlockRemaining = Math.max(0, REST_CHECKPOINT_EARLY_SEC - restElapsedSec);
  const canProceedCycle2 = coachMode || restElapsedSec >= REST_CHECKPOINT_EARLY_SEC;
  const breathCycle = restElapsedSec % 8 < 4 ? "Inhale gently…" : "Exhale slowly…";

  return (
    <section className="max-w-2xl mx-auto">
      <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-8 sm:p-10 text-center space-y-6">
        <PauseCircle className="w-11 h-11 mx-auto text-[var(--sm-forest)]" />

        <div className="space-y-2">
          <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
            Rest Checkpoint B · Cycle 1 Complete
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--sm-ink)]">
            90-Second Cognitive Reset
          </h2>
          <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] max-w-lg mx-auto leading-relaxed">
            Relax your eyes, drop your shoulders, and clear working memory before Cycle 2 begins.
            Cycle 2 uses 8 new systems and reverses the sensory gate order.
          </p>
        </div>

        <div className="py-3 space-y-2">
          <div className="font-mono tabular-nums text-5xl font-bold text-[var(--sm-forest)]">
            {String(Math.floor(restRemainingSec / 60)).padStart(1, "0")}:
            {String(restRemainingSec % 60).padStart(2, "0")}
          </div>
          <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-sage)]">
            {restRemainingSec > 0 ? breathCycle : "Rest interval complete — ready for Cycle 2"}
          </div>
        </div>

        <div className="pt-2">
          <button
            type="button"
            disabled={!canProceedCycle2}
            onClick={handleStartCycle2}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer"
          >
            <span>
              {canProceedCycle2
                ? "Begin Cycle 2 Study"
                : `Unlocks in ${earlyUnlockRemaining}s`}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
  };

  return (
    <div className="space-y-4">
      {coachMode && (
        <div className="sticky top-2 z-30 flex justify-end pointer-events-none">
          <div className="pointer-events-auto inline-flex flex-wrap items-center gap-2 rounded-full border-2 border-amber-500/80 bg-amber-100/95 dark:bg-amber-950/95 px-3 py-1.5 shadow-md backdrop-blur-sm">
            <button
              type="button"
              onClick={handleCoachNextStep}
              className="rounded-full bg-amber-600 hover:bg-amber-700 text-white px-3 py-1 text-xs font-mono font-semibold transition-colors cursor-pointer"
            >
              ⚡ Next Card / Trial (Coach)
            </button>
            <button
              type="button"
              onClick={handleCoachJumpSubPhase}
              className="rounded-full border border-amber-700/50 bg-amber-50 dark:bg-amber-900/80 hover:bg-amber-200/70 dark:hover:bg-amber-800/80 text-amber-950 dark:text-amber-100 px-3 py-1 text-xs font-mono font-semibold transition-colors cursor-pointer"
            >
              ⚡ Jump to Next Sub-Phase (Coach)
            </button>
          </div>
        </div>
      )}
      {renderPhaseView()}
    </div>
  );
};
