export const CSV_TRIAL_COLUMNS = [
  "session_uid",
  "study_code",
  "counterbalance_seed",
  "is_synthetic",
  "stage_id",
  "paradigm",
  "block",
  "trial_index",
  "presentation_pos",
  "output_pos",
  "irt_ms",
  "go_run_length",
  "isi_regime",
  "censoring_horizon_ms",
  "isolated_censored_lapse",
  "post_interruption_lag_index",
  "set_size",
  "stimulus_id",
  "category",
  "list_b_category_shared",
  "condition",
  "actual_audio_state",
  "assigned_oa_format",
  "format_code",
  "encoding_mode",
  "retrieval_hook_type",
  "retention_lag_min",
  "is_retest",
  "is_burn_in",
  "post_error_trial",
  "late_spillover",
  "is_effort_anchor",
  "time_pressured",
  "adaptive_deadline_ms",
  "deadline_exceeded",
  "overtime_ms",
  "overtime_auto_committed",
  "qualifier_family",
  "heuristic_lure_option",
  "heuristic_lure_captured",
  "composite_mastery_rank",
  "triage_rank_1_to_4",
  "triage_was_weak_item",
  "onset_perf_ms",
  "response_perf_ms",
  "rt_ms",
  "os_rt_ms",
  "response_value",
  "verbatim_text",
  "correct",
  "pcu_proportion",
  "secondary_math_correct",
  "tier1_score_0_3",
  "tier2_score_0_3",
  "hook_rescued_count",
  "hook_verified",
  "transfer_4afc_correct",
  "typo_self_correction",
  "is_perseveration",
  "is_intrusion",
  "intrusion_subtype",
  "lure_type",
  "confidence_pct",
  "chance_floor_pct",
  "changed_answer",
  "first_choice_correct",
  "stem_encoding_ms",
  "choice_deliberation_ms",
  "first_hovered_option",
  "option_dwell_a_ms",
  "option_dwell_b_ms",
  "option_dwell_c_ms",
  "option_dwell_d_ms",
  "lure_oscillations",
  "first_pass_wpm",
  "reinspection_dwell_ms",
  "regressive_reinspections",
  "md_px",
  "md_over_chord",
  "normalized_md_ratio",
  "auc_px_ms",
  "x_flips",
  "fitts_bounced_requeued",
  "fast_guess_flag",
  "timeout_flag",
  "extra_json",
] as const;

export type CsvTrialColumn = (typeof CSV_TRIAL_COLUMNS)[number];

export interface MotorBaseline {
  fitts_nominal_tp_bps: number | null;
  fitts_iso_tp_1d_bps: number | null;
  cell_we_1d_px: number[];
  cell_sigma_2d_px: number[];
  cell_undershoot_bias_px: number[];
  mean_undershoot_bias_px: number | null;
  fitts_intercept_a_ms: number | null;
  fitts_slope_b_ms_bit: number | null;
  baseline_md_px: number | null;
  baseline_md_over_d: number | null;
  fitts_miss_rate: number | null;
  fitts_requeue_count: number;
  typing_gross_wpm: number | null;
  typing_net_wpm: number | null;
  typing_accuracy_pct: number | null;
  typing_active_elapsed_ms: number | null;
  typing_interkey_median_ms: number | null;
  typing_backspace_rate: number | null;
  measured_fps: number | null;
  median_frame_ms: number | null;
  low_power_throttled: boolean;
  browser_zoom_flagged: boolean;
}

export interface StageTimingLog {
  stage_id: number;
  entered_epoch_ms: number;
  completed_epoch_ms: number | null;
  entered_perf_ms: number;
  completed_perf_ms: number | null;
  clock_sleep_drift_ms: number;
  hidden_blur_ms: number;
  blur_count: number;
}

export interface TrialRecord {
  session_uid: string;
  study_code?: string;
  counterbalance_seed: number;
  is_synthetic: boolean;
  stage_id: number;
  paradigm: string;
  block?: string | number;
  trial_index: number;
  presentation_pos?: number;
  output_pos?: number;
  irt_ms?: number;
  go_run_length?: number;
  isi_regime?: string;
  censoring_horizon_ms?: number;
  isolated_censored_lapse?: boolean;
  post_interruption_lag_index?: number;
  set_size?: number;
  stimulus_id?: string;
  category?: string;
  list_b_category_shared?: boolean;
  condition?: string;
  actual_audio_state?: string;
  assigned_oa_format?: string;
  format_code?: string;
  encoding_mode?: string;
  retrieval_hook_type?: string;
  retention_lag_min?: number;
  is_retest?: boolean;
  is_burn_in?: boolean;
  post_error_trial?: boolean;
  late_spillover?: boolean;
  is_effort_anchor?: boolean;
  time_pressured?: boolean;
  adaptive_deadline_ms?: number;
  deadline_exceeded?: boolean;
  overtime_ms?: number;
  overtime_auto_committed?: boolean;
  qualifier_family?: string;
  heuristic_lure_option?: string;
  heuristic_lure_captured?: boolean;
  composite_mastery_rank?: number;
  triage_rank_1_to_4?: number;
  triage_was_weak_item?: boolean;
  onset_perf_ms?: number;
  response_perf_ms?: number;
  rt_ms?: number;
  os_rt_ms?: number;
  response_value?: string | number;
  verbatim_text?: string;
  correct?: boolean | number;
  pcu_proportion?: number;
  secondary_math_correct?: boolean | number;
  tier1_score_0_3?: number;
  tier2_score_0_3?: number;
  hook_rescued_count?: number;
  hook_verified?: boolean;
  transfer_4afc_correct?: boolean | number;
  typo_self_correction?: boolean;
  is_perseveration?: boolean;
  is_intrusion?: boolean;
  intrusion_subtype?: string;
  lure_type?: string;
  confidence_pct?: number;
  chance_floor_pct?: number;
  changed_answer?: boolean;
  first_choice_correct?: boolean;
  stem_encoding_ms?: number;
  choice_deliberation_ms?: number;
  first_hovered_option?: string;
  option_dwell_a_ms?: number;
  option_dwell_b_ms?: number;
  option_dwell_c_ms?: number;
  option_dwell_d_ms?: number;
  lure_oscillations?: number;
  first_pass_wpm?: number;
  reinspection_dwell_ms?: number;
  regressive_reinspections?: number;
  md_px?: number;
  md_over_chord?: number;
  normalized_md_ratio?: number;
  auc_px_ms?: number;
  x_flips?: number;
  fitts_bounced_requeued?: boolean;
  fast_guess_flag?: boolean;
  timeout_flag?: boolean;
  extra_json?: string;
}

export interface FittsTrajectoryPoint {
  t: number;
  x: number;
  y: number;
}

export interface FittsTrajectoryRecord {
  trial_index: number;
  cell_index: number;
  d_px: number;
  w_px: number;
  angle_deg: number;
  target_x: number;
  target_y: number;
  click_x: number;
  click_y: number;
  mt_ms: number;
  requeued: boolean;
  hit: boolean;
  points: FittsTrajectoryPoint[];
}

export interface IntakeProfile {
  study_code: string;
  // Acute today state
  wake_time_today: string;
  hours_awake_at_test: number | null;
  sleep_hours_last_night: number | null;
  acute_stimulant_caffeine_today: string;
  acute_exercise_today: string;
  // Habitual ecology
  circadian_peak: string;
  circadian_trough: string;
  sleep_fragmentation: string;
  sleep_inertia: string;
  workout_to_study_timing: string;
  study_vs_exam_state_alignment: string;
  primary_encoding_habits: string[];
  acoustic_preference: string;
  top_exam_bottlenecks: string[];
}

export interface TelemetryMeta {
  session_uid: string;
  battery_version: string;
  created_epoch_ms: number;
  is_synthetic_simulation: boolean;
  synthetic_phenotype?: string;
  counterbalance_seed: number;
  day1_completed_epoch_ms: number | null;
  followup_24h_completed_epoch_ms: number | null;
  sleep_hours_before_day2: number | null;
  sleep_awakenings_day2: number | null;
  audio_output_type: "headphones" | "speakers" | "";
  audio_calibrated_gain: number;
  audio_sample_rate: number | null;
  pink_buffer_duration_sec: number | null;
  ifft_imag_max_err: number | null;
  tts_verified: boolean;
  tts_voice_name: string;
  calibrated_tts_rate: number;
  dpr: number;
  viewport_w: number;
  viewport_h: number;
  // Optional Day-2 fields (added for the clinician copy and the overnight check-in)
  day2_return_token?: string;
  day2_return_url?: string;
  day2_medication_state?: "similar" | "different" | "na" | "";
}

export interface SyncRecord {
  jsonFilename: string | null;
  csvFilename: string | null;
  followupJsonFilename: string | null;
  followupCsvFilename: string | null;
}

export interface MasterTelemetryPayload {
  meta: TelemetryMeta;
  intake: IntakeProfile;
  motor_baseline: MotorBaseline;
  stage_timings: Record<number, StageTimingLog>;
  trials: TrialRecord[];
  fitts_trajectories: FittsTrajectoryRecord[];
  sync_record: SyncRecord;
  current_stage: number;
  completed_stages: number[];
  day1_return_token: string | null;
}

export interface StageProps {
  payload: MasterTelemetryPayload;
  onSaveStageTrials: (stageId: number, paradigm: string, rows: TrialRecord[]) => void;
  onUpdateBaseline?: (b: Partial<MotorBaseline>) => void;
  onUpdateMeta?: (m: Partial<MasterTelemetryPayload["meta"]>) => void;
  onUpdateIntake?: (i: Partial<IntakeProfile>) => void;
  onSaveFittsTrajectories?: (trajectories: FittsTrajectoryRecord[]) => void;
  onCompleteStage: () => void;
  onJumpToStage?: (stageId: number) => void;
  onUpdateSyncRecord?: (s: Partial<SyncRecord>) => void;
  onRestoreFromReturnToken?: (tokenPayload: ReturnTokenPayload) => void;
  coachMode?: boolean;
  experimentId?: string;
}

export interface ReturnTokenPayload {
  v: 1;
  u: string; // session_uid
  c: string; // study_code
  s: number; // counterbalance_seed (0-3)
  t: number; // day1_completed_epoch_ms
  m: number; // audio_calibrated_gain * 100 rounded
  l: number; // typing_net_wpm rounded
}

export function generateSessionUid(): string {
  return `sm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function generateCounterbalanceSeed(): number {
  return Math.floor(Math.random() * 4);
}

export function createDefaultMotorBaseline(): MotorBaseline {
  return {
    fitts_nominal_tp_bps: null,
    fitts_iso_tp_1d_bps: null,
    cell_we_1d_px: [],
    cell_sigma_2d_px: [],
    cell_undershoot_bias_px: [],
    mean_undershoot_bias_px: null,
    fitts_intercept_a_ms: null,
    fitts_slope_b_ms_bit: null,
    baseline_md_px: null,
    baseline_md_over_d: null,
    fitts_miss_rate: null,
    fitts_requeue_count: 0,
    typing_gross_wpm: null,
    typing_net_wpm: null,
    typing_accuracy_pct: null,
    typing_active_elapsed_ms: null,
    typing_interkey_median_ms: null,
    typing_backspace_rate: null,
    measured_fps: null,
    median_frame_ms: null,
    low_power_throttled: false,
    browser_zoom_flagged: false,
  };
}

export function createDefaultIntake(): IntakeProfile {
  return {
    study_code: "",
    wake_time_today: "",
    hours_awake_at_test: null,
    sleep_hours_last_night: null,
    acute_stimulant_caffeine_today: "",
    acute_exercise_today: "",
    circadian_peak: "",
    circadian_trough: "",
    sleep_fragmentation: "",
    sleep_inertia: "",
    workout_to_study_timing: "",
    study_vs_exam_state_alignment: "",
    primary_encoding_habits: [],
    acoustic_preference: "",
    top_exam_bottlenecks: [],
  };
}

export function createDefaultPayload(): MasterTelemetryPayload {
  const uid = generateSessionUid();
  const seed = generateCounterbalanceSeed();
  const dpr = typeof window !== "undefined" ? Number((window.devicePixelRatio || 1).toFixed(2)) : 1;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
  const vh = typeof window !== "undefined" ? window.innerHeight : 900;

  return {
    meta: {
      session_uid: uid,
      battery_version: "GATE6_V1",
      created_epoch_ms: Date.now(),
      is_synthetic_simulation: false,
      counterbalance_seed: seed,
      day1_completed_epoch_ms: null,
      followup_24h_completed_epoch_ms: null,
      sleep_hours_before_day2: null,
      sleep_awakenings_day2: null,
      audio_output_type: "",
      audio_calibrated_gain: 0.35,
      audio_sample_rate: null,
      pink_buffer_duration_sec: null,
      ifft_imag_max_err: null,
      tts_verified: false,
      tts_voice_name: "",
      calibrated_tts_rate: 1.05,
      dpr,
      viewport_w: vw,
      viewport_h: vh,
    },
    intake: createDefaultIntake(),
    motor_baseline: createDefaultMotorBaseline(),
    stage_timings: {},
    trials: [],
    fitts_trajectories: [],
    sync_record: {
      jsonFilename: null,
      csvFilename: null,
      followupJsonFilename: null,
      followupCsvFilename: null,
    },
    current_stage: 0,
    completed_stages: [],
    day1_return_token: null,
  };
}

export function deepMergePayload(raw: unknown): MasterTelemetryPayload {
  const defaults = createDefaultPayload();
  if (!raw || typeof raw !== "object") {
    return defaults;
  }
  const obj = raw as Partial<MasterTelemetryPayload>;
  return {
    meta: {
      ...defaults.meta,
      ...(obj.meta && typeof obj.meta === "object" ? obj.meta : {}),
    },
    intake: {
      ...defaults.intake,
      ...(obj.intake && typeof obj.intake === "object" ? obj.intake : {}),
      primary_encoding_habits: Array.isArray(obj.intake?.primary_encoding_habits)
        ? obj.intake.primary_encoding_habits
        : defaults.intake.primary_encoding_habits,
      top_exam_bottlenecks: Array.isArray(obj.intake?.top_exam_bottlenecks)
        ? obj.intake.top_exam_bottlenecks
        : defaults.intake.top_exam_bottlenecks,
    },
    motor_baseline: {
      ...defaults.motor_baseline,
      ...(obj.motor_baseline && typeof obj.motor_baseline === "object" ? obj.motor_baseline : {}),
      cell_we_1d_px: Array.isArray(obj.motor_baseline?.cell_we_1d_px)
        ? obj.motor_baseline.cell_we_1d_px
        : [],
      cell_sigma_2d_px: Array.isArray(obj.motor_baseline?.cell_sigma_2d_px)
        ? obj.motor_baseline.cell_sigma_2d_px
        : [],
      cell_undershoot_bias_px: Array.isArray(obj.motor_baseline?.cell_undershoot_bias_px)
        ? obj.motor_baseline.cell_undershoot_bias_px
        : [],
    },
    stage_timings:
      obj.stage_timings && typeof obj.stage_timings === "object" ? obj.stage_timings : {},
    trials: Array.isArray(obj.trials) ? obj.trials : [],
    fitts_trajectories: Array.isArray(obj.fitts_trajectories) ? obj.fitts_trajectories : [],
    sync_record: {
      ...defaults.sync_record,
      ...(obj.sync_record && typeof obj.sync_record === "object" ? obj.sync_record : {}),
    },
    current_stage:
      typeof obj.current_stage === "number" && obj.current_stage >= 0 && obj.current_stage <= 10
        ? obj.current_stage
        : 0,
    completed_stages: Array.isArray(obj.completed_stages) ? obj.completed_stages : [],
    day1_return_token: typeof obj.day1_return_token === "string" ? obj.day1_return_token : null,
  };
}
