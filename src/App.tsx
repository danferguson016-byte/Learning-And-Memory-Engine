import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  DATAPIPE_ID_STORAGE_KEY,
  DEFAULT_DATAPIPE_EXPERIMENT_ID,
  getStageById,
  STAGES,
  STORAGE_KEY,
  THEME_STORAGE_KEY,
} from "./config";
import { CoachSandboxBar } from "./components/CoachSandboxBar";
import { Stage0_Intake } from "./components/stages/Stage0_Intake";
import { Stage1_MotorBaseline } from "./components/stages/Stage1_MotorBaseline";
import { Stage2_VerbalAcquisition } from "./components/stages/Stage2_VerbalAcquisition";
import { Stage3_MonochromeCPT } from "./components/stages/Stage3_MonochromeCPT";
import { Stage4_NonVerbalBuffer } from "./components/stages/Stage4_NonVerbalBuffer";
import { Stage5_VerbalVault } from "./components/stages/Stage5_VerbalVault";
import { Stage6_CrossoverSensoryGate } from "./components/stages/Stage6_CrossoverSensoryGate";
import { Stage7_ReadingDecisionForensics } from "./components/stages/Stage7_ReadingDecisionForensics";
import { Stage8_InventoryTriageRetest } from "./components/stages/Stage8_InventoryTriageRetest";
import { Stage9_CompletionHub } from "./components/stages/Stage9_CompletionHub";
import { Stage10_PostSleepVault } from "./components/stages/Stage10_PostSleepVault";
import { BrandMedallion } from "./components/ui/BrandMedallion";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { stopPinkNoise } from "./engine/audioEngine";
import { buildCompactMasterJson } from "./engine/dataPipe";
import { decodeReturnToken } from "./engine/scoringUtils";
import {
  generateSyntheticDataset,
  type SyntheticPhenotype,
} from "./engine/syntheticSimulator";
import {
  createDefaultPayload,
  deepMergePayload,
  type FittsTrajectoryRecord,
  type IntakeProfile,
  type MasterTelemetryPayload,
  type MotorBaseline,
  type ReturnTokenPayload,
  type SyncRecord,
  type TrialRecord,
} from "./types/telemetry";
import { Moon, Sun } from "lucide-react";

function detectInitialCoachMode(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  const mode = params.get("mode");
  if (mode === "client") return false;
  if (mode === "coach") return true;

  const inIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const host = window.location.hostname || "";
  const isDevHost =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".usercontent.goog") ||
    host.endsWith(".run.app");

  return inIframe || isDevHost;
}

function loadStoredPayload(): MasterTelemetryPayload {
  let base: MasterTelemetryPayload;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    base = raw ? deepMergePayload(JSON.parse(raw)) : createDefaultPayload();
  } catch {
    base = createDefaultPayload();
  }

  // Auto-decode URL ?return=<token> so Day-2 links open directly into Stage 10
  if (typeof window !== "undefined") {
    const tok = new URLSearchParams(window.location.search).get("return");
    if (tok) {
      const decoded = decodeReturnToken(tok);
      if (decoded.valid) {
        const tp = decoded.payload;
        return {
          ...base,
          meta: {
            ...base.meta,
            session_uid: tp.u,
            counterbalance_seed: tp.s,
            day1_completed_epoch_ms: tp.t,
            audio_calibrated_gain: Math.min(1, Math.max(0.02, tp.m / 100)),
          },
          intake: {
            ...base.intake,
            study_code: tp.c,
          },
          motor_baseline: {
            ...base.motor_baseline,
            typing_net_wpm: base.motor_baseline.typing_net_wpm ?? (tp.l > 0 ? tp.l : null),
          },
          completed_stages: Array.from(new Set([...base.completed_stages, 0, 1, 2, 3, 4, 5, 6, 7, 8])),
          current_stage: 10,
          day1_return_token: tok,
        };
      }
    }
  }

  return base;
}

function loadStoredExperimentId(): string {
  try {
    const saved = window.localStorage.getItem(DATAPIPE_ID_STORAGE_KEY);
    return saved && saved.trim().length > 0 ? saved.trim() : DEFAULT_DATAPIPE_EXPERIMENT_ID;
  } catch {
    return DEFAULT_DATAPIPE_EXPERIMENT_ID;
  }
}

function loadInitialDarkMode(): boolean {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark";
  } catch {
    return false;
  }
}

function BatteryAppShell() {
  const [payload, setPayload] = useState<MasterTelemetryPayload>(() => loadStoredPayload());
  const [experimentId, setExperimentId] = useState<string>(() => loadStoredExperimentId());
  const [coachMode, setCoachMode] = useState<boolean>(() => detectInitialCoachMode());
  const [darkMode, setDarkMode] = useState<boolean>(() => loadInitialDarkMode());

  const currentStage = payload.current_stage;
  const blurStartPerfRef = useRef<number | null>(null);

  // Sync light/dark theme class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, darkMode ? "dark" : "light");
    } catch {
      // Ignore storage quota / privacy errors
    }
  }, [darkMode]);

  // Persist live DataPipe Experiment ID
  const handleExperimentIdChange = useCallback((id: string) => {
    setExperimentId(id);
    try {
      window.localStorage.setItem(DATAPIPE_ID_STORAGE_KEY, id.trim());
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Compact minified sparse JSON persistence under STORAGE_KEY (< 340 KB)
  useEffect(() => {
    try {
      const compactJson = buildCompactMasterJson(payload, false);
      window.localStorage.setItem(STORAGE_KEY, compactJson);
    } catch {
      // Safely swallow QuotaExceededError / private-browsing storage lock
    }
  }, [payload]);

  // Bind Shift + Alt + C to toggle Coach Sandbox Mode anytime
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.shiftKey && e.altKey && (e.code === "KeyC" || e.key.toLowerCase() === "c")) {
        e.preventDefault();
        setCoachMode((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  // Navigation guard: warn beforeunload during active non-synthetic sessions (Stages 1-8)
  useEffect(() => {
    const isActiveRealSession =
      !payload.meta.is_synthetic_simulation && currentStage >= 1 && currentStage <= 8;
    if (!isActiveRealSession) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [currentStage, payload.meta.is_synthetic_simulation]);

  // Stage entry timing + tab visibility / blur drift logger
  useEffect(() => {
    const enteredEpoch = Date.now();
    const enteredPerf = performance.now();

    setPayload((prev) => {
      if (prev.stage_timings[currentStage]) return prev;
      return {
        ...prev,
        stage_timings: {
          ...prev.stage_timings,
          [currentStage]: {
            stage_id: currentStage,
            entered_epoch_ms: enteredEpoch,
            completed_epoch_ms: null,
            entered_perf_ms: Number(enteredPerf.toFixed(1)),
            completed_perf_ms: null,
            clock_sleep_drift_ms: 0,
            hidden_blur_ms: 0,
            blur_count: 0,
          },
        },
      };
    });

    const onBlurOrHide = () => {
      if (blurStartPerfRef.current === null) {
        blurStartPerfRef.current = performance.now();
      }
    };

    const onFocusOrShow = () => {
      if (blurStartPerfRef.current === null) return;
      const hiddenDelta = Math.max(0, performance.now() - blurStartPerfRef.current);
      blurStartPerfRef.current = null;
      setPayload((prev) => {
        const existing = prev.stage_timings[currentStage];
        if (!existing) return prev;
        return {
          ...prev,
          stage_timings: {
            ...prev.stage_timings,
            [currentStage]: {
              ...existing,
              hidden_blur_ms: Math.round(existing.hidden_blur_ms + hiddenDelta),
              blur_count: existing.blur_count + 1,
            },
          },
        };
      });
    };

    const onVisibilityChange = () => {
      if (document.hidden) onBlurOrHide();
      else onFocusOrShow();
    };

    window.addEventListener("blur", onBlurOrHide);
    window.addEventListener("focus", onFocusOrShow);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("blur", onBlurOrHide);
      window.removeEventListener("focus", onFocusOrShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      blurStartPerfRef.current = null;
    };
  }, [currentStage]);

  // Idempotent trial saver: replaces existing rows matching (stageId, paradigm)
  const handleSaveStageTrials = useCallback(
    (stageId: number, paradigm: string, rows: TrialRecord[]) => {
      setPayload((prev) => {
        const retained = prev.trials.filter(
          (r) => !(r.stage_id === stageId && r.paradigm === paradigm)
        );
        return {
          ...prev,
          trials: [...retained, ...rows],
        };
      });
    },
    []
  );

  const handleUpdateBaseline = useCallback((b: Partial<MotorBaseline>) => {
    setPayload((prev) => ({
      ...prev,
      motor_baseline: {
        ...prev.motor_baseline,
        ...b,
      },
    }));
  }, []);

  const handleUpdateMeta = useCallback((m: Partial<MasterTelemetryPayload["meta"]>) => {
    setPayload((prev) => ({
      ...prev,
      meta: {
        ...prev.meta,
        ...m,
      },
    }));
  }, []);

  const handleUpdateIntake = useCallback((i: Partial<IntakeProfile>) => {
    setPayload((prev) => ({
      ...prev,
      intake: {
        ...prev.intake,
        ...i,
      },
    }));
  }, []);

  const handleSaveFittsTrajectories = useCallback((trajectories: FittsTrajectoryRecord[]) => {
    setPayload((prev) => ({
      ...prev,
      fitts_trajectories: trajectories,
    }));
  }, []);

  const handleUpdateSyncRecord = useCallback((s: Partial<SyncRecord>) => {
    setPayload((prev) => ({
      ...prev,
      sync_record: {
        ...prev.sync_record,
        ...s,
      },
    }));
  }, []);

  const handleJumpToStage = useCallback((stageId: number) => {
    stopPinkNoise();
    const clamped = Math.max(0, Math.min(10, stageId));
    setPayload((prev) => ({
      ...prev,
      current_stage: clamped,
    }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleCompleteCurrentStage = useCallback(() => {
    stopPinkNoise();
    const completedEpoch = Date.now();
    const completedPerf = performance.now();

    setPayload((prev) => {
      const stageId = prev.current_stage;
      const existingTiming = prev.stage_timings[stageId];
      const nextStage = stageId < 9 ? stageId + 1 : 9;

      const driftMs = existingTiming
        ? Math.round(
            completedEpoch -
              existingTiming.entered_epoch_ms -
              (completedPerf - existingTiming.entered_perf_ms)
          )
        : 0;

      const updatedTimings = {
        ...prev.stage_timings,
        [stageId]: existingTiming
          ? {
              ...existingTiming,
              completed_epoch_ms: completedEpoch,
              completed_perf_ms: Number(completedPerf.toFixed(1)),
              clock_sleep_drift_ms: driftMs,
            }
          : {
              stage_id: stageId,
              entered_epoch_ms: completedEpoch,
              completed_epoch_ms: completedEpoch,
              entered_perf_ms: Number(completedPerf.toFixed(1)),
              completed_perf_ms: Number(completedPerf.toFixed(1)),
              clock_sleep_drift_ms: 0,
              hidden_blur_ms: 0,
              blur_count: 0,
            },
      };

      const completedSet = Array.from(new Set([...prev.completed_stages, stageId]));

      return {
        ...prev,
        stage_timings: updatedTimings,
        completed_stages: completedSet,
        current_stage: nextStage,
        meta:
          nextStage === 9 && prev.meta.day1_completed_epoch_ms === null
            ? { ...prev.meta, day1_completed_epoch_ms: completedEpoch }
            : prev.meta,
      };
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleRestoreFromReturnToken = useCallback((tokenPayload: ReturnTokenPayload) => {
    setPayload((prev) => ({
      ...prev,
      meta: {
        ...prev.meta,
        session_uid: tokenPayload.u,
        counterbalance_seed: tokenPayload.s,
        day1_completed_epoch_ms: tokenPayload.t,
        audio_calibrated_gain: Math.min(1, Math.max(0.02, tokenPayload.m / 100)),
      },
      intake: {
        ...prev.intake,
        study_code: tokenPayload.c,
      },
      motor_baseline: {
        ...prev.motor_baseline,
        typing_net_wpm:
          prev.motor_baseline.typing_net_wpm ?? (tokenPayload.l > 0 ? tokenPayload.l : null),
      },
      completed_stages: Array.from(new Set([...prev.completed_stages, 0, 1, 2, 3, 4, 5, 6, 7, 8])),
      current_stage: 10,
    }));
  }, []);

  const handleSimulateDataset = useCallback((phenotype: SyntheticPhenotype) => {
    stopPinkNoise();
    const simulated = generateSyntheticDataset(phenotype);
    setPayload(simulated);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleResetSession = useCallback(() => {
    stopPinkNoise();
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    setPayload(createDefaultPayload());
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const stageDef = getStageById(currentStage);

  const day1Stages = STAGES.filter((s) => s.day === 1 && s.id <= 9);
  const minsAfterThisPart =
    currentStage >= 10
      ? 0
      : Math.round(day1Stages.filter((s) => s.id > currentStage).reduce((sum, s) => sum + s.durationMin, 0));
  const progressPct = currentStage >= 10 ? 100 : Math.round((currentStage / 9) * 100);
  const progressLabel =
    currentStage >= 10 ? "Day 2 follow-up" : currentStage === 0 ? "Setup" : `Part ${currentStage} of 9`;

  const stageProps = {
    payload,
    onSaveStageTrials: handleSaveStageTrials,
    onUpdateBaseline: handleUpdateBaseline,
    onUpdateMeta: handleUpdateMeta,
    onUpdateIntake: handleUpdateIntake,
    onSaveFittsTrajectories: handleSaveFittsTrajectories,
    onCompleteStage: handleCompleteCurrentStage,
    onJumpToStage: handleJumpToStage,
    onUpdateSyncRecord: handleUpdateSyncRecord,
    onRestoreFromReturnToken: handleRestoreFromReturnToken,
    coachMode,
    experimentId,
  };

  const renderActiveStage = () => {
    if (currentStage === 0) return <Stage0_Intake key={currentStage} {...stageProps} />;
    if (currentStage === 1) return <Stage1_MotorBaseline key={currentStage} {...stageProps} />;
    if (currentStage === 2) return <Stage2_VerbalAcquisition key={currentStage} {...stageProps} />;
    if (currentStage === 3) return <Stage3_MonochromeCPT key={currentStage} {...stageProps} />;
    if (currentStage === 4) return <Stage4_NonVerbalBuffer key={currentStage} {...stageProps} />;
    if (currentStage === 5) return <Stage5_VerbalVault key={currentStage} {...stageProps} />;
    if (currentStage === 6) return <Stage6_CrossoverSensoryGate key={currentStage} {...stageProps} />;
    if (currentStage === 7) return <Stage7_ReadingDecisionForensics key={currentStage} {...stageProps} />;
    if (currentStage === 8) return <Stage8_InventoryTriageRetest key={currentStage} {...stageProps} />;
    if (currentStage === 9) return <Stage9_CompletionHub key={currentStage} {...stageProps} />;
    if (currentStage === 10) return <Stage10_PostSleepVault key={currentStage} {...stageProps} />;
    return <Stage0_Intake key={0} {...stageProps} />;
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--sm-canvas)] text-[var(--sm-ink)] transition-colors duration-200">
      {/* Coach Sandbox Top Bar (visible when Coach Mode active) */}
      {coachMode && (
        <CoachSandboxBar
          currentStage={currentStage}
          completedStages={payload.completed_stages}
          experimentId={experimentId}
          onExperimentIdChange={handleExperimentIdChange}
          onSelectStage={handleJumpToStage}
          onPrevStage={() => handleJumpToStage(currentStage - 1)}
          onNextStage={() => handleJumpToStage(currentStage + 1)}
          onSkipAutoComplete={handleCompleteCurrentStage}
          onSimulateDataset={handleSimulateDataset}
          onResetSession={handleResetSession}
          onToggleClientPreview={() => setCoachMode(false)}
          isSynthetic={payload.meta.is_synthetic_simulation}
        />
      )}

      <a href="#sm-main" className="sm-skip">Skip to the main content</a>

      {/* Editorial Signature Minds Header */}
      <header className="border-b border-[var(--sm-border)] bg-[var(--sm-card)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-6">
          <BrandMedallion />

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden">
              <span>{stageDef.shortLabel}</span>
              <span aria-hidden="true">·</span>
              <span>
                {currentStage === 10
                  ? "Day-2 Follow-Up"
                  : `Stage ${currentStage} / 9`}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink)] hover:bg-[var(--sm-muted)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {darkMode ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-[var(--sm-ochre)]" /> Light mode
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-[var(--sm-forest)]" /> Dark mode
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Always-visible progress: where you are and roughly how much is left */}
      <div className="sm-progress-band" role="group" aria-label="Session progress">
        <div className="sm-progress-inner">
          <p className="sm-progress-label">
            <strong>{progressLabel}</strong>
            {currentStage < 9 ? <span> · about {minsAfterThisPart} min left after this part</span> : null}
          </p>
          <div className="sm-progress-track" aria-hidden="true">
            <div className="sm-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      </div>

      {/* Main Stage Viewport */}
      <main id="sm-main" tabIndex={-1} className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {renderActiveStage()}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[var(--sm-border)]/80 bg-[var(--sm-card)]/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--sm-ink-secondary)]">
          <span>
            Signature Minds · Daniel M. Ferguson, PhD · Comprehensive Learning, Memory &amp; Exam Architecture Battery
          </span>
          <span className="font-mono tabular-nums">
            Session {payload.meta.session_uid}
          </span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BatteryAppShell />
    </ErrorBoundary>
  );
}
