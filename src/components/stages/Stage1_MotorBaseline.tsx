import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TrajectoryRecorder } from "../../engine/kinematics";
import {
  computeIsoFittsMetrics,
  FITTS_CELLS,
  scoreTypingPassage,
  type FittsValidObservation,
  type TypingScoreResult,
} from "../../engine/scoringUtils";
import {
  LOGICAL_H,
  LOGICAL_W,
  setupRetinaCanvas,
  useInputArmingDelay,
  type RetinaCanvasController,
} from "../../engine/timingLoop";
import type {
  FittsTrajectoryRecord,
  StageProps,
  TrialRecord,
} from "../../types/telemetry";
import { RecallInput } from "../ui/RecallInput";
import { ArrowRight, CheckCircle2, Crosshair, Keyboard } from "lucide-react";

const CENTER_X = 440;
const CENTER_Y = 260;
const HOME_RADIUS_PX = 16;
const MAX_REQUEUES = 12;

export const TYPING_COVARIATE_PASSAGE =
  "clear steady focus builds strong habits across every quiet morning session while calm deliberate pacing protects sharp memory recall during complex problem solving tasks over extended study blocks";

const TYPING_CAP_MS = 18000;

interface FittsQueuedTrial {
  miniBlock: number;
  cellIndex: number;
  dPx: number;
  wPx: number;
  angleDeg: number;
  targetX: number;
  targetY: number;
}

function buildStratifiedFittsQueue(seed: number): FittsQueuedTrial[] {
  // Deterministic LCG seeded from session counterbalance_seed + current time entropy
  let s = ((seed + 1) * 2654435761) >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const shuffle = <T,>(arr: T[]): T[] => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  // 10 evenly-spaced angles per cell with cell-specific angular phase offset
  const anglesByCell: number[][] = FITTS_CELLS.map((cell) => {
    const offset = cell.cellIndex * 9;
    const angles = Array.from({ length: 10 }, (_, k) => (k * 36 + offset) % 360);
    return shuffle(angles);
  });

  // 10 stratified 4-cell mini-blocks => 40 valid ballistic trials
  const queue: FittsQueuedTrial[] = [];
  for (let block = 0; block < 10; block++) {
    const cellOrder = shuffle([0, 1, 2, 3]);
    for (const cIdx of cellOrder) {
      const cell = FITTS_CELLS[cIdx];
      const angleDeg = anglesByCell[cIdx][block];
      const rad = (angleDeg * Math.PI) / 180;
      queue.push({
        miniBlock: block + 1,
        cellIndex: cell.cellIndex,
        dPx: cell.dPx,
        wPx: cell.wPx,
        angleDeg,
        targetX: Number((CENTER_X + cell.dPx * Math.cos(rad)).toFixed(2)),
        targetY: Number((CENTER_Y + cell.dPx * Math.sin(rad)).toFixed(2)),
      });
    }
  }
  return queue;
}

type Stage1Phase = "intro_1a" | "active_1a" | "intro_1b" | "active_1b" | "complete";

export const Stage1_MotorBaseline: React.FC<StageProps> = ({
  payload,
  onSaveStageTrials,
  onUpdateBaseline,
  onSaveFittsTrajectories,
  onCompleteStage,
}) => {
  const armed = useInputArmingDelay(450);
  const [phase, setPhase] = useState<Stage1Phase>("intro_1a");

  /* ------------------------------------------------------------------------ */
  /* Part 1A: 40-Trial Stratified 2x2 ISO 9241-411 Fitts Ring                 */
  /* ------------------------------------------------------------------------ */
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<RetinaCanvasController | null>(null);

  const queueRef = useRef<FittsQueuedTrial[]>([]);
  const cursorIdxRef = useRef<number>(0);
  const waitingForHomeRef = useRef<boolean>(true);
  const onsetPerfRef = useRef<number>(0);
  const recorderRef = useRef<TrajectoryRecorder>(new TrajectoryRecorder());
  const validObsRef = useRef<FittsValidObservation[]>([]);
  const trialRowsRef = useRef<TrialRecord[]>([]);
  const trajectoriesRef = useRef<FittsTrajectoryRecord[]>([]);
  const requeueCountRef = useRef<number>(0);
  const totalAttemptRef = useRef<number>(0);
  const lastFeedbackRef = useRef<{ text: string; tone: "neutral" | "warn" }>({
    text: "Click the center home dot to reveal the next target.",
    tone: "neutral",
  });

  const [validCompleted, setValidCompleted] = useState(0);
  const [requeueCount, setRequeueCount] = useState(0);
  const [fittsMessage, setFittsMessage] = useState(
    "Click the center home dot to reveal the next target."
  );
  const [fittsWarn, setFittsWarn] = useState(false);

  const drawFittsCanvas = useCallback(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const { ctx } = ctrl;
    const isDark = document.documentElement.classList.contains("dark");

    // Archival parchment / Dark Forest canvas surface (never #FFFFFF)
    ctx.fillStyle = isDark ? "#19221F" : "#F9F6EE";
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Subtle concentric calibration ring guides (radius 100 and 200)
    ctx.strokeStyle = isDark ? "rgba(91,163,134,0.14)" : "rgba(27,59,47,0.11)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    for (const r of [100, 200]) {
      ctx.beginPath();
      ctx.arc(CENTER_X, CENTER_Y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Faint crosshair at home center
    ctx.strokeStyle = isDark ? "rgba(234,229,215,0.12)" : "rgba(29,38,34,0.10)";
    ctx.beginPath();
    ctx.moveTo(CENTER_X - 24, CENTER_Y);
    ctx.lineTo(CENTER_X + 24, CENTER_Y);
    ctx.moveTo(CENTER_X, CENTER_Y - 24);
    ctx.lineTo(CENTER_X, CENTER_Y + 24);
    ctx.stroke();

    const currentTrial = queueRef.current[cursorIdxRef.current];
    if (!currentTrial) return;

    if (waitingForHomeRef.current) {
      // Hit-gated Home Center P0 (radius 12px) — ZERO target preview prior to P0 click!
      ctx.beginPath();
      ctx.arc(CENTER_X, CENTER_Y, HOME_RADIUS_PX, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? "#5BA386" : "#1B3B2F";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(CENTER_X, CENTER_Y, HOME_RADIUS_PX + 5, 0, Math.PI * 2);
      ctx.strokeStyle = isDark ? "rgba(91,163,134,0.45)" : "rgba(27,59,47,0.35)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = isDark ? "#111715" : "#F9F6EE";
      ctx.beginPath();
      ctx.arc(CENTER_X, CENTER_Y, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Dimmed home anchor
      ctx.beginPath();
      ctx.arc(CENTER_X, CENTER_Y, HOME_RADIUS_PX, 0, Math.PI * 2);
      ctx.strokeStyle = isDark ? "rgba(234,229,215,0.25)" : "rgba(29,38,34,0.22)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Outbound Target circle at (targetX, targetY) with diameter W (radius W/2)
      const r = currentTrial.wPx / 2;
      ctx.beginPath();
      ctx.arc(currentTrial.targetX, currentTrial.targetY, r, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? "#D69B4F" : "#9C6324";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isDark ? "#EAE5D7" : "#1D2622";
      ctx.stroke();

      // Target centroid pinpoint
      ctx.beginPath();
      ctx.arc(currentTrial.targetX, currentTrial.targetY, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = "#F9F6EE";
      ctx.fill();
    }
  }, []);

  const startPart1A = () => {
    queueRef.current = buildStratifiedFittsQueue(payload.meta.counterbalance_seed);
    cursorIdxRef.current = 0;
    waitingForHomeRef.current = true;
    validObsRef.current = [];
    trialRowsRef.current = [];
    trajectoriesRef.current = [];
    requeueCountRef.current = 0;
    totalAttemptRef.current = 0;
    setValidCompleted(0);
    setRequeueCount(0);
    setFittsWarn(false);
    setFittsMessage("Click the center home dot to reveal the first target.");
    setPhase("active_1a");
  };

  useEffect(() => {
    if (phase !== "active_1a") return;
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;

    const ctrl = setupRetinaCanvas(canvas, wrapper, () => {
      drawFittsCanvas();
    });
    controllerRef.current = ctrl;
    drawFittsCanvas();

    return () => {
      ctrl.destroy();
      controllerRef.current = null;
    };
  }, [phase, drawFittsCanvas]);

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase !== "active_1a" || waitingForHomeRef.current) return;
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const pt = ctrl.clientToLogical(e.clientX, e.clientY);
    recorderRef.current.push(pt.x, pt.y, performance.now());
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase !== "active_1a") return;
    const ctrl = controllerRef.current;
    if (!ctrl) return;

    const nowPerf = performance.now();
    const pt = ctrl.clientToLogical(e.clientX, e.clientY);
    const trial = queueRef.current[cursorIdxRef.current];
    if (!trial) return;

    if (waitingForHomeRef.current) {
      // Strictly hit-gated Home Center P0 (radius 12px)
      const distHome = Math.hypot(pt.x - CENTER_X, pt.y - CENTER_Y);
      if (distHome <= HOME_RADIUS_PX) {
        waitingForHomeRef.current = false;
        onsetPerfRef.current = nowPerf;
        recorderRef.current.start(pt.x, pt.y, nowPerf);
        setFittsWarn(false);
        setFittsMessage("Click the amber target smoothly in one motion.");
        drawFittsCanvas();
      } else {
        setFittsWarn(true);
        setFittsMessage("Click directly inside the center home dot to begin the next trial.");
      }
      return;
    }

    // Outbound single-click target Pc
    recorderRef.current.push(pt.x, pt.y, nowPerf);
    const mtMs = Number((nowPerf - onsetPerfRef.current).toFixed(2));
    const osDelta =
      typeof e.timeStamp === "number" && Number.isFinite(e.timeStamp)
        ? e.timeStamp - onsetPerfRef.current
        : NaN;
    const osRtMs =
      Number.isFinite(osDelta) && osDelta >= 0 && Math.abs(osDelta - mtMs) < 5000
        ? Number(osDelta.toFixed(2))
        : undefined;

    const rad = (trial.angleDeg * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const vx = pt.x - CENTER_X;
    const vy = pt.y - CENTER_Y;

    // Projected travel along movement axis & orthogonal scatter
    const dX = vx * ux + vy * uy;
    const eX = dX - trial.dPx; // signed undershoot (<0) / overshoot (>0)
    const eY = vx * -uy + vy * ux;
    const radialMiss = Math.hypot(pt.x - trial.targetX, pt.y - trial.targetY);
    const hit = radialMiss <= trial.wPx / 2;

    const kin = recorderRef.current.compute(pt.x, pt.y);
    totalAttemptRef.current += 1;

    // Bounce & Gross-Slip Re-Queue Guard
    const isGrossSlipOrBounce =
      mtMs < 120 || dX < 0.5 * trial.dPx || radialMiss > Math.max(3 * trial.wPx, 0.5 * trial.dPx);

    const shouldRequeue = isGrossSlipOrBounce && requeueCountRef.current < MAX_REQUEUES;

    const row: TrialRecord = {
      session_uid: payload.meta.session_uid,
      study_code: payload.intake.study_code,
      counterbalance_seed: payload.meta.counterbalance_seed,
      is_synthetic: false,
      stage_id: 1,
      paradigm: "fitts_iso_ring",
      block: trial.miniBlock,
      trial_index: totalAttemptRef.current,
      condition: `D=${trial.dPx}_W=${trial.wPx}`,
      onset_perf_ms: Number(onsetPerfRef.current.toFixed(2)),
      response_perf_ms: Number(nowPerf.toFixed(2)),
      rt_ms: mtMs,
      os_rt_ms: osRtMs,
      correct: !shouldRequeue && hit,
      md_px: kin.md_px,
      md_over_chord: kin.md_over_chord,
      auc_px_ms: kin.auc_px_ms,
      x_flips: kin.x_flips,
      fitts_bounced_requeued: shouldRequeue,
      fast_guess_flag: mtMs < 120,
      extra_json: JSON.stringify({
        cell: trial.cellIndex,
        angle: trial.angleDeg,
        ex: Number(eX.toFixed(2)),
        ey: Number(eY.toFixed(2)),
      }),
    };
    trialRowsRef.current.push(row);

    trajectoriesRef.current.push({
      trial_index: totalAttemptRef.current,
      cell_index: trial.cellIndex,
      d_px: trial.dPx,
      w_px: trial.wPx,
      angle_deg: trial.angleDeg,
      target_x: trial.targetX,
      target_y: trial.targetY,
      click_x: Number(pt.x.toFixed(1)),
      click_y: Number(pt.y.toFixed(1)),
      mt_ms: mtMs,
      requeued: shouldRequeue,
      hit,
      points: recorderRef.current.getPoints().slice(0, 120),
    });

    if (shouldRequeue) {
      requeueCountRef.current += 1;
      setRequeueCount(requeueCountRef.current);

      // Re-queue cleanly at the end of the current mini-block
      const currentBlock = trial.miniBlock;
      let insertAt = cursorIdxRef.current + 1;
      while (
        insertAt < queueRef.current.length &&
        queueRef.current[insertAt].miniBlock === currentBlock
      ) {
        insertAt += 1;
      }
      queueRef.current.splice(insertAt, 0, { ...trial });

      lastFeedbackRef.current = {
        text: "Slip or bounce detected — trial re-queued at end of mini-block. Click center dot to continue.",
        tone: "warn",
      };
      setFittsWarn(true);
      setFittsMessage(lastFeedbackRef.current.text);
    } else {
      validObsRef.current.push({
        cellIndex: trial.cellIndex,
        dPx: trial.dPx,
        wPx: trial.wPx,
        mtMs,
        eX,
        eY,
        hit,
        mdPx: kin.md_px,
        mdOverChord: kin.md_over_chord,
      });
      setValidCompleted(validObsRef.current.length);
      lastFeedbackRef.current = {
        text: "Click the center home dot to reveal the next target.",
        tone: "neutral",
      };
      setFittsWarn(false);
      setFittsMessage(lastFeedbackRef.current.text);
    }

    cursorIdxRef.current += 1;
    waitingForHomeRef.current = true;

    if (cursorIdxRef.current >= queueRef.current.length) {
      // Finalize Part 1A ISO 9241-411 metrics
      const isoMetrics = computeIsoFittsMetrics(validObsRef.current, requeueCountRef.current);
      onUpdateBaseline?.(isoMetrics);
      onSaveStageTrials(1, "fitts_iso_ring", trialRowsRef.current);
      onSaveFittsTrajectories?.(trajectoriesRef.current);
      setPhase("intro_1b");
    } else {
      drawFittsCanvas();
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Part 1B: 28-Word (196-Char) Semi-Global Prefix-Aligned Typing Covariate  */
  /* ------------------------------------------------------------------------ */
  const [typedText, setTypedText] = useState("");
  const [typingStarted, setTypingStarted] = useState(false);
  const [remainingMs, setRemainingMs] = useState(TYPING_CAP_MS);
  const [typingScore, setTypingScore] = useState<TypingScoreResult | null>(null);

  const typingFirstKeyRef = useRef<number | null>(null);
  const typingLastKeyRef = useRef<number | null>(null);
  const typingIkiRef = useRef<number[]>([]);
  const typingBackspaceRef = useRef<number>(0);
  const typingTotalKeysRef = useRef<number>(0);
  const typingFinalizedRef = useRef<boolean>(false);
  const typedTextLatestRef = useRef<string>("");

  const minEarlyChars = useMemo(() => Math.ceil(0.85 * TYPING_COVARIATE_PASSAGE.length), []);

  const finalizeTyping = useCallback(
    (submittedEarlyByEnter: boolean) => {
      if (typingFinalizedRef.current) return;
      typingFinalizedRef.current = true;

      const result = scoreTypingPassage({
        typedText: typedTextLatestRef.current,
        targetText: TYPING_COVARIATE_PASSAGE,
        firstKeyPerfMs: typingFirstKeyRef.current,
        lastKeyPerfMs: typingLastKeyRef.current,
        submittedEarlyByEnter,
        interkeyIntervalsMs: typingIkiRef.current,
        backspaceCount: typingBackspaceRef.current,
        totalKeystrokes: typingTotalKeysRef.current,
        capMs: TYPING_CAP_MS,
      });

      setTypingScore(result);

      onUpdateBaseline?.({
        typing_gross_wpm: result.gross_wpm,
        typing_net_wpm: result.net_wpm,
        typing_accuracy_pct: result.accuracy_pct,
        typing_active_elapsed_ms: result.active_elapsed_ms,
        typing_interkey_median_ms: result.interkey_median_ms,
        typing_backspace_rate: result.backspace_rate,
      });

      const typingRow: TrialRecord = {
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 1,
        paradigm: "typing_covariate",
        block: 1,
        trial_index: 1,
        onset_perf_ms: typingFirstKeyRef.current
          ? Number(typingFirstKeyRef.current.toFixed(2))
          : undefined,
        response_perf_ms: typingLastKeyRef.current
          ? Number(typingLastKeyRef.current.toFixed(2))
          : undefined,
        rt_ms: result.active_elapsed_ms,
        response_value: result.net_wpm,
        verbatim_text: typedTextLatestRef.current.slice(0, 260),
        correct: result.accuracy_pct >= 60,
        timeout_flag: !result.early_completed,
        extra_json: JSON.stringify({
          gross_wpm: result.gross_wpm,
          acc_pct: result.accuracy_pct,
          matches: result.matches,
          edits: result.edits,
        }),
      };

      onSaveStageTrials(1, "typing_covariate", [typingRow]);
      setPhase("complete");
    },
    [onSaveStageTrials, onUpdateBaseline, payload.intake.study_code, payload.meta.counterbalance_seed, payload.meta.session_uid]
  );

  const startPart1B = () => {
    setTypedText("");
    typedTextLatestRef.current = "";
    setTypingStarted(false);
    setRemainingMs(TYPING_CAP_MS);
    typingFirstKeyRef.current = null;
    typingLastKeyRef.current = null;
    typingIkiRef.current = [];
    typingBackspaceRef.current = 0;
    typingTotalKeysRef.current = 0;
    typingFinalizedRef.current = false;
    setPhase("active_1b");
  };

  useEffect(() => {
    if (phase !== "active_1b" || !typingStarted) return;
    const interval = window.setInterval(() => {
      if (typingFirstKeyRef.current === null || typingFinalizedRef.current) return;
      const elapsed = performance.now() - typingFirstKeyRef.current;
      const rem = Math.max(0, TYPING_CAP_MS - elapsed);
      setRemainingMs(rem);
      if (rem <= 0) {
        window.clearInterval(interval);
        finalizeTyping(false);
      }
    }, 50);
    return () => window.clearInterval(interval);
  }, [phase, typingStarted, finalizeTyping]);

  const handleTypingKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (typingFinalizedRef.current) return;
    const now = performance.now();

    if (e.key === "Enter") {
      e.preventDefault();
      if (typedTextLatestRef.current.trim().length >= minEarlyChars) {
        finalizeTyping(true);
      }
      return;
    }

    if (e.key === "Backspace") {
      typingBackspaceRef.current += 1;
      typingTotalKeysRef.current += 1;
      return;
    }

    if (e.key.length === 1) {
      typingTotalKeysRef.current += 1;
      if (typingFirstKeyRef.current === null) {
        typingFirstKeyRef.current = now;
        setTypingStarted(true);
      } else if (typingLastKeyRef.current !== null) {
        typingIkiRef.current.push(now - typingLastKeyRef.current);
      }
      typingLastKeyRef.current = now;
    }
  };

  const handleTypingChange = (val: string) => {
    const clean = val.replace(/[\r\n]+/g, " ");
    setTypedText(clean);
    typedTextLatestRef.current = clean;
  };

  return (
    <div className="space-y-6">
      {/* Phase: Intro 1A */}
      {phase === "intro_1a" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6 max-w-3xl mx-auto">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Part 1 · Pointing warm-up · about 90 seconds
            </div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)]">
              Pointing warm-up
            </h1>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              This shows us how quickly you naturally move your mouse or trackpad, so later we can tell thinking time apart from hand-movement time. It is 40 quick clicks.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-1">
              <div className="text-xs font-semibold text-[var(--sm-forest)]">Step 1</div>
              <div className="text-sm text-[var(--sm-ink)]">
                Click inside the <strong>green center home dot</strong> to reveal each amber target.
              </div>
            </div>
            <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-1">
              <div className="text-xs font-semibold text-[var(--sm-forest)]">Step 2</div>
              <div className="text-sm text-[var(--sm-ink)]">
                Move smoothly and click the <strong>amber target</strong> as quickly and accurately as you can.
              </div>
            </div>
            <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-1">
              <div className="text-xs font-semibold text-[var(--sm-forest)]">Step 3</div>
              <div className="text-sm text-[var(--sm-ink)]">
                Return to the center dot for the next trial. 40 total trials (~90 seconds).
              </div>
            </div>
          </div>

          <div role="note" className="rounded-lg border border-[var(--sm-sage)] px-4 py-3 text-sm text-[var(--sm-ink)]" style={{ background: "rgba(63, 122, 92, 0.10)" }}>
            <strong className="text-[var(--sm-forest)]">Safe Pause Point.</strong> Your progress is saved. Before starting this part, feel free to take 1–2 minutes for water, the restroom, or stretching.
          </div>
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!armed}
              onClick={startPart1A}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 cursor-pointer"
            >
              <Crosshair className="w-4 h-4" />
              {"Start pointing warm-up"}
            </button>
          </div>
        </section>
      )}

      {/* Phase: Active 1A Canvas */}
      {phase === "active_1a" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[var(--sm-sage)]">
                Part 1A · Stratified ISO 9241-411 Fitts Ring
              </div>
              <p
                className={`text-sm font-medium mt-0.5 ${
                  fittsWarn ? "text-[var(--sm-ochre)]" : "text-[var(--sm-ink)]"
                }`}
              >
                {fittsMessage}
              </p>
            </div>
            <div className="flex items-center gap-4 font-mono tabular-nums text-xs text-[var(--sm-ink-secondary)]">
              <span>
                Valid <strong className="text-[var(--sm-ink)]">{validCompleted} / 40</strong>
              </span>
              {requeueCount > 0 && (
                <span className="text-[var(--sm-ochre)]">Re-queued {requeueCount}</span>
              )}
            </div>
          </div>

          {/* Progress hairline */}
          <div className="h-1.5 w-full rounded-full bg-[var(--sm-muted)] overflow-hidden">
            <div
              className="h-full bg-[var(--sm-forest)] transition-[width] duration-150"
              style={{ width: `${(validCompleted / 40) * 100}%` }}
            />
          </div>

          {/* 880 x 520 Dynamic Retina Canvas Container */}
          <div ref={wrapperRef} className="w-full flex justify-center">
            <canvas
              ref={canvasRef}
              onPointerMove={handleCanvasPointerMove}
              onPointerDown={handleCanvasPointerDown}
              style={{
                aspectRatio: "880 / 520",
                width: "100%",
                maxWidth: "880px",
              }}
              className="rounded-lg border border-[var(--sm-border)] cursor-crosshair touch-none select-none"
            />
          </div>
        </section>
      )}

      {/* Phase: Intro 1B */}
      {phase === "intro_1b" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6 max-w-3xl mx-auto">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Part 1 · Typing warm-up · about 20 seconds
            </div>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)]">
              Typing warm-up (18 seconds)
            </h2>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              Next, copy a short lowercase sentence at your natural, comfortable typing pace. The 18-second timer
              begins automatically on your first keypress. If you finish at least 85% of the sentence early, you may
              press <kbd className="px-1.5 py-0.5 rounded border border-[var(--sm-border)] bg-[var(--sm-canvas)] font-mono text-xs">Enter</kbd> to complete immediately.
            </p>
          </div>

          <p className="text-sm text-[var(--sm-ink)]">
            Nobody is expected to finish the whole sentence in 18 seconds. Just type at a comfortable, everyday pace.
          </p>
          <p className="text-sm text-[var(--sm-ink-secondary)]">
            It is completely okay if the timer runs out. Anything you have typed is saved automatically.
          </p>
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={startPart1B}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 cursor-pointer"
            >
              <Keyboard className="w-4 h-4" />
              Start typing warm-up
            </button>
          </div>
        </section>
      )}

      {/* Phase: Active 1B Typing */}
      {phase === "active_1b" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6 max-w-3xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[var(--sm-sage)]">
                Part 1B · 28-Word Typing Covariate (Paste Disabled)
              </div>
              <h2 className="font-editorial text-xl font-semibold text-[var(--sm-ink)]">
                Type the passage below steadily and accurately
              </h2>
            </div>

            <div className="text-right font-mono tabular-nums">
              <div
                className={`text-2xl font-semibold ${
                  remainingMs <= 4000 ? "text-[var(--sm-terracotta)]" : "text-[var(--sm-forest)]"
                }`}
              >
                {(remainingMs / 1000).toFixed(1)}s
              </div>
              <div className="text-[11px] text-[var(--sm-ink-secondary)]">
                {typingStarted ? "Timer active" : "Starts on first key"}
              </div>
            </div>
          </div>

          {/* Target passage display (non-selectable) */}
          <div className="p-5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-base sm:text-lg leading-relaxed text-[var(--sm-ink)] select-none font-editorial">
            {TYPING_COVARIATE_PASSAGE}
          </div>

          <RecallInput
            multiline
            rows={4}
            autoFocus
            value={typedText}
            onChange={handleTypingChange}
            onKeyDown={handleTypingKeyDown}
            placeholder="Start typing the passage above..."
            ariaLabel="Typing covariate passage input"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--sm-ink-secondary)] font-mono tabular-nums">
            <span>
              Characters typed: {typedText.trim().length} / {TYPING_COVARIATE_PASSAGE.length}
            </span>
            {typedText.trim().length >= minEarlyChars ? (
              <button
                type="button"
                onClick={() => finalizeTyping(true)}
                className="px-4 py-2 rounded-lg text-xs font-sans font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 cursor-pointer"
              >
                Press Enter or Click to Submit Early
              </button>
            ) : (
              <span>Early Enter unlocks at {minEarlyChars} chars (85%)</span>
            )}
          </div>
        </section>
      )}

      {/* Phase: Complete Stage 1 */}
      {phase === "complete" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6 max-w-2xl mx-auto">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-[var(--sm-sage)] shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--sm-sage)]">Stage 1 Complete</div>
              <h2 className="font-editorial text-2xl font-semibold text-[var(--sm-ink)]">
                Motor &amp; Typing Baseline Calibrated
              </h2>
              <p className="text-sm text-[var(--sm-ink-secondary)] leading-relaxed">
                Both pointing kinematics and typing fluency have been recorded. Your timing profile will
                automatically anchor downstream memory and reasoning stages.
              </p>
            </div>
          </div>

          {typingScore && (
            <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-xs text-[var(--sm-ink-secondary)] flex flex-wrap gap-x-6 gap-y-2 font-mono tabular-nums">
              <span>Pointing trials: 40 valid</span>
              <span>Typing window: {(typingScore.active_elapsed_ms / 1000).toFixed(1)}s</span>
              <span>Next: Stage 2 (Continuous CVLT Retention Zone begins)</span>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={onCompleteStage}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 cursor-pointer"
            >
              Continue to Stage 2
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
