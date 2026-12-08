import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildDot2AFCSchedule,
  DOT_AMBER_HALF_DIAG,
  DOT_AMBER_HEX,
  DOT_APERTURE_BG,
  DOT_APERTURE_CX,
  DOT_APERTURE_CY,
  DOT_APERTURE_RADIUS,
  DOT_CYAN_HEX,
  DOT_CYAN_RADIUS,
  DOT_FRAME_INTERVAL_MS,
  DOT_ITI_MS,
  DOT_TRIAL_CAP_MS,
  sampleVogelDotFrame,
  select8HypercorrectionTargets,
  STAGE7A_PARAGRAPHS,
  STAGE7A_PASSAGE_TITLE,
  STAGE7A_QUESTIONS,
  STAGE7C_ALL_STEMS,
  STAGE7C_SCORED_STEMS,
  type Dot2AFCTrialSpec,
  type DotKind,
  type OptionLetter,
  type QualifierFamily,
  type Stage7CStemSpec,
} from "../../data/stage7DecisionBank";
import {
  MOUSEVIEW_DWELL_GATE_MS,
  TrajectoryRecorder,
} from "../../engine/kinematics";
import {
  computeEzDdm,
  computeRtQuantiles,
  safeOlsRegression,
} from "../../engine/scoringUtils";
import {
  LOGICAL_H,
  LOGICAL_W,
  setupRetinaCanvas,
  useInputArmingDelay,
  type RetinaCanvasController,
} from "../../engine/timingLoop";
import type { StageProps, TrialRecord } from "../../types/telemetry";
import { ProbabilityBar } from "../ui/ProbabilityBar";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  Clock,
  Eye,
  Repeat,
  ShieldAlert,
  Target,
} from "lucide-react";

/* -------------------------------------------------------------------------- */
/* Constants & Types                                                          */
/* -------------------------------------------------------------------------- */

const READING_MIN_UNLOCK_SEC = 25;
const PRESSURED_STEM_AUTO_REVEAL_MS = 22_000;
const OVERTIME_WINDOW_MS = 4_000;
const DEFAULT_STEM_DEADLINE_MS = 26_000;
const DEBRIEF_MIN_MS_CLIENT = 5_000;
const DEBRIEF_MIN_MS_COACH = 400;

type Stage7Phase =
  | "BRIEFING"
  | "PART_7A_READ"
  | "PART_7A_QA"
  | "PART_7B_INTRO"
  | "PART_7B_RUN"
  | "PART_7B_SWAP"
  | "PART_7C_INTRO"
  | "PART_7C_STEM"
  | "PART_7C_DEBRIEF";

type StemSubStep = "STEM_ONLY" | "CHOICES" | "CONFIDENCE";
type HoverZone7C = "stem" | OptionLetter | null;

interface ParaTelemetry {
  firstPassMs: number;
  reinspectionMs: number;
  regressiveCount: number;
  visitCount: number;
}

const OPTION_KEYS: readonly OptionLetter[] = ["A", "B", "C", "D"] as const;

function qualifierFamilyLabel(fam: QualifierFamily): string {
  switch (fam) {
    case "POLARITY_EXCEPT":
      return "Polarity Reversal (EXCEPT)";
    case "BOUNDARY_ONLY_IF":
      return "Strict Necessary Boundary (ONLY WHEN)";
    case "PRIORITY_FIRST":
      return "Priority Sequence (FIRST)";
    case "CONJUNCTIVE_BOTH":
      return "Conjunctive Gate (BOTH … AND)";
  }
}

const QUALIFIER_TOKEN_REGEX = /\b(ONLY WHEN|ONLY IF|EXCEPT|FIRST|BOTH|AND|ONLY)\b/g;

function renderHighlightedStem(stemText: string): React.ReactNode {
  const parts = stemText.split(QUALIFIER_TOKEN_REGEX);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <strong
        key={idx}
        className="font-bold text-[var(--sm-forest)] bg-[var(--sm-forest)]/12 px-1 py-0.5 rounded"
      >
        {part}
      </strong>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function meanOf(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function varianceOf(nums: number[]): number {
  if (nums.length < 2) return 0;
  const m = meanOf(nums);
  return nums.reduce((acc, v) => acc + (v - m) * (v - m), 0) / (nums.length - 1);
}

/* -------------------------------------------------------------------------- */
/* Stage 7 Component                                                          */
/* -------------------------------------------------------------------------- */

export const Stage7_ReadingDecisionForensics: React.FC<StageProps> = ({
  payload,
  onSaveStageTrials,
  onCompleteStage,
  coachMode = false,
}) => {
  const seed = payload.meta.counterbalance_seed;
  const sessionUid = payload.meta.session_uid;
  const studyCode = payload.intake.study_code || "SM-01";
  const baselineMdOverD = payload.motor_baseline.baseline_md_over_d;

  const dotSchedule = useMemo(() => buildDot2AFCSchedule(seed), [seed]);
  const briefingArmed = useInputArmingDelay(450);

  const [phase, setPhase] = useState<Stage7Phase>("BRIEFING");

  /* ---------------------- Part 7A: Foveal Reading State -------------------- */
  const [hoveredParaIdx, setHoveredParaIdx] = useState<number | null>(null);
  const [readingElapsedSec, setReadingElapsedSec] = useState(0);
  const readingStartPerfRef = useRef<number>(0);
  const activeParaRef = useRef<{ idx: number | null; enteredPerf: number }>({
    idx: null,
    enteredPerf: 0,
  });
  const maxVisitedParaRef = useRef<number>(-1);
  const paraStatsRef = useRef<ParaTelemetry[]>(
    Array.from({ length: 5 }, () => ({
      firstPassMs: 0,
      reinspectionMs: 0,
      regressiveCount: 0,
      visitCount: 0,
    }))
  );

  // Part 7A Q&A state
  const [qaIdx, setQaIdx] = useState(0); // 0..5
  const [qaSelected, setQaSelected] = useState<OptionLetter | null>(null);
  const [qaConfidence, setQaConfidence] = useState<number | null>(null);
  const qaOnsetPerfRef = useRef<number>(0);

  /* ---------------------- Part 7B: Dot 2AFC Canvas State ------------------- */
  const [dotHalf, setDotHalf] = useState<1 | 2>(1);
  const [dotIdxInHalf, setDotIdxInHalf] = useState(0); // 0..35
  const [dotSubState, setDotSubState] = useState<"ITI" | "STIMULUS">("ITI");
  const canvasWrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const retinaCtrlRef = useRef<RetinaCanvasController | null>(null);
  const dotOnsetPerfRef = useRef<number>(0);
  const dotRespondedLockRef = useRef<boolean>(false);

  /* ---------------------- Part 7C: MouseView 4AFC State -------------------- */
  const [stemIdx, setStemIdx] = useState(0); // 0..17 (0-1 practice, 2-17 scored)
  const [stemSubStep, setStemSubStep] = useState<StemSubStep>("STEM_ONLY");
  const [hoveredZone, setHoveredZone] = useState<HoverZone7C>(null);
  const [highlightedOption, setHighlightedOption] = useState<OptionLetter | null>(null);
  const [lockedOption, setLockedOption] = useState<OptionLetter | null>(null);
  const [stemConfidence, setStemConfidence] = useState<number | null>(null);
  const [adaptiveDeadlineMs, setAdaptiveDeadlineMs] = useState<number>(DEFAULT_STEM_DEADLINE_MS);
  const [stemElapsedMs, setStemElapsedMs] = useState<number>(0);
  const [inOvertime, setInOvertime] = useState<boolean>(false);
  const [overtimeRemainingMs, setOvertimeRemainingMs] = useState<number>(OVERTIME_WINDOW_MS);
  const [overtimeAutoCommitted, setOvertimeAutoCommitted] = useState<boolean>(false);

  // MouseView & Kinematics refs for Part 7C
  const stemStartPerfRef = useRef<number>(0);
  const stemRevealPerfRef = useRef<number>(0);
  const stemLockPerfRef = useRef<number>(0);
  const stemEncodingMsRef = useRef<number>(0);
  const overtimeStartPerfRef = useRef<number | null>(null);
  const overtimeMsRecordedRef = useRef<number>(0);
  const deadlineExceededRef = useRef<boolean>(false);
  const autoCommittedRef = useRef<boolean>(false);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const trajRecorderRef = useRef<TrajectoryRecorder>(new TrajectoryRecorder());
  const trajStartedRef = useRef<boolean>(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const a1RtsMsRef = useRef<number[]>([]);

  const mvRef = useRef({
    currentZone: null as HoverZone7C,
    enteredPerf: 0,
    visitedAnyOption: false,
    firstHoveredOption: undefined as OptionLetter | undefined,
    lastQualifiedOption: null as OptionLetter | null,
    lureOscillations: 0,
    dwell: { stem: 0, A: 0, B: 0, C: 0, D: 0 } as Record<"stem" | OptionLetter, number>,
    reinspectionDwellMs: 0,
    regressiveReinspections: 0,
    firstChoice: null as OptionLetter | null,
    changedAnswer: false,
  });

  /* ---------------------- Part 7C: 8-Item Debrief Deck --------------------- */
  const [debriefTargetIds, setDebriefTargetIds] = useState<string[]>([]);
  const [debriefIdx, setDebriefIdx] = useState(0); // 0..7
  const [debriefElapsedMs, setDebriefElapsedMs] = useState(0);
  const debriefStartPerfRef = useRef<number>(0);

  /* ---------------------- Accumulated Telemetry Rows ----------------------- */
  const paraRowsRef = useRef<TrialRecord[]>([]);
  const qaRowsRef = useRef<TrialRecord[]>([]);
  const dotRowsRef = useRef<TrialRecord[]>([]);
  const stemRowsRef = useRef<TrialRecord[]>([]);
  const hasFinalizedRef = useRef<boolean>(false);

  /* ------------------------------------------------------------------------ */
  /* Part 7A: Foveal Reading Dwell Logic                                      */
  /* ------------------------------------------------------------------------ */

  const commitActiveParaDwell = useCallback((nowPerf = performance.now()) => {
    const cur = activeParaRef.current;
    if (cur.idx === null) return;
    const elapsed = Math.max(0, nowPerf - cur.enteredPerf);
    if (elapsed >= MOUSEVIEW_DWELL_GATE_MS) {
      const st = paraStatsRef.current[cur.idx];
      st.visitCount += 1;
      if (maxVisitedParaRef.current > cur.idx) {
        st.regressiveCount += 1;
        st.reinspectionMs += elapsed;
      } else {
        st.firstPassMs += elapsed;
        if (cur.idx > maxVisitedParaRef.current) {
          maxVisitedParaRef.current = cur.idx;
        }
      }
    }
    activeParaRef.current = { idx: null, enteredPerf: 0 };
  }, []);

  const handleEnterPara = (idx: number) => {
    const now = performance.now();
    if (activeParaRef.current.idx !== idx) {
      commitActiveParaDwell(now);
      activeParaRef.current = { idx, enteredPerf: now };
      setHoveredParaIdx(idx);
    }
  };

  const handleLeavePara = (idx: number) => {
    if (activeParaRef.current.idx === idx) {
      commitActiveParaDwell(performance.now());
      // Sticky focus: the paragraph stays sharp until the pointer enters a different one
    }
  };

  useEffect(() => {
    if (phase !== "PART_7A_READ") return;
    readingStartPerfRef.current = performance.now();
    setReadingElapsedSec(0);
    maxVisitedParaRef.current = -1;
    paraStatsRef.current = Array.from({ length: 5 }, () => ({
      firstPassMs: 0,
      reinspectionMs: 0,
      regressiveCount: 0,
      visitCount: 0,
    }));

    const id = window.setInterval(() => {
      setReadingElapsedSec(Math.floor((performance.now() - readingStartPerfRef.current) / 1000));
    }, 250);
    return () => window.clearInterval(id);
  }, [phase]);  const dotSkippedRef = useRef(false);

  const finishReadingAndOpenQa = useCallback(() => {
    commitActiveParaDwell(performance.now());
    setHoveredParaIdx(null);

    const rows: TrialRecord[] = STAGE7A_PARAGRAPHS.map((para, idx) => {
      const st = paraStatsRef.current[idx];
      const fpMs = Math.round(st.firstPassMs);
      const reinspMs = Math.round(st.reinspectionMs);
      const fpWpm =
        fpMs >= MOUSEVIEW_DWELL_GATE_MS
          ? Number((para.wordCount / (fpMs / 60_000)).toFixed(1))
          : 0;
      return {
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 7,
        paradigm: "FOVEAL_READING_PARA",
        block: para.column,
        trial_index: idx + 1,
        presentation_pos: idx + 1,
        stimulus_id: para.id,
        rt_ms: fpMs + reinspMs,
        first_pass_wpm: fpWpm,
        reinspection_dwell_ms: reinspMs,
        regressive_reinspections: st.regressiveCount,
        extra_json: JSON.stringify({
          word_count: para.wordCount,
          fk_grade: para.fkGrade,
          first_pass_ms: fpMs,
          visit_count: st.visitCount,
        }),
      };
    });

    paraRowsRef.current = rows;
    setQaIdx(0);
    setQaSelected(null);
    setQaConfidence(null);
    qaOnsetPerfRef.current = performance.now();
    setPhase("PART_7A_QA");
  }, [commitActiveParaDwell, seed, sessionUid, studyCode]);

  const handleSubmitQaItem = useCallback(
    (overrideOption?: OptionLetter, overrideConf?: number) => {
      const q = STAGE7A_QUESTIONS[qaIdx];
      const choice = overrideOption ?? qaSelected;
      const conf = overrideConf ?? qaConfidence;
      if (!q || !choice || conf === null) return;

      const now = performance.now();
      const rtMs = Math.max(0, now - qaOnsetPerfRef.current);
      const isCorrect = choice === q.correctOption;

      qaRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 7,
        paradigm: "FOVEAL_READING_QA",
        block: q.category,
        trial_index: qaIdx + 1,
        stimulus_id: q.id,
        category: q.category,
        onset_perf_ms: Number(qaOnsetPerfRef.current.toFixed(2)),
        response_perf_ms: Number(now.toFixed(2)),
        rt_ms: Number(rtMs.toFixed(2)),
        response_value: choice,
        correct: isCorrect ? 1 : 0,
        ...(overrideConf !== undefined ? { confidence_pct: conf, chance_floor_pct: 25 } : {}),
        extra_json: JSON.stringify({ target_paragraphs: q.targetParagraphs }),
      });

      if (qaIdx + 1 < STAGE7A_QUESTIONS.length) {
        setQaIdx(qaIdx + 1);
        setQaSelected(null);
        setQaConfidence(null);
        qaOnsetPerfRef.current = performance.now();
      } else {
        setDotHalf(1);
        setDotIdxInHalf(0);
        setPhase("PART_7B_INTRO");
      }
    },
    [qaConfidence, qaIdx, qaSelected, seed, sessionUid, studyCode]
  );

  /* ------------------------------------------------------------------------ */
  /* Part 7B: 72-Trial 20Hz Iso-Luminant Vogel-Phyllotaxis Dot 2AFC           */
  /* ------------------------------------------------------------------------ */

  const activeDotList: Dot2AFCTrialSpec[] =
    dotHalf === 1 ? dotSchedule.half1 : dotSchedule.half2;
  const activeDotMapping =
    dotHalf === 1 ? dotSchedule.half1Mapping : dotSchedule.half2Mapping;
  const currentDotTrial: Dot2AFCTrialSpec | undefined = activeDotList[dotIdxInHalf];

  const drawDotCanvasBase = useCallback((ctx: CanvasRenderingContext2D) => {
    const isDark = document.documentElement.classList.contains("dark");
    ctx.fillStyle = isDark ? "#131917" : "#F2EEE5";
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Circular #18201D aperture centered at (440, 260), R = 156 px
    ctx.beginPath();
    ctx.arc(DOT_APERTURE_CX, DOT_APERTURE_CY, DOT_APERTURE_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = DOT_APERTURE_BG;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = isDark ? "#334740" : "#C5BEA9";
    ctx.stroke();
  }, []);

  const drawFixationCross = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      drawDotCanvasBase(ctx);
      ctx.strokeStyle = "#9BA9A3";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(DOT_APERTURE_CX - 10, DOT_APERTURE_CY);
      ctx.lineTo(DOT_APERTURE_CX + 10, DOT_APERTURE_CY);
      ctx.moveTo(DOT_APERTURE_CX, DOT_APERTURE_CY - 10);
      ctx.lineTo(DOT_APERTURE_CX, DOT_APERTURE_CY + 10);
      ctx.stroke();
    },
    [drawDotCanvasBase]
  );

  const drawVogelDots = useCallback(
    (ctx: CanvasRenderingContext2D, trial: Dot2AFCTrialSpec) => {
      drawDotCanvasBase(ctx);
      const pts = sampleVogelDotFrame(trial.majorityKind, trial.majorityCount);
      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        if (pt.kind === "CYAN") {
          ctx.fillStyle = DOT_CYAN_HEX;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, DOT_CYAN_RADIUS, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = DOT_AMBER_HEX;
          const d = DOT_AMBER_HALF_DIAG;
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y - d);
          ctx.lineTo(pt.x + d, pt.y);
          ctx.lineTo(pt.x, pt.y + d);
          ctx.lineTo(pt.x - d, pt.y);
          ctx.closePath();
          ctx.fill();
        }
      }
    },
    [drawDotCanvasBase]
  );

  // Setup Retina Canvas while in PART_7B_RUN
  useEffect(() => {
    if (phase !== "PART_7B_RUN") return;
    const canvas = canvasRef.current;
    const wrapper = canvasWrapperRef.current;
    if (!canvas || !wrapper) return;

    const ctrl = setupRetinaCanvas(canvas, wrapper, (ctx) => {
      drawFixationCross(ctx);
    });
    retinaCtrlRef.current = ctrl;
    return () => {
      ctrl.destroy();
      retinaCtrlRef.current = null;
    };
  }, [phase, drawFixationCross]);

  const recordDotResponse = useCallback(
    (
      pressedKey: "KeyF" | "KeyJ" | null,
      rtMs: number,
      osRtMs: number | undefined,
      timedOut: boolean
    ) => {
      if (dotRespondedLockRef.current || !currentDotTrial) return;
      dotRespondedLockRef.current = true;

      const chosenKind: DotKind | "TIMEOUT" =
        timedOut || !pressedKey
          ? "TIMEOUT"
          : pressedKey === "KeyF"
            ? activeDotMapping.KeyF
            : activeDotMapping.KeyJ;

      const isCorrect = !timedOut && pressedKey === currentDotTrial.correctKey;

      dotRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 7,
        paradigm: "DOT_2AFC_DDM",
        block: `HALF_${currentDotTrial.halfBlock}`,
        trial_index: currentDotTrial.trialIndex,
        presentation_pos: currentDotTrial.trialInHalf,
        stimulus_id: `DOT_${currentDotTrial.trialIndex}`,
        condition: currentDotTrial.coherenceBand,
        is_burn_in: currentDotTrial.isBurnIn,
        is_effort_anchor: currentDotTrial.isEffortAnchor,
        onset_perf_ms: Number(dotOnsetPerfRef.current.toFixed(2)),
        response_perf_ms: Number((dotOnsetPerfRef.current + rtMs).toFixed(2)),
        rt_ms: Number(rtMs.toFixed(2)),
        os_rt_ms: osRtMs,
        response_value: chosenKind,
        correct: isCorrect ? 1 : 0,
        fast_guess_flag: !timedOut && rtMs < 200,
        timeout_flag: timedOut,
        extra_json: JSON.stringify({
          majority_kind: currentDotTrial.majorityKind,
          majority_count: currentDotTrial.majorityCount,
          key_pressed: pressedKey ?? "NONE",
          f_maps_to: activeDotMapping.KeyF,
        }),
      });

      if (dotIdxInHalf + 1 < activeDotList.length) {
        setDotIdxInHalf(dotIdxInHalf + 1);
      } else if (dotHalf === 1) {
        setPhase("PART_7B_SWAP");
      } else {
        setStemIdx(0);
        setPhase("PART_7C_INTRO");
      }
    },
    [
      activeDotList.length,
      activeDotMapping.KeyF,
      activeDotMapping.KeyJ,
      currentDotTrial,
      dotHalf,
      dotIdxInHalf,
      seed,
      sessionUid,
      studyCode,
    ]
  );

  // Per-trial ITI (450ms) -> 20Hz Vogel Stimulus Loop (<= 2500ms) + F/J keyboard listener
  useEffect(() => {
    if (phase !== "PART_7B_RUN" || !currentDotTrial) return;

    dotRespondedLockRef.current = false;
    setDotSubState("ITI");
    let phaseStage: "ITI" | "STIMULUS" = "ITI";
    const itiStart = performance.now();
    let lastFrameDrawPerf = 0;

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (retinaCtrlRef.current) {
      drawFixationCross(retinaCtrlRef.current.ctx);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "KeyF" || e.code === "KeyJ" || e.code === "Space") {
        e.preventDefault();
      }
      if (e.repeat || phaseStage !== "STIMULUS" || dotRespondedLockRef.current) return;
      if (e.code !== "KeyF" && e.code !== "KeyJ") return;

      const now = performance.now();
      const rt = Math.max(0, now - dotOnsetPerfRef.current);
      const rawOs =
        typeof e.timeStamp === "number" ? e.timeStamp - dotOnsetPerfRef.current : NaN;
      const osRt =
        Number.isFinite(rawOs) && rawOs >= 0 && Math.abs(rawOs - rt) < 5000
          ? Number(rawOs.toFixed(2))
          : undefined;
      recordDotResponse(e.code, rt, osRt, false);
    };

    window.addEventListener("keydown", onKeyDown, { passive: false });

    let rafId = 0;
    const tick = (nowTs: number) => {
      if (dotRespondedLockRef.current) return;
      const now = performance.now();

      if (phaseStage === "ITI") {
        if (now - itiStart >= DOT_ITI_MS) {
          phaseStage = "STIMULUS";
          setDotSubState("STIMULUS");
          dotOnsetPerfRef.current = now;
          lastFrameDrawPerf = now;
          if (retinaCtrlRef.current) {
            drawVogelDots(retinaCtrlRef.current.ctx, currentDotTrial);
          }
        }
      } else {
        const stimElapsed = now - dotOnsetPerfRef.current;
        if (stimElapsed >= DOT_TRIAL_CAP_MS) {
          recordDotResponse(null, DOT_TRIAL_CAP_MS, undefined, true);
          return;
        }
        // 20 Hz frame resample every 50 ms
        if (now - lastFrameDrawPerf >= DOT_FRAME_INTERVAL_MS) {
          lastFrameDrawPerf = now;
          if (retinaCtrlRef.current) {
            drawVogelDots(retinaCtrlRef.current.ctx, currentDotTrial);
          }
        }
      }

      void nowTs;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      cancelAnimationFrame(rafId);
    };
  }, [phase, dotHalf, dotIdxInHalf, currentDotTrial, drawFixationCross, drawVogelDots, recordDotResponse]);

  /* ------------------------------------------------------------------------ */
  /* Part 7C: 18 ABBA MouseView 4AFC Stems                                    */
  /* ------------------------------------------------------------------------ */

  const currentStem: Stage7CStemSpec | undefined =
    phase === "PART_7C_STEM" ? STAGE7C_ALL_STEMS[stemIdx] : undefined;

  const commitMouseViewZone = useCallback((now = performance.now()) => {
    const mv = mvRef.current;
    if (!mv.currentZone) return;
    const elapsed = Math.max(0, now - mv.enteredPerf);
    if (elapsed >= MOUSEVIEW_DWELL_GATE_MS) {
      mv.dwell[mv.currentZone] += elapsed;
      if (mv.currentZone === "stem") {
        if (mv.visitedAnyOption) {
          mv.reinspectionDwellMs += elapsed;
          mv.regressiveReinspections += 1;
        }
      } else {
        mv.visitedAnyOption = true;
        if (!mv.firstHoveredOption) {
          mv.firstHoveredOption = mv.currentZone;
        }
        if (mv.lastQualifiedOption && mv.lastQualifiedOption !== mv.currentZone) {
          mv.lureOscillations += 1;
        }
        mv.lastQualifiedOption = mv.currentZone;
      }
    }
    mv.currentZone = null;
  }, []);

  const handleEnter7CZone = (zone: "stem" | OptionLetter) => {
    if (stemSubStep !== "CHOICES") return;
    const now = performance.now();
    if (mvRef.current.currentZone !== zone) {
      commitMouseViewZone(now);
      mvRef.current.currentZone = zone;
      mvRef.current.enteredPerf = now;
      setHoveredZone(zone);
    }
  };

  const handleLeave7CZone = (zone: "stem" | OptionLetter) => {
    if (mvRef.current.currentZone === zone) {
      commitMouseViewZone(performance.now());
      setHoveredZone(null);
    }
  };

  const resetStemTransientState = useCallback(() => {
    mvRef.current = {
      currentZone: null,
      enteredPerf: 0,
      visitedAnyOption: false,
      firstHoveredOption: undefined,
      lastQualifiedOption: null,
      lureOscillations: 0,
      dwell: { stem: 0, A: 0, B: 0, C: 0, D: 0 },
      reinspectionDwellMs: 0,
      regressiveReinspections: 0,
      firstChoice: null,
      changedAnswer: false,
    };
    trajRecorderRef.current = new TrajectoryRecorder();
    trajStartedRef.current = false;
    stemStartPerfRef.current = performance.now();
    stemRevealPerfRef.current = 0;
    stemLockPerfRef.current = 0;
    stemEncodingMsRef.current = 0;
    overtimeStartPerfRef.current = null;
    overtimeMsRecordedRef.current = 0;
    deadlineExceededRef.current = false;
    autoCommittedRef.current = false;

    setStemSubStep("STEM_ONLY");
    setHoveredZone(null);
    setHighlightedOption(null);
    setLockedOption(null);
    setStemConfidence(null);
    setStemElapsedMs(0);
    setInOvertime(false);
    setOvertimeRemainingMs(OVERTIME_WINDOW_MS);
    setOvertimeAutoCommitted(false);
  }, []);

  const revealChoicesNow = useCallback(() => {
    if (stemSubStep !== "STEM_ONLY") return;
    const now = performance.now();
    stemRevealPerfRef.current = now;
    stemEncodingMsRef.current = Math.max(0, Math.round(now - stemStartPerfRef.current));
    setStemSubStep("CHOICES");
  }, [stemSubStep]);

  const lockInChoiceNow = useCallback(
    (forcedAutoCommit: boolean, explicitChoice?: OptionLetter) => {
      if (stemSubStep === "CONFIDENCE") return;
      const now = performance.now();
      commitMouseViewZone(now);
      setHoveredZone(null);

      // Pick highlighted option, else longest-dwelled option, else "A"
      let chosen: OptionLetter | null = explicitChoice ?? highlightedOption;
      if (!chosen) {
        let bestOpt: OptionLetter = "A";
        let bestDwell = -1;
        for (const k of OPTION_KEYS) {
          if (mvRef.current.dwell[k] > bestDwell) {
            bestDwell = mvRef.current.dwell[k];
            bestOpt = k;
          }
        }
        chosen = bestOpt;
      }

      if (mvRef.current.firstChoice === null) {
        mvRef.current.firstChoice = chosen;
      }

      stemLockPerfRef.current = now;
      if (overtimeStartPerfRef.current !== null) {
        overtimeMsRecordedRef.current = Math.min(
          OVERTIME_WINDOW_MS,
          Math.max(0, Math.round(now - overtimeStartPerfRef.current))
        );
      }
      if (forcedAutoCommit) {
        autoCommittedRef.current = true;
        overtimeMsRecordedRef.current = OVERTIME_WINDOW_MS;
        setOvertimeAutoCommitted(true);
      }

      setLockedOption(chosen);
      setStemSubStep("CONFIDENCE");
    },
    [commitMouseViewZone, highlightedOption, stemSubStep]
  );

  // Initialize each new stem
  useEffect(() => {
    if (phase !== "PART_7C_STEM") return;
    resetStemTransientState();
  }, [phase, stemIdx, resetStemTransientState]);

  // Spacebar shortcut to reveal choices in STEM_ONLY
  useEffect(() => {
    if (phase !== "PART_7C_STEM" || stemSubStep !== "STEM_ONLY") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) revealChoicesNow();
      }
    };
    window.addEventListener("keydown", onKeyDown, { passive: false });
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, stemSubStep, revealChoicesNow]);

  // Pressured B1/B2 Adaptive Deadline + 22.0s Auto-Reveal + 4.0s Forced-Commit Overtime Timer
  useEffect(() => {
    if (phase !== "PART_7C_STEM" || !currentStem || stemSubStep === "CONFIDENCE") return;

    let rafId = 0;
    const tick = () => {
      const now = performance.now();
      const elapsed = now - stemStartPerfRef.current;
      setStemElapsedMs(elapsed);

      if (currentStem.timePressured) {
        // Auto-reveal choices at 22.0s if still in STEM_ONLY
        if (stemSubStep === "STEM_ONLY" && elapsed >= PRESSURED_STEM_AUTO_REVEAL_MS) {
          revealChoicesNow();
        }

        // Trigger 4.0s Forced-Commit Overtime Window when deadline expires
        if (elapsed >= adaptiveDeadlineMs) {
          if (!deadlineExceededRef.current) {
            deadlineExceededRef.current = true;
            overtimeStartPerfRef.current = now;
            setInOvertime(true);
            if (stemSubStep === "STEM_ONLY") {
              revealChoicesNow();
            }
          }
          const otElapsed = now - (overtimeStartPerfRef.current ?? now);
          const otRem = Math.max(0, OVERTIME_WINDOW_MS - otElapsed);
          setOvertimeRemainingMs(otRem);
          if (otRem <= 0) {
            lockInChoiceNow(true);
            return;
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [phase, currentStem, stemSubStep, adaptiveDeadlineMs, revealChoicesNow, lockInChoiceNow]);

  const handleGridPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stemSubStep !== "CHOICES") return;
    const rect = gridContainerRef.current?.getBoundingClientRect();
    const x = rect ? e.clientX - rect.left : e.clientX;
    const y = rect ? e.clientY - rect.top : e.clientY;
    lastPointerRef.current = { x, y };
    if (!trajStartedRef.current) {
      trajRecorderRef.current.start(x, y, performance.now());
      trajStartedRef.current = true;
    } else {
      trajRecorderRef.current.push(x, y, performance.now());
    }
  };

  const handleSelectOptionCard = (opt: OptionLetter) => {
    if (stemSubStep !== "CHOICES") return;
    const mv = mvRef.current;
    if (mv.firstChoice === null) {
      mv.firstChoice = opt;
    } else if (mv.firstChoice !== opt) {
      mv.changedAnswer = true;
    }
    setHighlightedOption(opt);
  };

  const handleSubmitStemConfidence = useCallback(
    (overrideConf?: number, overrideChoice?: OptionLetter) => {
      if (!currentStem) return;
      const chosen = overrideChoice ?? lockedOption;
      const conf = overrideConf ?? stemConfidence;
      if (!chosen || conf === null) return;

      const mv = mvRef.current;
      const endPerf = stemLockPerfRef.current || performance.now();
      const totalRtMs = Math.max(0, Math.round(endPerf - stemStartPerfRef.current));
      const stemEncMs =
        stemEncodingMsRef.current > 0
          ? stemEncodingMsRef.current
          : Math.round(totalRtMs * 0.45);
      const choiceDelibMs = Math.max(0, totalRtMs - stemEncMs);

      const kin = trajRecorderRef.current.compute(
        lastPointerRef.current.x,
        lastPointerRef.current.y,
        baselineMdOverD
      );

      const isCorrect = chosen === currentStem.correctOption;
      const lureCaptured = chosen === currentStem.heuristicLureOption;
      const firstPassWpm =
        stemEncMs >= 500
          ? Number(((currentStem.stemWordCount / stemEncMs) * 60_000).toFixed(1))
          : undefined;

      stemRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 7,
        paradigm: "STEM_4AFC",
        block: currentStem.block,
        trial_index: stemIdx + 1,
        presentation_pos: stemIdx + 1,
        stimulus_id: currentStem.stimulusId,
        condition: currentStem.timePressured ? "PRESSURED" : "UNTIMED",
        is_burn_in: currentStem.isBurnIn,
        time_pressured: currentStem.timePressured,
        adaptive_deadline_ms: currentStem.timePressured ? adaptiveDeadlineMs : undefined,
        deadline_exceeded: currentStem.timePressured ? deadlineExceededRef.current : false,
        overtime_ms: currentStem.timePressured ? overtimeMsRecordedRef.current : 0,
        overtime_auto_committed: currentStem.timePressured ? autoCommittedRef.current : false,
        qualifier_family: currentStem.qualifierFamily,
        heuristic_lure_option: currentStem.heuristicLureOption,
        heuristic_lure_captured: lureCaptured,
        onset_perf_ms: Number(stemStartPerfRef.current.toFixed(2)),
        response_perf_ms: Number(endPerf.toFixed(2)),
        rt_ms: totalRtMs,
        response_value: chosen,
        correct: isCorrect ? 1 : 0,
        confidence_pct: conf,
        chance_floor_pct: 25,
        changed_answer: mv.changedAnswer,
        first_choice_correct:
          mv.firstChoice !== null ? mv.firstChoice === currentStem.correctOption : isCorrect,
        stem_encoding_ms: stemEncMs,
        choice_deliberation_ms: choiceDelibMs,
        first_hovered_option: mv.firstHoveredOption,
        option_dwell_a_ms: Math.round(mv.dwell.A),
        option_dwell_b_ms: Math.round(mv.dwell.B),
        option_dwell_c_ms: Math.round(mv.dwell.C),
        option_dwell_d_ms: Math.round(mv.dwell.D),
        lure_oscillations: mv.lureOscillations,
        first_pass_wpm: firstPassWpm,
        reinspection_dwell_ms: Math.round(mv.reinspectionDwellMs),
        regressive_reinspections: mv.regressiveReinspections,
        md_px: kin.md_px,
        md_over_chord: kin.md_over_chord,
        normalized_md_ratio: kin.normalized_md_ratio,
        auc_px_ms: kin.auc_px_ms,
        x_flips: kin.x_flips,
      });

      // Track A1 untimed RTs to compute adaptive deadline before B1 begins (STEM_04 = stemIdx 5)
      if (currentStem.block === "A1") {
        a1RtsMsRef.current.push(totalRtMs);
        if (currentStem.stimulusId === "STEM_04") {
          const med = computeRtQuantiles(a1RtsMsRef.current).p50;
          const computed = Math.min(36_000, Math.max(18_000, Math.round(0.75 * med)));
          setAdaptiveDeadlineMs(computed);
        }
      }

      if (stemIdx + 1 < STAGE7C_ALL_STEMS.length) {
        setStemIdx(stemIdx + 1);
      } else {
        // Select exact 8 hypercorrection / fragile-hit review targets
        const targets = select8HypercorrectionTargets(stemRowsRef.current);
        setDebriefTargetIds(targets);
        setDebriefIdx(0);
        debriefStartPerfRef.current = performance.now();
        setDebriefElapsedMs(0);
        setPhase("PART_7C_DEBRIEF");
      }
    },
    [
      adaptiveDeadlineMs,
      baselineMdOverD,
      currentStem,
      lockedOption,
      seed,
      sessionUid,
      stemConfidence,
      stemIdx,
      studyCode,
    ]
  );

  /* ------------------------------------------------------------------------ */
  /* Post-Block 8-Item Mechanistic Debrief Deck Timer                         */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    if (phase !== "PART_7C_DEBRIEF") return;
    debriefStartPerfRef.current = performance.now();
    setDebriefElapsedMs(0);

    const id = window.setInterval(() => {
      setDebriefElapsedMs(performance.now() - debriefStartPerfRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, debriefIdx]);

  /* ------------------------------------------------------------------------ */
  /* Final Idempotent Save & Stage 7 Summary Metrics                          */
  /* ------------------------------------------------------------------------ */

  const finalizeAndSaveStage7 = useCallback(() => {
    if (hasFinalizedRef.current) return;
    hasFinalizedRef.current = true;

    const paraRows = paraRowsRef.current;
    const qaRows = qaRowsRef.current;
    const dotRows = dotRowsRef.current;
    const stemRows = stemRowsRef.current;

    // 1. Reading WPM slope across P1..P5
    const validParaPairs = paraRows
      .map((r, i) => ({ x: i + 1, y: r.first_pass_wpm ?? 0 }))
      .filter((p) => p.y > 0);
    const readingSlope =
      validParaPairs.length >= 2
        ? safeOlsRegression(
            validParaPairs.map((p) => p.x),
            validParaPairs.map((p) => p.y)
          ).slope
        : 0;
    const qaAccuracy = meanOf(qaRows.map((r) => Number(r.correct ?? 0)));

    // 2. Seconds-Locked (s = 1.0) EZ-DDM on Dot 2AFC main trials
    const mainDots = dotRows.filter(
      (r) => !r.is_burn_in && !r.is_effort_anchor && !r.timeout_flag && (r.rt_ms ?? 0) >= 200
    );
    const lowDots = mainDots.filter((r) => r.condition === "LOW");
    const highDots = mainDots.filter((r) => r.condition === "HIGH");
    const anchorDots = dotRows.filter((r) => r.is_effort_anchor);

    const ezForGroup = (rows: TrialRecord[]) => {
      const pc = meanOf(rows.map((r) => Number(r.correct ?? 0)));
      const corrRts = rows
        .filter((r) => Boolean(r.correct))
        .map((r) => r.rt_ms ?? 0)
        .filter((v) => v > 0);
      return computeEzDdm(pc, meanOf(corrRts), varianceOf(corrRts), 0.5);
    };

    const lowDdm = ezForGroup(lowDots);
    const highDdm = ezForGroup(highDots);
    const allDdm = ezForGroup(mainDots);

    // 3. ABBA Choking Delta & Qualifier Trap Capture Rate on 16 scored stems
    const scoredStems = stemRows.filter((r) => !r.is_burn_in);
    const untimedStems = scoredStems.filter((r) => !r.time_pressured);
    const pressuredStems = scoredStems.filter((r) => Boolean(r.time_pressured));
    const untimedAcc = meanOf(untimedStems.map((r) => Number(r.correct ?? 0)));
    const pressuredAcc = meanOf(pressuredStems.map((r) => Number(r.correct ?? 0)));
    const abbaChokingDelta = Number((pressuredAcc - untimedAcc).toFixed(4));

    const wrongStems = scoredStems.filter((r) => !r.correct);
    const trapCaptures = scoredStems.filter((r) => Boolean(r.heuristic_lure_captured)).length;
    const trapCaptureRateOverall =
      scoredStems.length > 0 ? Number((trapCaptures / scoredStems.length).toFixed(4)) : 0;
    const trapCaptureRateOfErrors =
      wrongStems.length > 0
        ? Number(
            (
              wrongStems.filter((r) => Boolean(r.heuristic_lure_captured)).length /
              wrongStems.length
            ).toFixed(4)
          )
        : 0;

    const selected8Ids =
      debriefTargetIds.length === 8
        ? debriefTargetIds
        : select8HypercorrectionTargets(scoredStems);

    const summaryRow: TrialRecord = {
      session_uid: sessionUid,
      study_code: studyCode,
      counterbalance_seed: seed,
      is_synthetic: false,
      stage_id: 7,
      paradigm: "STAGE7_SUMMARY",
      block: "SUMMARY",
      trial_index: 1,
      adaptive_deadline_ms: adaptiveDeadlineMs,
      correct: Number(meanOf(scoredStems.map((r) => Number(r.correct ?? 0))).toFixed(4)),
      extra_json: JSON.stringify({
        selected8Ids,
        reading_wpm_slope: readingSlope,
        reading_qa_accuracy: Number(qaAccuracy.toFixed(4)),
        ez_ddm: {
          v_low: lowDdm.drift_v,
          v_high: highDdm.drift_v,
          a: allDdm.boundary_a,
          ter_sec: allDdm.non_decision_t0,
          valid_all: allDdm.valid,
          effort_anchor_acc: Number(
            meanOf(anchorDots.map((r) => Number(r.correct ?? 0))).toFixed(4)
          ),
        },
        abba_choking_delta: abbaChokingDelta,
        untimed_accuracy: Number(untimedAcc.toFixed(4)),
        pressured_accuracy: Number(pressuredAcc.toFixed(4)),
        qualifier_trap_capture_rate: trapCaptureRateOverall,
        qualifier_trap_capture_rate_of_errors: trapCaptureRateOfErrors,
        adaptive_deadline_ms: adaptiveDeadlineMs,
          dot_activity_skipped: dotSkippedRef.current,
      }),
    };

    onSaveStageTrials(7, "FOVEAL_READING_PARA", paraRows);
    onSaveStageTrials(7, "FOVEAL_READING_QA", qaRows);
    onSaveStageTrials(7, "DOT_2AFC_DDM", dotRows);
    onSaveStageTrials(7, "STEM_4AFC", stemRows);
    onSaveStageTrials(7, "STAGE7_SUMMARY", [summaryRow]);
    onCompleteStage();
  }, [
    adaptiveDeadlineMs,
    debriefTargetIds,
    onCompleteStage,
    onSaveStageTrials,
    seed,
    sessionUid,
    studyCode,
  ]);

  /* ------------------------------------------------------------------------ */
  /* Unified Coach Top-Right Stepper Handlers (Next Trial / Jump Sub-Phase)   */
  /* ------------------------------------------------------------------------ */

  const populateRemainingDotHalf = (half: 1 | 2, startIdx: number) => {
    const list = half === 1 ? dotSchedule.half1 : dotSchedule.half2;
    const mapping = half === 1 ? dotSchedule.half1Mapping : dotSchedule.half2Mapping;
    for (let i = startIdx; i < list.length; i++) {
      const t = list[i];
      const hit = t.isEffortAnchor || t.coherenceBand === "HIGH" ? i % 7 !== 0 : i % 4 !== 0;
      const rt = t.coherenceBand === "LOW" ? 780 + (i % 6) * 45 : 590 + (i % 5) * 35;
      const chosenKey: "KeyF" | "KeyJ" = hit
        ? t.correctKey
        : t.correctKey === "KeyF"
          ? "KeyJ"
          : "KeyF";
      const chosenKind = chosenKey === "KeyF" ? mapping.KeyF : mapping.KeyJ;

      dotRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 7,
        paradigm: "DOT_2AFC_DDM",
        block: `HALF_${t.halfBlock}`,
        trial_index: t.trialIndex,
        presentation_pos: t.trialInHalf,
        stimulus_id: `DOT_${t.trialIndex}`,
        condition: t.coherenceBand,
        is_burn_in: t.isBurnIn,
        is_effort_anchor: t.isEffortAnchor,
        rt_ms: rt,
        response_value: chosenKind,
        correct: hit ? 1 : 0,
        fast_guess_flag: false,
        timeout_flag: false,
        extra_json: JSON.stringify({ coach_fast_forward: true, majority_kind: t.majorityKind }),
      });
    }
  };

  const populateRemainingStems = (startIdx: number) => {
    for (let i = startIdx; i < STAGE7C_ALL_STEMS.length; i++) {
      const st = STAGE7C_ALL_STEMS[i];
      // Deterministic mix of hits and high-confidence heuristic traps for Coach testing
      const isHit = st.isBurnIn || i % 3 !== 0;
      const chosen: OptionLetter = isHit ? st.correctOption : st.heuristicLureOption;
      const rt = st.timePressured ? 17_500 + (i % 4) * 900 : 21_000 + (i % 4) * 1100;
      if (st.block === "A1") {
        a1RtsMsRef.current.push(rt);
        if (st.stimulusId === "STEM_04") {
          const med = computeRtQuantiles(a1RtsMsRef.current).p50;
          setAdaptiveDeadlineMs(Math.min(36_000, Math.max(18_000, Math.round(0.75 * med))));
        }
      }
      stemRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 7,
        paradigm: "STEM_4AFC",
        block: st.block,
        trial_index: i + 1,
        presentation_pos: i + 1,
        stimulus_id: st.stimulusId,
        condition: st.timePressured ? "PRESSURED" : "UNTIMED",
        is_burn_in: st.isBurnIn,
        time_pressured: st.timePressured,
        adaptive_deadline_ms: st.timePressured ? adaptiveDeadlineMs : undefined,
        deadline_exceeded: false,
        overtime_ms: 0,
        overtime_auto_committed: false,
        qualifier_family: st.qualifierFamily,
        heuristic_lure_option: st.heuristicLureOption,
        heuristic_lure_captured: chosen === st.heuristicLureOption,
        rt_ms: rt,
        response_value: chosen,
        correct: isHit ? 1 : 0,
        confidence_pct: isHit ? 78 : 84,
        chance_floor_pct: 25,
        changed_answer: i % 5 === 0,
        first_choice_correct: isHit,
        stem_encoding_ms: 8_200,
        choice_deliberation_ms: rt - 8_200,
        first_hovered_option: chosen,
        option_dwell_a_ms: 1400,
        option_dwell_b_ms: 1650,
        option_dwell_c_ms: 1200,
        option_dwell_d_ms: 1100,
        lure_oscillations: isHit ? 1 : 2,
        first_pass_wpm: 220,
        reinspection_dwell_ms: 0,
        regressive_reinspections: 0,
        md_px: 18.4,
        x_flips: 1,
        extra_json: JSON.stringify({ coach_fast_forward: true }),
      });
    }
  };

  const handleCoachNextStep = () => {
    if (phase === "BRIEFING") {
      setPhase("PART_7A_READ");
      return;
    }
    if (phase === "PART_7A_READ") {
      // Seed plausible reading dwell if Coach hasn't hovered all paragraphs
      paraStatsRef.current.forEach((st, i) => {
        if (st.firstPassMs < MOUSEVIEW_DWELL_GATE_MS) {
          st.firstPassMs = 15_000 + i * 750;
          st.visitCount = 1;
        }
      });
      finishReadingAndOpenQa();
      return;
    }
    if (phase === "PART_7A_QA") {
      const q = STAGE7A_QUESTIONS[qaIdx];
      if (q) {
        handleSubmitQaItem(qaSelected ?? q.correctOption);
      }
      return;
    }
    if (phase === "PART_7B_INTRO") {
      setDotHalf(1);
      setDotIdxInHalf(0);
      setPhase("PART_7B_RUN");
      return;
    }
    if (phase === "PART_7B_RUN" && currentDotTrial) {
      recordDotResponse(currentDotTrial.correctKey, 640, undefined, false);
      return;
    }
    if (phase === "PART_7B_SWAP") {
      setDotHalf(2);
      setDotIdxInHalf(0);
      setPhase("PART_7B_RUN");
      return;
    }
    if (phase === "PART_7C_INTRO") {
      setStemIdx(0);
      setPhase("PART_7C_STEM");
      return;
    }
    if (phase === "PART_7C_STEM" && currentStem) {
      if (stemSubStep === "STEM_ONLY") {
        revealChoicesNow();
        return;
      }
      if (stemSubStep === "CHOICES") {
        lockInChoiceNow(false, highlightedOption ?? currentStem.correctOption);
        return;
      }
      if (stemSubStep === "CONFIDENCE") {
        handleSubmitStemConfidence(stemConfidence ?? 78, lockedOption ?? currentStem.correctOption);
        return;
      }
    }
    if (phase === "PART_7C_DEBRIEF") {
      if (debriefIdx + 1 < debriefTargetIds.length) {
        setDebriefIdx(debriefIdx + 1);
      } else {
        finalizeAndSaveStage7();
      }
    }
  };

  const handleCoachJumpSubPhase = () => {
    if (phase === "BRIEFING") {
      setPhase("PART_7A_READ");
      return;
    }
    if (phase === "PART_7A_READ") {
      paraStatsRef.current.forEach((st, i) => {
        if (st.firstPassMs < MOUSEVIEW_DWELL_GATE_MS) {
          st.firstPassMs = 15_000 + i * 750;
          st.visitCount = 1;
        }
      });
      finishReadingAndOpenQa();
      return;
    }
    if (phase === "PART_7A_QA") {
      for (let i = qaIdx; i < STAGE7A_QUESTIONS.length; i++) {
        const q = STAGE7A_QUESTIONS[i];
        qaRowsRef.current.push({
          session_uid: sessionUid,
          study_code: studyCode,
          counterbalance_seed: seed,
          is_synthetic: false,
          stage_id: 7,
          paradigm: "FOVEAL_READING_QA",
          block: q.category,
          trial_index: i + 1,
          stimulus_id: q.id,
          category: q.category,
          rt_ms: 6200,
          response_value: q.correctOption,
          correct: 1,
          confidence_pct: 80,
          chance_floor_pct: 25,
          extra_json: JSON.stringify({ coach_fast_forward: true }),
        });
      }
      setDotHalf(1);
      setDotIdxInHalf(0);
      setPhase("PART_7B_INTRO");
      return;
    }
    if (phase === "PART_7B_INTRO") {
      populateRemainingDotHalf(1, 0);
      setPhase("PART_7B_SWAP");
      return;
    }
    if (phase === "PART_7B_RUN") {
      dotRespondedLockRef.current = true;
      populateRemainingDotHalf(dotHalf, dotIdxInHalf);
      if (dotHalf === 1) {
        setPhase("PART_7B_SWAP");
      } else {
        setStemIdx(0);
        setPhase("PART_7C_INTRO");
      }
      return;
    }
    if (phase === "PART_7B_SWAP") {
      populateRemainingDotHalf(2, 0);
      setStemIdx(0);
      setPhase("PART_7C_INTRO");
      return;
    }
    if (phase === "PART_7C_INTRO") {
      setStemIdx(0);
      setPhase("PART_7C_STEM");
      return;
    }
    if (phase === "PART_7C_STEM") {
      populateRemainingStems(stemIdx);
      const targets = select8HypercorrectionTargets(stemRowsRef.current);
      setDebriefTargetIds(targets);
      setDebriefIdx(0);
      debriefStartPerfRef.current = performance.now();
      setDebriefElapsedMs(0);
      setPhase("PART_7C_DEBRIEF");
      return;
    }
    if (phase === "PART_7C_DEBRIEF") {
      finalizeAndSaveStage7();
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Render Helpers                                                           */
  /* ------------------------------------------------------------------------ */

  const renderDotBadge = (kind: DotKind, keyLabel: "F" | "J") => (
    <div className="inline-flex items-center gap-2.5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3.5 py-2">
      <kbd className="rounded border border-[var(--sm-border)] bg-[var(--sm-muted)] px-2 py-0.5 font-mono text-xs font-bold text-[var(--sm-ink)]">
        {keyLabel}
      </kbd>
      {kind === "CYAN" ? (
        <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[var(--sm-ink)]">
          <span
            className="inline-block w-3.5 h-3.5 rounded-full shrink-0"
            style={{ backgroundColor: DOT_CYAN_HEX }}
          />
          <span>Cyan Circles</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[var(--sm-ink)]">
          <span
            className="inline-block w-3 h-3 rotate-45 shrink-0"
            style={{ backgroundColor: DOT_AMBER_HEX }}
          />
          <span>Amber Diamonds</span>
        </span>
      )}
    </div>
  );

  const renderPhaseContent = () => {
    /* -------------------------- BRIEFING ---------------------------------- */
    if (phase === "BRIEFING") {
      return (
        <section className="max-w-3xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="space-y-2 border-b border-[var(--sm-border)] pb-5">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                Part 7 of 9 · about 10 minutes
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--sm-ink)]">
                Reading, Quick Decisions & Exam Questions
              </h1>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                This part has three short tasks about what matters in timed exams: reading a passage, making quick visual decisions, and answering careful-wording questions.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                  7A · Reading a passage
                </div>
                <p className="text-sm text-[var(--sm-ink)] leading-snug">
                  Move your mouse over each paragraph to bring it into focus. The others stay blurry. Read all 5 paragraphs, then answer 6 questions without looking back.
                </p>
              </div>
              <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                  7B · Quick shape decisions
                </div>
                <p className="text-sm text-[var(--sm-ink)] leading-snug">
                  Judge whether Cyan Circles or Amber Diamonds form the majority across 72 rapid
                  trials (with a mid-way F/J hand swap).
                </p>
              </div>
              <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                  7C · Careful-reading questions
                </div>
                <p className="text-sm text-[var(--sm-ink)] leading-snug">
                  Read 18 short rule questions. The answer choices start blurred. Open them one at a time, then lock in your pick. Finish with an 8-question review.
                </p>
              </div>
            </div>

            <div role="note" className="rounded-lg border border-[var(--sm-sage)] px-4 py-3 text-sm text-[var(--sm-ink)]" style={{ background: "rgba(63, 122, 92, 0.10)" }}>
              <strong className="text-[var(--sm-forest)]">Safe Pause Point.</strong> Your progress is saved. Before starting this part, feel free to take 1–2 minutes for water, the restroom, or stretching.
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={!briefingArmed}
                onClick={() => setPhase("PART_7A_READ")}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer"
              >
                <span>{"Start the reading task"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 7A: FOVEAL READING ------------------- */
    if (phase === "PART_7A_READ") {
      const canClose = coachMode || readingElapsedSec >= READING_MIN_UNLOCK_SEC;
      const remainingUnlock = Math.max(0, READING_MIN_UNLOCK_SEC - readingElapsedSec);
      const leftParas = STAGE7A_PARAGRAPHS.filter((p) => p.column === "LEFT");
      const rightParas = STAGE7A_PARAGRAPHS.filter((p) => p.column === "RIGHT");

      return (
        <section className="max-w-5xl mx-auto space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] px-5 py-3">
            <div className="flex items-center gap-2.5">
              <BookOpen className="w-4 h-4 text-[var(--sm-forest)] shrink-0" />
              <div>
                <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                  7A · Reading a passage
                </div>
                <div className="text-xs text-[var(--sm-ink-secondary)]">
                  Move your cursor onto any paragraph to bring it into clear focus. Read carefully
                  for closed-book questions.
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={!canClose}
              onClick={finishReadingAndOpenQa}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-4 py-2 text-xs sm:text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer shrink-0"
            >
              <span>
                {canClose
                  ? "Close Passage & Answer 6 Questions"
                  : `Read carefully (${remainingUnlock}s)`}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Non-Scrolling 2-Column Editorial Spread (max-height: 495px, zero internal scrollbars) */}
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-4 sm:p-5 flex flex-col">
            <h2 className="font-serif text-base sm:text-lg font-bold text-[var(--sm-ink)] border-b border-[var(--sm-border)] pb-2 mb-3 shrink-0">
              {STAGE7A_PASSAGE_TITLE}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1 min-h-0">
              {/* Left Column: P1, P2, P3 */}
              <div className="flex flex-col justify-between gap-2.5">
                {leftParas.map((para) => {
                  const isFocused = hoveredParaIdx === para.index;
                  return (
                    <div
                      key={para.id}
                      onMouseEnter={() => handleEnterPara(para.index)}
                      onMouseLeave={() => handleLeavePara(para.index)}
                      className={`rounded-xl border px-3.5 py-2.5 transition-colors select-none cursor-default ${
                        isFocused
                          ? "border-[var(--sm-forest)] bg-[var(--sm-canvas)]"
                          : "border-[var(--sm-border)] bg-[var(--sm-canvas)]/70"
                      }`}
                    >
                      <p
                        className={`font-serif text-[17px] leading-[1.6] text-[var(--sm-ink)] transition-[filter] duration-150 ${
                          isFocused ? "blur-none" : "blur-[8px]"
                        }`}
                      >
                        {para.text}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Right Column: P4, P5 + gentle focus cue */}
              <div className="flex flex-col gap-2.5">
                {rightParas.map((para) => {
                  const isFocused = hoveredParaIdx === para.index;
                  return (
                    <div
                      key={para.id}
                      onMouseEnter={() => handleEnterPara(para.index)}
                      onMouseLeave={() => handleLeavePara(para.index)}
                      className={`rounded-xl border px-3.5 py-2.5 transition-colors select-none cursor-default ${
                        isFocused
                          ? "border-[var(--sm-forest)] bg-[var(--sm-canvas)]"
                          : "border-[var(--sm-border)] bg-[var(--sm-canvas)]/70"
                      }`}
                    >
                      <p
                        className={`font-serif text-[17px] leading-[1.6] text-[var(--sm-ink)] transition-[filter] duration-150 ${
                          isFocused ? "blur-none" : "blur-[8px]"
                        }`}
                      >
                        {para.text}
                      </p>
                    </div>
                  );
                })}

                <div className="mt-auto rounded-xl border border-dashed border-[var(--sm-border)] bg-[var(--sm-muted)]/60 px-4 py-3 text-xs text-[var(--sm-ink-secondary)] flex items-center gap-2.5">
                  <Eye className="w-4 h-4 text-[var(--sm-forest)] shrink-0" />
                  <span>
                    Hover over any paragraph at your own pace. You may revisit earlier paragraphs
                    before closing the passage.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 7A: 6 CLOSED-BOOK QUESTIONS ---------- */
    if (phase === "PART_7A_QA") {
      const q = STAGE7A_QUESTIONS[qaIdx];
      return (
        <section className="max-w-3xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--sm-border)] flex items-center justify-between">
              <span className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                7A · Questions about the passage · Question {qaIdx + 1} of 6
              </span>
              <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
                Zero mid-test feedback
              </span>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              <p className="font-serif text-lg sm:text-xl font-medium text-[var(--sm-ink)] leading-relaxed">
                {q.question}
              </p>

              <div className="space-y-2.5">
                {OPTION_KEYS.map((key) => {
                  const selected = qaSelected === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setQaSelected(key)}
                      className={`w-full text-left rounded-xl border px-4 py-3.5 flex items-start gap-3 transition-colors cursor-pointer ${
                        selected
                          ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/12 text-[var(--sm-ink)] font-medium"
                          : "border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink)] hover:border-[var(--sm-forest)]/60"
                      }`}
                    >
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[var(--sm-muted)] text-[var(--sm-forest)] shrink-0 mt-0.5">
                        {key}
                      </span>
                      <span className="text-sm sm:text-base leading-snug">{q.options[key]}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!qaSelected}
                  onClick={() => handleSubmitQaItem()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer"
                >
                  <span>{qaIdx + 1 < 6 ? "Next Question" : "Proceed to Part 7B"}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 7B: DOT 2AFC INTRO ------------------- */
    if (phase === "PART_7B_INTRO") {
      return (
        <section className="max-w-2xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="space-y-2 border-b border-[var(--sm-border)] pb-4">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                7B · Quick shape decisions
              </div>
              <h2 className="font-serif text-2xl font-bold text-[var(--sm-ink)]">
                Quick shape decisions (about 2 minutes)
              </h2>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                On each trial, a circular field flashes 120 shimmering shapes. Decide as{" "}
                <strong>accurately and briskly as possible</strong> whether{" "}
                <strong>Cyan Circles</strong> or <strong>Amber Diamonds</strong> outnumber the
                other. Halfway through (after Trial 36), the F and J keys will swap.
              </p>
            </div>

            <div role="note" className="rounded-xl border border-[var(--sm-ochre)] bg-[var(--sm-canvas)] p-4 text-sm text-[var(--sm-ink)] leading-relaxed">
              <strong>Visual comfort note:</strong> This 2-minute activity shows small dots updating rapidly (20 times per second). If rapid dot movement causes eye strain, migraine, or photosensitivity discomfort, select Skip Rapid-Dot Activity below.
            </div>

            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-muted)] p-5 space-y-3">
              <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                Half-Block 1 Key Mapping (Trials 1–36)
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {renderDotBadge(dotSchedule.half1Mapping.KeyF, "F")}
                {renderDotBadge(dotSchedule.half1Mapping.KeyJ, "J")}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  dotSkippedRef.current = true;
                  setStemIdx(0);
                  setPhase("PART_7C_INTRO");
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-card)] px-5 py-3 text-sm font-semibold text-[var(--sm-ink)]"
              >
                Skip Rapid-Dot Activity (Visual Comfort)
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setDotHalf(1);
                  setDotIdxInHalf(0);
                  setPhase("PART_7B_RUN");
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
              >
                <span>Begin Trials 1–36</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 7B: MID-WAY HAND SWAP ALERT ---------- */
    if (phase === "PART_7B_SWAP") {
      return (
        <section className="max-w-2xl mx-auto">
          <div className="rounded-2xl border-2 border-[var(--sm-ochre)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="flex items-start gap-3 border-b border-[var(--sm-border)] pb-4">
              <Repeat className="w-7 h-7 text-[var(--sm-ochre)] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-ochre)] font-bold">
                  Hand-Mapping Swap Alert · Trials 37–72
                </div>
                <h2 className="font-serif text-2xl font-bold text-[var(--sm-ink)]">
                  F and J Keys Have Now Reversed
                </h2>
                <p className="text-sm text-[var(--sm-ink-secondary)]">
                  To cancel hand-dominance bias, the response keys have swapped for the second half.
                  Review the updated assignment carefully before resuming:
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--sm-ochre)]/45 bg-[var(--sm-muted)] p-5 space-y-3">
              <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-ochre)] font-semibold">
                New Half-Block 2 Mapping (Trials 37–72)
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {renderDotBadge(dotSchedule.half2Mapping.KeyF, "F")}
                {renderDotBadge(dotSchedule.half2Mapping.KeyJ, "J")}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setDotHalf(2);
                  setDotIdxInHalf(0);
                  setPhase("PART_7B_RUN");
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
              >
                <span>Resume with Swapped Keys (Trials 37–72)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 7B: ACTIVE DOT CANVAS ---------------- */
    if (phase === "PART_7B_RUN" && currentDotTrial) {
      return (
        <section className="max-w-4xl mx-auto space-y-3">
          {/* Persistent Top Legend */}
          <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
              Part 7B · Half {dotHalf}/2 · Trial {currentDotTrial.trialIndex} of 72
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {renderDotBadge(activeDotMapping.KeyF, "F")}
              {renderDotBadge(activeDotMapping.KeyJ, "J")}
            </div>
          </div>

          <div
            ref={canvasWrapperRef}
            className="w-full rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden"
            style={{ aspectRatio: "880 / 520" }}
          >
            <canvas ref={canvasRef} className="block w-full h-full select-none" />
          </div>

          {/* Clickable fallback buttons (non-focusable so Space/Enter never collide) */}
          <div className="grid grid-cols-2 gap-4 max-w-md mx-auto">
            <button
              type="button"
              tabIndex={-1}
              disabled={dotSubState !== "STIMULUS"}
              onClick={() => {
                const rt = Math.max(0, performance.now() - dotOnsetPerfRef.current);
                recordDotResponse("KeyF", rt, undefined, false);
              }}
              className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] py-3 text-sm font-semibold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] disabled:opacity-50 cursor-pointer"
            >
              [F] {activeDotMapping.KeyF === "CYAN" ? "Cyan Circles" : "Amber Diamonds"}
            </button>
            <button
              type="button"
              tabIndex={-1}
              disabled={dotSubState !== "STIMULUS"}
              onClick={() => {
                const rt = Math.max(0, performance.now() - dotOnsetPerfRef.current);
                recordDotResponse("KeyJ", rt, undefined, false);
              }}
              className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] py-3 text-sm font-semibold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] disabled:opacity-50 cursor-pointer"
            >
              [J] {activeDotMapping.KeyJ === "CYAN" ? "Cyan Circles" : "Amber Diamonds"}
            </button>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 7C: INTRO ---------------------------- */
    if (phase === "PART_7C_INTRO") {
      return (
        <section className="max-w-3xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="space-y-2 border-b border-[var(--sm-border)] pb-4">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                Part 7C · Exam-Qualifier Decision Forensics
              </div>
              <h2 className="font-serif text-2xl font-bold text-[var(--sm-ink)]">
                Stem-First MouseView 4AFC (2 Practice + 16 Scored Stems)
              </h2>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                Read each rule-based scenario carefully before pressing{" "}
                <kbd className="px-1.5 py-0.5 rounded border border-[var(--sm-border)] bg-[var(--sm-muted)] font-mono text-xs text-[var(--sm-ink)]">
                  Space
                </kbd>{" "}
                or clicking <strong>Reveal 4 Answer Choices</strong>. Hover over one blurred choice
                card at a time to read it, click to select, then click{" "}
                <strong>Lock In Choice</strong> and rate your confidence.
              </p>
            </div>

            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 text-sm text-[var(--sm-ink-secondary)] space-y-1.5">
              <div>
                • <strong>2 Practice Stems</strong> (untimed) let you feel the hover-reveal and
                two-step Lock-In flow.
              </div>
              <div>
                • <strong>16 Scored Stems</strong> follow an <strong>A1 (Untimed) → B1 (Timed) → B2 (Timed) → A2 (Untimed)</strong>{" "}
                sequence with zero mid-test feedback.
              </div>
              <div>
                • Immediately afterward, you will review 8 targeted stems with clear explanations.
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setStemIdx(0);
                  setPhase("PART_7C_STEM");
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
              >
                <span>Start Practice Stem 1 of 2</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 7C: ACTIVE 4AFC STEM ----------------- */
    if (phase === "PART_7C_STEM" && currentStem) {
      const isPractice = currentStem.isBurnIn;
      const scoredPos = stemIdx - 1; // 1..16 for scored stems
      const timeRemainingSec = Math.max(0, (adaptiveDeadlineMs - stemElapsedMs) / 1000);
      const timerBarPct = currentStem.timePressured
        ? Math.min(100, (stemElapsedMs / adaptiveDeadlineMs) * 100)
        : 0;

      return (
        <section className="max-w-4xl mx-auto space-y-4">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
            {/* Adaptive Deadline Progress Bar for Pressured Blocks B1/B2 */}
            {currentStem.timePressured && (
              <div className="h-1.5 w-full bg-[var(--sm-muted)]">
                <div
                  className={`h-full transition-none ${
                    inOvertime ? "bg-[var(--sm-ochre)]" : "bg-[var(--sm-forest)]"
                  }`}
                  style={{ width: `${timerBarPct}%` }}
                />
              </div>
            )}

            {/* Header Strip */}
            <div className="px-6 py-4 border-b border-[var(--sm-border)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs font-mono uppercase tracking-wider">
                <span className="font-semibold text-[var(--sm-forest)]">
                  {isPractice
                    ? `Practice question ${stemIdx + 1} of 2`
                    : `Question ${scoredPos} of 16`}
                </span>
                <span
                  className={`px-2 py-0.5 rounded font-semibold ${
                    currentStem.timePressured
                      ? "bg-[var(--sm-ochre)]/15 text-[var(--sm-ochre)]"
                      : "bg-[var(--sm-muted)] text-[var(--sm-ink-secondary)]"
                  }`}
                >
                  {currentStem.timePressured ? "Timed Question" : "No Timer"}
                </span>
              </div>

              {currentStem.timePressured && stemSubStep !== "CONFIDENCE" && (
                <div
                  className={`flex items-center gap-1.5 font-mono tabular-nums text-sm font-bold ${
                    inOvertime ? "text-[var(--sm-ochre)] animate-pulse" : "text-[var(--sm-ink)]"
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  <span>
                    {inOvertime
                      ? `OVERTIME ${(overtimeRemainingMs / 1000).toFixed(1)}s`
                      : `${timeRemainingSec.toFixed(1)}s`}
                  </span>
                </div>
              )}
            </div>

            {/* Pulsing Amber 4.0s Forced-Commit Overtime Banner */}
            {inOvertime && stemSubStep !== "CONFIDENCE" && (
              <div className="px-6 py-2.5 bg-amber-500/15 border-b border-amber-500/50 flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-amber-800 dark:text-amber-200 animate-pulse">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Time is almost up ({(overtimeRemainingMs / 1000).toFixed(1)}s left). Click Lock In Choice now, or your leading option will be locked in for you.
                  </span>
                </div>
              </div>
            )}

            <div className="p-6 sm:p-8 space-y-6">
              {/* Stem Panel (tracks regressive reinspection if hovered during CHOICES) */}
              <div
                onMouseEnter={() => handleEnter7CZone("stem")}
                onMouseLeave={() => handleLeave7CZone("stem")}
                className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-5"
              >
                <p className="font-serif text-base sm:text-lg leading-relaxed text-[var(--sm-ink)]">
                  {renderHighlightedStem(currentStem.stem)}
                </p>
              </div>

              {/* Step 1: Stem-First Reveal Gate */}
              {stemSubStep === "STEM_ONLY" && (
                <div className="flex flex-col items-center justify-center py-6 gap-3">
                  <button
                    type="button"
                    onClick={revealChoicesNow}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Reveal 4 Answer Choices</span>
                  </button>
                  <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
                    Or press <kbd className="px-1.5 py-0.5 rounded bg-[var(--sm-muted)]">Space</kbd>{" "}
                    when ready
                  </span>
                </div>
              )}

              {/* Step 2: Uniform-Height (min-height: 116px) blur(9px) 2x2 Grid with 28px Central Gutter */}
              {stemSubStep === "CHOICES" && (
                <div className="space-y-5">
                  <div
                    ref={gridContainerRef}
                    onPointerMove={handleGridPointerMove}
                    className="grid grid-cols-1 sm:grid-cols-2 gap-[28px]"
                  >
                    {OPTION_KEYS.map((key) => {
                      const isHovered = hoveredZone === key;
                      const isSelected = highlightedOption === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onMouseEnter={() => handleEnter7CZone(key)}
                          onMouseLeave={() => handleLeave7CZone(key)}
                          onClick={() => {
                            if (highlightedOption === key) {
                              lockInChoiceNow(false);
                            } else {
                              handleSelectOptionCard(key);
                            }
                          }}
                          className={`min-h-[116px] text-left rounded-xl border-2 p-4 flex items-start gap-3 transition-colors select-none cursor-pointer ${
                            isSelected
                              ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/12"
                              : "border-[var(--sm-border)] bg-[var(--sm-canvas)] hover:border-[var(--sm-forest)]/55"
                          }`}
                        >
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[var(--sm-muted)] text-[var(--sm-forest)] shrink-0 mt-0.5">
                            {key}
                          </span>
                          <span
                            className={`text-sm leading-snug text-[var(--sm-ink)] transition-[filter] duration-100 ${
                              isHovered ? "blur-none" : "blur-[9px]"
                            }`}
                          >
                            {currentStem.options[key]}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Central Two-Step Lock-In Button */}
                  <div className="flex flex-col items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={!highlightedOption}
                      onClick={() => lockInChoiceNow(false)}
                      className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-7 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-40 cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        {highlightedOption
                          ? `Lock In Choice ${highlightedOption}`
                          : "Click an Option to Highlight"}
                      </span>
                    </button>
                    <span className="text-xs text-[var(--sm-ink-secondary)]">
                      Hover any card to unblur · Click to highlight · Click Lock In Choice (or click the highlighted card again) to commit
                    </span>
                  </div>
                </div>
              )}

              {/* Step 3: Confidence Probability Bar (Zero Correctness Feedback) */}
              {stemSubStep === "CONFIDENCE" && lockedOption && (
                <div className="space-y-5 pt-2 border-t border-[var(--sm-border)]">
                  <div className="rounded-xl border border-[var(--sm-forest)]/40 bg-[var(--sm-muted)] px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div>
                      <span className="font-semibold text-[var(--sm-ink)]">
                        Locked Choice: {lockedOption}
                      </span>
                      {overtimeAutoCommitted && (
                        <span className="ml-2 text-xs font-mono text-[var(--sm-ochre)]">
                          (Auto-committed at overtime expiry)
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
                      No correctness feedback during block
                    </span>
                  </div>

                  <ProbabilityBar
                    chanceFloorPct={25}
                    value={stemConfidence}
                    onChange={setStemConfidence}
                    label="Estimate your probability that your locked choice is correct"
                  />

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={stemConfidence === null}
                      onClick={() => handleSubmitStemConfidence()}
                      className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer"
                    >
                      <span>
                        {stemIdx + 1 < STAGE7C_ALL_STEMS.length
                          ? "Continue to Next Stem"
                          : "Open 8-Item Analytical Qualifier Review"}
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

    /* -------------------------- PART 7C: 8-ITEM MECHANISTIC DEBRIEF ------- */
    const targetId = debriefTargetIds[debriefIdx];
    const targetSpec = STAGE7C_SCORED_STEMS.find((s) => s.stimulusId === targetId);
    const targetRow = stemRowsRef.current.find((r) => r.stimulus_id === targetId);
    const minMs = coachMode ? DEBRIEF_MIN_MS_COACH : DEBRIEF_MIN_MS_CLIENT;
    const canAdvanceDebrief = debriefElapsedMs >= minMs;
    const debriefRemainSec = Math.max(0, (minMs - debriefElapsedMs) / 1000);

    if (!targetSpec) {
      return null;
    }

    const userChoice = (targetRow?.response_value as OptionLetter | undefined) ?? "A";
    const userWasCorrect = userChoice === targetSpec.correctOption;
    const fellForTrap = userChoice === targetSpec.heuristicLureOption;

    return (
      <section className="max-w-3xl mx-auto">
        <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--sm-border)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
              <Target className="w-4 h-4" />
              <span>
                Analytical Qualifier Review · Card {debriefIdx + 1} of {debriefTargetIds.length}
              </span>
            </div>
            <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
              {qualifierFamilyLabel(targetSpec.qualifierFamily)}
            </span>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-5">
              <p className="font-serif text-base sm:text-lg leading-relaxed text-[var(--sm-ink)]">
                {renderHighlightedStem(targetSpec.stem)}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div
                className={`rounded-xl border p-4 space-y-1.5 ${
                  userWasCorrect
                    ? "border-[var(--sm-forest)]/60 bg-[var(--sm-forest)]/10"
                    : "border-[var(--sm-terracotta)]/60 bg-[var(--sm-terracotta)]/10"
                }`}
              >
                <div className="text-xs font-mono uppercase tracking-wider font-semibold text-[var(--sm-ink-secondary)]">
                  Your Choice ({userChoice}) · Confidence {targetRow?.confidence_pct ?? 50}%
                </div>
                <p className="text-sm text-[var(--sm-ink)] leading-snug">
                  {targetSpec.options[userChoice]}
                </p>
                {fellForTrap && (
                  <div className="inline-flex items-center gap-1 text-xs font-mono text-[var(--sm-terracotta)] pt-1">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Heuristic Qualifier Lure Triggered</span>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[var(--sm-forest)] bg-[var(--sm-forest)]/10 p-4 space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-wider font-semibold text-[var(--sm-forest)]">
                  Verified Correct Answer ({targetSpec.correctOption})
                </div>
                <p className="text-sm text-[var(--sm-ink)] leading-snug">
                  {targetSpec.options[targetSpec.correctOption]}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-muted)] p-5 space-y-1.5">
              <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                Why the Qualifier Determines the Answer
              </div>
              <p className="font-serif text-sm sm:text-base text-[var(--sm-ink)] leading-relaxed">
                {targetSpec.debriefExplanation}
              </p>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={!canAdvanceDebrief}
                onClick={() => {
                  if (debriefIdx + 1 < debriefTargetIds.length) {
                    setDebriefIdx(debriefIdx + 1);
                  } else {
                    finalizeAndSaveStage7();
                  }
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer"
              >
                <span>
                  {!canAdvanceDebrief
                    ? `Reviewing (${debriefRemainSec.toFixed(1)}s)…`
                    : debriefIdx + 1 < debriefTargetIds.length
                      ? "Next Review Card"
                      : "Complete Stage 7"}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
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
      {renderPhaseContent()}
    </div>
  );
};
