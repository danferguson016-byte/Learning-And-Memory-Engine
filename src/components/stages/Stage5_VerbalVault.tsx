import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cleanAlphaToken,
  getInvariantListASchedule,
  getListBSchedule,
  getStratified48RecognitionSchedule,
  LIST_A_CATEGORIES,
  matchLexiconToken,
  scoreFreeRecallStream,
  type CvltIntrusionSubtype,
  type RawRecallSubmission,
} from "../../data/cvltLexicon";
import { computeMurphyBrier } from "../../engine/scoringUtils";
import { attachFocusAndKeyGuard, useInputArmingDelay } from "../../engine/timingLoop";
import type { StageProps, TrialRecord } from "../../types/telemetry";
import { ProbabilityBar } from "../ui/ProbabilityBar";
import { RecallInput } from "../ui/RecallInput";
import { ArrowRight, CheckCircle2, Coffee, FastForward } from "lucide-react";

const LDFR_LIMIT_MS = 45000;
const LDFR_MIN_ELAPSED_MS = 15000;
const LDFR_MIN_IDLE_MS = 6000;

const LDCR_LIMIT_MS = 22000;
const LDCR_MIN_ELAPSED_MS = 8000;
const LDCR_MIN_IDLE_MS = 4000;

const REST_DURATION_SEC = 90;
const REST_UNLOCK_ELAPSED_SEC = 20;

type Stage5Phase =
  | "intro"
  | "ldfr"
  | "ldcr_intro"
  | "ldcr_active"
  | "recog_intro"
  | "recog_active"
  | "rest_checkpoint";

interface RecogRecord {
  item: ReturnType<typeof getStratified48RecognitionSchedule>[number];
  saidYes: boolean;
  correct: boolean;
  rtMs: number;
  osRtMs: number | undefined;
  onsetPerfMs: number;
  responsePerfMs: number;
  confidencePct: number;
}

function inverseNormalCdfLocal(p: number): number {
  const clamped = Math.min(0.999999, Math.max(0.000001, p));
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
    -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
    -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416,
  ];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

function computeFourWayHautusDPrime(records: readonly RecogRecord[]) {
  const rate = (k: number, n: number) => (k + 0.5) / (Math.max(0, n) + 1);

  const targets = records.filter((r) => r.item.listRole === "TARGET_A");
  const allLures = records.filter((r) => r.item.listRole !== "TARGET_A");
  const unrelated = records.filter((r) => r.item.listRole === "LURE_UNRELATED");
  const semantic = records.filter((r) => r.item.listRole === "LURE_SEMANTIC");
  const sourceShared = records.filter((r) => r.item.listRole === "LURE_B_SHARED");
  const sourceNonShared = records.filter((r) => r.item.listRole === "LURE_B_NONSHARED");

  const targetHits = targets.filter((r) => r.saidYes).length;
  const faAll = allLures.filter((r) => r.saidYes).length;
  const faUnrel = unrelated.filter((r) => r.saidYes).length;
  const faSem = semantic.filter((r) => r.saidYes).length;
  const faBShared = sourceShared.filter((r) => r.saidYes).length;
  const faBNonShared = sourceNonShared.filter((r) => r.saidYes).length;

  const zH = inverseNormalCdfLocal(rate(targetHits, targets.length));
  const zFaAll = inverseNormalCdfLocal(rate(faAll, allLures.length));

  return {
    targetHits,
    d_global: Number((zH - zFaAll).toFixed(3)),
    criterion_c: Number((-0.5 * (zH + zFaAll)).toFixed(3)),
    d_unrelated: Number((zH - inverseNormalCdfLocal(rate(faUnrel, unrelated.length))).toFixed(3)),
    d_semantic: Number((zH - inverseNormalCdfLocal(rate(faSem, semantic.length))).toFixed(3)),
    d_source_shared: Number(
      (zH - inverseNormalCdfLocal(rate(faBShared, sourceShared.length))).toFixed(3)
    ),
    d_source_nonshared: Number(
      (zH - inverseNormalCdfLocal(rate(faBNonShared, sourceNonShared.length))).toFixed(3)
    ),
  };
}

export const Stage5_VerbalVault: React.FC<StageProps> = ({
  payload,
  onSaveStageTrials,
  onCompleteStage,
  coachMode = false,
}) => {
  const entryArmed = useInputArmingDelay(450);

  const stage5EnteredEpochRef = useRef<number>(Date.now());

  // Compute actual retention_lag_min (to 3 decimals) from Stage 2 LIST_A_SDFR completion -> Stage 5 entry
  const retentionLagMin = useMemo(() => {
    let sdfrCompletedEpoch: number | null = null;
    const sdfrSummary = payload.trials.find(
      (t) => t.stage_id === 2 && t.paradigm === "CVLT_BLOCK_SUMMARY" && t.block === "LIST_A_SDFR"
    );
    if (sdfrSummary?.extra_json) {
      try {
        const parsed = JSON.parse(sdfrSummary.extra_json) as { sdfr_completed_epoch_ms?: number };
        if (typeof parsed.sdfr_completed_epoch_ms === "number") {
          sdfrCompletedEpoch = parsed.sdfr_completed_epoch_ms;
        }
      } catch {
        // Fallback below
      }
    }
    if (sdfrCompletedEpoch === null) {
      sdfrCompletedEpoch = payload.stage_timings[2]?.completed_epoch_ms ?? null;
    }
    if (sdfrCompletedEpoch === null) {
      return 0;
    }
    const lagMin = Math.max(0, (stage5EnteredEpochRef.current - sdfrCompletedEpoch) / 60000);
    return Number(lagMin.toFixed(3));
  }, [payload.stage_timings, payload.trials]);

  const listASchedule = useMemo(
    () => getInvariantListASchedule(payload.meta.counterbalance_seed),
    [payload.meta.counterbalance_seed]
  );
  const listBSchedule = useMemo(
    () => getListBSchedule(payload.meta.counterbalance_seed),
    [payload.meta.counterbalance_seed]
  );
  const recogSchedule = useMemo(
    () => getStratified48RecognitionSchedule(payload.meta.counterbalance_seed),
    [payload.meta.counterbalance_seed]
  );

  const [phase, setPhase] = useState<Stage5Phase>("intro");
  const [transitionArmed, setTransitionArmed] = useState(false);

  // Shared recall state for 5.1 (LDFR) & 5.2 (LDCR)
  const [inputValue, setInputValue] = useState("");
  const [entryCount, setEntryCount] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [idleMs, setIdleMs] = useState(0);
  const [cuedCatIndex, setCuedCatIndex] = useState(0);

  const inputValueRef = useRef("");
  const recallStartPerfRef = useRef<number>(0);
  const lastKeyPerfRef = useRef<number>(0);
  const lastSubmitPerfRef = useRef<number>(0);
  const submissionsRef = useRef<RawRecallSubmission[]>([]);
  const blockFinalizedRef = useRef<boolean>(false);

  // Accumulated Stage 5 rows
  const vaultRowsRef = useRef<TrialRecord[]>([]);
  const blockSummaryRowsRef = useRef<TrialRecord[]>([]);
  const trialIndexRef = useRef<number>(0);
  const ldfrHitsRef = useRef<number>(0);
  const ldcrUniqueHitsRef = useRef<Set<string>>(new Set());
  const ldcrTotalIntrusionsRef = useRef<number>(0);
  const ldcrTotalPerseverationsRef = useRef<number>(0);
  const ldcrStartPerfRef = useRef<number>(0);

  // Sub-Block 5.3: 48-Item Recognition + Two-Step Confidence
  const [recogIdx, setRecogIdx] = useState(0);
  const [recogStep, setRecogStep] = useState<"decision" | "confidence">("decision");
  const [pendingDecision, setPendingDecision] = useState<{
    saidYes: boolean;
    rtMs: number;
    osRtMs: number | undefined;
    onsetPerfMs: number;
    responsePerfMs: number;
  } | null>(null);
  const recogOnsetPerfRef = useRef<number | null>(null);
  const recogContainerRef = useRef<HTMLDivElement | null>(null);
  const recogRecordsRef = useRef<RecogRecord[]>([]);

  // Sub-Block 5.4: 90s Rest Checkpoint A
  const [restRemainingSec, setRestRemainingSec] = useState(REST_DURATION_SEC);

  // Arm transition buttons for 450ms
  useEffect(() => {
    if (phase !== "ldcr_intro" && phase !== "recog_intro") return;
    setTransitionArmed(false);
    const id = window.setTimeout(() => setTransitionArmed(true), 450);
    return () => window.clearTimeout(id);
  }, [phase]);

  const resetRecallCounters = useCallback(() => {
    const now = performance.now();
    recallStartPerfRef.current = now;
    lastKeyPerfRef.current = now;
    lastSubmitPerfRef.current = now;
    submissionsRef.current = [];
    blockFinalizedRef.current = false;
    inputValueRef.current = "";
    setInputValue("");
    setEntryCount(0);
    setElapsedMs(0);
    setIdleMs(0);
  }, []);

  const startLdfr = () => {
    vaultRowsRef.current = [];
    blockSummaryRowsRef.current = [];
    trialIndexRef.current = 0;
    ldfrHitsRef.current = 0;
    ldcrUniqueHitsRef.current = new Set();
    ldcrTotalIntrusionsRef.current = 0;
    ldcrTotalPerseverationsRef.current = 0;
    recogRecordsRef.current = [];
    resetRecallCounters();
    setPhase("ldfr");
  };

  const finalizeLdfr = useCallback(() => {
    if (blockFinalizedRef.current) return;
    blockFinalizedRef.current = true;
    const nowPerf = performance.now();

    const trailingRaw = inputValueRef.current.trim();
    if (cleanAlphaToken(trailingRaw).length >= 3) {
      submissionsRef.current.push({
        rawText: trailingRaw,
        submittedPerfMs: nowPerf,
        irtMs: Math.max(0, Math.round(nowPerf - lastSubmitPerfRef.current)),
      });
    }

    const scored = scoreFreeRecallStream(
      submissionsRef.current,
      "A",
      listASchedule,
      listBSchedule
    );
    ldfrHitsRef.current = scored.r_unique;

    for (const tok of scored.tokens) {
      trialIndexRef.current += 1;
      vaultRowsRef.current.push({
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 5,
        paradigm: "CVLT_VAULT",
        block: "LIST_A_LDFR",
        trial_index: trialIndexRef.current,
        presentation_pos: tok.presentationPos,
        output_pos: tok.outputPos,
        irt_ms: tok.irtMs,
        stimulus_id: tok.stimulusId,
        category: tok.categoryLabel,
        list_b_category_shared: tok.listBCategoryShared,
        condition: "LIST_A_LDFR",
        retention_lag_min: retentionLagMin,
        onset_perf_ms: Number(recallStartPerfRef.current.toFixed(2)),
        response_perf_ms: Number(tok.submittedPerfMs.toFixed(2)),
        rt_ms: Math.max(0, Math.round(tok.submittedPerfMs - recallStartPerfRef.current)),
        response_value: tok.canonicalWord ?? tok.rawToken,
        verbatim_text: tok.rawToken,
        correct: tok.correct ? 1 : 0,
        typo_self_correction: tok.typoSelfCorrection,
        is_perseveration: tok.isPerseveration,
        is_intrusion: tok.isIntrusion,
        intrusion_subtype: tok.intrusionSubtype,
      });
    }

    blockSummaryRowsRef.current.push({
      session_uid: payload.meta.session_uid,
      study_code: payload.intake.study_code,
      counterbalance_seed: payload.meta.counterbalance_seed,
      is_synthetic: false,
      stage_id: 5,
      paradigm: "CVLT_BLOCK_SUMMARY",
      block: "LIST_A_LDFR",
      trial_index: 1,
      condition: "LIST_A_LDFR",
      retention_lag_min: retentionLagMin,
      onset_perf_ms: Number(recallStartPerfRef.current.toFixed(2)),
      response_perf_ms: Number(nowPerf.toFixed(2)),
      rt_ms: Math.max(0, Math.round(nowPerf - recallStartPerfRef.current)),
      response_value: scored.r_unique,
      correct: scored.r_unique,
      extra_json: JSON.stringify({
        r_unique: scored.r_unique,
        n_out: scored.n_out,
        lbc_sem: scored.lbc_sem,
        sbc_bidir: scored.sbc_bidir,
        primacy_hits: scored.primacy_hits,
        middle_hits: scored.middle_hits,
        recency_hits: scored.recency_hits,
        perseverations: scored.perseverations,
        intrusions: scored.intrusions,
        typo_self_corrections: scored.typo_self_corrections,
        retention_lag_min: retentionLagMin,
      }),
    });

    setPhase("ldcr_intro");
  }, [
    listASchedule,
    listBSchedule,
    payload.intake.study_code,
    payload.meta.counterbalance_seed,
    payload.meta.session_uid,
    retentionLagMin,
  ]);

  const startLdcrCategory = useCallback(
    (catIdx: number) => {
      if (catIdx === 0) {
        ldcrStartPerfRef.current = performance.now();
      }
      setCuedCatIndex(catIdx);
      resetRecallCounters();
      setPhase("ldcr_active");
    },
    [resetRecallCounters]
  );

  const finalizeCurrentLdcrCategory = useCallback(() => {
    if (blockFinalizedRef.current) return;
    blockFinalizedRef.current = true;
    const nowPerf = performance.now();

    const trailingRaw = inputValueRef.current.trim();
    if (cleanAlphaToken(trailingRaw).length >= 3) {
      submissionsRef.current.push({
        rawText: trailingRaw,
        submittedPerfMs: nowPerf,
        irtMs: Math.max(0, Math.round(nowPerf - lastSubmitPerfRef.current)),
      });
    }

    const catSpec = LIST_A_CATEGORIES[cuedCatIndex];
    const targetWordsInCat = new Set<string>(catSpec.words);
    const seenInThisCat = new Set<string>();
    const presPosByWord = new Map(listASchedule.map((it) => [it.word, it.presentationPos]));

    let outputPosCounter = 0;
    let prevProcessed: {
      canonicalWord: string | undefined;
      editDistance: number | undefined;
      submittedPerfMs: number;
    } | null = null;

    for (const sub of submissionsRef.current) {
      const parts = sub.rawText
        .split(/[\s,;/]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      parts.forEach((part, partIdx) => {
        const cleaned = cleanAlphaToken(part);
        if (cleaned.length < 3) return;

        const irtMs = partIdx === 0 ? sub.irtMs : 0;
        const match = matchLexiconToken(part);
        const canonicalWord = match?.item.word;

        const isImmediateTypo = Boolean(
          canonicalWord &&
            prevProcessed &&
            prevProcessed.canonicalWord === canonicalWord &&
            prevProcessed.editDistance !== undefined &&
            prevProcessed.editDistance > 0 &&
            sub.submittedPerfMs - prevProcessed.submittedPerfMs < 3000
        );

        trialIndexRef.current += 1;

        if (isImmediateTypo && match) {
          vaultRowsRef.current.push({
            session_uid: payload.meta.session_uid,
            study_code: payload.intake.study_code,
            counterbalance_seed: payload.meta.counterbalance_seed,
            is_synthetic: false,
            stage_id: 5,
            paradigm: "CVLT_VAULT",
            block: "LIST_A_LDCR",
            trial_index: trialIndexRef.current,
            presentation_pos: presPosByWord.get(canonicalWord!),
            irt_ms: irtMs,
            stimulus_id: match.item.stimulusId,
            category: catSpec.label,
            list_b_category_shared: catSpec.sharedWithB,
            condition: `CUED_C${catSpec.id}`,
            retention_lag_min: retentionLagMin,
            onset_perf_ms: Number(recallStartPerfRef.current.toFixed(2)),
            response_perf_ms: Number(sub.submittedPerfMs.toFixed(2)),
            rt_ms: Math.max(0, Math.round(sub.submittedPerfMs - recallStartPerfRef.current)),
            response_value: canonicalWord,
            verbatim_text: part,
            correct: 0,
            typo_self_correction: true,
            is_perseveration: false,
            is_intrusion: false,
          });
          prevProcessed = {
            canonicalWord,
            editDistance: match.editDistance,
            submittedPerfMs: sub.submittedPerfMs,
          };
          return;
        }

        outputPosCounter += 1;

        if (match && match.item.listRole === "TARGET_A" && targetWordsInCat.has(match.item.word)) {
          if (seenInThisCat.has(match.item.word)) {
            ldcrTotalPerseverationsRef.current += 1;
            vaultRowsRef.current.push({
              session_uid: payload.meta.session_uid,
              study_code: payload.intake.study_code,
              counterbalance_seed: payload.meta.counterbalance_seed,
              is_synthetic: false,
              stage_id: 5,
              paradigm: "CVLT_VAULT",
              block: "LIST_A_LDCR",
              trial_index: trialIndexRef.current,
              presentation_pos: presPosByWord.get(match.item.word),
              output_pos: outputPosCounter,
              irt_ms: irtMs,
              stimulus_id: match.item.stimulusId,
              category: catSpec.label,
              list_b_category_shared: catSpec.sharedWithB,
              condition: `CUED_C${catSpec.id}`,
              retention_lag_min: retentionLagMin,
              onset_perf_ms: Number(recallStartPerfRef.current.toFixed(2)),
              response_perf_ms: Number(sub.submittedPerfMs.toFixed(2)),
              rt_ms: Math.max(0, Math.round(sub.submittedPerfMs - recallStartPerfRef.current)),
              response_value: match.item.word,
              verbatim_text: part,
              correct: 0,
              typo_self_correction: false,
              is_perseveration: true,
              is_intrusion: false,
            });
          } else {
            seenInThisCat.add(match.item.word);
            ldcrUniqueHitsRef.current.add(match.item.word);
            vaultRowsRef.current.push({
              session_uid: payload.meta.session_uid,
              study_code: payload.intake.study_code,
              counterbalance_seed: payload.meta.counterbalance_seed,
              is_synthetic: false,
              stage_id: 5,
              paradigm: "CVLT_VAULT",
              block: "LIST_A_LDCR",
              trial_index: trialIndexRef.current,
              presentation_pos: presPosByWord.get(match.item.word),
              output_pos: outputPosCounter,
              irt_ms: irtMs,
              stimulus_id: match.item.stimulusId,
              category: catSpec.label,
              list_b_category_shared: catSpec.sharedWithB,
              condition: `CUED_C${catSpec.id}`,
              retention_lag_min: retentionLagMin,
              onset_perf_ms: Number(recallStartPerfRef.current.toFixed(2)),
              response_perf_ms: Number(sub.submittedPerfMs.toFixed(2)),
              rt_ms: Math.max(0, Math.round(sub.submittedPerfMs - recallStartPerfRef.current)),
              response_value: match.item.word,
              verbatim_text: part,
              correct: 1,
              typo_self_correction: false,
              is_perseveration: false,
              is_intrusion: false,
            });
          }
        } else {
          // Strict category-cued intrusion subtyping
          ldcrTotalIntrusionsRef.current += 1;
          let subtype: CvltIntrusionSubtype = "INTRUSION_EXTRALIST";
          let sharedFlag: boolean | undefined = catSpec.sharedWithB;

          if (match) {
            if (match.item.listRole === "TARGET_A") {
              // Off-category List A word
              subtype = "CROSS_CATEGORY_MISALLOCATION";
              sharedFlag = match.item.sharedWithB;
            } else if (match.item.listRole === "LURE_B_SHARED") {
              subtype = "INTRUSION_B_CUED_SHARED";
              sharedFlag = true;
            } else if (match.item.listRole === "LURE_B_NONSHARED") {
              subtype = "INTRUSION_B_RETRO_NONSHARED";
              sharedFlag = false;
            }
          }

          vaultRowsRef.current.push({
            session_uid: payload.meta.session_uid,
            study_code: payload.intake.study_code,
            counterbalance_seed: payload.meta.counterbalance_seed,
            is_synthetic: false,
            stage_id: 5,
            paradigm: "CVLT_VAULT",
            block: "LIST_A_LDCR",
            trial_index: trialIndexRef.current,
            output_pos: outputPosCounter,
            irt_ms: irtMs,
            stimulus_id: match?.item.stimulusId,
            category: catSpec.label,
            list_b_category_shared: sharedFlag,
            condition: `CUED_C${catSpec.id}`,
            retention_lag_min: retentionLagMin,
            onset_perf_ms: Number(recallStartPerfRef.current.toFixed(2)),
            response_perf_ms: Number(sub.submittedPerfMs.toFixed(2)),
            rt_ms: Math.max(0, Math.round(sub.submittedPerfMs - recallStartPerfRef.current)),
            response_value: canonicalWord ?? part,
            verbatim_text: part,
            correct: 0,
            typo_self_correction: false,
            is_perseveration: false,
            is_intrusion: true,
            intrusion_subtype: subtype,
          });
        }

        prevProcessed = {
          canonicalWord,
          editDistance: match?.editDistance,
          submittedPerfMs: sub.submittedPerfMs,
        };
      });
    }

    const nextCat = cuedCatIndex + 1;
    if (nextCat < LIST_A_CATEGORIES.length) {
      startLdcrCategory(nextCat);
    } else {
      const ldcrHits = ldcrUniqueHitsRef.current.size;
      blockSummaryRowsRef.current.push({
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 5,
        paradigm: "CVLT_BLOCK_SUMMARY",
        block: "LIST_A_LDCR",
        trial_index: 2,
        condition: "LIST_A_LDCR",
        retention_lag_min: retentionLagMin,
        onset_perf_ms: Number(ldcrStartPerfRef.current.toFixed(2)),
        response_perf_ms: Number(nowPerf.toFixed(2)),
        rt_ms: Math.max(0, Math.round(nowPerf - ldcrStartPerfRef.current)),
        response_value: ldcrHits,
        correct: ldcrHits,
        extra_json: JSON.stringify({
          ldcr_unique_hits: ldcrHits,
          ldfr_unique_hits: ldfrHitsRef.current,
          cue_rescue_gain: ldcrHits - ldfrHitsRef.current,
          perseverations: ldcrTotalPerseverationsRef.current,
          intrusions: ldcrTotalIntrusionsRef.current,
          retention_lag_min: retentionLagMin,
        }),
      });
      setPhase("recog_intro");
    }
  }, [
    cuedCatIndex,
    listASchedule,
    payload.intake.study_code,
    payload.meta.counterbalance_seed,
    payload.meta.session_uid,
    retentionLagMin,
    startLdcrCategory,
  ]);

  // Countdown timer for LDFR (45s) and LDCR (22s)
  useEffect(() => {
    if (phase !== "ldfr" && phase !== "ldcr_active") return;
    const limitMs = phase === "ldfr" ? LDFR_LIMIT_MS : LDCR_LIMIT_MS;
    const interval = window.setInterval(() => {
      if (blockFinalizedRef.current) return;
      const now = performance.now();
      const el = now - recallStartPerfRef.current;
      const idl = now - lastKeyPerfRef.current;
      setElapsedMs(el);
      setIdleMs(idl);
      if (el >= limitMs) {
        window.clearInterval(interval);
        if (phase === "ldfr") finalizeLdfr();
        else finalizeCurrentLdcrCategory();
      }
    }, 100);
    return () => window.clearInterval(interval);
  }, [phase, finalizeLdfr, finalizeCurrentLdcrCategory]);

  const handleRecallInputChange = (val: string) => {
    inputValueRef.current = val;
    setInputValue(val);
    lastKeyPerfRef.current = performance.now();
    setIdleMs(0);
  };

  const handleRecallInputKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const raw = inputValueRef.current.trim();
    if (!raw) return;

    const now = performance.now();
    submissionsRef.current.push({
      rawText: raw,
      submittedPerfMs: now,
      irtMs: Math.max(0, Math.round(now - lastSubmitPerfRef.current)),
    });
    lastSubmitPerfRef.current = now;
    lastKeyPerfRef.current = now;
    inputValueRef.current = "";
    setInputValue("");
    setIdleMs(0);
    setEntryCount((c) => c + 1);
  };

  /* ------------------------------------------------------------------------ */
  /* Sub-Block 5.3: 48-Item Stratified Yes/No Recognition + Confidence        */
  /* ------------------------------------------------------------------------ */

  // One-click 4-point answer: 1 = definitely NOT, 2 = probably NOT, 3 = probably ON, 4 = definitely ON
  const pendingPctRef = useRef<number | null>(null);
  const [chosenPoint, setChosenPoint] = useState<number | null>(null);
  const POINT_LABELS: Record<number, string> = {
    1: "Definitely NOT on first list",
    2: "Probably NOT on first list",
    3: "Probably ON first list",
    4: "Definitely ON first list",
  };

  const startRecognition = () => {
    recogRecordsRef.current = [];
    setRecogIdx(0);
    setRecogStep("decision");
    setPendingDecision(null);
    recogOnsetPerfRef.current = performance.now();
    setPhase("recog_active");
  };

  const recordStep1Decision = useCallback(
    (saidYes: boolean, rtMs: number, osRtMs: number | undefined, responsePerfMs: number) => {
      if (recogStep !== "decision") return;
      const onset = recogOnsetPerfRef.current ?? responsePerfMs - rtMs;
      recogOnsetPerfRef.current = null;
      setPendingDecision({
        saidYes,
        rtMs,
        osRtMs,
        onsetPerfMs: Number(onset.toFixed(2)),
        responsePerfMs: Number(responsePerfMs.toFixed(2)),
      });
      setRecogStep("confidence");
    },
    [recogStep]
  );

  // Focus & Key guard for Step 1 Pure Decision RT (KeyF = YES, KeyJ = NO)
  useEffect(() => {
    if (phase !== "recog_active" || recogStep !== "decision") return;
    if (recogOnsetPerfRef.current === null) {
      recogOnsetPerfRef.current = performance.now();
    }
    const detach = attachFocusAndKeyGuard(
      recogContainerRef.current,
      () => recogOnsetPerfRef.current,
      (resp) => {
        const POINT_BY_CODE: Record<string, number> = {
          Digit1: 1, Numpad1: 1, Digit2: 2, Numpad2: 2, Digit3: 3, Numpad3: 3, Digit4: 4, Numpad4: 4,
        };
        const point = POINT_BY_CODE[resp.code];
        if (point) {
          pendingPctRef.current = point === 1 || point === 4 ? 95 : 65;
          setChosenPoint(point);
          recordStep1Decision(point >= 3, resp.rtMs, resp.osRtMs, resp.responsePerfMs);
        }
      }
    );
    return detach;
  }, [phase, recogStep, recogIdx, recordStep1Decision]);

  const handleRecogButtonClick = (saidYes: boolean, e: React.MouseEvent<HTMLButtonElement>) => {
    if (recogStep !== "decision" || recogOnsetPerfRef.current === null) return;
    const now = performance.now();
    const onset = recogOnsetPerfRef.current;
    const rtMs = Math.max(0, Number((now - onset).toFixed(2)));
    const rawOs =
      typeof e.timeStamp === "number" && Number.isFinite(e.timeStamp) ? e.timeStamp - onset : NaN;
    const osRtMs =
      Number.isFinite(rawOs) && rawOs >= 0 && Math.abs(rawOs - rtMs) < 5000
        ? Number(rawOs.toFixed(2))
        : undefined;
    recordStep1Decision(saidYes, rtMs, osRtMs, now);
  };

  const finalizeStage5AndStartRest = useCallback(
    (finalRecords: readonly RecogRecord[]) => {
      const sdt = computeFourWayHautusDPrime(finalRecords);
      const brier = computeMurphyBrier(
        finalRecords.map((r) => r.confidencePct),
        finalRecords.map((r) => (r.correct ? 1 : 0))
      );

      const ldcrHits = ldcrUniqueHitsRef.current.size;
      const cueRescueGain = ldcrHits - ldfrHitsRef.current;
      const fluencyRecognitionGap = sdt.targetHits - ldfrHitsRef.current;

      const recogSummaryRow: TrialRecord = {
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 5,
        paradigm: "CVLT_RECOG_SUMMARY",
        block: "LIST_A_RECOG",
        trial_index: 1,
        condition: "LIST_A_RECOG_48",
        retention_lag_min: retentionLagMin,
        response_value: sdt.d_global,
        correct: finalRecords.filter((r) => r.correct).length,
        chance_floor_pct: 50,
        extra_json: JSON.stringify({
          d_global: sdt.d_global,
          criterion_c: sdt.criterion_c,
          d_unrelated: sdt.d_unrelated,
          d_semantic: sdt.d_semantic,
          d_source_shared: sdt.d_source_shared,
          d_source_nonshared: sdt.d_source_nonshared,
          recog_target_hits: sdt.targetHits,
          ldfr_unique_hits: ldfrHitsRef.current,
          ldcr_unique_hits: ldcrHits,
          cue_rescue_gain: cueRescueGain,
          fluency_recognition_gap: fluencyRecognitionGap,
          brier: brier.brier,
          rel: brier.reliability,
          res: brier.resolution,
          uncertainty: brier.uncertainty,
          retention_lag_min: retentionLagMin,
        }),
      };

      onSaveStageTrials(5, "CVLT_VAULT", vaultRowsRef.current);
      onSaveStageTrials(5, "CVLT_BLOCK_SUMMARY", blockSummaryRowsRef.current);
      onSaveStageTrials(5, "CVLT_RECOG_SUMMARY", [recogSummaryRow]);

      setRestRemainingSec(REST_DURATION_SEC);
      setPhase("rest_checkpoint");
    },
    [
      onSaveStageTrials,
      payload.intake.study_code,
      payload.meta.counterbalance_seed,
      payload.meta.session_uid,
      retentionLagMin,
    ]
  );

  const handleConfidenceSelected = (pct: number) => {
    if (recogStep !== "confidence" || !pendingDecision) return;
    const item = recogSchedule[recogIdx];
    const correct = pendingDecision.saidYes === item.isTargetA;

    const rec: RecogRecord = {
      item,
      saidYes: pendingDecision.saidYes,
      correct,
      rtMs: pendingDecision.rtMs,
      osRtMs: pendingDecision.osRtMs,
      onsetPerfMs: pendingDecision.onsetPerfMs,
      responsePerfMs: pendingDecision.responsePerfMs,
      confidencePct: pct,
    };
    recogRecordsRef.current.push(rec);

    trialIndexRef.current += 1;
    vaultRowsRef.current.push({
      session_uid: payload.meta.session_uid,
      study_code: payload.intake.study_code,
      counterbalance_seed: payload.meta.counterbalance_seed,
      is_synthetic: false,
      stage_id: 5,
      paradigm: "CVLT_VAULT",
      block: "LIST_A_RECOG",
      trial_index: trialIndexRef.current,
      presentation_pos: item.trialOrder,
      stimulus_id: item.stimulusId,
      category: item.categoryLabel,
      list_b_category_shared: item.sharedWithB,
      condition: `Q${item.quarter}`,
      retention_lag_min: retentionLagMin,
      onset_perf_ms: pendingDecision.onsetPerfMs,
      response_perf_ms: pendingDecision.responsePerfMs,
      rt_ms: pendingDecision.rtMs,
      os_rt_ms: pendingDecision.osRtMs,
      response_value: pendingDecision.saidYes ? "YES" : "NO",
      correct: correct ? 1 : 0,
      lure_type: item.listRole,
      confidence_pct: pct,
      chance_floor_pct: 50,
      fast_guess_flag: pendingDecision.rtMs < 200,
    });

    const nextIdx = recogIdx + 1;
    if (nextIdx >= recogSchedule.length) {
      finalizeStage5AndStartRest(recogRecordsRef.current);
    } else {
      setPendingDecision(null);
      setRecogIdx(nextIdx);
      setRecogStep("decision");
      recogOnsetPerfRef.current = performance.now();
    }
  };

  // Stamp confidence 180ms after the one-click answer so the chosen button stays visibly highlighted
  useEffect(() => {
    if (phase !== "recog_active" || recogStep !== "confidence" || !pendingDecision) return;
    const pct = pendingPctRef.current;
    if (pct === null) return;
    const id = window.setTimeout(() => {
      pendingPctRef.current = null;
      setChosenPoint(null);
      handleConfidenceSelected(pct);
    }, 180);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, recogStep, pendingDecision]);

  // Coach-only fast-forward recognition helper for rapid end-to-end validation
  const handleCoachFastForwardRecog = () => {
    const remaining = recogSchedule.slice(recogIdx);
    const now = performance.now();
    for (const item of remaining) {
      const saidYes = item.isTargetA ? true : item.trialOrder % 7 === 0;
      const correct = saidYes === item.isTargetA;
      const rtMs = 740 + (item.trialOrder % 5) * 65;
      const conf = correct ? 86 : 62;
      recogRecordsRef.current.push({
        item,
        saidYes,
        correct,
        rtMs,
        osRtMs: rtMs,
        onsetPerfMs: now,
        responsePerfMs: now + rtMs,
        confidencePct: conf,
      });
      trialIndexRef.current += 1;
      vaultRowsRef.current.push({
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 5,
        paradigm: "CVLT_VAULT",
        block: "LIST_A_RECOG",
        trial_index: trialIndexRef.current,
        presentation_pos: item.trialOrder,
        stimulus_id: item.stimulusId,
        category: item.categoryLabel,
        list_b_category_shared: item.sharedWithB,
        condition: `Q${item.quarter}`,
        retention_lag_min: retentionLagMin,
        onset_perf_ms: Number(now.toFixed(2)),
        response_perf_ms: Number((now + rtMs).toFixed(2)),
        rt_ms: rtMs,
        os_rt_ms: rtMs,
        response_value: saidYes ? "YES" : "NO",
        correct: correct ? 1 : 0,
        lure_type: item.listRole,
        confidence_pct: conf,
        chance_floor_pct: 50,
      });
    }
    finalizeStage5AndStartRest(recogRecordsRef.current);
  };

  /* ------------------------------------------------------------------------ */
  /* Sub-Block 5.4: Scheduled 90-Second Rest Checkpoint A                     */
  /* ------------------------------------------------------------------------ */
  useEffect(() => {
    if (phase !== "rest_checkpoint") return;
    const interval = window.setInterval(() => {
      setRestRemainingSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [phase]);

  const restElapsedSec = REST_DURATION_SEC - restRemainingSec;
  const restContinueUnlocked = coachMode || restElapsedSec >= REST_UNLOCK_ELAPSED_SEC;

  // Derived recall timer readouts
  const isLdfr = phase === "ldfr";
  const activeLimitMs = isLdfr ? LDFR_LIMIT_MS : LDCR_LIMIT_MS;
  const activeMinElapsedMs = isLdfr ? LDFR_MIN_ELAPSED_MS : LDCR_MIN_ELAPSED_MS;
  const activeMinIdleMs = isLdfr ? LDFR_MIN_IDLE_MS : LDCR_MIN_IDLE_MS;
  const recallRemainingSec = Math.max(0, (activeLimitMs - elapsedMs) / 1000);
  const earlyUnlocked = elapsedMs >= activeMinElapsedMs && idleMs >= activeMinIdleMs;
  const needElapsedSec = Math.ceil(Math.max(0, activeMinElapsedMs - elapsedMs) / 1000);
  const needIdleSec = Math.ceil(Math.max(0, activeMinIdleMs - idleMs) / 1000);

  const currentRecogItem = recogSchedule[recogIdx];
  const currentCatSpec = LIST_A_CATEGORIES[cuedCatIndex];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Intro Card */}
      {phase === "intro" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)] font-mono tabular-nums">
              Part 5 of 9 · Memory check · about 5 minutes, then a 90-second rest
            </div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)] leading-tight text-balance">
              What Do You Remember?
            </h1>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              Now we check what you remember from the <strong>FIRST word list</strong>, the one you studied four times in Part 2. There are three short checks: (1) type any words you remember, (2) type words again with a category hint, (3) pick out the words you saw from a list of 48. A <strong>90-second rest</strong> comes right after.
            </p>
          </div>

          <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]">
            <span>About {Math.round(retentionLagMin)} minutes since you studied the list</span>
            <span>3 short checks · then a 90-second rest</span>
          </div>

          <p className="text-sm text-[var(--sm-ink-secondary)]">
            It is completely okay if the timer runs out. Anything you have typed is saved automatically.
          </p>
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!entryArmed}
              onClick={startLdfr}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {"Start memory check"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Sub-Block 5.1 (LDFR) & 5.2 (LDCR) Opaque-Chip Recall */}
      {(phase === "ldfr" || phase === "ldcr_active") && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-medium text-[var(--sm-sage)] font-mono tabular-nums">
                {isLdfr
                  ? "Part 5.1 · Long-Delay Free Recall (45s)"
                  : `Part 5.2 · Category-Cued Recall (${cuedCatIndex + 1} of 4 · 22s)`}
              </div>
              <h2 className="font-editorial text-2xl font-semibold text-[var(--sm-ink)]">
                {isLdfr ? "Recall the First List" : currentCatSpec.label}
              </h2>
              <p className="text-sm text-[var(--sm-ink-secondary)]">
                {isLdfr
                  ? "Type every word you still remember from the FIRST list (studied four times in Stage 2). Press Enter after each word."
                  : `Type only the words from the FIRST list that belong to "${currentCatSpec.label}". Press Enter after each word.`}
              </p>
            </div>

            <div className="text-right font-mono tabular-nums shrink-0">
              <div
                className={`text-2xl font-semibold ${
                  recallRemainingSec <= 6 ? "text-[var(--sm-terracotta)]" : "text-[var(--sm-forest)]"
                }`}
              >
                {recallRemainingSec.toFixed(1)}s
              </div>
              <div className="text-[11px] text-[var(--sm-ink-secondary)]">remaining</div>
            </div>
          </div>

          <RecallInput
            autoFocus
            value={inputValue}
            onChange={handleRecallInputChange}
            onKeyDown={handleRecallInputKeyDown}
            placeholder={
              isLdfr
                ? "Type a word from the first list and press Enter..."
                : `Type a "${currentCatSpec.label}" word from the first list...`
            }
            ariaLabel={isLdfr ? "Long-delay free recall input" : `Cued recall input for ${currentCatSpec.label}`}
          />

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]">
              <span>{entryCount} {entryCount === 1 ? "entry" : "entries"} logged</span>
              <span>Logged words remain hidden</span>
            </div>
            {entryCount > 0 && (
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: entryCount }, (_, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-1 rounded border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]"
                  >
                    Entry #{idx + 1} logged
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[var(--sm-border)] flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[var(--sm-ink-secondary)] font-mono tabular-nums">
              {earlyUnlocked
                ? isLdfr
                  ? "Ready whenever you are finished recalling."
                  : "Ready to advance to the next category prompt."
                : needElapsedSec > 0
                  ? `Early advance unlocks after ${needElapsedSec}s more (plus ${isLdfr ? 6 : 4}s pause)`
                  : `Pause typing for ${needIdleSec}s to advance early`}
            </span>

            <div className="flex items-center gap-2">
              {coachMode && !earlyUnlocked && (
                <button
                  type="button"
                  onClick={isLdfr ? finalizeLdfr : finalizeCurrentLdcrCategory}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--sm-ochre)]/50 bg-[var(--sm-canvas)] text-[var(--sm-ochre)] hover:bg-[var(--sm-muted)] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5" />
                  Advance Now (Coach)
                </button>
              )}

              <button
                type="button"
                disabled={!earlyUnlocked}
                onClick={isLdfr ? finalizeLdfr : finalizeCurrentLdcrCategory}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isLdfr
                  ? "Finish Free Recall"
                  : cuedCatIndex < 3
                    ? "Next Category"
                    : "Finish Cued Recall"}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Sub-Block 5.2 Intro: Category-Cued Recall */}
      {phase === "ldcr_intro" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-10 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Part 5.2 · Long-Delay Category-Cued Recall
            </div>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)]">
              Category Prompts for the First List
            </h2>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              The 16 words from the FIRST list came from four specific categories. You will now see one category name at
              a time for up to 22 seconds. Type only the words from the <strong>FIRST list</strong> that belonged to
              that category (avoiding words from the second list).
            </p>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!transitionArmed}
              onClick={() => startLdcrCategory(0)}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {"Start Category Prompts"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Sub-Block 5.3 Intro: 48-Item Recognition */}
      {phase === "recog_intro" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-10 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Part 5 · Word check 3 of 3 · 48 words
            </div>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)]">
              Was this word on the first list?
            </h2>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              You will see 48 single words, one at a time. Some were on the <strong>FIRST list</strong> you studied.
              Others are new, or come from the second list. For each word, pick the one answer that fits best.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-1">
              <div className="text-xs font-semibold text-[var(--sm-forest)]">One click per word</div>
              <div className="text-xs sm:text-sm text-[var(--sm-ink-secondary)]">
                Choose from 4 answers: <strong>1</strong> Definitely NOT on the first list, <strong>2</strong> Probably NOT,{" "}
                <strong>3</strong> Probably ON it, <strong>4</strong> Definitely ON it. Click, or press 1, 2, 3 or 4.
                It moves on by itself.
              </div>
            </div>
            <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-1">
              <div className="text-xs font-semibold text-[var(--sm-forest)]">A guess is fine</div>
              <div className="text-xs sm:text-sm text-[var(--sm-ink-secondary)]">
                Not sure? Choose a &quot;Probably&quot; answer and go with your first feeling.
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!transitionArmed}
              onClick={startRecognition}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {"Begin 48-Item Recognition"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Sub-Block 5.3 Active: 48-Item Recognition + Two-Step Confidence */}
      {phase === "recog_active" && currentRecogItem && (
        <section
          ref={recogContainerRef}
          tabIndex={-1}
          className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-10 space-y-6 focus:outline-none"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-medium text-[var(--sm-sage)]">
              Part 5.3 · First-List Recognition · Quarter {currentRecogItem.quarter} of 4
            </span>
            <span className="font-mono tabular-nums text-xs text-[var(--sm-ink-secondary)]">
              Item {recogIdx + 1} of {recogSchedule.length}
            </span>
          </div>

          <div className="h-1 w-full rounded-full bg-[var(--sm-muted)] overflow-hidden">
            <div
              className="h-full bg-[var(--sm-forest)] transition-[width] duration-150"
              style={{ width: `${((recogIdx + 1) / recogSchedule.length) * 100}%` }}
            />
          </div>

          {/* Centered Editorial Word Display */}
          <div className="min-h-[170px] rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] flex flex-col items-center justify-center gap-2 select-none p-6">
            <div
              className="font-editorial text-[42px] leading-none text-[var(--sm-ink)]"
              style={{ fontFamily: 'Georgia, "Palatino Linotype", serif' }}
            >
              {currentRecogItem.word}
            </div>
            <div className="text-xs text-[var(--sm-ink-secondary)]">
              Was this word on the FIRST list (studied four times)?
            </div>
          </div>

          {/* One-click 4-point answer (mouse or keys 1-4) */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map((pt) => {
                const selected = chosenPoint === pt;
                return (
                  <button
                    key={pt}
                    type="button"
                    disabled={recogStep !== "decision"}
                    onClick={(e) => {
                      pendingPctRef.current = pt === 1 || pt === 4 ? 95 : 65;
                      setChosenPoint(pt);
                      handleRecogButtonClick(pt >= 3, e);
                    }}
                    className={`flex flex-col items-start gap-1.5 px-4 py-4 rounded-lg border text-left text-sm font-semibold transition-colors ${
                      selected
                        ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]"
                        : "border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink)]"
                    }`}
                    style={{ minHeight: "5rem", ...(selected ? { color: "#fff" } : {}) }}
                  >
                    <kbd className="px-2 py-0.5 rounded border border-current font-mono text-xs">{pt}</kbd>
                    <span>{POINT_LABELS[pt]}</span>
                  </button>
                );
              })}
            </div>
            <div className="text-xs text-[var(--sm-ink-secondary)]">
              Click a choice or press 1, 2, 3 or 4. Your answer moves on right away.
            </div>
          </div>

          {coachMode && (
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={handleCoachFastForwardRecog}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-[var(--sm-ochre)]/50 bg-[var(--sm-canvas)] text-[var(--sm-ochre)] hover:bg-[var(--sm-muted)] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                Auto-Complete Remaining Recognition (Coach)
              </button>
            </div>
          )}
        </section>
      )}

      {/* Sub-Block 5.4: Scheduled 90-Second Rest Checkpoint A */}
      {phase === "rest_checkpoint" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-8 sm:p-10 space-y-6 text-center">
          <div className="w-12 h-12 rounded-full bg-[var(--sm-sage)]/15 flex items-center justify-center mx-auto">
            <Coffee className="w-6 h-6 text-[var(--sm-sage)]" />
          </div>

          <div className="space-y-2 max-w-xl mx-auto">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Part 5 done · Break time
            </div>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)] text-balance">
              The timed memory part is finished. Take a break.
            </h2>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              Stand up, stretch, rest your eyes, and have some water. Your progress is saved. Part 6 is the longest part, so a proper break now helps.
            </p>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              Need longer than 90 seconds? Take as long as you like, up to 10 minutes or more. Nothing is timed until you press Continue. Please keep this tab open while you rest.
            </p>
          </div>

          <div className="py-4">
            <div className="font-mono tabular-nums text-5xl font-semibold text-[var(--sm-forest)]">
              {String(Math.floor(restRemainingSec / 60)).padStart(1, "0")}:
              {String(restRemainingSec % 60).padStart(2, "0")}
            </div>
            <div className="text-xs text-[var(--sm-ink-secondary)] mt-2">
              {restRemainingSec === 0
                ? "Minimum break complete."
                : restContinueUnlocked
                  ? "Continue whenever you feel refreshed."
                  : `Continue unlocks in ${Math.max(0, REST_UNLOCK_ELAPSED_SEC - restElapsedSec)}s (short minimum break)`}
            </div>
          </div>

          <div className="pt-2 flex justify-center">
            <button
              type="button"
              disabled={!restContinueUnlocked}
              onClick={onCompleteStage}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              I&apos;m ready. Continue to Part 6
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
