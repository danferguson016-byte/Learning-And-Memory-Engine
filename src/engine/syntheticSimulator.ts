import { getInvariantListASchedule } from "../data/cvltLexicon";
import { buildStage6OspanBank, buildStage6Schedule } from "../data/stage6CrossoverBank";
import {
  buildDot2AFCSchedule,
  select8HypercorrectionTargets,
  STAGE7A_PARAGRAPHS,
  STAGE7A_QUESTIONS,
  STAGE7C_ALL_STEMS,
  STAGE7C_SCORED_STEMS,
  type OptionLetter,
} from "../data/stage7DecisionBank";
import {
  derangeStemForRetest,
  INVENTORY_SUBSCALES,
  STAGE8A_INVENTORY_60,
  type InventorySubscale,
} from "../data/stage8InventoryBank";
import {
  createDefaultPayload,
  type MasterTelemetryPayload,
  type TrialRecord,
} from "../types/telemetry";
import {
  computeEzDdm,
  computeIsoFittsMetrics,
  encodeReturnToken,
  FITTS_CELLS,
  type FittsValidObservation,
} from "./scoringUtils";

export type SyntheticPhenotype =
  | "ADHD Cue-Dependent / Fluency Illusion"
  | "ADHD High-Tau Phasic Lapse"
  | "High-WM Exam Choking"
  | "Self-Regulated Benchmark";

export const SYNTHETIC_PHENOTYPES: SyntheticPhenotype[] = [
  "ADHD Cue-Dependent / Fluency Illusion",
  "ADHD High-Tau Phasic Lapse",
  "High-WM Exam Choking",
  "Self-Regulated Benchmark",
];

interface PhenoParams {
  accBase: number;
  rtMean: number;
  tauLapseProb: number;
  pressurePenalty: number;
  overconfBias: number;
  fittsMtScale: number;
  typingWpm: number;
  cueRescueLift: number;
  triageSkill: number;
  selfRegBase: number;
}

const PHENO_MAP: Record<SyntheticPhenotype, PhenoParams> = {
  "ADHD Cue-Dependent / Fluency Illusion": {
    accBase: 0.72,
    rtMean: 540,
    tauLapseProb: 0.09,
    pressurePenalty: 0.08,
    overconfBias: 20,
    fittsMtScale: 1.05,
    typingWpm: 58,
    cueRescueLift: 1.15,
    triageSkill: 0.48,
    selfRegBase: 2.7,
  },
  "ADHD High-Tau Phasic Lapse": {
    accBase: 0.76,
    rtMean: 590,
    tauLapseProb: 0.22,
    pressurePenalty: 0.11,
    overconfBias: 11,
    fittsMtScale: 1.15,
    typingWpm: 51,
    cueRescueLift: 0.65,
    triageSkill: 0.65,
    selfRegBase: 2.9,
  },
  "High-WM Exam Choking": {
    accBase: 0.91,
    rtMean: 470,
    tauLapseProb: 0.03,
    pressurePenalty: 0.29,
    overconfBias: -6,
    fittsMtScale: 0.92,
    typingWpm: 74,
    cueRescueLift: 0.35,
    triageSkill: 0.85,
    selfRegBase: 3.6,
  },
  "Self-Regulated Benchmark": {
    accBase: 0.89,
    rtMean: 460,
    tauLapseProb: 0.02,
    pressurePenalty: 0.04,
    overconfBias: 2,
    fittsMtScale: 0.9,
    typingWpm: 69,
    cueRescueLift: 0.4,
    triageSkill: 0.92,
    selfRegBase: 4.2,
  },
};

export function generateSyntheticDataset(phenotype: SyntheticPhenotype): MasterTelemetryPayload {
  const p = PHENO_MAP[phenotype];
  const payload = createDefaultPayload();
  const uid = payload.meta.session_uid;
  const seed = payload.meta.counterbalance_seed;

  let rng = (Date.now() ^ (seed * 2654435761)) >>> 0;
  const rand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };
  const gauss = () =>
    Math.sqrt(-2 * Math.log(Math.max(1e-6, rand()))) * Math.cos(2 * Math.PI * rand());

  const nowEpoch = Date.now();

  payload.meta = {
    ...payload.meta,
    is_synthetic_simulation: true,
    synthetic_phenotype: phenotype,
    day1_completed_epoch_ms: nowEpoch,
    audio_output_type: "headphones",
    audio_calibrated_gain: 0.38,
    audio_sample_rate: 48000,
    pink_buffer_duration_sec: 10.923,
    ifft_imag_max_err: 2.14e-16,
    tts_verified: true,
    tts_voice_name: "System Natural English (en-US)",
    calibrated_tts_rate: 1.08,
  };
  payload.intake = {
    ...payload.intake,
    study_code: "SM-SIM",
    wake_time_today: "06:45",
    hours_awake_at_test: 4.2,
    sleep_hours_last_night: phenotype.includes("ADHD") ? 6.4 : 7.8,
    acute_stimulant_caffeine_today: "moderate_coffee",
    acute_exercise_today: "light_walk",
    primary_encoding_habits: ["self_testing", "concept_mapping"],
    top_exam_bottlenecks: ["time_pressure_rushing", "qualifier_misreads"],
  };

  const trials: TrialRecord[] = [];
  const fittsObs: FittsValidObservation[] = [];

  const baseRow = (stage_id: number, paradigm: string, trial_index: number): TrialRecord => ({
    session_uid: uid,
    study_code: "SM-SIM",
    counterbalance_seed: seed,
    is_synthetic: true,
    stage_id,
    paradigm,
    trial_index,
  });

  /* ------------------------ STAGE 1: Motor & Typing ------------------------ */
  for (let i = 0; i < 40; i++) {
    const cell = FITTS_CELLS[i % 4];
    const idNom = Math.log2(cell.dPx / cell.wPx + 1);
    const mt = Math.round((155 + 148 * idNom) * p.fittsMtScale + gauss() * 28);
    const eX = Number((-3.8 + gauss() * (cell.wPx * 0.17)).toFixed(2));
    const eY = Number((gauss() * (cell.wPx * 0.15)).toFixed(2));
    const hit = Math.hypot(eX, eY) <= cell.wPx / 2;
    const mdPx = Number((Math.abs(gauss()) * (cell.dPx * 0.065)).toFixed(2));
    const mdOver = Number((mdPx / cell.dPx).toFixed(4));
    fittsObs.push({
      cellIndex: cell.cellIndex,
      dPx: cell.dPx,
      wPx: cell.wPx,
      mtMs: mt,
      eX,
      eY,
      hit,
      mdPx,
      mdOverChord: mdOver,
    });
    trials.push({
      ...baseRow(1, "fitts_iso_ring", i + 1),
      block: Math.floor(i / 4) + 1,
      condition: cell.label,
      rt_ms: mt,
      correct: hit ? 1 : 0,
      md_px: mdPx,
      md_over_chord: mdOver,
      auc_px_ms: Math.round(mdPx * mt * 0.52),
      x_flips: rand() < 0.2 ? 1 : 0,
      fitts_bounced_requeued: false,
    });
  }
  const isoMetrics = computeIsoFittsMetrics(fittsObs, 1);
  trials.push({
    ...baseRow(1, "typing_covariate", 1),
    rt_ms: 17400,
    correct: 1,
    response_value: p.typingWpm,
  });

  payload.motor_baseline = {
    ...payload.motor_baseline,
    ...isoMetrics,
    typing_gross_wpm: Number((p.typingWpm + 4.2).toFixed(1)),
    typing_net_wpm: p.typingWpm,
    typing_accuracy_pct: 95.8,
    typing_active_elapsed_ms: 17400,
    typing_interkey_median_ms: Math.round(12000 / p.typingWpm),
    typing_backspace_rate: 0.042,
    measured_fps: 60.0,
    median_frame_ms: 16.67,
    low_power_throttled: false,
    browser_zoom_flagged: false,
  };

  /* ------------------------ STAGE 2: CVLT Acquisition ---------------------- */
  const listA = getInvariantListASchedule(seed);
  let s2Idx = 0;
  for (let tr = 1; tr <= 5; tr++) {
    for (let j = 0; j < 16; j++) {
      const item = listA[j];
      const hit = rand() < Math.min(0.95, p.accBase - 0.14 + tr * 0.055);
      if (hit || rand() < 0.12) {
        s2Idx += 1;
        trials.push({
          ...baseRow(2, tr <= 4 ? "CVLT_LEARNING" : "CVLT_SDFR", s2Idx),
          block: tr <= 4 ? `A_T${tr}` : "SDFR",
          presentation_pos: item.presentationPos,
          output_pos: s2Idx,
          stimulus_id: item.stimulusId,
          category: item.categoryLabel,
          rt_ms: Math.round(920 + rand() * 820),
          correct: hit ? 1 : 0,
          is_intrusion: !hit,
        });
      }
    }
  }

  /* ------------------------ STAGE 3: Monochrome CPT ------------------------ */
  for (let i = 0; i < 120; i++) {
    const isLapse = rand() < p.tauLapseProb;
    const isNoGo = i % 4 === 3;
    const rt = isLapse ? Math.round(1150 + rand() * 680) : Math.round(p.rtMean + gauss() * 62);
    trials.push({
      ...baseRow(3, "MONOCHROME_CPT", i + 1),
      block: i < 60 ? "BLOCK_1" : "BLOCK_2",
      isi_regime: i % 30 < 15 ? "FAST_1100" : "SLOW_1800",
      go_run_length: i % 4,
      isolated_censored_lapse: isLapse,
      rt_ms: Math.max(165, rt),
      correct: (isNoGo ? rand() < p.accBase - 0.08 : !isLapse) ? 1 : 0,
      fast_guess_flag: rt < 180,
    });
  }

  /* ------------------------ STAGE 4: Corsi & Mental Rotation --------------- */
  for (let i = 0; i < 12; i++) {
    const sz = 4 + Math.floor(i / 3);
    const ok = rand() < Math.max(0.35, p.accBase - (sz - 4) * 0.12);
    trials.push({
      ...baseRow(4, "CORSI_SPAN", i + 1),
      block: i < 6 ? "FORWARD" : "BACKWARD",
      set_size: sz,
      rt_ms: Math.round(2100 + sz * 340),
      correct: ok ? 1 : 0,
    });
  }
  for (let i = 0; i < 24; i++) {
    const deg = [0, 60, 120, 180][i % 4];
    const ok = rand() < Math.max(0.5, p.accBase - deg * 0.0008);
    trials.push({
      ...baseRow(4, "MENTAL_ROTATION_2D", i + 1),
      condition: `DEG_${deg}`,
      rt_ms: Math.round(920 + deg * 6.5 + gauss() * 140),
      correct: ok ? 1 : 0,
    });
  }

  /* ------------------------ STAGE 5: 20-Min Verbal Vault ------------------- */
  for (let i = 0; i < 16; i++) {
    const item = listA[i];
    const hit = rand() < p.accBase;
    trials.push({
      ...baseRow(5, "CVLT_LDFR", i + 1),
      presentation_pos: item.presentationPos,
      stimulus_id: item.stimulusId,
      category: item.categoryLabel,
      retention_lag_min: 20,
      rt_ms: Math.round(1050 + rand() * 750),
      correct: hit ? 1 : 0,
    });
  }
  for (let i = 0; i < 48; i++) {
    const isTarget = i < 16;
    const hit = rand() < (isTarget ? p.accBase : Math.min(0.95, p.accBase + 0.04));
    const conf = Math.min(
      100,
      Math.max(50, Math.round((hit ? 80 : 60) + p.overconfBias + gauss() * 8))
    );
    trials.push({
      ...baseRow(5, "CVLT_RECOGNITION", i + 1),
      retention_lag_min: 20,
      lure_type: isTarget ? "TARGET_A" : i < 32 ? "LURE_B_SHARED" : "LURE_SEMANTIC",
      rt_ms: Math.round(960 + rand() * 680),
      correct: hit ? 1 : 0,
      confidence_pct: conf,
      chance_floor_pct: 50,
    });
  }

  /* ------------------------ STAGE 6: OA(16) Crossover + Sensory OSPAN ------ */
  const s6Schedule = buildStage6Schedule(seed);
  const s6Ospan = buildStage6OspanBank(seed);
  const s6SysRows: TrialRecord[] = [];

  for (const cell of s6Schedule) {
    const modeBoost = cell.encodingMode === "PURE_PASSIVE" ? -0.35 : 0.35;
    const t1Raw = Math.round(
      Math.min(3, Math.max(0, p.accBase * 2.6 + modeBoost + gauss() * 0.7))
    );
    const t2Raw = Math.min(
      3,
      Math.max(t1Raw, Math.round(t1Raw + (rand() < 0.55 ? p.cueRescueLift : 0)))
    );
    const transferHit = rand() < Math.min(0.96, p.accBase + (t2Raw - 1.5) * 0.08);
    const conf = Math.min(
      100,
      Math.max(0, Math.round((t1Raw / 3) * 85 + p.overconfBias + gauss() * 10))
    );

    const row: TrialRecord = {
      ...baseRow(6, "CROSSOVER_SYSTEM", cell.slotIndex + 1),
      block: cell.quarter,
      presentation_pos: cell.slotIndex + 1,
      stimulus_id: cell.system.systemId,
      condition: `CYCLE_${cell.cycle}`,
      assigned_oa_format: cell.assignedFormat,
      format_code: cell.assignedFormat,
      encoding_mode: cell.encodingMode,
      retrieval_hook_type: cell.retrievalHook,
      retention_lag_min: Number((4.8 + rand() * 0.6).toFixed(2)),
      rt_ms: Math.round(14500 + rand() * 5500),
      tier1_score_0_3: t1Raw,
      tier2_score_0_3: t2Raw,
      hook_rescued_count: t2Raw - t1Raw,
      hook_verified: rand() < p.accBase,
      transfer_4afc_correct: transferHit ? 1 : 0,
      correct: transferHit ? 1 : 0,
      confidence_pct: conf,
      chance_floor_pct: 0,
    };
    s6SysRows.push(row);
    trials.push(row);
  }

  // OSPAN 4 warmup + 6 mini-blocks x 12 math = 76 math rows, 18 set rows
  let mIdx = 0;
  let setIdx = 0;
  for (const eq of s6Ospan.warmupEquations) {
    mIdx += 1;
    trials.push({
      ...baseRow(6, "OSPAN_MATH", mIdx),
      block: "WARMUP",
      stimulus_id: eq.equationId,
      condition: "QUIET",
      is_burn_in: true,
      rt_ms: Math.round(1800 + rand() * 500),
      correct: 1,
      secondary_math_correct: 1,
    });
  }
  const allMiniBlocks = [...s6Ospan.cycle1MiniBlocks, ...s6Ospan.cycle2MiniBlocks];
  for (const mb of allMiniBlocks) {
    const sensoryPenalty =
      mb.sensoryCondition === "QUIET"
        ? 0
        : mb.sensoryCondition === "PINK_NOISE"
          ? 0.06
          : 0.11;
    for (const s of mb.sets) {
      let mathOk = 0;
      for (const it of s.items) {
        mIdx += 1;
        const ok = rand() < Math.max(0.72, 0.94 - sensoryPenalty);
        if (ok) mathOk += 1;
        trials.push({
          ...baseRow(6, "OSPAN_MATH", mIdx),
          block: `C${mb.cycle}_MB${mb.miniBlockIndex + 1}`,
          set_size: s.setSize,
          stimulus_id: it.equation.equationId,
          condition: mb.sensoryCondition,
          is_burn_in: false,
          adaptive_deadline_ms: 3650,
          rt_ms: Math.round(1750 + rand() * 850),
          correct: ok ? 1 : 0,
          secondary_math_correct: ok ? 1 : 0,
        });
      }
      setIdx += 1;
      const pcu = Number(
        Math.min(1, Math.max(0.2, p.accBase - sensoryPenalty + gauss() * 0.12)).toFixed(3)
      );
      trials.push({
        ...baseRow(6, "OSPAN_SET", setIdx),
        block: `C${mb.cycle}_MB${mb.miniBlockIndex + 1}`,
        set_size: s.setSize,
        condition: mb.sensoryCondition,
        adaptive_deadline_ms: 3650,
        rt_ms: Math.round(2800 + s.setSize * 400),
        pcu_proportion: pcu,
        secondary_math_correct: Number((mathOk / s.setSize).toFixed(3)),
        correct: pcu >= 0.99 ? 1 : 0,
      });
    }
  }
  trials.push({
    ...baseRow(6, "STAGE6_SUMMARY", 1),
    block: "SUMMARY",
    adaptive_deadline_ms: 3650,
    tier1_score_0_3: Number(
      (s6SysRows.reduce((a, r) => a + (r.tier1_score_0_3 ?? 0), 0) / s6SysRows.length).toFixed(3)
    ),
  });

  /* ------------------------ STAGE 7: Reading, EZ-DDM & ABBA 4AFC ----------- */
  for (const para of STAGE7A_PARAGRAPHS) {
    const wpm = Math.round(215 - para.index * 5 + gauss() * 14);
    trials.push({
      ...baseRow(7, "FOVEAL_READING_PARA", para.index + 1),
      block: para.column,
      stimulus_id: para.id,
      first_pass_wpm: wpm,
      reinspection_dwell_ms: rand() < 0.35 ? Math.round(1200 + rand() * 1800) : 0,
      regressive_reinspections: rand() < 0.35 ? 1 : 0,
      rt_ms: Math.round((60 / Math.max(90, wpm)) * 60000),
    });
  }
  for (let i = 0; i < STAGE7A_QUESTIONS.length; i++) {
    const q = STAGE7A_QUESTIONS[i];
    const ok = rand() < p.accBase;
    trials.push({
      ...baseRow(7, "FOVEAL_READING_QA", i + 1),
      block: q.category,
      stimulus_id: q.id,
      category: q.category,
      rt_ms: Math.round(5800 + rand() * 3400),
      response_value: ok ? q.correctOption : "A",
      correct: ok ? 1 : 0,
      confidence_pct: Math.min(100, Math.max(25, Math.round(72 + p.overconfBias))),
      chance_floor_pct: 25,
    });
  }

  const dotSched = buildDot2AFCSchedule(seed);
  const allDots = [...dotSched.half1, ...dotSched.half2];
  const dotLowRts: number[] = [];
  const dotHighRts: number[] = [];
  let lowOk = 0;
  let lowN = 0;
  let highOk = 0;
  let highN = 0;
  for (const d of allDots) {
    const prob =
      d.coherenceBand === "EFFORT_ANCHOR"
        ? 0.98
        : d.coherenceBand === "HIGH"
          ? Math.min(0.95, p.accBase + 0.04)
          : Math.max(0.58, p.accBase - 0.14);
    const ok = rand() < prob;
    const rt = Math.max(
      240,
      Math.round((d.coherenceBand === "LOW" ? p.rtMean + 180 : p.rtMean + 40) + gauss() * 95)
    );
    if (!d.isBurnIn && !d.isEffortAnchor) {
      if (d.coherenceBand === "LOW") {
        lowN += 1;
        if (ok) {
          lowOk += 1;
          dotLowRts.push(rt);
        }
      } else {
        highN += 1;
        if (ok) {
          highOk += 1;
          dotHighRts.push(rt);
        }
      }
    }
    trials.push({
      ...baseRow(7, "DOT_2AFC_DDM", d.trialIndex),
      block: `HALF_${d.halfBlock}`,
      stimulus_id: `DOT_${d.trialIndex}`,
      condition: d.coherenceBand,
      is_burn_in: d.isBurnIn,
      is_effort_anchor: d.isEffortAnchor,
      rt_ms: rt,
      correct: ok ? 1 : 0,
    });
  }

  const s7StemRows: TrialRecord[] = [];
  for (let i = 0; i < STAGE7C_ALL_STEMS.length; i++) {
    const st = STAGE7C_ALL_STEMS[i];
    const accProb = Math.max(0.32, p.accBase - (st.timePressured ? p.pressurePenalty : 0));
    const ok = rand() < accProb;
    const chosen: OptionLetter = ok ? st.correctOption : st.heuristicLureOption;
    const conf = Math.min(
      100,
      Math.max(25, Math.round((ok ? 78 : 66) + p.overconfBias + gauss() * 9))
    );
    const stemEnc = Math.round((st.timePressured ? 6200 : 8800) + rand() * 2400);
    const choiceDelib = Math.round((st.timePressured ? 5400 : 7900) + rand() * 2900);

    const row: TrialRecord = {
      ...baseRow(7, "STEM_4AFC", i + 1),
      block: st.block,
      stimulus_id: st.stimulusId,
      condition: st.timePressured ? "PRESSURED" : "UNTIMED",
      is_burn_in: st.isBurnIn,
      time_pressured: st.timePressured,
      adaptive_deadline_ms: st.timePressured ? 22500 : undefined,
      deadline_exceeded: false,
      overtime_ms: 0,
      overtime_auto_committed: false,
      qualifier_family: st.qualifierFamily,
      heuristic_lure_option: st.heuristicLureOption,
      heuristic_lure_captured: chosen === st.heuristicLureOption,
      rt_ms: stemEnc + choiceDelib,
      response_value: chosen,
      correct: ok ? 1 : 0,
      confidence_pct: conf,
      chance_floor_pct: 25,
      changed_answer: rand() < 0.18,
      first_choice_correct: ok,
      stem_encoding_ms: stemEnc,
      choice_deliberation_ms: choiceDelib,
      first_hovered_option: chosen,
      option_dwell_a_ms: Math.round(900 + rand() * 900),
      option_dwell_b_ms: Math.round(900 + rand() * 900),
      option_dwell_c_ms: Math.round(900 + rand() * 900),
      option_dwell_d_ms: Math.round(900 + rand() * 900),
      lure_oscillations: ok ? 1 : 3,
      first_pass_wpm: Math.round(195 + gauss() * 18),
      regressive_reinspections: ok ? 0 : 2,
      md_px: Number((16 + rand() * 22).toFixed(1)),
      x_flips: ok ? 1 : 2,
    };
    s7StemRows.push(row);
    trials.push(row);
  }

  const selected8Ids = select8HypercorrectionTargets(s7StemRows);
  const lowMean = dotLowRts.reduce((a, b) => a + b, 0) / Math.max(1, dotLowRts.length);
  const highMean = dotHighRts.reduce((a, b) => a + b, 0) / Math.max(1, dotHighRts.length);
  const ddmLow = computeEzDdm(lowOk / Math.max(1, lowN), lowMean, 12000, 0.5);
  const ddmHigh = computeEzDdm(highOk / Math.max(1, highN), highMean, 9000, 0.5);

  trials.push({
    ...baseRow(7, "STAGE7_SUMMARY", 1),
    block: "SUMMARY",
    adaptive_deadline_ms: 22500,
    extra_json: JSON.stringify({
      selected8Ids,
      ez_ddm: {
        v_low: ddmLow.drift_v,
        v_high: ddmHigh.drift_v,
        a: ddmHigh.boundary_a,
        ter_sec: ddmHigh.non_decision_t0,
      },
      abba_choking_delta: Number((-p.pressurePenalty).toFixed(3)),
      reading_wpm_slope: -4.8,
    }),
  });

  /* ------------------------ STAGE 8A: 60-Item Likert Inventory ------------- */
  const subMeans: Record<string, number> = {};
  const subAcc: Record<InventorySubscale, number[]> = {
    TASK_INITIATION: [],
    SUSTAINED_VIGILANCE: [],
    METACOGNITIVE_CALIBRATION: [],
    ACTIVE_RETRIEVAL: [],
    DISTRIBUTED_INTERLEAVING: [],
    INTERFERENCE_HYGIENE: [],
    EXAM_AUTONOMIC_COMPOSURE: [],
    QUALIFIER_PRECISION: [],
    SENSORY_GATING: [],
  };
  for (const item of STAGE8A_INVENTORY_60) {
    let raw: number;
    if (item.expectedAttentionValue !== undefined) {
      raw = item.expectedAttentionValue;
    } else if (
      item.subscale === "VALIDITY_INFREQ_1" ||
      item.subscale === "VALIDITY_INFREQ_2"
    ) {
      raw = 1;
    } else if (item.subscale === "VALIDITY_SYN_A" || item.subscale === "VALIDITY_SYN_B") {
      raw = Math.min(5, Math.max(1, Math.round(p.selfRegBase)));
    } else {
      const targetScored = Math.min(5, Math.max(1, Math.round(p.selfRegBase + gauss() * 0.75)));
      raw = item.isReverse ? 6 - targetScored : targetScored;
      subAcc[item.subscale as InventorySubscale].push(targetScored);
    }
    trials.push({
      ...baseRow(8, "LIKERT_INVENTORY", item.globalIndex),
      block: `PAGE_${item.page}`,
      stimulus_id: item.itemId,
      category: item.subscale,
      condition: item.isValidity ? "VALIDITY" : item.isReverse ? "REVERSE" : "FORWARD",
      rt_ms: Math.round(1800 + rand() * 1400),
      response_value: raw,
    });
  }
  for (const sub of INVENTORY_SUBSCALES) {
    const arr = subAcc[sub];
    subMeans[sub] = Number((arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length)).toFixed(3));
  }
  trials.push({
    ...baseRow(8, "STAGE8A_SUMMARY", 1),
    block: "SUMMARY",
    extra_json: JSON.stringify({
      subscale_means: subMeans,
      acquiescence_index: 0.08,
      max_longstring: 3,
      fast_click_count: 0,
      attention_checks_passed: 2,
      infrequency_flags: 0,
      synonym_abs_diff: 0,
    }),
  });

  /* ------------------------ STAGE 8B: Rank-4 Revision Triage --------------- */
  const ranked16 = [...s6SysRows]
    .map((r) => ({
      id: r.stimulus_id!,
      mastery:
        0.5 * ((r.tier1_score_0_3 ?? 0) / 3) +
        0.3 * ((r.tier2_score_0_3 ?? 0) / 3) +
        0.2 * Number(r.transfer_4afc_correct ?? 0),
    }))
    .sort((a, b) => b.mastery - a.mastery);
  const triage8 = [
    ...ranked16.slice(0, 4).map((x, idx) => ({ ...x, rank: idx + 1, weak: false })),
    ...ranked16.slice(12, 16).map((x, idx) => ({ ...x, rank: 13 + idx, weak: true })),
  ];
  let weakCap = 0;
  let nextPriority = 1;
  triage8.forEach((cand, idx) => {
    const pick = cand.weak ? rand() < p.triageSkill : rand() < 1 - p.triageSkill;
    const assigned = pick && nextPriority <= 4 ? nextPriority++ : 0;
    if (assigned > 0 && cand.weak) weakCap += 1;
    trials.push({
      ...baseRow(8, "REVISION_TRIAGE", idx + 1),
      block: "TRIAGE_8",
      stimulus_id: cand.id,
      composite_mastery_rank: cand.rank,
      triage_rank_1_to_4: assigned,
      triage_was_weak_item: cand.weak,
      rt_ms: Math.round(24000 + rand() * 9000),
      correct: (assigned > 0) === cand.weak ? 1 : 0,
    });
  });
  trials.push({
    ...baseRow(8, "STAGE8B_SUMMARY", 1),
    block: "SUMMARY",
    correct: Number((weakCap / 4).toFixed(3)),
    extra_json: JSON.stringify({
      weak_capture_count_0_4: weakCap,
      triage_spearman_rho: Number((p.triageSkill * 0.9 - 0.15).toFixed(3)),
    }),
  });

  /* ------------------------ STAGE 8C: 8-Item Deranged Retest --------------- */
  const specById = new Map(STAGE7C_SCORED_STEMS.map((s) => [s.stimulusId, s]));
  let retestHits = 0;
  selected8Ids.forEach((id, idx) => {
    const spec = specById.get(id) ?? STAGE7C_SCORED_STEMS[idx];
    const der = derangeStemForRetest(spec, idx, seed);
    const ok = rand() < Math.min(0.96, p.accBase + 0.08);
    if (ok) retestHits += 1;
    const chosen: OptionLetter = ok ? der.correctOption : der.heuristicLureOption;
    trials.push({
      ...baseRow(8, "STEM_4AFC_RETEST", idx + 1),
      block: "RETEST_8",
      stimulus_id: der.stimulusId,
      condition: "UNTIMED_DERANGED",
      is_retest: true,
      time_pressured: false,
      qualifier_family: der.qualifierFamily,
      heuristic_lure_option: der.heuristicLureOption,
      heuristic_lure_captured: chosen === der.heuristicLureOption,
      rt_ms: Math.round(12500 + rand() * 4500),
      response_value: chosen,
      correct: ok ? 1 : 0,
      confidence_pct: Math.min(100, Math.max(25, Math.round(80 + p.overconfBias * 0.5))),
      chance_floor_pct: 25,
    });
  });
  trials.push({
    ...baseRow(8, "STAGE8C_SUMMARY", 1),
    block: "SUMMARY",
    is_retest: true,
    correct: Number((retestHits / 8).toFixed(3)),
    extra_json: JSON.stringify({
      hypercorrection_rate: Number((retestHits / 8).toFixed(3)),
      high_conf_error_correction_rate: Number(Math.min(1, retestHits / 8 + 0.08).toFixed(3)),
      fragile_hit_survival_rate: Number(Math.min(1, p.accBase + 0.05).toFixed(3)),
    }),
  });

  payload.trials = trials;
  payload.completed_stages = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  payload.current_stage = 9;
  for (let s = 0; s <= 8; s++) {
    payload.stage_timings[s] = {
      stage_id: s,
      entered_epoch_ms: nowEpoch - (9 - s) * 480000,
      completed_epoch_ms: nowEpoch - (8 - s) * 480000,
      entered_perf_ms: s * 480000,
      completed_perf_ms: (s + 1) * 480000,
      clock_sleep_drift_ms: 0,
      hidden_blur_ms: 0,
      blur_count: 0,
    };
  }
  payload.day1_return_token = encodeReturnToken({
    v: 1,
    u: uid,
    c: "SM-SIM",
    s: seed,
    t: nowEpoch,
    m: 38,
    l: Math.round(p.typingWpm),
  });
  return payload;
}
