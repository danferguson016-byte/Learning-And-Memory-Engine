import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getInvariantListASchedule,
  getListBSchedule,
  scoreFreeRecallStream,
  type RawRecallSubmission,
} from "../../data/cvltLexicon";
import {
  buildStage6Schedule,
  scoreThreeSlotRecall,
  type ScheduledStage6Cell,
} from "../../data/stage6CrossoverBank";
import {
  buildCompactMasterJson,
  downloadTextFile,
  MAX_WIRE_JSON_BYTES,
  serializeToTidyCSV,
  uploadToDataPipe,
} from "../../engine/dataPipe";
import { decodeReturnToken } from "../../engine/scoringUtils";
import { useInputArmingDelay } from "../../engine/timingLoop";
import type { StageProps, TrialRecord } from "../../types/telemetry";
import { ProbabilityBar } from "../ui/ProbabilityBar";
import { RecallInput } from "../ui/RecallInput";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudUpload,
  FileJson,
  FileSpreadsheet,
  KeyRound,
  Moon,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

/* -------------------------------------------------------------------------- */
/* Constants & Helpers                                                        */
/* -------------------------------------------------------------------------- */

const CVLT_DAY2_CAP_MS = 45_000;
const CVLT_EARLY_MIN_MS = 15_000;
const CVLT_EARLY_IDLE_MS = 6_000;

type Stage10Phase =
  | "STEP_10_0_SLEEP"
  | "STEP_10_1_CVLT_INTRO"
  | "STEP_10_1_CVLT_RECALL"
  | "STEP_10_2_SYSTEMS_INTRO"
  | "STEP_10_2_SYSTEMS"
  | "STEP_10_3_SYNC";

function makeSeededRng(seed: number): () => number {
  let s = ((Math.imul(seed + 257, 2654435761) ^ 0x27d4eb2d) >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shuffleWithRng<T>(arr: readonly T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function meanOf(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

interface Day2ConsolidationSummary {
  elapsed_hours_since_day1: number;
  sleep_hours_before_day2: number;
  sleep_awakenings_day2: number;
  day1_listA_ldfr: number;
  day2_listA_r_unique: number;
  cvlt_overnight_survival_ratio: number;
  day1_systems_mean_t1: number;
  day2_systems_mean_t1: number;
  systems_overall_survival_ratio: number;
  format_survival: Record<string, { day1_mean: number; day2_mean: number; survival_ratio: number }>;
  mode_survival: Record<string, { day1_mean: number; day2_mean: number; survival_ratio: number }>;
  hook_survival: Record<string, { day1_mean: number; day2_mean: number; survival_ratio: number }>;
}

/* -------------------------------------------------------------------------- */
/* Stage 10 Component                                                         */
/* -------------------------------------------------------------------------- */

export const Stage10_PostSleepVault: React.FC<StageProps> = ({
  payload,
  onSaveStageTrials,
  onUpdateMeta,
  onUpdateSyncRecord,
  onRestoreFromReturnToken,
  coachMode = false,
  experimentId = "",
}) => {
  const seed = payload.meta.counterbalance_seed;
  const sessionUid = payload.meta.session_uid;
  const studyCode = payload.intake.study_code || "SM-01";
  const armingReady = useInputArmingDelay(450);

  const [phase, setPhase] = useState<Stage10Phase>("STEP_10_0_SLEEP");

  /* ---------------------- Step 10.0: Return Token & Sleep Log -------------- */
  const [returnCodeInput, setReturnCodeInput] = useState("");
  const [returnCodeStatus, setReturnCodeStatus] = useState<{
    kind: "idle" | "ok" | "error";
    msg: string;
  }>({ kind: "idle", msg: "" });
  const [sleepHours, setSleepHours] = useState<number>(
    payload.meta.sleep_hours_before_day2 ?? 7.5
  );
  const [sleepAwakenings, setSleepAwakenings] = useState<number>(
    payload.meta.sleep_awakenings_day2 ?? 1
  );
  const [medState, setMedState] = useState<"similar" | "different" | "na" | "">(
    payload.meta.day2_medication_state ?? ""
  );
  const urlTokenCheckedRef = useRef(false);

  // Auto-decode URL ?return=<token> once on mount
  useEffect(() => {
    if (urlTokenCheckedRef.current || typeof window === "undefined") return;
    urlTokenCheckedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const tok = params.get("return");
    if (tok) {
      const res = decodeReturnToken(tok);
      if (res.valid) {
        onRestoreFromReturnToken?.(res.payload);
        setReturnCodeStatus({
          kind: "ok",
          msg: `Day-1 session ${res.payload.u} restored automatically from link.`,
        });
      } else {
        setReturnCodeStatus({ kind: "error", msg: (res as { valid: false; error: string }).error });
      }
    }
  }, [onRestoreFromReturnToken]);

  const hasDay1Baseline = payload.meta.day1_completed_epoch_ms !== null;
  const elapsedHoursSinceDay1 = useMemo(() => {
    const baseEpoch = payload.meta.day1_completed_epoch_ms;
    if (!baseEpoch) return 24.0;
    return Number(Math.max(0, (Date.now() - baseEpoch) / 3_600_000).toFixed(2));
  }, [payload.meta.day1_completed_epoch_ms]);

  const handleApplyReturnCode = () => {
    const res = decodeReturnToken(returnCodeInput);
    if (!res.valid) {
      setReturnCodeStatus({ kind: "error", msg: (res as { valid: false; error: string }).error });
      return;
    }
    onRestoreFromReturnToken?.(res.payload);
    setReturnCodeStatus({
      kind: "ok",
      msg: `Verified checksum · Restored session ${res.payload.u} (Seed ${res.payload.s}).`,
    });
  };

  const handleLoadCoachDemoBaseline = () => {
    onUpdateMeta?.({
      day1_completed_epoch_ms: Date.now() - 24 * 3_600_000,
    });
    setReturnCodeStatus({
      kind: "ok",
      msg: "Loaded deterministic Demo Day-1 Baseline (24.0h elapsed).",
    });
  };

  /* ---------------------- Step 10.1: 24h CVLT List A Free Recall ----------- */
  const listASchedule = useMemo(() => getInvariantListASchedule(seed), [seed]);
  const listBSchedule = useMemo(() => getListBSchedule(seed), [seed]);

  const [cvltDraft, setCvltDraft] = useState("");
  const [cvltChips, setCvltChips] = useState<string[]>([]);
  const [cvltElapsedMs, setCvltElapsedMs] = useState(0);
  const [cvltIdleMs, setCvltIdleMs] = useState(0);
  const cvltStartPerfRef = useRef<number>(0);
  const cvltLastEntryPerfRef = useRef<number>(0);
  const cvltSubmissionsRef = useRef<RawRecallSubmission[]>([]);
  const cvltDraftRef = useRef<string>("");
  const cvltFlushedRef = useRef<boolean>(false);

  useEffect(() => {
    cvltDraftRef.current = cvltDraft;
  }, [cvltDraft]);

  const day1ListALdfrCount = useMemo(() => {
    const s5LdfrTokens = payload.trials.filter(
      (t) => t.stage_id === 5 && (t.paradigm === "CVLT_LDFR" || t.paradigm === "cvlt_long_delay")
    );
    if (s5LdfrTokens.length > 0) {
      const hits = s5LdfrTokens.filter((t) => Boolean(t.correct)).length;
      if (hits > 0) return hits;
    }
    return 10; // Graceful standalone fallback baseline
  }, [payload.trials]);

  const cvltDay2RowsRef = useRef<TrialRecord[]>([]);
  const cvltDay2RUniqueRef = useRef<number>(0);

  /* ---------------------- Step 10.2: 24h 16-System Uncued Recall ----------- */
  const shuffledSystems16 = useMemo<ScheduledStage6Cell[]>(() => {
    const base16 = buildStage6Schedule(seed);
    return shuffleWithRng(base16, makeSeededRng(seed * 919 + 43));
  }, [seed]);

  const [sysIdx, setSysIdx] = useState(0); // 0..15
  const [sysInputs, setSysInputs] = useState<[string, string, string]>(["", "", ""]);
  const [sysConfidence, setSysConfidence] = useState<number | null>(null);
  const sysOnsetPerfRef = useRef<number>(0);
  const day2SystemRowsRef = useRef<TrialRecord[]>([]);

  /* ---------------------- Step 10.3: Sequential Sync & Coach Inspector ----- */
  const [consolidationSummary, setConsolidationSummary] =
    useState<Day2ConsolidationSummary | null>(null);
  const [syncStatus, setSyncStatus] = useState<
    "idle" | "syncing" | "synced" | "suppressed_synthetic" | "blocked_fallback"
  >("idle");
  const [syncError, setSyncError] = useState("");
  const [inspectorOpen, setInspectorOpen] = useState(coachMode);
  const syncTriggeredRef = useRef(false);
  const hasFinalizedRef = useRef(false);

  /* ------------------------------------------------------------------------ */
  /* Step 10.1 CVLT Submission & 45.0s Auto-Flush Logic                       */
  /* ------------------------------------------------------------------------ */

  const commitCvltDraftWord = () => {
    const clean = cvltDraftRef.current.trim();
    if (!clean) return;
    const now = performance.now();
    const irt = Math.max(0, Math.round(now - cvltLastEntryPerfRef.current));
    cvltLastEntryPerfRef.current = now;
    cvltSubmissionsRef.current.push({
      rawText: clean,
      submittedPerfMs: Number(now.toFixed(2)),
      irtMs: irt,
    });
    const tokens = clean.split(/[\s,;/]+/).filter(Boolean);
    setCvltChips((prev) => [...prev, ...tokens]);
    setCvltDraft("");
    setCvltIdleMs(0);
  };

  const finishCvltDay2AndAdvance = useCallback(
    (overrideSubmissions?: RawRecallSubmission[]) => {
      if (cvltFlushedRef.current) return;
      cvltFlushedRef.current = true;

      const subs = overrideSubmissions
        ? [...overrideSubmissions]
        : [...cvltSubmissionsRef.current];

      // Auto-flush any trailing text left inside the input box
      const trailing = cvltDraftRef.current.trim();
      if (!overrideSubmissions && trailing.length > 0) {
        const now = performance.now();
        subs.push({
          rawText: trailing,
          submittedPerfMs: Number(now.toFixed(2)),
          irtMs: Math.max(0, Math.round(now - cvltLastEntryPerfRef.current)),
        });
      }

      const scored = scoreFreeRecallStream(subs, "A", listASchedule, listBSchedule);
      cvltDay2RUniqueRef.current = scored.r_unique;
      const survivalRatio = Number(
        (scored.r_unique / Math.max(1, day1ListALdfrCount)).toFixed(4)
      );

      const tokenRows: TrialRecord[] = scored.tokens.map((tok) => ({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 10,
        paradigm: "DAY2_CVLT_LDFR",
        block: "DAY2_LDFR",
        trial_index: tok.tokenIndex,
        presentation_pos: tok.presentationPos,
        output_pos: tok.outputPos,
        irt_ms: tok.irtMs,
        stimulus_id: tok.stimulusId ?? `EXTRALIST_${tok.tokenIndex}`,
        category: tok.categoryLabel,
        list_b_category_shared: tok.listBCategoryShared,
        retention_lag_min: Math.round(elapsedHoursSinceDay1 * 60),
        is_retest: true,
        response_value: tok.canonicalWord ?? tok.rawToken,
        verbatim_text: tok.rawToken,
        correct: tok.correct ? 1 : 0,
        typo_self_correction: tok.typoSelfCorrection,
        is_perseveration: tok.isPerseveration,
        is_intrusion: tok.isIntrusion,
        intrusion_subtype: tok.intrusionSubtype,
      }));

      // Ensure at least 1 summary row even if participant recalled 0 words
      if (tokenRows.length === 0) {
        tokenRows.push({
          session_uid: sessionUid,
          study_code: studyCode,
          counterbalance_seed: seed,
          is_synthetic: false,
          stage_id: 10,
          paradigm: "DAY2_CVLT_LDFR",
          block: "DAY2_LDFR",
          trial_index: 1,
          retention_lag_min: Math.round(elapsedHoursSinceDay1 * 60),
          is_retest: true,
          response_value: "NONE",
          correct: 0,
          extra_json: JSON.stringify({
            r_unique: 0,
            day1_listA_ldfr: day1ListALdfrCount,
            cvlt_overnight_survival_ratio: 0,
          }),
        });
      }

      cvltDay2RowsRef.current = tokenRows;
      onSaveStageTrials(10, "DAY2_CVLT_LDFR", tokenRows);
      onSaveStageTrials(10, "DAY2_CVLT_SUMMARY", [
        {
          session_uid: sessionUid,
          study_code: studyCode,
          counterbalance_seed: seed,
          is_synthetic: false,
          stage_id: 10,
          paradigm: "DAY2_CVLT_SUMMARY",
          block: "SUMMARY",
          trial_index: 1,
          retention_lag_min: Math.round(elapsedHoursSinceDay1 * 60),
          is_retest: true,
          correct: scored.r_unique,
          extra_json: JSON.stringify({
            day2_r_unique: scored.r_unique,
            day1_listA_ldfr: day1ListALdfrCount,
            cvlt_overnight_survival_ratio: survivalRatio,
            lbc_sem: scored.lbc_sem,
            sbc_bidir: scored.sbc_bidir,
            intrusions: scored.intrusions,
            perseverations: scored.perseverations,
          }),
        },
      ]);

      setSysIdx(0);
      setSysInputs(["", "", ""]);
      setSysConfidence(null);
      setPhase("STEP_10_2_SYSTEMS_INTRO");
    },
    [
      day1ListALdfrCount,
      elapsedHoursSinceDay1,
      listASchedule,
      listBSchedule,
      onSaveStageTrials,
      seed,
      sessionUid,
      studyCode,
    ]
  );

  useEffect(() => {
    if (phase !== "STEP_10_1_CVLT_RECALL") return;
    cvltFlushedRef.current = false;
    cvltSubmissionsRef.current = [];
    cvltStartPerfRef.current = performance.now();
    cvltLastEntryPerfRef.current = cvltStartPerfRef.current;
    setCvltDraft("");
    setCvltChips([]);
    setCvltElapsedMs(0);
    setCvltIdleMs(0);

    let rafId = 0;
    const tick = () => {
      if (cvltFlushedRef.current) return;
      const now = performance.now();
      const elapsed = now - cvltStartPerfRef.current;
      const idle = now - cvltLastEntryPerfRef.current;
      if (elapsed >= CVLT_DAY2_CAP_MS) {
        finishCvltDay2AndAdvance();
        return;
      }
      setCvltElapsedMs(elapsed);
      setCvltIdleMs(idle);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [phase, finishCvltDay2AndAdvance]);

  /* ------------------------------------------------------------------------ */
  /* Step 10.2: 16 OA(16) Systems Uncued Recall + Survival Summary            */
  /* ------------------------------------------------------------------------ */

  const finalizeStage10AndStartSync = useCallback(() => {
    if (hasFinalizedRef.current) return;
    hasFinalizedRef.current = true;

    const day2SysRows = day2SystemRowsRef.current;
    const day1SysMap = new Map<string, TrialRecord>();
    for (const r of payload.trials) {
      if (r.stage_id === 6 && r.paradigm === "CROSSOVER_SYSTEM" && r.stimulus_id) {
        day1SysMap.set(r.stimulus_id, r);
      }
    }

    const day1T1For = (sysId: string): number => {
      const r = day1SysMap.get(sysId);
      if (r && typeof r.tier1_score_0_3 === "number") return r.tier1_score_0_3;
      return 2.0; // Clean standalone baseline when Day-1 Stage 6 absent
    };

    const stratify = (
      levels: readonly string[],
      getter: (r: TrialRecord) => string | undefined
    ) => {
      const out: Record<
        string,
        { day1_mean: number; day2_mean: number; survival_ratio: number }
      > = {};
      for (const lvl of levels) {
        const subset = day2SysRows.filter((r) => getter(r) === lvl);
        const d1 = meanOf(subset.map((r) => day1T1For(r.stimulus_id ?? "")));
        const d2 = meanOf(subset.map((r) => r.tier1_score_0_3 ?? 0));
        out[lvl] = {
          day1_mean: Number(d1.toFixed(3)),
          day2_mean: Number(d2.toFixed(3)),
          survival_ratio: Number((d2 / Math.max(0.25, d1)).toFixed(4)),
        };
      }
      return out;
    };

    const formatSurvival = stratify(
      ["LINEAR_PROSE", "FLOWCHART_SCHEMATIC", "CONTRAST_MATRIX_2X2", "BIMODAL_AUDIO_VISUAL"],
      (r) => r.assigned_oa_format
    );
    const modeSurvival = stratify(
      ["PURE_PASSIVE", "COLD_PRETEST", "STEM_CLOZE", "TEACH_BACK"],
      (r) => r.encoding_mode
    );
    const hookSurvival = stratify(
      ["LEXICAL_ACRONYM", "CAUSAL_WHY_CHAIN", "ACTION_ANALOGY", "SPATIAL_QUADRANT"],
      (r) => r.retrieval_hook_type
    );

    const day1Overall = meanOf(day2SysRows.map((r) => day1T1For(r.stimulus_id ?? "")));
    const day2Overall = meanOf(day2SysRows.map((r) => r.tier1_score_0_3 ?? 0));
    const overallSysRatio = Number((day2Overall / Math.max(0.25, day1Overall)).toFixed(4));
    const cvltRatio = Number(
      (cvltDay2RUniqueRef.current / Math.max(1, day1ListALdfrCount)).toFixed(4)
    );

    const summaryObj: Day2ConsolidationSummary = {
      elapsed_hours_since_day1: elapsedHoursSinceDay1,
      sleep_hours_before_day2: sleepHours,
      sleep_awakenings_day2: sleepAwakenings,
      day1_listA_ldfr: day1ListALdfrCount,
      day2_listA_r_unique: cvltDay2RUniqueRef.current,
      cvlt_overnight_survival_ratio: cvltRatio,
      day1_systems_mean_t1: Number(day1Overall.toFixed(3)),
      day2_systems_mean_t1: Number(day2Overall.toFixed(3)),
      systems_overall_survival_ratio: overallSysRatio,
      format_survival: formatSurvival,
      mode_survival: modeSurvival,
      hook_survival: hookSurvival,
    };

    setConsolidationSummary(summaryObj);

    const stage10SummaryRow: TrialRecord = {
      session_uid: sessionUid,
      study_code: studyCode,
      counterbalance_seed: seed,
      is_synthetic: false,
      stage_id: 10,
      paradigm: "STAGE10_SUMMARY",
      block: "SUMMARY",
      trial_index: 1,
      retention_lag_min: Math.round(elapsedHoursSinceDay1 * 60),
      is_retest: true,
      tier1_score_0_3: Number(day2Overall.toFixed(3)),
      extra_json: JSON.stringify({ ...summaryObj, day2_medication_state: medState || "not_answered" }),
    };

    onSaveStageTrials(10, "DAY2_CROSSOVER_RECALL", day2SysRows);
    onSaveStageTrials(10, "STAGE10_SUMMARY", [stage10SummaryRow]);
    onUpdateMeta?.({
      followup_24h_completed_epoch_ms: Date.now(),
      sleep_hours_before_day2: sleepHours,
      sleep_awakenings_day2: sleepAwakenings,
      day2_medication_state: medState,
    });

    setPhase("STEP_10_3_SYNC");
  }, [
    day1ListALdfrCount,
    elapsedHoursSinceDay1,
    onSaveStageTrials,
    onUpdateMeta,
    payload.trials,
    seed,
    sessionUid,
    sleepAwakenings,
    sleepHours,
    studyCode,
  ]);

  const handleSubmitSystemRecall = useCallback(
    (overrideConf?: number, overrideInputs?: [string, string, string]) => {
      const cell = shuffledSystems16[sysIdx];
      const conf = overrideConf ?? sysConfidence;
      const inputs = overrideInputs ?? sysInputs;
      if (!cell || conf === null) return;

      const now = performance.now();
      const rtMs = Math.max(0, Math.round(now - sysOnsetPerfRef.current));
      const scored = scoreThreeSlotRecall(inputs, cell.system.anchors);

      day2SystemRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 10,
        paradigm: "DAY2_CROSSOVER_RECALL",
        block: cell.quarter,
        trial_index: sysIdx + 1,
        presentation_pos: sysIdx + 1,
        stimulus_id: cell.system.systemId,
        condition: `CYCLE_${cell.cycle}`,
        assigned_oa_format: cell.assignedFormat,
        format_code: cell.assignedFormat,
        encoding_mode: cell.encodingMode,
        retrieval_hook_type: cell.retrievalHook,
        retention_lag_min: Math.round(elapsedHoursSinceDay1 * 60),
        is_retest: true,
        onset_perf_ms: Number(sysOnsetPerfRef.current.toFixed(2)),
        response_perf_ms: Number(now.toFixed(2)),
        rt_ms: rtMs,
        verbatim_text: inputs.join(" | "),
        tier1_score_0_3: scored.totalScore,
        correct: scored.totalScore === 3 ? 1 : 0,
        confidence_pct: conf,
        chance_floor_pct: 0,
        extra_json: JSON.stringify({
          slot_scores: scored.slotScores,
          system_title: cell.system.title,
        }),
      });

      if (sysIdx + 1 < shuffledSystems16.length) {
        setSysIdx(sysIdx + 1);
        setSysInputs(["", "", ""]);
        setSysConfidence(null);
        sysOnsetPerfRef.current = performance.now();
      } else {
        finalizeStage10AndStartSync();
      }
    },
    [
      elapsedHoursSinceDay1,
      finalizeStage10AndStartSync,
      seed,
      sessionUid,
      shuffledSystems16,
      studyCode,
      sysConfidence,
      sysIdx,
      sysInputs,
    ]
  );

  /* ------------------------------------------------------------------------ */
  /* Step 10.3: Sequential Day-2 DataPipe Upload                              */
  /* (<session_uid>_day2_followup.json -> 400ms -> _day2_followup.csv)        */
  /* ------------------------------------------------------------------------ */

  const runDay2SequentialUpload = useCallback(async () => {
    if (payload.meta.is_synthetic_simulation) {
      setSyncStatus("suppressed_synthetic");
      return;
    }

    const safeUid = payload.meta.session_uid.replace(/[^a-zA-Z0-9_-]/g, "");
    const targetJsonName = `${safeUid}_day2_followup.json`;
    const targetCsvName = `${safeUid}_day2_followup.csv`;

    const alreadyJson = payload.sync_record.followupJsonFilename;
    const alreadyCsv = payload.sync_record.followupCsvFilename;
    if (alreadyJson && alreadyCsv) {
      setSyncStatus("synced");
      return;
    }

    setSyncStatus("syncing");
    setSyncError("");

    const wireJson = buildCompactMasterJson(payload, false);
    const csv = serializeToTidyCSV(payload);
    const wireBytes = new Blob([wireJson]).size;

    if (wireBytes >= MAX_WIRE_JSON_BYTES) {
      setSyncError(
        `Day-2 JSON size (${(wireBytes / 1024).toFixed(1)} KB) exceeds 950 KB wire limit.`
      );
      setSyncStatus("blocked_fallback");
      return;
    }

    let uploadedJson = alreadyJson;
    if (!uploadedJson) {
      const r1 = await uploadToDataPipe(experimentId, targetJsonName, wireJson);
      if (!r1.ok) {
        setSyncError(r1.message);
        setSyncStatus("blocked_fallback");
        return;
      }
      uploadedJson = targetJsonName;
      onUpdateSyncRecord?.({ followupJsonFilename: uploadedJson });
      await sleepMs(400);
    }

    let uploadedCsv = alreadyCsv;
    if (!uploadedCsv) {
      const r2 = await uploadToDataPipe(experimentId, targetCsvName, csv);
      if (!r2.ok) {
        setSyncError(r2.message);
        setSyncStatus("blocked_fallback");
        return;
      }
      uploadedCsv = targetCsvName;
      onUpdateSyncRecord?.({
        followupJsonFilename: uploadedJson,
        followupCsvFilename: uploadedCsv,
      });
    }

    setSyncStatus("synced");
  }, [experimentId, onUpdateSyncRecord, payload]);

  useEffect(() => {
    if (phase !== "STEP_10_3_SYNC" || syncTriggeredRef.current) return;
    syncTriggeredRef.current = true;
    void runDay2SequentialUpload();
  }, [phase, runDay2SequentialUpload]);

  const handleDownloadDay2Json = () => {
    const safeUid = payload.meta.session_uid.replace(/[^a-zA-Z0-9_-]/g, "");
    downloadTextFile(
      `${safeUid}_day2_followup.json`,
      buildCompactMasterJson(payload, true),
      "application/json"
    );
  };

  const handleDownloadDay2Csv = () => {
    const safeUid = payload.meta.session_uid.replace(/[^a-zA-Z0-9_-]/g, "");
    downloadTextFile(
      `${safeUid}_day2_followup.csv`,
      serializeToTidyCSV(payload),
      "text/csv;charset=utf-8"
    );
  };

  /* ------------------------------------------------------------------------ */
  /* Unified Coach Top-Right Stepper Handlers                                 */
  /* ------------------------------------------------------------------------ */

  const handleCoachNextStep = () => {
    if (phase === "STEP_10_0_SLEEP") {
      if (!hasDay1Baseline) {
        onUpdateMeta?.({ day1_completed_epoch_ms: Date.now() - 24 * 3_600_000 });
      }
      onUpdateMeta?.({
        sleep_hours_before_day2: sleepHours,
        sleep_awakenings_day2: sleepAwakenings,
      day2_medication_state: medState,
      });
      setPhase("STEP_10_1_CVLT_INTRO");
      return;
    }
    if (phase === "STEP_10_1_CVLT_INTRO") {
      setPhase("STEP_10_1_CVLT_RECALL");
      return;
    }
    if (phase === "STEP_10_1_CVLT_RECALL") {
      const demoSubs: RawRecallSubmission[] =
        cvltSubmissionsRef.current.length > 0
          ? cvltSubmissionsRef.current
          : listASchedule.slice(0, 8).map((item, idx) => ({
              rawText: item.word,
              submittedPerfMs: 1000 + idx * 1400,
              irtMs: 1400,
            }));
      finishCvltDay2AndAdvance(demoSubs);
      return;
    }
    if (phase === "STEP_10_2_SYSTEMS_INTRO") {
      sysOnsetPerfRef.current = performance.now();
      setPhase("STEP_10_2_SYSTEMS");
      return;
    }
    if (phase === "STEP_10_2_SYSTEMS") {
      const cell = shuffledSystems16[sysIdx];
      if (cell) {
        const filled: [string, string, string] = [
          sysInputs[0] || cell.system.anchors[0].anchor,
          sysInputs[1] || (sysIdx % 2 === 0 ? cell.system.anchors[1].anchor : ""),
          sysInputs[2] || (sysIdx % 3 === 0 ? cell.system.anchors[2].anchor : ""),
        ];
        handleSubmitSystemRecall(sysConfidence ?? 68, filled);
      }
    }
  };

  const handleCoachJumpSubPhase = () => {
    if (phase === "STEP_10_0_SLEEP") {
      if (!hasDay1Baseline) {
        onUpdateMeta?.({ day1_completed_epoch_ms: Date.now() - 24 * 3_600_000 });
      }
      onUpdateMeta?.({
        sleep_hours_before_day2: sleepHours,
        sleep_awakenings_day2: sleepAwakenings,
      day2_medication_state: medState,
      });
      setPhase("STEP_10_1_CVLT_INTRO");
      return;
    }
    if (phase === "STEP_10_1_CVLT_INTRO" || phase === "STEP_10_1_CVLT_RECALL") {
      const demoSubs: RawRecallSubmission[] = listASchedule.slice(0, 9).map((item, idx) => ({
        rawText: item.word,
        submittedPerfMs: 1000 + idx * 1200,
        irtMs: 1200,
      }));
      finishCvltDay2AndAdvance(demoSubs);
      return;
    }
    if (phase === "STEP_10_2_SYSTEMS_INTRO" || phase === "STEP_10_2_SYSTEMS") {
      for (let i = sysIdx; i < shuffledSystems16.length; i++) {
        const cell = shuffledSystems16[i];
        const keepCount = cell.encodingMode === "PURE_PASSIVE" ? 1 : i % 3 === 0 ? 3 : 2;
        const demoInputs: [string, string, string] = [
          keepCount >= 1 ? cell.system.anchors[0].anchor : "",
          keepCount >= 2 ? cell.system.anchors[1].anchor : "",
          keepCount >= 3 ? cell.system.anchors[2].anchor : "",
        ];
        const scored = scoreThreeSlotRecall(demoInputs, cell.system.anchors);
        day2SystemRowsRef.current.push({
          session_uid: sessionUid,
          study_code: studyCode,
          counterbalance_seed: seed,
          is_synthetic: false,
          stage_id: 10,
          paradigm: "DAY2_CROSSOVER_RECALL",
          block: cell.quarter,
          trial_index: i + 1,
          presentation_pos: i + 1,
          stimulus_id: cell.system.systemId,
          condition: `CYCLE_${cell.cycle}`,
          assigned_oa_format: cell.assignedFormat,
          format_code: cell.assignedFormat,
          encoding_mode: cell.encodingMode,
          retrieval_hook_type: cell.retrievalHook,
          retention_lag_min: Math.round(elapsedHoursSinceDay1 * 60),
          is_retest: true,
          rt_ms: 9400,
          verbatim_text: demoInputs.join(" | "),
          tier1_score_0_3: scored.totalScore,
          correct: scored.totalScore === 3 ? 1 : 0,
          confidence_pct: 66,
          chance_floor_pct: 0,
          extra_json: JSON.stringify({ coach_fast_forward: true, slot_scores: scored.slotScores }),
        });
      }
      finalizeStage10AndStartSync();
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Phase Renderer                                                           */
  /* ------------------------------------------------------------------------ */

  const renderPhaseContent = () => {
    /* -------------------------- STEP 10.0: RETURN CODE & SLEEP LOG -------- */
    if (phase === "STEP_10_0_SLEEP") {
      return (
        <section className="max-w-3xl mx-auto space-y-5">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="space-y-2 border-b border-[var(--sm-border)] pb-5">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                Day 2 follow-up · about 6 minutes
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--sm-ink)]">
                Welcome Back for Your 24-Hour Follow-Up
              </h1>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                This short follow-up checks how much you remember from yesterday’s word list and the 16 topics. Please do not review anything first.
              </p>
            </div>

            {/* Day-1 Session Baseline Status or Manual Return Code Entry */}
            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                  <KeyRound className="w-4 h-4" />
                  <span>Day-1 Session Link Status</span>
                </div>
                {hasDay1Baseline && (
                  <span className="text-xs font-mono text-[var(--sm-forest)]">
                    Linked · {elapsedHoursSinceDay1.toFixed(1)}h elapsed · ID {sessionUid}
                  </span>
                )}
              </div>

              {!hasDay1Baseline && (
                <p className="text-xs sm:text-sm text-[var(--sm-ink-secondary)]">
                  Opening on a different browser or device? Paste your{" "}
                  <strong>Day-2 Return Code</strong> from yesterday&apos;s completion screen below:
                </p>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={returnCodeInput}
                  onChange={(e) => setReturnCodeInput(e.target.value)}
                  placeholder="Paste Your Day-2 Return Code (optional if already linked)..."
                  className="flex-1 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-card)] px-3.5 py-2 text-sm font-mono text-[var(--sm-ink)] focus:border-[var(--sm-forest)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleApplyReturnCode}
                  disabled={!returnCodeInput.trim()}
                  className="rounded-lg border border-[var(--sm-forest)] bg-[var(--sm-forest)]/10 px-4 py-2 text-xs font-mono font-semibold text-[var(--sm-forest)] hover:bg-[var(--sm-forest)]/20 disabled:opacity-40 cursor-pointer"
                >
                  Verify & Link Code
                </button>
              </div>

              {returnCodeStatus.kind !== "idle" && (
                <div
                  className={`text-xs font-mono ${
                    returnCodeStatus.kind === "ok"
                      ? "text-[var(--sm-forest)]"
                      : "text-[var(--sm-terracotta)]"
                  }`}
                >
                  {returnCodeStatus.msg}
                </div>
              )}

              {coachMode && !hasDay1Baseline && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleLoadCoachDemoBaseline}
                    className="rounded-lg border border-amber-500/60 bg-amber-100/80 dark:bg-amber-950/60 px-3.5 py-1.5 text-xs font-mono font-semibold text-amber-900 dark:text-amber-200 cursor-pointer"
                  >
                    ⚡ Load Demo Day-1 Baseline (Coach)
                  </button>
                </div>
              )}
            </div>

            {/* Step 10.0 Overnight Sleep Log */}
            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-5 space-y-5">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                <Moon className="w-4 h-4" />
                <span>Step 1 · How you slept</span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <label htmlFor="sleep-hours-slider" className="font-medium text-[var(--sm-ink)]">
                    Total hours slept last night
                  </label>
                  <span className="font-mono font-bold text-[var(--sm-forest)] tabular-nums">
                    {sleepHours.toFixed(1)} hours
                  </span>
                </div>
                <input
                  id="sleep-hours-slider"
                  type="range"
                  min={0}
                  max={12}
                  step={0.5}
                  value={sleepHours}
                  onChange={(e) => setSleepHours(parseFloat(e.target.value))}
                  className="w-full accent-[var(--sm-forest)] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] font-mono text-[var(--sm-ink-secondary)]">
                  <span>0.0h</span>
                  <span>6.0h</span>
                  <span>12.0h</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-sm font-medium text-[var(--sm-ink)]">
                  Times you woke up in the night
                </div>
                <div className="grid grid-cols-6 gap-2">
                  {[0, 1, 2, 3, 4, 5].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setSleepAwakenings(cnt)}
                      className={`rounded-lg border py-2 font-mono text-sm font-semibold transition-colors cursor-pointer ${
                        sleepAwakenings === cnt
                          ? "border-[var(--sm-forest)] bg-[var(--sm-forest)] text-[#FBF9F5]"
                          : "border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)] hover:border-[var(--sm-forest)]"
                      }`}
                    >
                      {cnt === 5 ? "5+" : cnt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-sm font-medium text-[var(--sm-ink)]">
                  {"Compared with yesterday's session, how is your medication / caffeine state right now?"}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {([
                    ["similar", "Similar to yesterday"],
                    ["different", "Different today (e.g., unmedicated or different dose)"],
                    ["na", "Not applicable / Prefer not to say"],
                  ] as const).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setMedState(val)}
                      className={`rounded-lg border px-3 py-3 text-left text-sm font-medium transition-colors cursor-pointer ${
                        medState === val
                          ? "border-[var(--sm-forest)] bg-[var(--sm-forest)] text-[#FBF9F5]"
                          : "border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)] hover:border-[var(--sm-forest)]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={!armingReady}
                onClick={() => {
                  onUpdateMeta?.({
                    sleep_hours_before_day2: sleepHours,
                    sleep_awakenings_day2: sleepAwakenings,
                    day2_medication_state: medState,
                  });
                  setPhase("STEP_10_1_CVLT_INTRO");
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer"
              >
                <span>{"Start word recall"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- STEP 10.1: 24H CVLT LIST A INTRO ---------- */
    if (phase === "STEP_10_1_CVLT_INTRO") {
      return (
        <section className="max-w-2xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="space-y-2 border-b border-[var(--sm-border)] pb-4">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                Step 2 · Word recall (45 seconds)
              </div>
              <h2 className="font-serif text-2xl font-bold text-[var(--sm-ink)]">
                Yesterday&apos;s First Word List (List A)
              </h2>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                Type every word you still remember from yesterday&apos;s primary 16-word list (the
                list practiced four times). Press <strong>Enter</strong> after each word; order does
                not matter.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setPhase("STEP_10_1_CVLT_RECALL")}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
              >
                <span>Start 45-Second Recall</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- STEP 10.1: 24H CVLT ACTIVE RECALL --------- */
    if (phase === "STEP_10_1_CVLT_RECALL") {
      const remainSec = Math.max(0, (CVLT_DAY2_CAP_MS - cvltElapsedMs) / 1000);
      const barPct = Math.min(100, (cvltElapsedMs / CVLT_DAY2_CAP_MS) * 100);
      const canFinishEarly =
        coachMode ||
        (cvltElapsedMs >= CVLT_EARLY_MIN_MS && cvltIdleMs >= CVLT_EARLY_IDLE_MS);

      return (
        <section className="max-w-3xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
            <div className="h-1.5 w-full bg-[var(--sm-muted)]">
              <div
                className="h-full bg-[var(--sm-forest)] transition-none"
                style={{ width: `${barPct}%` }}
              />
            </div>

            <div className="px-6 py-4 border-b border-[var(--sm-border)] flex items-center justify-between">
              <span className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                Step 2 · Word recall
              </span>
              <div className="flex items-center gap-1.5 font-mono tabular-nums text-sm font-bold text-[var(--sm-ink)]">
                <Clock className="w-4 h-4 text-[var(--sm-forest)]" />
                <span>{remainSec.toFixed(1)}s</span>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-5">
              <p className="text-sm text-[var(--sm-ink-secondary)]">
                Type a word from List A and press <strong>Enter</strong> (each entry is stored as an
                opaque counter chip without feedback):
              </p>

              <div className="flex gap-2.5">
                <RecallInput
                  value={cvltDraft}
                  onChange={(v) => {
                    setCvltDraft(v);
                    cvltLastEntryPerfRef.current = performance.now();
                    setCvltIdleMs(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitCvltDraftWord();
                    }
                  }}
                  autoFocus
                  placeholder="Type a remembered word and press Enter..."
                  ariaLabel="24-hour List A free recall input"
                />
                <button
                  type="button"
                  onClick={commitCvltDraftWord}
                  className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-4 py-2 text-sm font-semibold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] shrink-0 cursor-pointer"
                >
                  Add
                </button>
              </div>

              {/* Opaque Counter Chips */}
              <div className="min-h-[60px] rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-3.5 flex flex-wrap gap-2 items-start">
                {cvltChips.length === 0 ? (
                  <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
                    No words logged yet…
                  </span>
                ) : (
                  cvltChips.map((_, idx) => (
                    <span
                      key={idx}
                      className="rounded-md border border-[var(--sm-forest)]/40 bg-[var(--sm-forest)]/12 px-2.5 py-1 text-xs font-mono font-semibold text-[var(--sm-forest)]"
                    >
                      Word #{idx + 1}
                    </span>
                  ))
                )}
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
                  Early finish unlocks after 15s + 6s idle
                </span>
                <button
                  type="button"
                  disabled={!canFinishEarly}
                  onClick={() => finishCvltDay2AndAdvance()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-5 py-2.5 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-40 cursor-pointer"
                >
                  <span>Finished Recalling</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- STEP 10.2: 16 SYSTEMS INTRO --------------- */
    if (phase === "STEP_10_2_SYSTEMS_INTRO") {
      return (
        <section className="max-w-2xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="space-y-2 border-b border-[var(--sm-border)] pb-4">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                Step 3 · Recall the 16 topics
              </div>
              <h2 className="font-serif text-2xl font-bold text-[var(--sm-ink)]">
                Overnight Retention of Yesterday&apos;s 16 Systems
              </h2>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                You will see each of yesterday&apos;s 16 system titles in freshly shuffled order.
                Type whatever Trigger, Mechanism, and Outcome terms still come to mind (leave blanks
                freely if forgotten) and rate your recall probability.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setSysIdx(0);
                  setSysInputs(["", "", ""]);
                  setSysConfidence(null);
                  sysOnsetPerfRef.current = performance.now();
                  setPhase("STEP_10_2_SYSTEMS");
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
              >
                <span>Start topic recall</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- STEP 10.2: 16 SYSTEMS ACTIVE RECALL ------- */
    if (phase === "STEP_10_2_SYSTEMS") {
      const cell = shuffledSystems16[sysIdx];
      if (!cell) return null;

      return (
        <section className="max-w-3xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
            <div className="h-1.5 w-full bg-[var(--sm-muted)]">
              <div
                className="h-full bg-[var(--sm-forest)] transition-all"
                style={{ width: `${((sysIdx + 1) / shuffledSystems16.length) * 100}%` }}
              />
            </div>

            <div className="px-6 py-4 border-b border-[var(--sm-border)] flex items-center justify-between">
              <span className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                Step 3 · Topic {sysIdx + 1} of 16
              </span>
              <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
                Zero feedback
              </span>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              <div className="border-b border-[var(--sm-border)] pb-4">
                <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-ink-secondary)]">
                  System Title
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--sm-ink)] mt-1">
                  {cell.system.title}
                </h2>
              </div>

              <div className="space-y-4">
                {(["1. Trigger", "2. Mechanism", "3. Outcome"] as const).map((lbl, idx) => (
                  <div key={lbl} className="space-y-1.5">
                    <label className="block text-sm font-medium text-[var(--sm-ink)]">{lbl}</label>
                    <RecallInput
                      value={sysInputs[idx]}
                      autoFocus={idx === 0}
                      placeholder={`Recall ${lbl.slice(3).toLowerCase()} (or leave blank)...`}
                      ariaLabel={`Day-2 recall ${lbl}`}
                      onChange={(val) => {
                        const next = [...sysInputs] as [string, string, string];
                        next[idx] = val;
                        setSysInputs(next);
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="pt-2 border-t border-[var(--sm-border)]">
                <ProbabilityBar
                  chanceFloorPct={0}
                  value={sysConfidence}
                  onChange={setSysConfidence}
                  label="Estimate your probability that your recall captures this system accurately"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={sysConfidence === null}
                  onClick={() => handleSubmitSystemRecall()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer"
                >
                  <span>
                    {sysIdx + 1 < shuffledSystems16.length
                      ? "Next System"
                      : "Complete 24-Hour Follow-Up"}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- STEP 10.3: SYNC & BACKUP HUB -------------- */
    return (
      <section className="max-w-3xl mx-auto space-y-6">
        <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
          <div className="flex items-start gap-3.5 border-b border-[var(--sm-border)] pb-5">
            <ShieldCheck className="w-8 h-8 text-[var(--sm-forest)] shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                Stage 10 Complete · 24-Hour Post-Sleep Vault Sealed
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--sm-ink)]">
                Thank You — Your 24-Hour Follow-Up Is Complete
              </h1>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                Your overnight consolidation responses have been recorded and paired with your
                anonymous Day-1 study profile (<span className="font-mono">{sessionUid}</span>).
                Your Signature Minds practitioner will synthesize both sessions together during your
                consultation.
              </p>
            </div>
          </div>

          {/* Sync Status Banner */}
          {syncStatus === "syncing" && (
            <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-5 py-4 flex items-center gap-3 text-sm text-[var(--sm-ink)]">
              <RefreshCw className="w-4 h-4 animate-spin text-[var(--sm-forest)] shrink-0" />
              <span>Uploading Day-2 JSON & CSV sequentially to secure archive…</span>
            </div>
          )}

          {syncStatus === "synced" && (
            <div className="rounded-xl border border-[var(--sm-forest)]/45 bg-[var(--sm-forest)]/10 px-5 py-4 flex items-start gap-3 text-sm text-[var(--sm-ink)]">
              <CheckCircle2 className="w-5 h-5 text-[var(--sm-forest)] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-[var(--sm-forest)]">
                  Day-2 Archive Sync Confirmed
                </div>
                <div className="text-xs font-mono text-[var(--sm-ink-secondary)] mt-0.5">
                  {payload.sync_record.followupJsonFilename} ·{" "}
                  {payload.sync_record.followupCsvFilename}
                </div>
              </div>
            </div>
          )}

          {syncStatus === "suppressed_synthetic" && (
            <div className="rounded-xl border border-[var(--sm-ochre)]/50 bg-[var(--sm-muted)] px-5 py-4 text-xs font-mono text-[var(--sm-ochre)]">
              Synthetic Simulation Mode active — automatic cloud upload suppressed. Use local
              downloads below to inspect files.
            </div>
          )}

          {/* Prominent Offline / Blocked Fallback Card */}
          {syncStatus === "blocked_fallback" && (
            <div className="rounded-xl border-2 border-[var(--sm-ochre)] bg-[var(--sm-ochre)]/10 p-5 space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-[var(--sm-ochre)] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="font-serif text-lg font-bold text-[var(--sm-ink)]">
                    Save Your 2 Day-2 Results Files Directly
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--sm-ink-secondary)]">
                    Automatic cloud upload could not complete ({syncError || "offline / ad-blocked"}
                    ). Download both files below and send them to your practitioner, or retry cloud
                    sync.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleDownloadDay2Json}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#FBF9F5] cursor-pointer"
                >
                  <FileJson className="w-4 h-4" />
                  <span>Download Day-2 JSON</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadDay2Csv}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#FBF9F5] cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Download Day-2 CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => void runDay2SequentialUpload()}
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-card)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--sm-ink)] cursor-pointer"
                >
                  <CloudUpload className="w-4 h-4" />
                  <span>Retry Upload</span>
                </button>
              </div>
            </div>
          )}

          {/* Always-Available Local Backup Downloads */}
          {syncStatus !== "blocked_fallback" && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleDownloadDay2Json}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-4 py-2 text-xs font-mono font-semibold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] cursor-pointer"
              >
                <FileJson className="w-4 h-4 text-[var(--sm-forest)]" />
                <span>Backup Day-2 JSON</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadDay2Csv}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-4 py-2 text-xs font-mono font-semibold text-[var(--sm-ink)] hover:border-[var(--sm-forest)] cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-[var(--sm-forest)]" />
                <span>Backup Day-2 CSV</span>
              </button>
            </div>
          )}
        </div>

        {/* Coach-Only Day-2 Overnight Consolidation Inspector (hidden completely in Client View) */}
        {coachMode && consolidationSummary && (
          <div className="rounded-2xl border-2 border-amber-500/70 bg-[var(--sm-card)] overflow-hidden">
            <button
              type="button"
              onClick={() => setInspectorOpen((o) => !o)}
              className="w-full px-6 py-4 bg-amber-100/70 dark:bg-amber-950/60 flex items-center justify-between text-left cursor-pointer"
            >
              <span className="text-xs font-mono uppercase tracking-wider font-bold text-amber-900 dark:text-amber-200">
                Day-2 Overnight Consolidation Inspector (Coach Only)
              </span>
              {inspectorOpen ? (
                <ChevronUp className="w-4 h-4 text-amber-900 dark:text-amber-200" />
              ) : (
                <ChevronDown className="w-4 h-4 text-amber-900 dark:text-amber-200" />
              )}
            </button>

            {inspectorOpen && (
              <div className="p-6 space-y-5 text-xs font-mono">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-3">
                    <div className="text-[var(--sm-ink-secondary)]">Elapsed Lag</div>
                    <div className="text-base font-bold text-[var(--sm-ink)]">
                      {consolidationSummary.elapsed_hours_since_day1.toFixed(1)}h
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-3">
                    <div className="text-[var(--sm-ink-secondary)]">Sleep / Awakenings</div>
                    <div className="text-base font-bold text-[var(--sm-ink)]">
                      {consolidationSummary.sleep_hours_before_day2}h /{" "}
                      {consolidationSummary.sleep_awakenings_day2}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-3">
                    <div className="text-[var(--sm-ink-secondary)]">CVLT Survival</div>
                    <div className="text-base font-bold text-[var(--sm-forest)]">
                      {(consolidationSummary.cvlt_overnight_survival_ratio * 100).toFixed(0)}% (
                      {consolidationSummary.day2_listA_r_unique}/
                      {consolidationSummary.day1_listA_ldfr})
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-3">
                    <div className="text-[var(--sm-ink-secondary)]">OA(16) Survival</div>
                    <div className="text-base font-bold text-[var(--sm-forest)]">
                      {(consolidationSummary.systems_overall_survival_ratio * 100).toFixed(0)}% (
                      {consolidationSummary.day2_systems_mean_t1.toFixed(2)}/
                      {consolidationSummary.day1_systems_mean_t1.toFixed(2)})
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {(
                    [
                      ["Format Survival", consolidationSummary.format_survival],
                      ["Mode Survival", consolidationSummary.mode_survival],
                      ["Hook Survival", consolidationSummary.hook_survival],
                    ] as const
                  ).map(([title, table]) => (
                    <div
                      key={title}
                      className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-3.5 space-y-2"
                    >
                      <div className="font-bold text-[var(--sm-forest)] uppercase">{title}</div>
                      {Object.entries(table).map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-2 text-[11px]">
                          <span className="truncate text-[var(--sm-ink-secondary)]">{k}</span>
                          <span className="font-semibold text-[var(--sm-ink)] tabular-nums">
                            {(v.survival_ratio * 100).toFixed(0)}% ({v.day2_mean.toFixed(2)})
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-4">
      {coachMode && phase !== "STEP_10_3_SYNC" && (
        <div className="sticky top-2 z-30 flex justify-end pointer-events-none">
          <div className="pointer-events-auto inline-flex flex-wrap items-center gap-2 rounded-full border-2 border-amber-500/80 bg-amber-100/95 dark:bg-amber-950/95 px-3 py-1.5 shadow-md backdrop-blur-sm">
            <button
              type="button"
              onClick={handleCoachNextStep}
              className="rounded-full bg-amber-600 hover:bg-amber-700 text-white px-3 py-1 text-xs font-mono font-semibold transition-colors cursor-pointer"
            >
              ⚡ Next Item / Page (Coach)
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
