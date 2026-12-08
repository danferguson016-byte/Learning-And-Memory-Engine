import React, { useEffect, useMemo, useState } from "react";
import { DAY1_TOTAL_DURATION_MIN } from "../../config";
import {
  calibrateTtsVoice,
  clampAudioGain,
  playPinkNoise,
  setPinkNoiseGain,
  stopPinkNoise,
  type PinkNoiseDiagnostics,
  type TtsCalibrationResult,
} from "../../engine/audioEngine";
import { decodeReturnToken } from "../../engine/scoringUtils";
import {
  detectBrowserZoom,
  measureDisplayFps,
  useInputArmingDelay,
  type DisplayFpsResult,
} from "../../engine/timingLoop";
import type { IntakeProfile, StageProps } from "../../types/telemetry";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Headphones,
  KeyRound,
  Monitor,
  RefreshCw,
  Speaker,
  Volume2,
  VolumeX,
} from "lucide-react";

const ENCODING_HABIT_OPTIONS = [
  { id: "rereading_highlighting", label: "Re-reading & highlighting notes" },
  { id: "flashcards_spaced", label: "Flashcards / spaced repetition" },
  { id: "self_testing", label: "Closed-book self-testing" },
  { id: "concept_mapping", label: "Concept mapping & diagrams" },
  { id: "audio_lectures", label: "Listening / verbal rehearsal" },
  { id: "worked_examples", label: "Worked problem sets" },
  { id: "not_sure", label: "Not sure / Prefer not to say" },
];

const EXAM_BOTTLENECK_OPTIONS = [
  { id: "time_pressure_rushing", label: "Running short on time / rushing final items" },
  { id: "qualifier_misreads", label: "Missing subtle qualifiers (EXCEPT, MOST, LEAST)" },
  { id: "blanking_on_recall", label: "Blanking on concepts I recognized during review" },
  { id: "second_guessing", label: "Second-guessing correct initial instincts" },
  { id: "attention_drift", label: "Mid-exam attention drift or mental fatigue" },
  { id: "overconfidence_traps", label: "Feeling certain on attractive distractor lures" },
  { id: "not_sure", label: "Not sure / Prefer not to say" },
];

function computeModulo24HoursAwake(wakeTimeHHMM: string): number | null {
  const parts = wakeTimeHHMM.split(":");
  if (parts.length !== 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const wakeMin = h * 60 + m;
  const hrs = ((nowMin - wakeMin + 1440) % 1440) / 60;
  return Number(hrs.toFixed(2));
}

export const Stage0_Intake: React.FC<StageProps> = ({
  payload,
  onUpdateBaseline,
  onUpdateMeta,
  onUpdateIntake,
  onCompleteStage,
  onJumpToStage,
  onRestoreFromReturnToken,
  coachMode = false,
}) => {
  const armed = useInputArmingDelay(450);

  const inIframe = useMemo(() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  }, []);

  // Return-session detection
  const [returnCodeInput, setReturnCodeInput] = useState("");
  const [returnCodeError, setReturnCodeError] = useState("");
  const [showReturnDrawer, setShowReturnDrawer] = useState(false);

  // Display / hardware probe state
  const [fpsState, setFpsState] = useState<"measuring" | "ready">("measuring");
  const [fpsResult, setFpsResult] = useState<DisplayFpsResult | null>(null);
  const [zoomCheck, setZoomCheck] = useState(() => detectBrowserZoom(inIframe));
  const [finePointer, setFinePointer] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(pointer: fine)").matches : true
  );

  // Audio & TTS state
  const [pinkPlaying, setPinkPlaying] = useState(false);
  const [pinkDiag, setPinkDiag] = useState<PinkNoiseDiagnostics | null>(null);
  const [audioError, setAudioError] = useState("");
  const [ttsRunning, setTtsRunning] = useState(false);
  const [ttsResult, setTtsResult] = useState<TtsCalibrationResult | null>(null);
  // Setup wizard: 3 short steps
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const STEP_TITLES = ["Sound and screen check", "How you are starting today", "Your usual study and exam habits"];
  useEffect(() => {
    try {
      window.scrollTo({ top: 0 });
    } catch {
      /* ignore */
    }
  }, [step]);

  const handleGenerateCode = () => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const buf = new Uint8Array(6);
    window.crypto.getRandomValues(buf);
    const code = "SM-" + Array.from(buf, (b) => alphabet[b % alphabet.length]).join("");
    onUpdateIntake?.({ study_code: code });
  };

  const handleCoachAutofill = () => {
    const wake = "07:30";
    onUpdateIntake?.({
      study_code: "SM-DEMO",
      wake_time_today: wake,
      hours_awake_at_test: computeModulo24HoursAwake(wake),
      sleep_hours_last_night: 7,
      acute_stimulant_caffeine_today: "moderate_coffee",
      acute_exercise_today: "light_walk",
      circadian_peak: "late_morning",
      circadian_trough: "mid_afternoon",
      sleep_fragmentation: "occasional",
      sleep_inertia: "mild_15m",
      workout_to_study_timing: "separate_blocks",
      study_vs_exam_state_alignment: "mostly_aligned",
      primary_encoding_habits: ["self_testing", "flashcards_spaced"],
      acoustic_preference: "quiet_room",
      top_exam_bottlenecks: ["time_pressure_rushing", "attention_drift"],
    });
  };

  // Check for existing completed Day-1 session in localStorage or URL ?return=
  const hasCompletedDay1 =
    payload.meta.day1_completed_epoch_ms !== null || payload.completed_stages.includes(8);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get("return");
    if (urlToken && onRestoreFromReturnToken) {
      const decoded = decodeReturnToken(urlToken);
      if (decoded.valid) {
        onRestoreFromReturnToken(decoded.payload);
      } else {
        setReturnCodeInput(urlToken);
        setReturnCodeError((decoded as { valid: false; error: string }).error);
        setShowReturnDrawer(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Run 50-frame FPS probe on mount
  const runHardwareProbe = () => {
    const controller = new AbortController();
    setFpsState("measuring");
    const zoom = detectBrowserZoom(inIframe);
    setZoomCheck(zoom);
    const fine = window.matchMedia("(pointer: fine)").matches;
    setFinePointer(fine);

    measureDisplayFps(controller.signal)
      .then((res) => {
        setFpsResult(res);
        setFpsState("ready");
        onUpdateBaseline?.({
          measured_fps: res.measuredFps,
          median_frame_ms: res.medianFrameMs,
          low_power_throttled: res.lowPower,
          browser_zoom_flagged: zoom.zoomFlagged,
        });
        onUpdateMeta?.({
          dpr: Number((window.devicePixelRatio || 1).toFixed(2)),
          viewport_w: window.innerWidth,
          viewport_h: window.innerHeight,
        });
      })
      .catch(() => {
        // Aborted on unmount
      });

    return () => controller.abort();
  };

  useEffect(() => {
    const cancel = runHardwareProbe();
    return () => {
      cancel();
      stopPinkNoise();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync initial modulo-24 hours awake from wake_time_today
  useEffect(() => {
    if (payload.intake.wake_time_today) {
      const hrs = computeModulo24HoursAwake(payload.intake.wake_time_today);
      if (hrs !== null) onUpdateIntake?.({ hours_awake_at_test: hrs });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleWakeTimeChange = (val: string) => {
    const hrs = val ? computeModulo24HoursAwake(val) : null;
    onUpdateIntake?.({
      wake_time_today: val,
      hours_awake_at_test: hrs,
    });
  };

  const handleGainChange = (rawVal: number) => {
    const clamped = clampAudioGain(rawVal);
    onUpdateMeta?.({ audio_calibrated_gain: clamped });
    if (pinkPlaying) {
      setPinkNoiseGain(clamped);
    }
  };

  const handleTogglePinkNoise = async () => {
    setAudioError("");
    if (pinkPlaying) {
      stopPinkNoise();
      setPinkPlaying(false);
      return;
    }
    try {
      const { state, diagnostics } = await playPinkNoise(payload.meta.audio_calibrated_gain, {
        loop: false,
        durationMs: 10900,
      });
      if (state !== "running") {
        setAudioError("Your browser is blocking sound. Click the button once more to turn it on.");
        return;
      }
      setPinkPlaying(true);
      setPinkDiag(diagnostics);
      onUpdateMeta?.({
        audio_calibrated_gain: diagnostics.clampedGain,
        audio_sample_rate: diagnostics.sampleRate,
        pink_buffer_duration_sec: diagnostics.durationSec,
        ifft_imag_max_err: diagnostics.ifftImagMaxErr,
      });
      window.setTimeout(() => {
        setPinkPlaying(false);
      }, 10950);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : "Audio playback failed.");
      setPinkPlaying(false);
    }
  };

  const handleCalibrateTts = async () => {
    setTtsRunning(true);
    const res = await calibrateTtsVoice(payload.meta.calibrated_tts_rate || 1.05);
    setTtsResult(res);
    setTtsRunning(false);
    onUpdateMeta?.({
      tts_verified: res.verified,
      tts_voice_name: res.voiceName,
      calibrated_tts_rate: res.calibratedRate,
    });
  };

  const handleApplyReturnCode = () => {
    setReturnCodeError("");
    const decoded = decodeReturnToken(returnCodeInput);
    if (!decoded.valid) {
      setReturnCodeError((decoded as { valid: false; error: string }).error);
      return;
    }
    onRestoreFromReturnToken?.(decoded.payload);
  };

  const toggleMultiField = (
    field: "primary_encoding_habits" | "top_exam_bottlenecks",
    itemId: string,
    maxCount?: number
  ) => {
    const current = payload.intake[field];
    if (current.includes(itemId)) {
      onUpdateIntake?.({ [field]: current.filter((x) => x !== itemId) } as Partial<IntakeProfile>);
    } else {
      if (maxCount && current.length >= maxCount) return;
      onUpdateIntake?.({ [field]: [...current, itemId] } as Partial<IntakeProfile>);
    }
  };

  const audioCalibrated =
    payload.meta.audio_output_type !== "" && payload.meta.pink_buffer_duration_sec !== null;
  const intake = payload.intake;
  const step2Valid =
    intake.study_code.trim().length > 0 &&
    intake.wake_time_today !== "" &&
    intake.sleep_hours_last_night !== null &&
    intake.acute_stimulant_caffeine_today !== "" &&
    intake.acute_exercise_today !== "";
  const step3Valid =
    intake.circadian_peak !== "" &&
    intake.circadian_trough !== "" &&
    intake.sleep_fragmentation !== "" &&
    intake.sleep_inertia !== "" &&
    intake.workout_to_study_timing !== "" &&
    intake.study_vs_exam_state_alignment !== "" &&
    intake.acoustic_preference !== "" &&
    intake.primary_encoding_habits.length >= 1 &&
    intake.top_exam_bottlenecks.length >= 1;
  const intakeValid = step2Valid && step3Valid;
  const canStart = !!audioCalibrated && intakeValid;
  const stepReady = step === 1 ? !!audioCalibrated : step === 2 ? step2Valid : step3Valid;
  const statusText =
    step === 1
      ? audioCalibrated
        ? "Sound and voice are checked. Next: a few questions about today."
        : "To continue: choose how you are listening, play the test sound, and check the voice."
      : step === 2
        ? step2Valid
          ? "Next: how you usually study."
          : "Answer each question to continue. Best guesses are fine."
        : canStart
          ? "All set. Next is a short pointing and typing warm-up (about 3 minutes)."
          : "Answer each question, and pick at least 1 thing that gets in your way. 'Not sure' is always allowed.";

  const handleProceed = () => {
    stopPinkNoise();
    onCompleteStage();
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center rounded-full border border-[var(--sm-border)] bg-[var(--sm-card)] px-3 py-1 text-sm font-semibold text-[var(--sm-forest)]">
            Step {step} of 3
          </span>
          <span className="text-sm text-[var(--sm-ink-secondary)]">{STEP_TITLES[step - 1]}</span>
        </div>
        {coachMode && (
          <button
            type="button"
            onClick={handleCoachAutofill}
            className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-card)] px-3 py-2 text-sm font-semibold text-[var(--sm-ink)]"
          >
            ⚡ Auto-Fill Demo Setup (Coach)
          </button>
        )}
      </div>
      {step === 1 && (
      <>
      {/* Editorial Intro Header */}
      <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-3xl">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Setup · about 4 minutes · today’s full session is about {DAY1_TOTAL_DURATION_MIN} minutes
            </div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)] leading-tight text-balance">
              Comprehensive Learning, Memory &amp; Exam Architecture Battery
            </h1>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              First, a quick setup. We check that your screen and sound work, then ask a few questions about today and how you usually study. There are no right or wrong answers. Pick the closest one. A rough answer is fine.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {hasCompletedDay1 && onJumpToStage && (
              <button
                type="button"
                onClick={() => onJumpToStage(10)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium bg-[var(--sm-ochre)] text-[#F9F6EE] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                Resume 24-Hour Vault (Stage 10)
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowReturnDrawer((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink)] hover:bg-[var(--sm-muted)] transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              Returning for Day 2?
            </button>
          </div>
        </div>

        {/* Manual Day-2 Checksummed Return Code Entry */}
        {showReturnDrawer && (
          <div className="mt-6 pt-5 border-t border-[var(--sm-border)] space-y-3">
            <div className="text-sm font-medium text-[var(--sm-ink)]">
              Paste Day-2 Return Code (FNV-1a Checksum Verified)
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={returnCodeInput}
                onChange={(e) => setReturnCodeInput(e.target.value)}
                placeholder="Paste your Day 2 resume code here"
                className="flex-1 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3.5 py-2.5 text-sm font-mono text-[var(--sm-ink)]"
              />
              <button
                type="button"
                onClick={handleApplyReturnCode}
                className="px-4 py-2.5 rounded-lg text-sm font-medium bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 whitespace-nowrap cursor-pointer"
              >
                Verify &amp; Open Stage 10
              </button>
            </div>
            {returnCodeError && (
              <p className="text-xs text-[var(--sm-terracotta)] font-medium">{returnCodeError}</p>
            )}
          </div>
        )}
      </section>

      {/* Bento Grid: Hardware Audit & Acoustic/Speech Calibration */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Card 1: Display Timing & Desktop Environment Gate */}
        <section className="lg:col-span-5 rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-editorial text-lg font-semibold text-[var(--sm-ink)] flex items-center gap-2">
                <Monitor className="w-4 h-4 text-[var(--sm-forest)]" />
                1. Check your screen and mouse
              </h2>
              <button
                type="button"
                onClick={runHardwareProbe}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink-secondary)] hover:text-[var(--sm-ink)] cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Re-test
              </button>
            </div>

            <div className="space-y-3 divide-y divide-[var(--sm-border)]/70">
              {/* FPS Probe */}
              <div className="pt-1 flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[var(--sm-ink)]">
                    Screen speed check
                  </div>
                  <div className="text-xs text-[var(--sm-ink-secondary)]">
                    Measured automatically. Nothing to do.
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums text-sm shrink-0">
                  {fpsState === "measuring" ? (
                    <span className="text-[var(--sm-ink-secondary)]">Sampling...</span>
                  ) : (
                    <>
                      <div
                        className={
                          fpsResult?.lowPower
                            ? "text-[var(--sm-ochre)] font-semibold"
                            : "text-[var(--sm-sage)] font-semibold"
                        }
                      >
                        {fpsResult?.measuredFps ?? payload.motor_baseline.measured_fps ?? "—"} Hz
                      </div>
                      <div className="text-xs text-[var(--sm-ink-secondary)]">
                        {fpsResult?.medianFrameMs ?? payload.motor_baseline.median_frame_ms ?? "—"} ms/f
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Low power warning if >22ms */}
              {fpsResult?.lowPower && (
                <div className="pt-3 flex items-start gap-2.5 text-xs text-[var(--sm-ochre)]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Low Power Mode or display throttling detected (&gt;22.0 ms/frame). Plug in your
                    laptop or disable Battery Saver for optimal reaction-time precision.
                  </span>
                </div>
              )}

              {/* Zoom tip (optional, never blocks) */}
              <div className="pt-3 flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[var(--sm-ink)]">Browser zoom</div>
                  <div className="text-xs text-[var(--sm-ink-secondary)]">{zoomCheck.detail}</div>
                </div>
                <span className="text-xs font-semibold shrink-0 text-[var(--sm-sage)]">
                  {zoomCheck.zoomFlagged
                    ? "Tip: 100% zoom fits the tasks best. Larger text is fine if you need it."
                    : "Zoom looks good"}
                </span>
              </div>

              {/* Pointer & Viewport */}
              <div className="pt-3 flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[var(--sm-ink)]">
                    Mouse or trackpad
                  </div>
                  <div className="text-xs text-[var(--sm-ink-secondary)]">
                    You need a mouse or trackpad for the pointing tasks
                  </div>
                </div>
                <span
                  className={`text-xs font-mono font-semibold shrink-0 ${
                    finePointer ? "text-[var(--sm-sage)]" : "text-[var(--sm-terracotta)]"
                  }`}
                >
                  {finePointer ? "Mouse or trackpad found" : "Touch screen only"}
                </span>
              </div>
            </div>
          </div>

          {coachMode && (
          <div className="pt-3 border-t border-[var(--sm-border)]/70 flex items-center justify-between text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]">
            <span>DPR {payload.meta.dpr}x</span>
            <span>
              Viewport {payload.meta.viewport_w} × {payload.meta.viewport_h}
            </span>
            <span>Seed #{payload.meta.counterbalance_seed}</span>
          </div>
        )}
        </section>

        {/* Card 2: Acoustic & TTS Calibration */}
        <section className="lg:col-span-7 rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 space-y-5">
          <h2 className="font-editorial text-lg font-semibold text-[var(--sm-ink)] flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[var(--sm-forest)]" />
            2. Set up your sound
          </h2>

          {/* Output Type Selector */}
          <div className="space-y-2">
            <div className="text-sm font-medium text-[var(--sm-ink)]">
              How are you listening?
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onUpdateMeta?.({ audio_output_type: "headphones" })}
                className={`flex items-center gap-3 p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  payload.meta.audio_output_type === "headphones"
                    ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/10 text-[var(--sm-ink)]"
                    : "border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink-secondary)] hover:text-[var(--sm-ink)]"
                }`}
              >
                <Headphones className="w-5 h-5 shrink-0 text-[var(--sm-forest)]" />
                <div>
                  <div className="text-sm font-semibold">Headphones / Earbuds</div>
                  <div className="text-xs opacity-80">Best for the sound parts</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => onUpdateMeta?.({ audio_output_type: "speakers" })}
                className={`flex items-center gap-3 p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  payload.meta.audio_output_type === "speakers"
                    ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/10 text-[var(--sm-ink)]"
                    : "border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink-secondary)] hover:text-[var(--sm-ink)]"
                }`}
              >
                <Speaker className="w-5 h-5 shrink-0 text-[var(--sm-forest)]" />
                <div>
                  <div className="text-sm font-semibold">Laptop Speakers</div>
                  <div className="text-xs opacity-80">Best in a quiet, private room</div>
                </div>
              </button>
            </div>
          </div>

          {/* Pink Noise Gain & Dynamic-2^p IFFT Test */}
          <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-medium text-[var(--sm-ink)]">
                  Background noise volume
                </div>
                <div className="text-xs text-[var(--sm-ink-secondary)]">
                  Press the play button, then slide until it is soft, steady and comfortable. Never loud.
                </div>
              </div>
              <span className="font-mono tabular-nums text-sm font-semibold text-[var(--sm-forest)]">
                Gain {payload.meta.audio_calibrated_gain.toFixed(2)}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <input
                type="range"
                min={0.02}
                max={1.0}
                step={0.02}
                aria-label="Reference pink noise gain"
                value={payload.meta.audio_calibrated_gain}
                onChange={(e) => handleGainChange(Number(e.target.value))}
                className="flex-1 accent-[var(--sm-forest)] cursor-pointer"
              />
              <button
                type="button"
                onClick={handleTogglePinkNoise}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {pinkPlaying ? (
                  <>
                    <VolumeX className="w-4 h-4" />
                    Stop Pink Noise
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4" />
                    Play test sound (about 11 seconds)
                  </>
                )}
              </button>
            </div>

            {audioError && <p className="text-xs text-[var(--sm-terracotta)]">{audioError}</p>}

            {(pinkDiag || payload.meta.pink_buffer_duration_sec !== null) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-[var(--sm-sage)]">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Pink Buffer Verified
                </span>
                <span>
                  SR {pinkDiag?.sampleRate ?? payload.meta.audio_sample_rate} Hz
                </span>
                <span>
                  Dur {pinkDiag?.durationSec ?? payload.meta.pink_buffer_duration_sec}s
                </span>
                <span>
                  IFFT |Im|max {(pinkDiag?.ifftImagMaxErr ?? payload.meta.ifft_imag_max_err ?? 0).toExponential(2)}
                </span>
              </div>
            )}
          </div>

          {/* TTS Voice Rate Calibration */}
          <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-medium text-[var(--sm-ink)]">
                Voice check
              </div>
              <div className="text-xs text-[var(--sm-ink-secondary)]">
                Checks that your browser can read short passages out loud at the right speed.
              </div>
              {payload.meta.tts_verified && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-[var(--sm-sage)] pt-0.5">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {payload.meta.tts_voice_name || "Voice Verified"}
                  </span>
                  <span>Rate {payload.meta.calibrated_tts_rate.toFixed(2)}x</span>
                  {ttsResult && <span>35w Est. {ttsResult.measuredDurationSec}s</span>}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleCalibrateTts}
              disabled={ttsRunning}
              className="px-4 py-2 rounded-lg text-sm font-medium border border-[var(--sm-forest)] text-[var(--sm-forest)] bg-[var(--sm-card)] hover:bg-[var(--sm-forest)] hover:text-[var(--sm-accent-ink)] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {ttsRunning ? "Calibrating Voice..." : payload.meta.tts_verified ? "Re-Calibrate TTS" : "Check the voice"}
            </button>
          </div>
        </section>
      </div>
      </>
      )}

      {/* Section 3: Acute Session State + Habitual Study Ecology */}
      <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
        {step !== 1 && (
          <div className="space-y-1">
            <h2 className="font-editorial text-xl font-semibold text-[var(--sm-ink)]">
              {step === 2 ? "How you are starting today" : "Your usual study and exam habits"}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--sm-ink-secondary)]">
              {step === 2
                ? "Your study code is kept inside your saved data only. It never appears in file names. Pick the closest answer. A best guess is fine."
                : "Pick the closest answer. A best guess is fine. You can choose 'Not sure / Prefer not to say' any time."}
            </p>
          </div>
        )}

        {step === 2 && (
        <>
        {/* Row A: Study Code & Acute Today State */}
        <h3 className="sm-subhead">Right now (about 1 minute)</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="space-y-1.5 block">
            <label htmlFor="sm-study-code" className="block text-xs font-semibold text-[var(--sm-ink)]">
              Study code
            </label>
            <input
              id="sm-study-code"
              type="text"
              autoComplete="off"
              value={payload.intake.study_code}
              onChange={(e) => onUpdateIntake?.({ study_code: e.target.value })}
              placeholder="Type the code you were given"
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm font-mono text-[var(--sm-ink)]"
            />
            <button
              type="button"
              onClick={handleGenerateCode}
              className="text-xs font-semibold underline text-[var(--sm-forest)]"
            >
              No code? Make an anonymous one
            </button>
          </div>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sm-ink)]">Time you woke up today</span>
            <input
              type="time"
              value={payload.intake.wake_time_today}
              onChange={(e) => handleWakeTimeChange(e.target.value)}
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm font-mono tabular-nums text-[var(--sm-ink)]"
            />
            <span className="block text-[11px] font-mono tabular-nums text-[var(--sm-sage)]">
              Hours awake: {payload.intake.hours_awake_at_test?.toFixed(2) ?? "—"} h
            </span>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sm-ink)]">Hours slept last night</span>
            <input
              type="number"
              min={0}
              max={16}
              step={0.5}
              value={payload.intake.sleep_hours_last_night ?? ""}
              onChange={(e) =>
                onUpdateIntake?.({
                  sleep_hours_last_night: e.target.value === "" ? null : Number(e.target.value),
                })
              }
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm font-mono tabular-nums text-[var(--sm-ink)]"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sm-ink)]">
              Caffeine / Stimulants Today
            </span>
            <select
              value={payload.intake.acute_stimulant_caffeine_today}
              onChange={(e) =>
                onUpdateIntake?.({ acute_stimulant_caffeine_today: e.target.value })
              }
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm text-[var(--sm-ink)]"
            >
              <option value="" disabled>Choose one…</option>
                <option value="none">None today</option>
              <option value="light_caffeine">Light caffeine (tea / &lt;100 mg)</option>
              <option value="moderate_coffee">Moderate caffeine (1–2 coffees)</option>
              <option value="high_caffeine">High caffeine (3+ servings / energy)</option>
              <option value="prescribed_stimulant">Prescribed stimulant (taken as directed)</option>
              <option value="prescribed_plus_caffeine">Prescribed stimulant + caffeine</option>
              <option value="prefer_not_say">Not sure / Prefer not to say</option>
              </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sm-ink)]">
              Physical Exercise Today
            </span>
            <select
              value={payload.intake.acute_exercise_today}
              onChange={(e) => onUpdateIntake?.({ acute_exercise_today: e.target.value })}
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm text-[var(--sm-ink)]"
            >
              <option value="" disabled>Choose one…</option>
                <option value="none">None prior to session</option>
              <option value="light_walk">Light movement / walking</option>
              <option value="moderate_within_3h">Moderate workout (&lt;3 hrs ago)</option>
              <option value="moderate_earlier">Moderate workout (&gt;3 hrs ago)</option>
              <option value="vigorous_today">Vigorous / high-intensity today</option>
              <option value="prefer_not_say">Not sure / Prefer not to say</option>
              </select>
          </label>
        </div>
        </>
        )}

        {step === 3 && (
        <>
        {/* Row B: Habitual Ecology Selectors */}
        <h3 className="sm-subhead">How you usually are (pick the closest answer)</h3>
        <div className="pt-4 border-t border-[var(--sm-border)]/70 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sm-ink)]">
              When you usually focus best
            </span>
            <select
              value={payload.intake.circadian_peak}
              onChange={(e) => onUpdateIntake?.({ circadian_peak: e.target.value })}
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm text-[var(--sm-ink)]"
            >
              <option value="" disabled>Choose one…</option>
                <option value="early_morning">Early Morning (6:00–9:00 AM)</option>
              <option value="late_morning">Late Morning (9:00 AM–12:00 PM)</option>
              <option value="afternoon">Afternoon (1:00–5:00 PM)</option>
              <option value="evening">Evening (5:00–9:00 PM)</option>
              <option value="late_night">Late Night (9:00 PM+)</option>
              <option value="prefer_not_say">Not sure / Prefer not to say</option>
              </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sm-ink)]">
              When your focus usually dips
            </span>
            <select
              value={payload.intake.circadian_trough}
              onChange={(e) => onUpdateIntake?.({ circadian_trough: e.target.value })}
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm text-[var(--sm-ink)]"
            >
              <option value="" disabled>Choose one…</option>
                <option value="early_morning">Early Morning</option>
              <option value="mid_afternoon">Mid-Afternoon (1:30–4:00 PM)</option>
              <option value="early_evening">Early Evening</option>
              <option value="late_night">Late Night</option>
              <option value="variable">Variable / Unpredictable</option>
              <option value="prefer_not_say">Not sure / Prefer not to say</option>
              </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sm-ink)]">
              How often you usually wake at night
            </span>
            <select
              value={payload.intake.sleep_fragmentation}
              onChange={(e) => onUpdateIntake?.({ sleep_fragmentation: e.target.value })}
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm text-[var(--sm-ink)]"
            >
              <option value="" disabled>Choose one…</option>
                <option value="rarely">Rarely wake during the night</option>
              <option value="occasional">1–2 brief awakenings / week</option>
              <option value="frequent">Wake most nights (return quickly)</option>
              <option value="prolonged">Frequent prolonged nighttime wakefulness</option>
              <option value="prefer_not_say">Not sure / Prefer not to say</option>
              </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sm-ink)]">
              How groggy you usually feel after waking
            </span>
            <select
              value={payload.intake.sleep_inertia}
              onChange={(e) => onUpdateIntake?.({ sleep_inertia: e.target.value })}
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm text-[var(--sm-ink)]"
            >
              <option value="" disabled>Choose one…</option>
                <option value="minimal">Alert within 5–10 minutes</option>
              <option value="mild_15m">Mild grogginess (15–30 minutes)</option>
              <option value="moderate_60m">Moderate grogginess (30–60 minutes)</option>
              <option value="heavy_90m_plus">Heavy grogginess (&gt;60 minutes)</option>
              <option value="prefer_not_say">Not sure / Prefer not to say</option>
              </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sm-ink)]">
              When you exercise compared with studying
            </span>
            <select
              value={payload.intake.workout_to_study_timing}
              onChange={(e) => onUpdateIntake?.({ workout_to_study_timing: e.target.value })}
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm text-[var(--sm-ink)]"
            >
              <option value="" disabled>Choose one…</option>
                <option value="before_study">Exercise before primary study blocks</option>
              <option value="after_study">Exercise immediately after study blocks</option>
              <option value="separate_blocks">Separate time of day</option>
              <option value="irregular">Irregular / rarely paired</option>
              <option value="prefer_not_say">Not sure / Prefer not to say</option>
              </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sm-ink)]">
              How similar your study setting is to exam conditions
            </span>
            <select
              value={payload.intake.study_vs_exam_state_alignment}
              onChange={(e) =>
                onUpdateIntake?.({ study_vs_exam_state_alignment: e.target.value })
              }
              className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm text-[var(--sm-ink)]"
            >
              <option value="" disabled>Choose one…</option>
                <option value="closely_matched">Closely matched (timing, caffeine, quiet)</option>
              <option value="mostly_aligned">Mostly aligned with minor differences</option>
              <option value="mismatched_time">Study late at night / test in morning</option>
              <option value="mismatched_env">Study with music/cues / test in silent exam room</option>
              <option value="prefer_not_say">Not sure / Prefer not to say</option>
              </select>
          </label>
        </div>

        {/* Row C: Encoding Habits, Acoustic Preference, Top 2 Exam Bottlenecks */}
        <h3 className="sm-subhead">How you study (last set of questions)</h3>
        <div className="pt-4 border-t border-[var(--sm-border)]/70 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <div className="text-xs font-semibold text-[var(--sm-ink)]">
              How you usually study (pick all that apply)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ENCODING_HABIT_OPTIONS.map((opt) => {
                const selected = payload.intake.primary_encoding_habits.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleMultiField("primary_encoding_habits", opt.id)}
                    className={`px-3 py-2 rounded-lg border text-left text-xs font-medium transition-colors cursor-pointer ${
                      selected
                        ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/12 text-[var(--sm-ink)]"
                        : "border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink-secondary)] hover:text-[var(--sm-ink)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <label className="space-y-1.5 block pt-2">
              <span className="text-xs font-semibold text-[var(--sm-ink)]">
                Sound you usually study with
              </span>
              <select
                value={payload.intake.acoustic_preference}
                onChange={(e) => onUpdateIntake?.({ acoustic_preference: e.target.value })}
                className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3 py-2 text-sm text-[var(--sm-ink)]"
              >
                <option value="" disabled>Choose one…</option>
                <option value="quiet_room">Complete silence</option>
                <option value="brown_pink_noise">Ambient noise (pink / brown / rain)</option>
                <option value="instrumental">Instrumental / lyric-free music</option>
                <option value="vocal_music">Vocal music or cafe chatter</option>
                <option value="prefer_not_say">Not sure / Prefer not to say</option>
              </select>
            </label>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--sm-ink)]">
                What gets in your way most in exams? (pick up to 2)
              </span>
              <span className="text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]">
                {payload.intake.top_exam_bottlenecks.length} / 2 selected
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2">
              {EXAM_BOTTLENECK_OPTIONS.map((opt) => {
                const selected = payload.intake.top_exam_bottlenecks.includes(opt.id);
                const maxed = !selected && payload.intake.top_exam_bottlenecks.length >= 2;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={maxed}
                    onClick={() => toggleMultiField("top_exam_bottlenecks", opt.id, 2)}
                    className={`px-3 py-2 rounded-lg border text-left text-xs font-medium transition-colors ${
                      selected
                        ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/12 text-[var(--sm-ink)]"
                        : "border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink-secondary)] hover:text-[var(--sm-ink)]"
                    } ${maxed ? "opacity-45 cursor-not-allowed" : "cursor-pointer"}`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        </>
        )}

        {/* Wizard navigation */}
        <div className="pt-5 border-t border-[var(--sm-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-xs text-[var(--sm-ink-secondary)]" aria-live="polite">
            {statusText}
          </div>
          <div className="flex items-center gap-3">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((step - 1) as 1 | 2 | 3)}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold border border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)]"
              >
                Back
              </button>
            )}
            {step < 3 && (
              <button
                type="button"
                disabled={!stepReady}
                onClick={() => setStep((step + 1) as 1 | 2 | 3)}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                style={{ minWidth: "9rem" }}
              >
                Next
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                disabled={!armed || !canStart}
                onClick={handleProceed}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                style={{ minWidth: "13rem", ...(canStart ? { opacity: armed ? 1 : 0.85 } : {}) }}
              >
                Start Part 1
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
