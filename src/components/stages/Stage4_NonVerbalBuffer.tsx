import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildGlyphInductionSchedule,
  CORSI_BACKWARD,
  CORSI_BLOCK_SIZE,
  CORSI_CENTERS,
  CORSI_DEMO_BACKWARD,
  CORSI_DEMO_FORWARD,
  CORSI_FORWARD,
  drawAstroidOrbitalGlyph,
  GLYPH_DOCK_COORDS,
  type DockPosition,
  type GlyphFamilyId,
} from "../../data/nonVerbalBank";
import { TrajectoryRecorder } from "../../engine/kinematics";
import { computeMurphyBrier } from "../../engine/scoringUtils";
import {
  LOGICAL_H,
  LOGICAL_W,
  setupRetinaCanvas,
  useInputArmingDelay,
  type RetinaCanvasController,
} from "../../engine/timingLoop";
import type { StageProps, TrialRecord } from "../../types/telemetry";
import { ProbabilityBar } from "../ui/ProbabilityBar";
import { ArrowRight, Check, FastForward, RotateCcw } from "lucide-react";

const CORSI_LIT_MS = 800;
const CORSI_GAP_MS = 250;
const CORSI_BOUNCE_GUARD_MS = 250;

const GLYPH_CENTER_X = 440;
const GLYPH_CENTER_Y = 260;
const GLYPH_HOME_RADIUS = 22;
const GLYPH_DOCK_RADIUS = 48;
const GLYPH_FEEDBACK_MS = 900;

type Stage4Phase =
  | "intro_4a"
  | "corsi_active"
  | "corsi_backward_intro"
  | "intro_4b"
  | "glyph_study"
  | "glyph_jol"
  | "glyph_transfer_intro"
  | "glyph_transfer";

interface CorsiAttemptSummary {
  condition: "FORWARD" | "BACKWARD";
  span: number;
  correct: boolean;
  pcu: number;
}

let chimeCtx: AudioContext | null = null;

function playCorsiReadyChime(): void {
  try {
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return;
    if (!chimeCtx) chimeCtx = new AudioCtxCtor();
    if (chimeCtx.state === "suspended") {
      void chimeCtx.resume();
    }
    const now = chimeCtx.currentTime;
    const osc = chimeCtx.createOscillator();
    const gain = chimeCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(550, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
    osc.connect(gain);
    gain.connect(chimeCtx.destination);
    osc.start(now);
    osc.stop(now + 0.045);
  } catch {
    // Non-fatal if browser blocks audio chime
  }
}

export const Stage4_NonVerbalBuffer: React.FC<StageProps> = ({
  payload,
  onSaveStageTrials,
  onCompleteStage,
  coachMode = false,
}) => {
  const entryArmed = useInputArmingDelay(450);

  const glyphSchedule = useMemo(
    () => buildGlyphInductionSchedule(payload.meta.counterbalance_seed),
    [payload.meta.counterbalance_seed]
  );

  const [phase, setPhase] = useState<Stage4Phase>("intro_4a");
  const [subTransitionArmed, setSubTransitionArmed] = useState(false);

  useEffect(() => {
    if (
      phase !== "corsi_backward_intro" &&
      phase !== "intro_4b" &&
      phase !== "glyph_transfer_intro"
    ) {
      return;
    }
    setSubTransitionArmed(false);
    const id = window.setTimeout(() => setSubTransitionArmed(true), 450);
    return () => window.clearTimeout(id);
  }, [phase]);

  /* ------------------------------------------------------------------------ */
  /* Part 4A: Visuospatial Corsi Span (Forward 3..8, Backward 2..7)           */
  /* ------------------------------------------------------------------------ */
  const corsiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const corsiWrapperRef = useRef<HTMLDivElement | null>(null);
  const corsiCtrlRef = useRef<RetinaCanvasController | null>(null);

  const [corsiMode, setCorsiMode] = useState<"FORWARD" | "BACKWARD">("FORWARD");
  const [corsiIsDemo, setCorsiIsDemo] = useState(true);
  const [corsiSpan, setCorsiSpan] = useState(2);
  const [corsiTrialInLevel, setCorsiTrialInLevel] = useState<0 | 1>(0);
  const [corsiResponding, setCorsiResponding] = useState(false);
  const [corsiLitBlock, setCorsiLitBlock] = useState<number | null>(null);
  const [corsiTaps, setCorsiTaps] = useState<number[]>([]);
  const [corsiFlashBlock, setCorsiFlashBlock] = useState<number | null>(null);

  const corsiSeqRef = useRef<readonly number[]>(CORSI_DEMO_FORWARD);
  const corsiOnsetPerfRef = useRef<number>(0);
  const corsiLastTapRef = useRef<{ blockIdx: number; perfMs: number }>({ blockIdx: -1, perfMs: 0 });
  const corsiTimersRef = useRef<number[]>([]);
  const corsiLevelResultsRef = useRef<boolean[]>([]);
  const corsiRowsRef = useRef<TrialRecord[]>([]);
  const corsiSummariesRef = useRef<CorsiAttemptSummary[]>([]);
  const corsiTrialCounterRef = useRef<number>(0);

  const clearCorsiTimers = useCallback(() => {
    for (const id of corsiTimersRef.current) window.clearTimeout(id);
    corsiTimersRef.current = [];
  }, []);

  useEffect(() => clearCorsiTimers, [clearCorsiTimers]);

  const drawCorsiArena = useCallback(() => {
    const ctrl = corsiCtrlRef.current;
    if (!ctrl) return;
    const { ctx } = ctrl;
    const isDark = document.documentElement.classList.contains("dark");

    ctx.fillStyle = isDark ? "#19221F" : "#F9F6EE";
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Subtle border glow when responding is unlocked
    if (corsiResponding) {
      ctx.strokeStyle = isDark ? "rgba(91,163,134,0.65)" : "rgba(27,59,47,0.55)";
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, LOGICAL_W - 4, LOGICAL_H - 4);
    }

    const half = CORSI_BLOCK_SIZE / 2;
    CORSI_CENTERS.forEach(([cx, cy], idx) => {
      const isLit = corsiLitBlock === idx;
      const isFlashed = corsiFlashBlock === idx;

      ctx.beginPath();
      ctx.roundRect(cx - half, cy - half, CORSI_BLOCK_SIZE, CORSI_BLOCK_SIZE, 6);

      if (isLit) {
        ctx.fillStyle = isDark ? "#D69B4F" : "#9C6324";
        ctx.fill();
        ctx.strokeStyle = isDark ? "#EAE5D7" : "#1D2622";
        ctx.lineWidth = 2.5;
        ctx.stroke();
      } else if (isFlashed) {
        ctx.fillStyle = isDark ? "#5BA386" : "#366B56";
        ctx.fill();
        ctx.strokeStyle = isDark ? "#EAE5D7" : "#1D2622";
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.fillStyle = isDark ? "#26342F" : "#EAE3D2";
        ctx.fill();
        ctx.strokeStyle = isDark ? "#435950" : "#8F8776";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    });
  }, [corsiFlashBlock, corsiLitBlock, corsiResponding]);

  useEffect(() => {
    if (phase !== "corsi_active") return;
    const canvas = corsiCanvasRef.current;
    const wrapper = corsiWrapperRef.current;
    if (!canvas || !wrapper) return;
    const ctrl = setupRetinaCanvas(canvas, wrapper, () => drawCorsiArena());
    corsiCtrlRef.current = ctrl;
    drawCorsiArena();
    return () => {
      ctrl.destroy();
      corsiCtrlRef.current = null;
    };
  }, [phase, drawCorsiArena]);

  useEffect(() => {
    if (phase === "corsi_active") drawCorsiArena();
  }, [phase, drawCorsiArena]);

  const playCorsiSequence = useCallback(
    (seq: readonly number[]) => {
      clearCorsiTimers();
      corsiSeqRef.current = seq;
      setCorsiResponding(false);
      setCorsiLitBlock(null);
      setCorsiFlashBlock(null);
      setCorsiTaps([]);
      corsiLastTapRef.current = { blockIdx: -1, perfMs: 0 };

      const leadInMs = 500;
      seq.forEach((blockIdx, step) => {
        const startAt = leadInMs + step * (CORSI_LIT_MS + CORSI_GAP_MS);
        corsiTimersRef.current.push(
          window.setTimeout(() => setCorsiLitBlock(blockIdx), startAt)
        );
        corsiTimersRef.current.push(
          window.setTimeout(() => setCorsiLitBlock(null), startAt + CORSI_LIT_MS)
        );
      });

      const unlockAt = leadInMs + seq.length * (CORSI_LIT_MS + CORSI_GAP_MS);
      corsiTimersRef.current.push(
        window.setTimeout(() => {
          playCorsiReadyChime();
          corsiOnsetPerfRef.current = performance.now();
          setCorsiResponding(true);
        }, unlockAt)
      );
    },
    [clearCorsiTimers]
  );

  const finalizeCorsiPart = useCallback(() => {
    clearCorsiTimers();
    const computeDirStats = (dir: "FORWARD" | "BACKWARD") => {
      const items = corsiSummariesRef.current.filter((s) => s.condition === dir);
      const passedSpans = items.filter((s) => s.correct).map((s) => s.span);
      const longestSpan = passedSpans.length > 0 ? Math.max(...passedSpans) : 0;
      const totalCorrect = items.filter((s) => s.correct).length;
      const meanPcu =
        items.length > 0
          ? Number((items.reduce((acc, s) => acc + s.pcu, 0) / items.length).toFixed(4))
          : 0;
      return {
        longest_span: longestSpan,
        total_correct: totalCorrect,
        kessels_product: longestSpan * totalCorrect,
        mean_pcu: meanPcu,
      };
    };

    const fwd = computeDirStats("FORWARD");
    const bwd = computeDirStats("BACKWARD");

    const summaryRow: TrialRecord = {
      session_uid: payload.meta.session_uid,
      study_code: payload.intake.study_code,
      counterbalance_seed: payload.meta.counterbalance_seed,
      is_synthetic: false,
      stage_id: 4,
      paradigm: "CORSI_SUMMARY",
      block: "ALL",
      trial_index: 1,
      response_value: fwd.kessels_product + bwd.kessels_product,
      correct: fwd.total_correct + bwd.total_correct,
      pcu_proportion: Number(((fwd.mean_pcu + bwd.mean_pcu) / 2).toFixed(4)),
      extra_json: JSON.stringify({
        forward: fwd,
        backward: bwd,
      }),
    };

    onSaveStageTrials(4, "CORSI_SPAN", corsiRowsRef.current);
    onSaveStageTrials(4, "CORSI_SUMMARY", [summaryRow]);
    setPhase("intro_4b");
  }, [
    clearCorsiTimers,
    onSaveStageTrials,
    payload.intake.study_code,
    payload.meta.counterbalance_seed,
    payload.meta.session_uid,
  ]);

  const startForwardCorsi = () => {
    corsiRowsRef.current = [];
    corsiSummariesRef.current = [];
    corsiTrialCounterRef.current = 0;
    corsiLevelResultsRef.current = [];
    setCorsiMode("FORWARD");
    setCorsiIsDemo(true);
    setCorsiSpan(2);
    setCorsiTrialInLevel(0);
    setPhase("corsi_active");
    playCorsiSequence(CORSI_DEMO_FORWARD);
  };

  const startBackwardCorsi = () => {
    corsiLevelResultsRef.current = [];
    setCorsiMode("BACKWARD");
    setCorsiIsDemo(true);
    setCorsiSpan(2);
    setCorsiTrialInLevel(0);
    setPhase("corsi_active");
    playCorsiSequence(CORSI_DEMO_BACKWARD);
  };

  const submitCorsiResponse = useCallback(
    (submittedTaps: number[]) => {
      setCorsiResponding(false);
      const nowPerf = performance.now();
      const seq = corsiSeqRef.current;
      const expected = corsiMode === "FORWARD" ? [...seq] : [...seq].reverse();

      let posMatches = 0;
      for (let i = 0; i < expected.length; i++) {
        if (submittedTaps[i] === expected[i]) posMatches += 1;
      }
      const pcu = Number((posMatches / expected.length).toFixed(4));
      const allCorrect = submittedTaps.length === expected.length && posMatches === expected.length;

      if (corsiIsDemo) {
        // Advance from 2-block demo to first scored level (Forward Span 3 or Backward Span 2)
        const firstSpan = corsiMode === "FORWARD" ? 3 : 2;
        const bank = corsiMode === "FORWARD" ? CORSI_FORWARD : CORSI_BACKWARD;
        corsiLevelResultsRef.current = [];
        setCorsiIsDemo(false);
        setCorsiSpan(firstSpan);
        setCorsiTrialInLevel(0);
        corsiTimersRef.current.push(
          window.setTimeout(() => playCorsiSequence(bank[firstSpan][0]), 450)
        );
        return;
      }

      // Log scored Corsi trial
      corsiTrialCounterRef.current += 1;
      corsiSummariesRef.current.push({
        condition: corsiMode,
        span: corsiSpan,
        correct: allCorrect,
        pcu,
      });

      corsiRowsRef.current.push({
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 4,
        paradigm: "CORSI_SPAN",
        block: `${corsiMode}_SPAN_${corsiSpan}`,
        trial_index: corsiTrialCounterRef.current,
        set_size: corsiSpan,
        condition: corsiMode,
        onset_perf_ms: Number(corsiOnsetPerfRef.current.toFixed(2)),
        response_perf_ms: Number(nowPerf.toFixed(2)),
        rt_ms: Math.max(0, Math.round(nowPerf - corsiOnsetPerfRef.current)),
        response_value: submittedTaps.join("-"),
        correct: allCorrect ? 1 : 0,
        pcu_proportion: pcu,
        extra_json: JSON.stringify({
          expected: expected.join("-"),
          partial_submitted: submittedTaps.length < expected.length,
        }),
      });

      const levelResults = [...corsiLevelResultsRef.current, allCorrect];
      corsiLevelResultsRef.current = levelResults;
      const bank = corsiMode === "FORWARD" ? CORSI_FORWARD : CORSI_BACKWARD;
      const maxSpan = corsiMode === "FORWARD" ? 8 : 7;

      if (corsiTrialInLevel === 0) {
        setCorsiTrialInLevel(1);
        corsiTimersRef.current.push(
          window.setTimeout(() => playCorsiSequence(bank[corsiSpan][1]), 500)
        );
        return;
      }

      // Both trials at this span level completed — discontinue ONLY when 0/2 failed
      const bothFailed = !levelResults[0] && !levelResults[1];
      if (bothFailed || corsiSpan >= maxSpan) {
        if (corsiMode === "FORWARD") {
          setPhase("corsi_backward_intro");
        } else {
          finalizeCorsiPart();
        }
      } else {
        const nextSpan = corsiSpan + 1;
        corsiLevelResultsRef.current = [];
        setCorsiSpan(nextSpan);
        setCorsiTrialInLevel(0);
        corsiTimersRef.current.push(
          window.setTimeout(() => playCorsiSequence(bank[nextSpan][0]), 500)
        );
      }
    },
    [
      corsiIsDemo,
      corsiMode,
      corsiSpan,
      corsiTrialInLevel,
      finalizeCorsiPart,
      payload.intake.study_code,
      payload.meta.counterbalance_seed,
      payload.meta.session_uid,
      playCorsiSequence,
    ]
  );

  const handleCorsiPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!corsiResponding) return;
    const ctrl = corsiCtrlRef.current;
    if (!ctrl) return;
    const pt = ctrl.clientToLogical(e.clientX, e.clientY);
    const half = CORSI_BLOCK_SIZE / 2 + 4;

    const hitIdx = CORSI_CENTERS.findIndex(
      ([cx, cy]) => Math.abs(pt.x - cx) <= half && Math.abs(pt.y - cy) <= half
    );
    if (hitIdx === -1) return;

    const now = performance.now();
    // 250 ms same-block bounce guard
    if (
      corsiLastTapRef.current.blockIdx === hitIdx &&
      now - corsiLastTapRef.current.perfMs < CORSI_BOUNCE_GUARD_MS
    ) {
      return;
    }
    corsiLastTapRef.current = { blockIdx: hitIdx, perfMs: now };

    setCorsiFlashBlock(hitIdx);
    corsiTimersRef.current.push(
      window.setTimeout(() => setCorsiFlashBlock((prev) => (prev === hitIdx ? null : prev)), 180)
    );

    const nextTaps = [...corsiTaps, hitIdx];
    setCorsiTaps(nextTaps);

    if (nextTaps.length >= corsiSeqRef.current.length) {
      submitCorsiResponse(nextTaps);
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Part 4B: Non-Verbal Confusable-Pair Glyph Induction (24 Study + 22 Test) */
  /* ------------------------------------------------------------------------ */
  const glyphCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glyphWrapperRef = useRef<HTMLDivElement | null>(null);
  const glyphCtrlRef = useRef<RetinaCanvasController | null>(null);

  const [studyIdx, setStudyIdx] = useState(0);
  const [transferIdx, setTransferIdx] = useState(0);
  const [glyphStageStep, setGlyphStageStep] = useState<
    "center_gate" | "choose_dock" | "study_feedback" | "transfer_conf"
  >("center_gate");
  const [studyFeedback, setStudyFeedback] = useState<{
    clickedDock: DockPosition;
    correctDock: DockPosition;
    isCorrect: boolean;
  } | null>(null);
  const [jolHalf, setJolHalf] = useState<1 | 2>(1);
  const [blockedJolPct, setBlockedJolPct] = useState<number | null>(null);
  const [interleavedJolPct, setInterleavedJolPct] = useState<number | null>(null);

  const glyphOnsetPerfRef = useRef<number>(0);
  const glyphRecorderRef = useRef<TrajectoryRecorder>(new TrajectoryRecorder());
  const glyphRowsRef = useRef<TrialRecord[]>([]);
  const glyphTrialCounterRef = useRef<number>(0);
  const pendingTransferRef = useRef<{
    chosenFam: GlyphFamilyId;
    correct: boolean;
    rtMs: number;
    osRtMs: number | undefined;
    onsetPerfMs: number;
    responsePerfMs: number;
    lureType: string | undefined;
    kin: ReturnType<TrajectoryRecorder["compute"]>;
  } | null>(null);
  const transferStatsRef = useRef<
    Array<{
      pairCondition: "BLOCKED_PAIR" | "INTERLEAVED_PAIR";
      isEffortAnchor: boolean;
      correct: boolean;
      confidencePct: number;
      lureType: string | undefined;
    }>
  >([]);

  const activeGlyphTrial =
    phase === "glyph_study"
      ? glyphSchedule.studyTrials[studyIdx]
      : phase === "glyph_transfer"
        ? glyphSchedule.transferTrials[transferIdx]
        : null;

  const drawGlyphArena = useCallback(() => {
    const ctrl = glyphCtrlRef.current;
    if (!ctrl) return;
    const { ctx } = ctrl;
    const isDark = document.documentElement.classList.contains("dark");

    ctx.fillStyle = isDark ? "#19221F" : "#F9F6EE";
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    const stroke = isDark ? "#EAE5D7" : "#1D2622";
    const accent = isDark ? "#5BA386" : "#1B3B2F";
    const muted = isDark ? "rgba(234,229,215,0.28)" : "rgba(29,38,34,0.25)";
    const fill = isDark ? "#212D29" : "#EAE3D2";
    const ochre = isDark ? "#D69B4F" : "#9C6324";
    const terra = isDark ? "#D8756A" : "#8F342A";

    // Draw symmetric 90-degree Equal-Chord Diamond sightlines
    ctx.strokeStyle = isDark ? "rgba(91,163,134,0.14)" : "rgba(27,59,47,0.11)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    (["TOP", "RIGHT", "BOTTOM", "LEFT"] as DockPosition[]).forEach((pos) => {
      const d = GLYPH_DOCK_COORDS[pos];
      ctx.beginPath();
      ctx.moveTo(GLYPH_CENTER_X, GLYPH_CENTER_Y);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // Draw 4 topological sigil docks on the symmetric 90° Equal-Chord Diamond
    (["TOP", "RIGHT", "BOTTOM", "LEFT"] as DockPosition[]).forEach((pos) => {
      const coord = GLYPH_DOCK_COORDS[pos];
      const fam = glyphSchedule.dockMapping[pos];
      const centroid = glyphSchedule.centroids[fam];

      let ringStroke = muted;
      let ringWidth = 1.6;
      if (glyphStageStep === "study_feedback" && studyFeedback) {
        if (pos === studyFeedback.correctDock) {
          ringStroke = accent;
          ringWidth = 4;
        } else if (pos === studyFeedback.clickedDock && !studyFeedback.isCorrect) {
          ringStroke = terra;
          ringWidth = 3.5;
        }
      }

      ctx.beginPath();
      ctx.arc(coord.x, coord.y, GLYPH_DOCK_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? "#151D1A" : "#F4EFE4";
      ctx.fill();
      ctx.strokeStyle = ringStroke;
      ctx.lineWidth = ringWidth;
      ctx.stroke();

      // Prototype sigil rendered in canonical 0-rad orientation inside its dock
      drawAstroidOrbitalGlyph(
        ctx,
        coord.x,
        coord.y,
        34,
        { u: centroid.u, v: centroid.v, globalRotationRad: 0, nuisanceTicks: 6 },
        { stroke, accent: ochre, muted, fill }
      );
    });

    // Center home-gate dot OR active Astroid-Orbital exemplar
    if (glyphStageStep === "center_gate") {
      ctx.beginPath();
      ctx.arc(GLYPH_CENTER_X, GLYPH_CENTER_Y, GLYPH_HOME_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(GLYPH_CENTER_X, GLYPH_CENTER_Y, GLYPH_HOME_RADIUS + 7, 0, Math.PI * 2);
      ctx.strokeStyle = isDark ? "rgba(91,163,134,0.45)" : "rgba(27,59,47,0.35)";
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(GLYPH_CENTER_X, GLYPH_CENTER_Y, 4, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? "#111715" : "#F9F6EE";
      ctx.fill();
    } else if (activeGlyphTrial) {
      // Central stimulus ring
      ctx.beginPath();
      ctx.arc(GLYPH_CENTER_X, GLYPH_CENTER_Y, 62, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? "#151D1A" : "#F4EFE4";
      ctx.fill();
      ctx.strokeStyle = muted;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      drawAstroidOrbitalGlyph(
        ctx,
        GLYPH_CENTER_X,
        GLYPH_CENTER_Y,
        48,
        activeGlyphTrial,
        { stroke, accent: ochre, muted, fill }
      );

      // Non-verbal directional feedback arrow on study error
      if (glyphStageStep === "study_feedback" && studyFeedback && !studyFeedback.isCorrect) {
        const dest = GLYPH_DOCK_COORDS[studyFeedback.correctDock];
        const ang = Math.atan2(dest.y - GLYPH_CENTER_Y, dest.x - GLYPH_CENTER_X);
        const startX = GLYPH_CENTER_X + Math.cos(ang) * 68;
        const startY = GLYPH_CENTER_Y + Math.sin(ang) * 68;
        const endX = dest.x - Math.cos(ang) * (GLYPH_DOCK_RADIUS + 8);
        const endY = dest.y - Math.sin(ang) * (GLYPH_DOCK_RADIUS + 8);

        ctx.strokeStyle = accent;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        // Arrowhead
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(endX, endY);
        ctx.lineTo(endX - 11 * Math.cos(ang - 0.45), endY - 11 * Math.sin(ang - 0.45));
        ctx.lineTo(endX - 11 * Math.cos(ang + 0.45), endY - 11 * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
      }
    }
  }, [activeGlyphTrial, glyphSchedule, glyphStageStep, studyFeedback]);

  useEffect(() => {
    if (phase !== "glyph_study" && phase !== "glyph_transfer") return;
    const canvas = glyphCanvasRef.current;
    const wrapper = glyphWrapperRef.current;
    if (!canvas || !wrapper) return;
    const ctrl = setupRetinaCanvas(canvas, wrapper, () => drawGlyphArena());
    glyphCtrlRef.current = ctrl;
    drawGlyphArena();
    return () => {
      ctrl.destroy();
      glyphCtrlRef.current = null;
    };
  }, [phase, drawGlyphArena]);

  useEffect(() => {
    if (phase === "glyph_study" || phase === "glyph_transfer") {
      drawGlyphArena();
    }
  }, [phase, drawGlyphArena]);

  const startGlyphStudy = () => {
    glyphRowsRef.current = [];
    glyphTrialCounterRef.current = 0;
    transferStatsRef.current = [];
    setStudyIdx(0);
    setTransferIdx(0);
    setBlockedJolPct(null);
    setInterleavedJolPct(null);
    setStudyFeedback(null);
    setGlyphStageStep("center_gate");
    setPhase("glyph_study");
  };

  const finalizeStage4All = useCallback(
    (finalBlockedJol: number | null, finalInterleavedJol: number | null) => {
      const stats = transferStatsRef.current;
      const novelBlocked = stats.filter(
        (s) => !s.isEffortAnchor && s.pairCondition === "BLOCKED_PAIR"
      );
      const novelInterleaved = stats.filter(
        (s) => !s.isEffortAnchor && s.pairCondition === "INTERLEAVED_PAIR"
      );
      const anchors = stats.filter((s) => s.isEffortAnchor);
      const errors = stats.filter((s) => !s.isEffortAnchor && !s.correct);

      const acc = (arr: typeof stats) =>
        arr.length > 0 ? Number((arr.filter((x) => x.correct).length / arr.length).toFixed(4)) : 0;

      const blockedAcc = acc(novelBlocked);
      const interleavedAcc = acc(novelInterleaved);
      const interleavingTransferDelta = Number((interleavedAcc - blockedAcc).toFixed(4));

      // Fluency illusion index: (Blocked JOL - Interleaved JOL)/100 + (Interleaved Acc - Blocked Acc)
      const jolDiff =
        finalBlockedJol !== null && finalInterleavedJol !== null
          ? (finalBlockedJol - finalInterleavedJol) / 100
          : 0;
      const fluencyIllusionIndex = Number((jolDiff + interleavingTransferDelta).toFixed(4));

      const brier = computeMurphyBrier(
        stats.map((s) => s.confidencePct),
        stats.map((s) => (s.correct ? 1 : 0))
      );

      const summaryRow: TrialRecord = {
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 4,
        paradigm: "GLYPH_SUMMARY",
        block: "ALL",
        trial_index: 1,
        response_value: interleavingTransferDelta,
        correct: stats.filter((s) => s.correct).length,
        chance_floor_pct: 25,
        extra_json: JSON.stringify({
          blocked_transfer_acc: blockedAcc,
          interleaved_transfer_acc: interleavedAcc,
          interleaving_transfer_delta: interleavingTransferDelta,
          blocked_jol_pct: finalBlockedJol,
          interleaved_jol_pct: finalInterleavedJol,
          fluency_illusion_index: fluencyIllusionIndex,
          effort_anchor_acc: acc(anchors),
          within_pair_confusion_count: errors.filter(
            (e) => e.lureType === "WITHIN_PAIR_SIBLING_CONFUSION"
          ).length,
          between_pair_lapse_count: errors.filter((e) => e.lureType === "BETWEEN_PAIR_LAPSE")
            .length,
          brier: brier.brier,
          rel: brier.reliability,
          res: brier.resolution,
        }),
      };

      onSaveStageTrials(4, "GLYPH_INDUCTION", glyphRowsRef.current);
      onSaveStageTrials(4, "GLYPH_SUMMARY", [summaryRow]);
      onCompleteStage();
    },
    [
      onCompleteStage,
      onSaveStageTrials,
      payload.intake.study_code,
      payload.meta.counterbalance_seed,
      payload.meta.session_uid,
    ]
  );

  const handleGlyphPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (glyphStageStep !== "choose_dock") return;
    const ctrl = glyphCtrlRef.current;
    if (!ctrl) return;
    const pt = ctrl.clientToLogical(e.clientX, e.clientY);
    glyphRecorderRef.current.push(pt.x, pt.y, performance.now());
  };

  const handleGlyphPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctrl = glyphCtrlRef.current;
    if (!ctrl || !activeGlyphTrial) return;
    const pt = ctrl.clientToLogical(e.clientX, e.clientY);
    const nowPerf = performance.now();

    if (glyphStageStep === "center_gate") {
      if (Math.hypot(pt.x - GLYPH_CENTER_X, pt.y - GLYPH_CENTER_Y) <= GLYPH_HOME_RADIUS + 8) {
        glyphOnsetPerfRef.current = nowPerf;
        glyphRecorderRef.current.start(pt.x, pt.y, nowPerf);
        setGlyphStageStep("choose_dock");
      }
      return;
    }

    if (glyphStageStep !== "choose_dock") return;

    const clickedDock = (["TOP", "RIGHT", "BOTTOM", "LEFT"] as DockPosition[]).find((pos) => {
      const c = GLYPH_DOCK_COORDS[pos];
      return Math.hypot(pt.x - c.x, pt.y - c.y) <= GLYPH_DOCK_RADIUS + 6;
    });
    if (!clickedDock) return;

    glyphRecorderRef.current.push(pt.x, pt.y, nowPerf);
    const destCoord = GLYPH_DOCK_COORDS[clickedDock];
    const kin = glyphRecorderRef.current.compute(
      destCoord.x,
      destCoord.y,
      payload.motor_baseline.baseline_md_over_d
    );

    const rtMs = Math.max(0, Number((nowPerf - glyphOnsetPerfRef.current).toFixed(2)));
    const rawOs =
      typeof e.timeStamp === "number" && Number.isFinite(e.timeStamp)
        ? e.timeStamp - glyphOnsetPerfRef.current
        : NaN;
    const osRtMs =
      Number.isFinite(rawOs) && rawOs >= 0 && Math.abs(rawOs - rtMs) < 5000
        ? Number(rawOs.toFixed(2))
        : undefined;

    const chosenFam = glyphSchedule.dockMapping[clickedDock];
    const isCorrect = chosenFam === activeGlyphTrial.familyId;
    const correctDock = glyphSchedule.familyToDock[activeGlyphTrial.familyId];

    if (phase === "glyph_study") {
      const studyTrial = glyphSchedule.studyTrials[studyIdx];
      glyphTrialCounterRef.current += 1;
      glyphRowsRef.current.push({
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 4,
        paradigm: "GLYPH_INDUCTION",
        block: `STUDY_H${studyTrial.halfIndex}_${studyTrial.halfCondition}`,
        trial_index: glyphTrialCounterRef.current,
        stimulus_id: studyTrial.stimulusId,
        category: studyTrial.familyId,
        condition: studyTrial.pairCondition,
        onset_perf_ms: Number(glyphOnsetPerfRef.current.toFixed(2)),
        response_perf_ms: Number(nowPerf.toFixed(2)),
        rt_ms: rtMs,
        os_rt_ms: osRtMs,
        response_value: chosenFam,
        correct: isCorrect ? 1 : 0,
        md_px: kin.md_px,
        md_over_chord: kin.md_over_chord,
        normalized_md_ratio: kin.normalized_md_ratio,
        auc_px_ms: kin.auc_px_ms,
        x_flips: kin.x_flips,
      });

      setStudyFeedback({ clickedDock, correctDock, isCorrect });
      setGlyphStageStep("study_feedback");

      window.setTimeout(() => {
        setStudyFeedback(null);
        if (studyIdx === 11) {
          setJolHalf(1);
          setPhase("glyph_jol");
        } else if (studyIdx === 23) {
          setJolHalf(2);
          setPhase("glyph_jol");
        } else {
          setStudyIdx((i) => i + 1);
          setGlyphStageStep("center_gate");
        }
      }, GLYPH_FEEDBACK_MS);
    } else if (phase === "glyph_transfer") {
      const lureType = isCorrect
        ? undefined
        : chosenFam === activeGlyphTrial.siblingFamilyId
          ? "WITHIN_PAIR_SIBLING_CONFUSION"
          : "BETWEEN_PAIR_LAPSE";

      pendingTransferRef.current = {
        chosenFam,
        correct: isCorrect,
        rtMs,
        osRtMs,
        onsetPerfMs: Number(glyphOnsetPerfRef.current.toFixed(2)),
        responsePerfMs: Number(nowPerf.toFixed(2)),
        lureType,
        kin,
      };
      setGlyphStageStep("transfer_conf");
    }
  };

  const handleJolSelected = (pct: number) => {
    const cond = jolHalf === 1 ? glyphSchedule.firstStudyHalf : glyphSchedule.secondStudyHalf;
    if (cond === "BLOCKED_PAIR") setBlockedJolPct(pct);
    else setInterleavedJolPct(pct);

    glyphTrialCounterRef.current += 1;
    glyphRowsRef.current.push({
      session_uid: payload.meta.session_uid,
      study_code: payload.intake.study_code,
      counterbalance_seed: payload.meta.counterbalance_seed,
      is_synthetic: false,
      stage_id: 4,
      paradigm: "GLYPH_INDUCTION",
      block: `JOL_H${jolHalf}_${cond}`,
      trial_index: glyphTrialCounterRef.current,
      condition: cond,
      confidence_pct: pct,
      chance_floor_pct: 25,
      response_value: pct,
    });

    if (jolHalf === 1) {
      setStudyIdx(12);
      setGlyphStageStep("center_gate");
      setPhase("glyph_study");
    } else {
      setPhase("glyph_transfer_intro");
    }
  };

  const handleTransferConfidenceSelected = (pct: number) => {
    const pending = pendingTransferRef.current;
    if (!pending) return;
    const trial = glyphSchedule.transferTrials[transferIdx];

    glyphTrialCounterRef.current += 1;
    glyphRowsRef.current.push({
      session_uid: payload.meta.session_uid,
      study_code: payload.intake.study_code,
      counterbalance_seed: payload.meta.counterbalance_seed,
      is_synthetic: false,
      stage_id: 4,
      paradigm: "GLYPH_INDUCTION",
      block: "TRANSFER_TEST",
      trial_index: glyphTrialCounterRef.current,
      stimulus_id: trial.stimulusId,
      category: trial.familyId,
      condition: trial.pairCondition,
      is_effort_anchor: trial.isEffortAnchor,
      onset_perf_ms: pending.onsetPerfMs,
      response_perf_ms: pending.responsePerfMs,
      rt_ms: pending.rtMs,
      os_rt_ms: pending.osRtMs,
      response_value: pending.chosenFam,
      correct: pending.correct ? 1 : 0,
      lure_type: pending.lureType,
      confidence_pct: pct,
      chance_floor_pct: 25,
      md_px: pending.kin.md_px,
      md_over_chord: pending.kin.md_over_chord,
      normalized_md_ratio: pending.kin.normalized_md_ratio,
      auc_px_ms: pending.kin.auc_px_ms,
      x_flips: pending.kin.x_flips,
    });

    transferStatsRef.current.push({
      pairCondition: trial.pairCondition,
      isEffortAnchor: trial.isEffortAnchor,
      correct: pending.correct,
      confidencePct: pct,
      lureType: pending.lureType,
    });

    pendingTransferRef.current = null;
    const nextIdx = transferIdx + 1;
    if (nextIdx >= glyphSchedule.transferTrials.length) {
      finalizeStage4All(blockedJolPct, interleavedJolPct);
    } else {
      setTransferIdx(nextIdx);
      setGlyphStageStep("center_gate");
    }
  };

  // Coach Mode Fast-Forward Helpers
  const handleCoachFastForwardCorsi = () => {
    clearCorsiTimers();
    corsiSummariesRef.current = [
      { condition: "FORWARD", span: 3, correct: true, pcu: 1 },
      { condition: "FORWARD", span: 4, correct: true, pcu: 1 },
      { condition: "FORWARD", span: 5, correct: true, pcu: 1 },
      { condition: "FORWARD", span: 6, correct: false, pcu: 0.6667 },
      { condition: "BACKWARD", span: 2, correct: true, pcu: 1 },
      { condition: "BACKWARD", span: 3, correct: true, pcu: 1 },
      { condition: "BACKWARD", span: 4, correct: true, pcu: 1 },
      { condition: "BACKWARD", span: 5, correct: false, pcu: 0.6 },
    ];
    finalizeCorsiPart();
  };

  const handleCoachFastForwardGlyph = () => {
    const bJol = blockedJolPct ?? 78;
    const iJol = interleavedJolPct ?? 64;
    if (transferStatsRef.current.length < glyphSchedule.transferTrials.length) {
      const remaining = glyphSchedule.transferTrials.slice(transferStatsRef.current.length);
      for (const tr of remaining) {
        const correct = tr.isEffortAnchor
          ? true
          : tr.pairCondition === "INTERLEAVED_PAIR"
            ? tr.transferIndex % 5 !== 0
            : tr.transferIndex % 3 !== 0;
        const lureType = correct ? undefined : "WITHIN_PAIR_SIBLING_CONFUSION";
        transferStatsRef.current.push({
          pairCondition: tr.pairCondition,
          isEffortAnchor: tr.isEffortAnchor,
          correct,
          confidencePct: correct ? 82 : 66,
          lureType,
        });
        glyphTrialCounterRef.current += 1;
        glyphRowsRef.current.push({
          session_uid: payload.meta.session_uid,
          study_code: payload.intake.study_code,
          counterbalance_seed: payload.meta.counterbalance_seed,
          is_synthetic: false,
          stage_id: 4,
          paradigm: "GLYPH_INDUCTION",
          block: "TRANSFER_TEST",
          trial_index: glyphTrialCounterRef.current,
          stimulus_id: tr.stimulusId,
          category: tr.familyId,
          condition: tr.pairCondition,
          is_effort_anchor: tr.isEffortAnchor,
          rt_ms: 1120,
          response_value: correct ? tr.familyId : tr.siblingFamilyId,
          correct: correct ? 1 : 0,
          lure_type: lureType,
          confidence_pct: correct ? 82 : 66,
          chance_floor_pct: 25,
        });
      }
    }
    finalizeStage4All(bJol, iJol);
  };

  return (
    <div className="space-y-6">
      {/* Intro 4A: Corsi Span */}
      {phase === "intro_4a" && (
        <section className="max-w-3xl mx-auto rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Stage 4 of 9 · Part 4A · Visuospatial Working Memory · ~4.8 min
            </div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)] leading-tight text-balance">
              Spatial Sequence Span (Forward &amp; Backward)
            </h1>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              Nine blocks will appear on the board. Several blocks will light up one by one in amber. After a soft chime
              and border glow, click the blocks in the <strong>EXACT SAME ORDER</strong>. We begin with a brief 2-block
              practice trial.
            </p>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!entryArmed}
              onClick={startForwardCorsi}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {entryArmed ? "Start Spatial Span" : "Arming Controls..."}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Backward Corsi Transition Card */}
      {phase === "corsi_backward_intro" && (
        <section className="max-w-3xl mx-auto rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-[var(--sm-ochre)]/15 flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5 text-[var(--sm-ochre)]" />
            </div>
            <div>
              <div className="text-xs font-medium text-[var(--sm-ochre)]">
                Part 4A · Direction Change (← ↺)
              </div>
              <h2 className="font-editorial text-2xl font-semibold text-[var(--sm-ink)]">
                Now in REVERSE Order
              </h2>
            </div>
          </div>

          <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
            For the next trials, watch the blocks light up and then click them in{" "}
            <strong>REVERSE ORDER (last block first, back to the first block)</strong>. We begin with a quick 2-block
            practice trial.
          </p>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!subTransitionArmed}
              onClick={startBackwardCorsi}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {subTransitionArmed ? "Begin Reverse Spatial Span" : "Arming Controls..."}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Active Corsi Arena */}
      {phase === "corsi_active" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]">
              <span className="font-semibold text-[var(--sm-ink)]">
                {corsiMode === "FORWARD" ? "→" : "← ↺"}
              </span>
              <span>
                {corsiIsDemo ? "2" : `${corsiSpan}`} · {corsiTaps.length}/{corsiSeqRef.current.length}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {/* Non-verbal partial-submit button [ ✓ ] unlocked at >= 1 tap */}
              <button
                type="button"
                disabled={!corsiResponding || corsiTaps.length < 1}
                onClick={() => submitCorsiResponse(corsiTaps)}
                aria-label="Submit current sequence"
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg text-xs font-mono font-semibold border border-[var(--sm-forest)] bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-35 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
              </button>

              {coachMode && (
                <button
                  type="button"
                  onClick={handleCoachFastForwardCorsi}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-[var(--sm-ochre)]/50 bg-[var(--sm-canvas)] text-[var(--sm-ochre)] hover:bg-[var(--sm-muted)] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5" />
                  Fast-Forward Sub-Task (Coach)
                </button>
              )}
            </div>
          </div>

          <div ref={corsiWrapperRef} className="w-full flex justify-center">
            <canvas
              ref={corsiCanvasRef}
              onPointerDown={handleCorsiPointerDown}
              style={{
                aspectRatio: "880 / 520",
                width: "100%",
                maxWidth: "880px",
                pointerEvents: corsiResponding ? "auto" : "none",
              }}
              className={`rounded-lg border border-[var(--sm-border)] touch-none select-none ${
                corsiResponding ? "cursor-pointer" : "cursor-wait"
              }`}
            />
          </div>
        </section>
      )}

      {/* Intro 4B: Non-Verbal Confusable-Pair Glyph Induction */}
      {phase === "intro_4b" && (
        <section className="max-w-3xl mx-auto rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Stage 4 of 9 · Part 4B · Non-Verbal Perceptual Concept Learning · ~5.0 min
            </div>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)] leading-tight text-balance">
              Geometric Pattern Classification
            </h2>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              Four geometric prototype emblems sit in a diamond around the center. On each trial, click the center dot
              to reveal a rotated geometric figure, then click the prototype dock whose underlying family matches it.
              Look closely at the <strong>inner star pinch/roundness</strong> and the{" "}
              <strong>relative orbital positions of the two dots around the notch</strong> (ignore rotation angle and
              outer tick marks).
            </p>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!subTransitionArmed}
              onClick={startGlyphStudy}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {subTransitionArmed ? "Begin Pattern Study (24 Trials)" : "Arming Controls..."}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Study Half JOL Card (End of Trial 12 and End of Trial 24) */}
      {phase === "glyph_jol" && (
        <section className="max-w-2xl mx-auto rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Part 4B · Study Block {jolHalf} of 2 Complete
            </div>
            <h2 className="font-editorial text-2xl font-semibold text-[var(--sm-ink)]">
              Category Mastery Estimate
            </h2>
            <p className="text-sm text-[var(--sm-ink-secondary)] leading-relaxed">
              If shown brand-new rotated examples from the two geometric families you just practiced, what percentage do
              you expect to classify accurately without feedback?
            </p>
          </div>

          <ProbabilityBar
            chanceFloorPct={25}
            value={null}
            onChange={handleJolSelected}
            label="Expected accuracy on novel examples (25% 4-choice chance → 100% Certain)"
          />
        </section>
      )}

      {/* Transfer Test Intro */}
      {phase === "glyph_transfer_intro" && (
        <section className="max-w-3xl mx-auto rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Part 4B · Novel Transfer Check (22 Trials)
            </div>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)]">
              Zero-Feedback Transfer Classification
            </h2>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              You will now classify 22 new geometric examples across all four prototype docks without visual feedback.
              After each dock click, indicate your confidence on the calibrated 25%–100% bar to advance.
            </p>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!subTransitionArmed}
              onClick={() => {
                setTransferIdx(0);
                setGlyphStageStep("center_gate");
                setPhase("glyph_transfer");
              }}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {subTransitionArmed ? "Begin Transfer Test" : "Arming Controls..."}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Active Glyph Study & Transfer Arena */}
      {(phase === "glyph_study" || phase === "glyph_transfer") && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]">
              {phase === "glyph_study"
                ? `${studyIdx + 1} / ${glyphSchedule.studyTrials.length}`
                : `${transferIdx + 1} / ${glyphSchedule.transferTrials.length}`}
            </span>

            {coachMode && (
              <button
                type="button"
                onClick={handleCoachFastForwardGlyph}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-[var(--sm-ochre)]/50 bg-[var(--sm-canvas)] text-[var(--sm-ochre)] hover:bg-[var(--sm-muted)] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                Fast-Forward Sub-Task (Coach)
              </button>
            )}
          </div>

          <div ref={glyphWrapperRef} className="w-full flex justify-center">
            <canvas
              ref={glyphCanvasRef}
              onPointerMove={handleGlyphPointerMove}
              onPointerDown={handleGlyphPointerDown}
              style={{
                aspectRatio: "880 / 520",
                width: "100%",
                maxWidth: "880px",
              }}
              className="rounded-lg border border-[var(--sm-border)] cursor-crosshair touch-none select-none"
            />
          </div>

          {/* Transfer Confidence ProbabilityBar (25% -> 100%) */}
          {phase === "glyph_transfer" && glyphStageStep === "transfer_conf" && (
            <div className="max-w-2xl mx-auto p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)]">
              <ProbabilityBar
                chanceFloorPct={25}
                value={null}
                onChange={handleTransferConfidenceSelected}
                label="Confidence in your classification (25% 4-choice chance → 100% Certain)"
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
};
