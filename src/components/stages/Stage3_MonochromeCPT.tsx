import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildCptSchedule,
  CPT_GO_SHAPES,
  CPT_NOGO_SHAPES,
  CPT_SHAPE_DURATION_MS,
  CPT_SHAPE_VERTICES,
  drawCptPolygon,
  type CptScheduledTrial,
  type CptShapeId,
} from "../../data/nonVerbalBank";
import { TrajectoryRecorder } from "../../engine/kinematics";
import {
  LOGICAL_H,
  LOGICAL_W,
  setupRetinaCanvas,
  useInputArmingDelay,
  type RetinaCanvasController,
} from "../../engine/timingLoop";
import type { StageProps, TrialRecord } from "../../types/telemetry";
import { ArrowRight, FastForward, PauseCircle, Play } from "lucide-react";

const CENTER_X = 440;
const CENTER_Y = 260;
const SPILLOVER_WINDOW_MS = 120;
const INTERRUPT_BUFFER_MS = 250;
const INTERRUPT_DURATION_MS = 20000;
const DISENGAGEMENT_OMISSION_LIMIT = 8;

type Stage3Phase =
  | "intro"
  | "active_cpt"
  | "interrupt_buffer"
  | "interrupt_motor"
  | "paused_inactivity";

interface RuntimeCptRecord {
  trial: CptScheduledTrial;
  onsetPerfMs: number;
  responsePerfMs?: number;
  rtMs?: number;
  osRtMs?: number;
  responded: boolean;
  correct: number; // 1 or 0
  lateSpillover: boolean;
  fastGuessFlag: boolean;
  disengagementOmission: boolean;
}

interface DriftingRing {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  spawnPerfMs: number;
}

function computeExGaussianMoM(rts: number[]): { mu_ms: number; sigma_ms: number; tau_ms: number } {
  const valid = rts.filter((v) => Number.isFinite(v) && v > 0);
  const n = valid.length;
  if (n < 3) {
    const m = n > 0 ? valid.reduce((a, b) => a + b, 0) / n : 0;
    return { mu_ms: Number(m.toFixed(1)), sigma_ms: 0, tau_ms: 0 };
  }
  const mean = valid.reduce((a, b) => a + b, 0) / n;
  const m2 = valid.reduce((a, v) => a + (v - mean) ** 2, 0) / n;
  const sd = Math.sqrt(Math.max(1e-6, m2));
  const m3 = valid.reduce((a, v) => a + (v - mean) ** 3, 0) / n;
  const skew = m3 / (sd * sd * sd);

  // Method-of-moments Ex-Gaussian decomposition (clamped safely for near-symmetric/neg-skew RT sets)
  const tau = skew > 0.02 ? Math.min(sd * 0.95, sd * Math.cbrt(skew / 2)) : 0;
  const sigma = Math.sqrt(Math.max(1, sd * sd - tau * tau));
  const mu = Math.max(80, mean - tau);

  return {
    mu_ms: Number(mu.toFixed(1)),
    sigma_ms: Number(sigma.toFixed(1)),
    tau_ms: Number(tau.toFixed(1)),
  };
}

const ShapePreviewSvg: React.FC<{ shapeId: CptShapeId; strokeClass: string }> = ({
  shapeId,
  strokeClass,
}) => {
  const pts = CPT_SHAPE_VERTICES[shapeId]
    .map((p) => `${(p.x * 0.55 + 50).toFixed(1)},${(p.y * 0.55 + 50).toFixed(1)}`)
    .join(" ");
  return (
    <svg viewBox="0 0 100 100" className="w-12 h-12 shrink-0" aria-hidden="true">
      <polygon
        points={pts}
        fill="none"
        strokeWidth="3.5"
        strokeLinejoin="miter"
        className={strokeClass}
      />
    </svg>
  );
};

export const Stage3_MonochromeCPT: React.FC<StageProps> = ({
  payload,
  onSaveStageTrials,
  onCompleteStage,
  coachMode = false,
}) => {
  const entryArmed = useInputArmingDelay(450);

  const schedule = useMemo(
    () => buildCptSchedule(payload.meta.counterbalance_seed),
    [payload.meta.counterbalance_seed]
  );

  const [phase, setPhase] = useState<Stage3Phase>("intro");
  const [progressTrial, setProgressTrial] = useState(0);
  const [currentSubBlock, setCurrentSubBlock] = useState(0);
  const [interruptNumber, setInterruptNumber] = useState<1 | 2>(1);

  const phaseRef = useRef<Stage3Phase>("intro");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<RetinaCanvasController | null>(null);

  // CPT timing & state machine refs
  const scheduleIdxRef = useRef<number>(0);
  const trialOnsetPerfRef = useRef<number>(0);
  const runtimeRecordsRef = useRef<Array<RuntimeCptRecord | null>>([]);
  const consecutiveGoOmissionsRef = useRef<number>(0);
  const finalizedRef = useRef<boolean>(false);

  // Interruption buffer & motor override refs
  const bufferStartPerfRef = useRef<number>(0);
  const pendingInterruptNumRef = useRef<1 | 2>(1);
  const interruptStartPerfRef = useRef<number>(0);
  const interruptRingsRef = useRef<DriftingRing[]>([]);
  const nextRingIdRef = useRef<number>(1);
  const draggingRingIdRef = useRef<number | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const dragStartPerfRef = useRef<number>(0);
  const dragRecorderRef = useRef<TrajectoryRecorder>(new TrajectoryRecorder());
  const interruptRowsRef = useRef<TrialRecord[]>([]);
  const interruptAlignCountRef = useRef<number>(0);

  const setPhaseSynced = useCallback((next: Stage3Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const spawnDriftingRing = useCallback((nowPerf: number): DriftingRing => {
    const id = nextRingIdRef.current++;
    const angle = ((id * 137.5) % 360) * (Math.PI / 180);
    const dist = 175 + ((id * 29) % 55);
    const speed = 0.055 + ((id * 11) % 3) * 0.015; // px per ms
    const vAngle = angle + Math.PI / 2 + ((id % 2 === 0 ? 1 : -1) * 0.35);
    return {
      id,
      x: Math.max(70, Math.min(LOGICAL_W - 70, CENTER_X + Math.cos(angle) * dist)),
      y: Math.max(70, Math.min(LOGICAL_H - 70, CENTER_Y + Math.sin(angle) * dist)),
      vx: Math.cos(vAngle) * speed,
      vy: Math.sin(vAngle) * speed,
      radius: 26,
      spawnPerfMs: nowPerf,
    };
  }, []);

  const beginMotorInterruption = useCallback(
    (which: 1 | 2, nowPerf: number) => {
      pendingInterruptNumRef.current = which;
      setInterruptNumber(which);
      interruptStartPerfRef.current = nowPerf;
      draggingRingIdRef.current = null;
      interruptRingsRef.current = [
        spawnDriftingRing(nowPerf),
        spawnDriftingRing(nowPerf),
        spawnDriftingRing(nowPerf),
        spawnDriftingRing(nowPerf),
      ];
      setPhaseSynced("interrupt_motor");
    },
    [setPhaseSynced, spawnDriftingRing]
  );

  const finalizeAndCompleteStage3 = useCallback(() => {
    if (finalizedRef.current) return;
    finalizedRef.current = true;

    const recs = runtimeRecordsRef.current.filter((r): r is RuntimeCptRecord => r !== null);

    // Final post-pass for post_error_trial & isolated_censored_lapse
    const trialRows: TrialRecord[] = recs.map((rec, idx) => {
      const prev = idx > 0 ? recs[idx - 1] : null;
      const postError = prev ? prev.correct === 0 : false;
      const isIsolatedCensoredLapse =
        !rec.trial.isBurnIn && rec.trial.isGo && !rec.responded && !rec.disengagementOmission;

      return {
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 3,
        paradigm: "CPT_TRIAL",
        block: rec.trial.subBlock,
        trial_index: rec.trial.scheduleIndex + 1,
        presentation_pos: rec.trial.scoredTrialIndex ?? undefined,
        go_run_length: rec.trial.goRunLength,
        isi_regime: rec.trial.isiRegime,
        censoring_horizon_ms: rec.trial.censoringHorizonMs,
        isolated_censored_lapse: isIsolatedCensoredLapse,
        post_interruption_lag_index: rec.trial.postInterruptionLagIndex,
        stimulus_id: rec.trial.shapeId,
        condition: rec.trial.isGo ? "GO_QUAD" : "NOGO_TRI",
        is_burn_in: rec.trial.isBurnIn,
        post_error_trial: postError,
        late_spillover: rec.lateSpillover,
        onset_perf_ms: Number(rec.onsetPerfMs.toFixed(2)),
        response_perf_ms: rec.responsePerfMs,
        rt_ms: rec.rtMs,
        os_rt_ms: rec.osRtMs,
        response_value: rec.responded ? "SPACE" : "NONE",
        correct: rec.correct,
        fast_guess_flag: rec.fastGuessFlag,
        timeout_flag: !rec.responded && rec.trial.isGo,
      };
    });

    // Compute CPT_SUMMARY diagnostics on scored trials
    const scored = recs.filter((r) => !r.trial.isBurnIn);
    const fastNoGo = scored.filter((r) => !r.trial.isGo && r.trial.isiRegime === "FAST");
    const slowNoGo = scored.filter((r) => !r.trial.isGo && r.trial.isiRegime === "SLOW");
    const fastGo = scored.filter((r) => r.trial.isGo && r.trial.isiRegime === "FAST");
    const slowGo = scored.filter((r) => r.trial.isGo && r.trial.isiRegime === "SLOW");

    const rateErr = (arr: RuntimeCptRecord[]) =>
      arr.length > 0 ? Number((arr.filter((r) => r.correct === 0).length / arr.length).toFixed(4)) : 0;

    const validGoRts = scored
      .filter((r) => r.trial.isGo && r.correct === 1 && typeof r.rtMs === "number")
      .map((r) => r.rtMs as number);
    const fastGoRts = fastGo
      .filter((r) => r.correct === 1 && typeof r.rtMs === "number")
      .map((r) => r.rtMs as number);
    const slowGoRts = slowGo
      .filter((r) => r.correct === 1 && typeof r.rtMs === "number")
      .map((r) => r.rtMs as number);

    // Post-error slowing on Go trials
    const postErrGoRts: number[] = [];
    const postCorrGoRts: number[] = [];
    for (let i = 1; i < recs.length; i++) {
      const r = recs[i];
      if (r.trial.isBurnIn || !r.trial.isGo || r.correct !== 1 || typeof r.rtMs !== "number") {
        continue;
      }
      if (recs[i - 1].correct === 0) postErrGoRts.push(r.rtMs);
      else postCorrGoRts.push(r.rtMs);
    }
    const meanArr = (a: number[]) => (a.length > 0 ? a.reduce((s, v) => s + v, 0) / a.length : 0);
    const postErrorSlowingMs =
      postErrGoRts.length > 0 && postCorrGoRts.length > 0
        ? Number((meanArr(postErrGoRts) - meanArr(postCorrGoRts)).toFixed(1))
        : 0;

    // Post-interruption lag +1..+4 RT delta vs baseline Go RT
    const baselineGoRts = scored
      .filter(
        (r) =>
          r.trial.isGo &&
          r.correct === 1 &&
          typeof r.rtMs === "number" &&
          r.trial.postInterruptionLagIndex === undefined
      )
      .map((r) => r.rtMs as number);
    const baseMeanGoRt = meanArr(baselineGoRts);

    const lagDeltas: Record<string, number | null> = {};
    for (const lag of [1, 2, 3, 4] as const) {
      const lagRts = scored
        .filter(
          (r) =>
            r.trial.isGo &&
            r.correct === 1 &&
            typeof r.rtMs === "number" &&
            r.trial.postInterruptionLagIndex === lag
        )
        .map((r) => r.rtMs as number);
      lagDeltas[`lag_${lag}_delta_ms`] =
        lagRts.length > 0 && baseMeanGoRt > 0
          ? Number((meanArr(lagRts) - baseMeanGoRt).toFixed(1))
          : null;
    }

    const exgAll = computeExGaussianMoM(validGoRts);
    const exgFast = computeExGaussianMoM(fastGoRts);
    const exgSlow = computeExGaussianMoM(slowGoRts);

    const summaryRow: TrialRecord = {
      session_uid: payload.meta.session_uid,
      study_code: payload.intake.study_code,
      counterbalance_seed: payload.meta.counterbalance_seed,
      is_synthetic: false,
      stage_id: 3,
      paradigm: "CPT_SUMMARY",
      block: "ALL",
      trial_index: 1,
      rt_ms: Number(meanArr(validGoRts).toFixed(1)),
      correct: scored.filter((r) => r.correct === 1).length,
      extra_json: JSON.stringify({
        scored_trials: scored.length,
        fast_commission_rate: rateErr(fastNoGo),
        slow_commission_rate: rateErr(slowNoGo),
        fast_omission_rate: rateErr(fastGo),
        slow_omission_rate: rateErr(slowGo),
        late_spillover_rescues: scored.filter((r) => r.lateSpillover).length,
        isolated_censored_lapses: scored.filter(
          (r) => r.trial.isGo && !r.responded && !r.disengagementOmission
        ).length,
        post_error_slowing_ms: postErrorSlowingMs,
        post_interruption_lag_deltas: lagDeltas,
        ex_gaussian_all: exgAll,
        ex_gaussian_fast: exgFast,
        ex_gaussian_slow: exgSlow,
        interrupt_rings_aligned: interruptRowsRef.current.length,
      }),
    };

    onSaveStageTrials(3, "CPT_TRIAL", trialRows);
    onSaveStageTrials(3, "CPT_INTERRUPT_MOTOR", interruptRowsRef.current);
    onSaveStageTrials(3, "CPT_SUMMARY", [summaryRow]);
    onCompleteStage();
  }, [
    onCompleteStage,
    onSaveStageTrials,
    payload.intake.study_code,
    payload.meta.counterbalance_seed,
    payload.meta.session_uid,
  ]);

  const startTrialAtIndex = useCallback(
    (idx: number, nowPerf: number) => {
      if (idx >= schedule.length) {
        finalizeAndCompleteStage3();
        return;
      }
      scheduleIdxRef.current = idx;
      trialOnsetPerfRef.current = nowPerf;
      const tr = schedule[idx];
      runtimeRecordsRef.current[idx] = {
        trial: tr,
        onsetPerfMs: nowPerf,
        responded: false,
        correct: tr.isGo ? 0 : 1,
        lateSpillover: false,
        fastGuessFlag: false,
        disengagementOmission: false,
      };
      setProgressTrial(tr.scoredTrialIndex ?? 0);
      setCurrentSubBlock(tr.subBlock);
      setPhaseSynced("active_cpt");
    },
    [finalizeAndCompleteStage3, schedule, setPhaseSynced]
  );

  const handleBeginCpt = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    runtimeRecordsRef.current = new Array(schedule.length).fill(null);
    interruptRowsRef.current = [];
    interruptAlignCountRef.current = 0;
    consecutiveGoOmissionsRef.current = 0;
    finalizedRef.current = false;
    startTrialAtIndex(0, performance.now());
    window.setTimeout(() => {
      wrapperRef.current?.focus({ preventScroll: true });
    }, 10);
  };

  // Spacebar listener implementing the Go-Gated 120ms Physiological Spillover State Machine
  useEffect(() => {
    if (phase !== "active_cpt" && phase !== "interrupt_buffer") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
      } else {
        return;
      }
      if (e.repeat) return;

      const now = performance.now();
      const idx = scheduleIdxRef.current;

      if (phaseRef.current === "interrupt_buffer") {
        // Catch [0, 120ms) late spillover press for Trial 48 / 144 during 250ms blank fixation buffer
        const dtBuf = now - bufferStartPerfRef.current;
        const prevRec = runtimeRecordsRef.current[idx];
        if (dtBuf < SPILLOVER_WINDOW_MS && prevRec && prevRec.trial.isGo && !prevRec.responded) {
          const rtMs = Number((now - prevRec.onsetPerfMs).toFixed(2));
          const rawOs =
            typeof e.timeStamp === "number" && Number.isFinite(e.timeStamp)
              ? e.timeStamp - prevRec.onsetPerfMs
              : NaN;
          prevRec.responded = true;
          prevRec.rtMs = rtMs;
          prevRec.osRtMs =
            Number.isFinite(rawOs) && rawOs >= 0 && Math.abs(rawOs - rtMs) < 5000
              ? Number(rawOs.toFixed(2))
              : undefined;
          prevRec.responsePerfMs = Number(now.toFixed(2));
          prevRec.lateSpillover = true;
          prevRec.correct = 1;
          consecutiveGoOmissionsRef.current = 0;
        }
        return;
      }

      const currRec = runtimeRecordsRef.current[idx];
      if (!currRec) return;

      const dt = now - currRec.onsetPerfMs;
      const computeOsRt = (onset: number, rtRef: number) => {
        const raw =
          typeof e.timeStamp === "number" && Number.isFinite(e.timeStamp)
            ? e.timeStamp - onset
            : NaN;
        return Number.isFinite(raw) && raw >= 0 && Math.abs(raw - rtRef) < 5000
          ? Number(raw.toFixed(2))
          : undefined;
      };

      if (dt < SPILLOVER_WINDOW_MS) {
        const prevRec = idx > 0 ? runtimeRecordsRef.current[idx - 1] : null;
        if (prevRec && prevRec.trial.isGo && !prevRec.responded) {
          // Attribute press to previous Go trial as physiological late spillover, keeping currentTrial open!
          const prevRt = Number((now - prevRec.onsetPerfMs).toFixed(2));
          prevRec.responded = true;
          prevRec.rtMs = prevRt;
          prevRec.osRtMs = computeOsRt(prevRec.onsetPerfMs, prevRt);
          prevRec.responsePerfMs = Number(now.toFixed(2));
          prevRec.lateSpillover = true;
          prevRec.correct = 1;
          consecutiveGoOmissionsRef.current = 0;
        } else if (!currRec.responded) {
          const currRt = Number(Math.max(0, dt).toFixed(2));
          currRec.responded = true;
          currRec.fastGuessFlag = true;
          currRec.rtMs = currRt;
          currRec.osRtMs = computeOsRt(currRec.onsetPerfMs, currRt);
          currRec.responsePerfMs = Number(now.toFixed(2));
          currRec.correct = currRec.trial.isGo ? 1 : 0;
          if (currRec.trial.isGo) consecutiveGoOmissionsRef.current = 0;
        }
      } else if (!currRec.responded) {
        const currRt = Number(dt.toFixed(2));
        currRec.responded = true;
        currRec.rtMs = currRt;
        currRec.osRtMs = computeOsRt(currRec.onsetPerfMs, currRt);
        currRec.responsePerfMs = Number(now.toFixed(2));
        currRec.correct = currRec.trial.isGo ? 1 : 0;
        if (currRec.trial.isGo) consecutiveGoOmissionsRef.current = 0;
      }
    };

    window.addEventListener("keydown", handleKeyDown, { passive: false });
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [phase]);

  // Retina canvas initialization & requestAnimationFrame render + timing loop
  useEffect(() => {
    if (phase === "intro") return;
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;

    const ctrl = setupRetinaCanvas(canvas, wrapper);
    controllerRef.current = ctrl;

    let rafId: number | null = null;
    let prevFramePerf = performance.now();

    const frame = (nowPerf: number) => {
      const frameDt = Math.min(50, Math.max(0, nowPerf - prevFramePerf));
      prevFramePerf = nowPerf;
      const isDark = document.documentElement.classList.contains("dark");
      const { ctx } = ctrl;

      // Clean monochrome Archival Parchment / Dark Forest canvas (zero English text!)
      ctx.fillStyle = isDark ? "#19221F" : "#F9F6EE";
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

      const inkColor = isDark ? "#EAE5D7" : "#1D2622";
      const mutedColor = isDark ? "rgba(234,229,215,0.28)" : "rgba(29,38,34,0.26)";
      const accentColor = isDark ? "#5BA386" : "#1B3B2F";
      const ochreColor = isDark ? "#D69B4F" : "#9C6324";

      const curPhase = phaseRef.current;

      if (curPhase === "active_cpt") {
        const idx = scheduleIdxRef.current;
        const currRec = runtimeRecordsRef.current[idx];
        if (currRec) {
          const elapsed = nowPerf - currRec.onsetPerfMs;
          if (elapsed >= currRec.trial.soaMs) {
            // Trial SOA finished
            if (currRec.trial.isGo && !currRec.responded) {
              consecutiveGoOmissionsRef.current += 1;
            } else if (currRec.trial.isGo && currRec.responded) {
              consecutiveGoOmissionsRef.current = 0;
            }

            if (consecutiveGoOmissionsRef.current >= DISENGAGEMENT_OMISSION_LIMIT) {
              // Tag recent missed Go streak as disengagement and pause cleanly
              let back = idx;
              let tagged = 0;
              while (back >= 0 && tagged < DISENGAGEMENT_OMISSION_LIMIT) {
                const r = runtimeRecordsRef.current[back];
                if (r && r.trial.isGo && !r.responded) {
                  r.disengagementOmission = true;
                  tagged += 1;
                }
                back -= 1;
              }
              setPhaseSynced("paused_inactivity");
            } else if (currRec.trial.triggersInterruptionAfter !== null) {
              // Hold 250ms blank fixation buffer before launching 20s spatial-motor override
              pendingInterruptNumRef.current = currRec.trial.triggersInterruptionAfter;
              bufferStartPerfRef.current = nowPerf;
              setPhaseSynced("interrupt_buffer");
            } else {
              startTrialAtIndex(idx + 1, nowPerf);
            }
          } else if (elapsed < CPT_SHAPE_DURATION_MS) {
            drawCptPolygon(
              ctx,
              currRec.trial.shapeId,
              CENTER_X + currRec.trial.jitterX,
              CENTER_Y + currRec.trial.jitterY,
              inkColor
            );
          } else {
            // Central fixation dot during ISI
            ctx.beginPath();
            ctx.arc(CENTER_X, CENTER_Y, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = mutedColor;
            ctx.fill();
          }
        }
      } else if (curPhase === "interrupt_buffer") {
        // 250ms blank fixation buffer
        ctx.beginPath();
        ctx.arc(CENTER_X, CENTER_Y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = mutedColor;
        ctx.fill();

        if (nowPerf - bufferStartPerfRef.current >= INTERRUPT_BUFFER_MS) {
          beginMotorInterruption(pendingInterruptNumRef.current, nowPerf);
        }
      } else if (curPhase === "interrupt_motor") {
        const elapsedInt = nowPerf - interruptStartPerfRef.current;
        if (elapsedInt >= INTERRUPT_DURATION_MS) {
          // Snap directly back to Spacebar CPT on Trial 49 / 145
          draggingRingIdRef.current = null;
          startTrialAtIndex(scheduleIdxRef.current + 1, nowPerf);
        } else {
          // Non-verbal 20s radial timer ring around central bullseye crosshair
          const fracRem = Math.max(0, 1 - elapsedInt / INTERRUPT_DURATION_MS);

          // Center bullseye target crosshair
          ctx.strokeStyle = mutedColor;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(CENTER_X - 42, CENTER_Y);
          ctx.lineTo(CENTER_X + 42, CENTER_Y);
          ctx.moveTo(CENTER_X, CENTER_Y - 42);
          ctx.lineTo(CENTER_X, CENTER_Y + 42);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(CENTER_X, CENTER_Y, 32, 0, Math.PI * 2);
          ctx.strokeStyle = mutedColor;
          ctx.lineWidth = 2;
          ctx.stroke();

          // Countdown arc
          ctx.beginPath();
          ctx.arc(
            CENTER_X,
            CENTER_Y,
            32,
            -Math.PI / 2,
            -Math.PI / 2 + Math.PI * 2 * fracRem
          );
          ctx.strokeStyle = accentColor;
          ctx.lineWidth = 3.5;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(CENTER_X, CENTER_Y, 10, 0, Math.PI * 2);
          ctx.strokeStyle = accentColor;
          ctx.lineWidth = 1.8;
          ctx.stroke();

          // Update & draw 4 drifting concentric rings (zero words!)
          for (const ring of interruptRingsRef.current) {
            const isDragged = draggingRingIdRef.current === ring.id;
            if (!isDragged) {
              ring.x += ring.vx * frameDt;
              ring.y += ring.vy * frameDt;
              if (ring.x < 55 || ring.x > LOGICAL_W - 55) ring.vx *= -1;
              if (ring.y < 55 || ring.y > LOGICAL_H - 55) ring.vy *= -1;
              ring.x = Math.max(55, Math.min(LOGICAL_W - 55, ring.x));
              ring.y = Math.max(55, Math.min(LOGICAL_H - 55, ring.y));
            }

            // Concentric geometric ring
            ctx.beginPath();
            ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2);
            ctx.strokeStyle = isDragged ? accentColor : ochreColor;
            ctx.lineWidth = isDragged ? 3.2 : 2.4;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(ring.x, ring.y, ring.radius * 0.56, 0, Math.PI * 2);
            ctx.strokeStyle = isDragged ? accentColor : inkColor;
            ctx.lineWidth = 1.6;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(ring.x, ring.y, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = isDragged ? accentColor : ochreColor;
            ctx.fill();
          }
        }
      } else if (curPhase === "paused_inactivity") {
        ctx.beginPath();
        ctx.arc(CENTER_X, CENTER_Y, 4, 0, Math.PI * 2);
        ctx.fillStyle = mutedColor;
        ctx.fill();
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      ctrl.destroy();
      controllerRef.current = null;
    };
  }, [phase, beginMotorInterruption, setPhaseSynced, startTrialAtIndex]);

  // Pointer handlers for 20-second Non-Verbal Ring-Alignment Interruption
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phaseRef.current !== "interrupt_motor") return;
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const pt = ctrl.clientToLogical(e.clientX, e.clientY);

    for (let i = interruptRingsRef.current.length - 1; i >= 0; i--) {
      const ring = interruptRingsRef.current[i];
      if (Math.hypot(pt.x - ring.x, pt.y - ring.y) <= ring.radius + 10) {
        draggingRingIdRef.current = ring.id;
        dragOffsetRef.current = { dx: ring.x - pt.x, dy: ring.y - pt.y };
        dragStartPerfRef.current = performance.now();
        dragRecorderRef.current.start(ring.x, ring.y, dragStartPerfRef.current);
        e.currentTarget.setPointerCapture(e.pointerId);
        break;
      }
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phaseRef.current !== "interrupt_motor" || draggingRingIdRef.current === null) return;
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const pt = ctrl.clientToLogical(e.clientX, e.clientY);
    const ring = interruptRingsRef.current.find((r) => r.id === draggingRingIdRef.current);
    if (!ring) return;

    ring.x = Math.max(35, Math.min(LOGICAL_W - 35, pt.x + dragOffsetRef.current.dx));
    ring.y = Math.max(35, Math.min(LOGICAL_H - 35, pt.y + dragOffsetRef.current.dy));
    const now = performance.now();
    dragRecorderRef.current.push(ring.x, ring.y, now);

    // Check snap lock onto center bullseye crosshair (<= 18 px)
    if (Math.hypot(ring.x - CENTER_X, ring.y - CENTER_Y) <= 18) {
      const kin = dragRecorderRef.current.compute(
        CENTER_X,
        CENTER_Y,
        payload.motor_baseline.baseline_md_over_d
      );
      interruptAlignCountRef.current += 1;
      interruptRowsRef.current.push({
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 3,
        paradigm: "CPT_INTERRUPT_MOTOR",
        block: `INTERRUPT_${pendingInterruptNumRef.current}`,
        trial_index: interruptAlignCountRef.current,
        onset_perf_ms: Number(dragStartPerfRef.current.toFixed(2)),
        response_perf_ms: Number(now.toFixed(2)),
        rt_ms: Math.max(0, Math.round(now - dragStartPerfRef.current)),
        correct: 1,
        md_px: kin.md_px,
        md_over_chord: kin.md_over_chord,
        normalized_md_ratio: kin.normalized_md_ratio,
        auc_px_ms: kin.auc_px_ms,
        x_flips: kin.x_flips,
      });

      // Respawn fresh drifting ring so 4 rings stay continuously active during the 20s window
      interruptRingsRef.current = interruptRingsRef.current.filter((r) => r.id !== ring.id);
      interruptRingsRef.current.push(spawnDriftingRing(now));
      draggingRingIdRef.current = null;
    }
  };

  const handleCanvasPointerUp = () => {
    draggingRingIdRef.current = null;
  };

  const handleResumeFromPause = () => {
    consecutiveGoOmissionsRef.current = 0;
    startTrialAtIndex(scheduleIdxRef.current + 1, performance.now());
    wrapperRef.current?.focus({ preventScroll: true });
  };

  // Coach Mode Fast-Forward CPT Sub-Block helper
  const handleCoachFastForwardSubBlock = () => {
    const now = performance.now();
    if (phaseRef.current === "interrupt_motor" || phaseRef.current === "interrupt_buffer") {
      draggingRingIdRef.current = null;
      startTrialAtIndex(scheduleIdxRef.current + 1, now);
      return;
    }

    const startIdx = scheduleIdxRef.current;
    const curSub = schedule[startIdx]?.subBlock ?? 0;
    let idx = startIdx;
    while (idx < schedule.length && schedule[idx].subBlock === curSub) {
      const tr = schedule[idx];
      if (!runtimeRecordsRef.current[idx] || idx === startIdx) {
        const simRt = tr.isGo ? 410 + (idx % 7) * 35 : undefined;
        runtimeRecordsRef.current[idx] = {
          trial: tr,
          onsetPerfMs: now - (200 - idx),
          responsePerfMs: simRt ? now - (200 - idx) + simRt : undefined,
          rtMs: simRt,
          osRtMs: simRt,
          responded: tr.isGo,
          correct: 1,
          lateSpillover: false,
          fastGuessFlag: false,
          disengagementOmission: false,
        };
      }
      if (tr.triggersInterruptionAfter !== null) {
        scheduleIdxRef.current = idx;
        beginMotorInterruption(tr.triggersInterruptionAfter, now);
        return;
      }
      idx += 1;
    }
    startTrialAtIndex(idx, now);
  };

  return (
    <div className="space-y-6">
      {phase === "intro" && (
        <section className="max-w-3xl mx-auto rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Stage 3 of 9 · Non-Verbal Sustained Attention &amp; Interruption Recovery · ~6.4 min
            </div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)] leading-tight text-balance">
              Continuous Performance &amp; Spatial Recovery
            </h1>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              Press <kbd className="px-2 py-0.5 rounded border border-[var(--sm-border)] bg-[var(--sm-canvas)] font-mono text-xs font-semibold text-[var(--sm-ink)]">SPACEBAR</kbd>{" "}
              immediately for any <strong>4-SIDED SHAPE</strong>. Do <strong>NOT</strong> press for any{" "}
              <strong>3-SIDED TRIANGLE</strong>.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-lg border border-[var(--sm-sage)]/45 bg-[var(--sm-canvas)] space-y-3">
              <div className="text-xs font-semibold text-[var(--sm-sage)]">
                PRESS SPACEBAR — Any 4-Sided Shape (75%)
              </div>
              <div className="flex items-center justify-around py-1">
                {CPT_GO_SHAPES.map((id) => (
                  <ShapePreviewSvg
                    key={id}
                    shapeId={id}
                    strokeClass="stroke-[var(--sm-ink)]"
                  />
                ))}
              </div>
            </div>

            <div className="p-4 rounded-lg border border-[var(--sm-terracotta)]/45 bg-[var(--sm-canvas)] space-y-3">
              <div className="text-xs font-semibold text-[var(--sm-terracotta)]">
                DO NOT PRESS — Any 3-Sided Triangle (25%)
              </div>
              <div className="flex items-center justify-around py-1">
                {CPT_NOGO_SHAPES.map((id) => (
                  <ShapePreviewSvg
                    key={id}
                    shapeId={id}
                    strokeClass="stroke-[var(--sm-terracotta)]"
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-xs sm:text-sm text-[var(--sm-ink-secondary)] leading-relaxed">
            Twice during the block, drifting geometric rings will appear briefly for 20 seconds—drag them with your
            pointer onto the center crosshair bullseye, then return immediately to Spacebar monitoring when shapes
            resume.
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!entryArmed}
              onClick={handleBeginCpt}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {entryArmed ? "Begin Continuous Performance Block" : "Arming Controls..."}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {phase !== "intro" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]">
              {phase === "interrupt_motor"
                ? `Spatial Override ${interruptNumber} / 2`
                : `Sub-Block ${currentSubBlock} / 8 · ${progressTrial} / 192`}
            </div>

            {coachMode && (
              <button
                type="button"
                onClick={handleCoachFastForwardSubBlock}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-[var(--sm-ochre)]/50 bg-[var(--sm-canvas)] text-[var(--sm-ochre)] hover:bg-[var(--sm-muted)] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                Fast-Forward CPT Sub-Block (Coach)
              </button>
            )}
          </div>

          <div className="h-1 w-full rounded-full bg-[var(--sm-muted)] overflow-hidden">
            <div
              className="h-full bg-[var(--sm-forest)] transition-[width] duration-150"
              style={{ width: `${(progressTrial / 192) * 100}%` }}
            />
          </div>

          {/* 880 x 520 Retina Canvas Arena (zero English words inside active canvas) */}
          <div
            ref={wrapperRef}
            tabIndex={-1}
            className="relative w-full flex justify-center focus:outline-none"
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              style={{
                aspectRatio: "880 / 520",
                width: "100%",
                maxWidth: "880px",
              }}
              className={`rounded-lg border border-[var(--sm-border)] touch-none select-none ${
                phase === "interrupt_motor" ? "cursor-grab active:cursor-grabbing" : "cursor-default"
              }`}
            />

            {/* Clean Auto-Pause Overlay on >= 8 Consecutive Go Omissions */}
            {phase === "paused_inactivity" && (
              <div className="absolute inset-0 rounded-lg bg-[var(--sm-canvas)]/92 backdrop-blur-xs flex items-center justify-center p-6">
                <div className="max-w-md w-full rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 text-center space-y-4">
                  <PauseCircle className="w-9 h-9 text-[var(--sm-ochre)] mx-auto" />
                  <h2 className="font-editorial text-xl font-semibold text-[var(--sm-ink)]">
                    Session Paused
                  </h2>
                  <p className="text-sm text-[var(--sm-ink-secondary)]">
                    No Spacebar input was detected across several consecutive shapes. Rest your hand on the Spacebar
                    and resume when ready.
                  </p>
                  <button
                    type="button"
                    onClick={handleResumeFromPause}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Resume Continuous Performance
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
