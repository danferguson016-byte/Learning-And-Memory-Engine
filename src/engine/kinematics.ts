import { useCallback, useRef, useState } from "react";
import type { FittsTrajectoryPoint } from "../types/telemetry";

export interface TrajectoryKinematics {
  md_px: number;
  md_over_chord: number;
  normalized_md_ratio?: number;
  auc_px_ms: number;
  x_flips: number;
  path_length_px: number;
  chord_length_px: number;
}

/**
 * 2D Trajectory Recorder for Fitts ballistic movements and choice kinematics.
 */
export class TrajectoryRecorder {
  private points: FittsTrajectoryPoint[] = [];
  private startPerfMs = 0;

  public start(x: number, y: number, perfMs = performance.now()): void {
    this.startPerfMs = perfMs;
    this.points = [{ t: 0, x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) }];
  }

  public push(x: number, y: number, perfMs = performance.now()): void {
    const t = Math.max(0, Number((perfMs - this.startPerfMs).toFixed(1)));
    const last = this.points[this.points.length - 1];
    if (last && Math.hypot(x - last.x, y - last.y) < 0.75 && t - last.t < 8) {
      return;
    }
    this.points.push({ t, x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) });
  }

  public getPoints(): FittsTrajectoryPoint[] {
    return this.points;
  }

  public compute(
    endX: number,
    endY: number,
    baselineMdOverD?: number | null
  ): TrajectoryKinematics {
    if (this.points.length < 2) {
      return {
        md_px: 0,
        md_over_chord: 0,
        normalized_md_ratio: baselineMdOverD && baselineMdOverD > 0 ? 0 : undefined,
        auc_px_ms: 0,
        x_flips: 0,
        path_length_px: 0,
        chord_length_px: 0,
      };
    }

    const p0 = this.points[0];
    const pEnd = { x: endX, y: endY };
    const dx = pEnd.x - p0.x;
    const dy = pEnd.y - p0.y;
    const chord = Math.hypot(dx, dy);

    if (chord < 1e-3) {
      return {
        md_px: 0,
        md_over_chord: 0,
        normalized_md_ratio: undefined,
        auc_px_ms: 0,
        x_flips: 0,
        path_length_px: 0,
        chord_length_px: 0,
      };
    }

    // Unit vector along chord and unit normal
    const ux = dx / chord;
    const uy = dy / chord;

    let maxAbsDev = 0;
    let signedMd = 0;
    let aucPxMs = 0;
    let pathLen = 0;
    let xFlips = 0;
    let prevSign = 0;

    for (let i = 0; i < this.points.length; i++) {
      const pt = this.points[i];
      const rx = pt.x - p0.x;
      const ry = pt.y - p0.y;
      // Signed perpendicular distance from straight chord
      const perp = rx * -uy + ry * ux;
      if (Math.abs(perp) > maxAbsDev) {
        maxAbsDev = Math.abs(perp);
        signedMd = perp;
      }

      if (i > 0) {
        const prev = this.points[i - 1];
        const segDx = pt.x - prev.x;
        const segDy = pt.y - prev.y;
        pathLen += Math.hypot(segDx, segDy);

        // Trapezoidal integration of |perpendicular deviation| over dt (px * ms)
        const prevPerp = (prev.x - p0.x) * -uy + (prev.y - p0.y) * ux;
        const dt = Math.max(0, pt.t - prev.t);
        aucPxMs += 0.5 * (Math.abs(prevPerp) + Math.abs(perp)) * dt;

        // Directional flips along primary movement axis (thresholded >= 2px to ignore jitter)
        const projStep = segDx * ux + segDy * uy;
        if (Math.abs(projStep) >= 2.0) {
          const sign = projStep > 0 ? 1 : -1;
          if (prevSign !== 0 && sign !== prevSign) {
            xFlips += 1;
          }
          prevSign = sign;
        }
      }
    }

    const mdOverChord = maxAbsDev / chord;
    const normalizedMdRatio =
      typeof baselineMdOverD === "number" && baselineMdOverD > 1e-4
        ? Number((mdOverChord / baselineMdOverD).toFixed(3))
        : undefined;

    return {
      md_px: Number(signedMd.toFixed(2)),
      md_over_chord: Number(mdOverChord.toFixed(4)),
      normalized_md_ratio: normalizedMdRatio,
      auc_px_ms: Number(aucPxMs.toFixed(1)),
      x_flips: xFlips,
      path_length_px: Number(pathLen.toFixed(1)),
      chord_length_px: Number(chord.toFixed(1)),
    };
  }
}

export type MouseViewZoneId = "stem" | "A" | "B" | "C" | "D";

export interface MouseViewSummary {
  stem_encoding_ms: number;
  choice_deliberation_ms: number;
  first_hovered_option: string | undefined;
  option_dwell_a_ms: number;
  option_dwell_b_ms: number;
  option_dwell_c_ms: number;
  option_dwell_d_ms: number;
  lure_oscillations: number;
  first_pass_wpm: number | undefined;
  reinspection_dwell_ms: number;
  regressive_reinspections: number;
  changed_answer: boolean;
  first_choice_correct: boolean | undefined;
}

export const MOUSEVIEW_MIN_HEIGHT_PX = 116;
export const MOUSEVIEW_DWELL_GATE_MS = 300;
export const MOUSEVIEW_BLUR_PX = 9;

/**
 * Uniform-Height (min-height: 116px) blur(9px) MouseView Foveal-Hover Tracker.
 * Requires >= 300ms continuous unblurred dwell to register valid inspection episodes.
 */
export function useMouseViewTracker(stemWordCount: number, correctOption?: "A" | "B" | "C" | "D") {
  const [activeZone, setActiveZone] = useState<MouseViewZoneId | null>(null);
  const [selectedOption, setSelectedOption] = useState<"A" | "B" | "C" | "D" | null>(null);

  const stateRef = useRef({
    currentZone: null as MouseViewZoneId | null,
    enteredPerfMs: 0,
    stemFirstPassDone: false,
    stemFirstPassMs: 0,
    stemReinspectionMs: 0,
    regressiveReinspections: 0,
    firstHoveredOption: undefined as "A" | "B" | "C" | "D" | undefined,
    lastQualifiedOption: null as "A" | "B" | "C" | "D" | null,
    lureOscillations: 0,
    dwell: { stem: 0, A: 0, B: 0, C: 0, D: 0 } as Record<MouseViewZoneId, number>,
    firstSelectedOption: null as "A" | "B" | "C" | "D" | null,
    changedAnswer: false,
    choiceStartPerfMs: null as number | null,
  });

  const commitCurrentZone = useCallback((now = performance.now()) => {
    const st = stateRef.current;
    if (!st.currentZone) return;
    const elapsed = Math.max(0, now - st.enteredPerfMs);

    if (elapsed >= MOUSEVIEW_DWELL_GATE_MS) {
      st.dwell[st.currentZone] += elapsed;

      if (st.currentZone === "stem") {
        if (!st.stemFirstPassDone) {
          st.stemFirstPassMs += elapsed;
        } else {
          st.stemReinspectionMs += elapsed;
          st.regressiveReinspections += 1;
        }
      } else {
        // Moved into an option after reading stem
        if (!st.stemFirstPassDone && st.stemFirstPassMs > 0) {
          st.stemFirstPassDone = true;
        }
        if (!st.firstHoveredOption) {
          st.firstHoveredOption = st.currentZone;
          st.choiceStartPerfMs = st.enteredPerfMs;
        }
        if (st.lastQualifiedOption && st.lastQualifiedOption !== st.currentZone) {
          st.lureOscillations += 1;
        }
        st.lastQualifiedOption = st.currentZone;
      }
    }

    st.currentZone = null;
  }, []);

  const onEnterZone = useCallback(
    (zone: MouseViewZoneId) => {
      const now = performance.now();
      if (stateRef.current.currentZone !== zone) {
        commitCurrentZone(now);
        stateRef.current.currentZone = zone;
        stateRef.current.enteredPerfMs = now;
        setActiveZone(zone);
      }
    },
    [commitCurrentZone]
  );

  const onLeaveZone = useCallback(
    (zone: MouseViewZoneId) => {
      if (stateRef.current.currentZone === zone) {
        commitCurrentZone(performance.now());
        setActiveZone(null);
      }
    },
    [commitCurrentZone]
  );

  const onSelectOption = useCallback((option: "A" | "B" | "C" | "D") => {
    const st = stateRef.current;
    if (st.firstSelectedOption === null) {
      st.firstSelectedOption = option;
    } else if (st.firstSelectedOption !== option) {
      st.changedAnswer = true;
    }
    setSelectedOption(option);
  }, []);

  const reset = useCallback(() => {
    stateRef.current = {
      currentZone: null,
      enteredPerfMs: 0,
      stemFirstPassDone: false,
      stemFirstPassMs: 0,
      stemReinspectionMs: 0,
      regressiveReinspections: 0,
      firstHoveredOption: undefined,
      lastQualifiedOption: null,
      lureOscillations: 0,
      dwell: { stem: 0, A: 0, B: 0, C: 0, D: 0 },
      firstSelectedOption: null,
      changedAnswer: false,
      choiceStartPerfMs: null,
    };
    setActiveZone(null);
    setSelectedOption(null);
  }, []);

  const finalize = useCallback((): MouseViewSummary => {
    const now = performance.now();
    commitCurrentZone(now);
    const st = stateRef.current;

    const firstPassWpm =
      st.stemFirstPassMs >= MOUSEVIEW_DWELL_GATE_MS && stemWordCount > 0
        ? Number(((stemWordCount / st.stemFirstPassMs) * 60000).toFixed(1))
        : undefined;

    const choiceDelibMs =
      st.choiceStartPerfMs !== null
        ? Math.max(0, Math.round(now - st.choiceStartPerfMs))
        : Math.round(st.dwell.A + st.dwell.B + st.dwell.C + st.dwell.D);

    return {
      stem_encoding_ms: Math.round(st.dwell.stem),
      choice_deliberation_ms: choiceDelibMs,
      first_hovered_option: st.firstHoveredOption,
      option_dwell_a_ms: Math.round(st.dwell.A),
      option_dwell_b_ms: Math.round(st.dwell.B),
      option_dwell_c_ms: Math.round(st.dwell.C),
      option_dwell_d_ms: Math.round(st.dwell.D),
      lure_oscillations: st.lureOscillations,
      first_pass_wpm: firstPassWpm,
      reinspection_dwell_ms: Math.round(st.stemReinspectionMs),
      regressive_reinspections: st.regressiveReinspections,
      changed_answer: st.changedAnswer,
      first_choice_correct:
        correctOption && st.firstSelectedOption
          ? st.firstSelectedOption === correctOption
          : undefined,
    };
  }, [commitCurrentZone, correctOption, stemWordCount]);

  return {
    activeZone,
    selectedOption,
    onEnterZone,
    onLeaveZone,
    onSelectOption,
    reset,
    finalize,
  };
}
