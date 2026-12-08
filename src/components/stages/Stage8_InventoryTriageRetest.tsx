import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildStage6Schedule } from "../../data/stage6CrossoverBank";
import {
  select8HypercorrectionTargets,
  STAGE7C_SCORED_STEMS,
  type OptionLetter,
} from "../../data/stage7DecisionBank";
import {
  computeSpearmanRho,
  derangeStemForRetest,
  INVENTORY_SUBSCALES,
  LIKERT_LABELS,
  STAGE8A_INVENTORY_60,
  type DerangedStemSpec,
  type InventorySubscale,
} from "../../data/stage8InventoryBank";
import { MOUSEVIEW_DWELL_GATE_MS, TrajectoryRecorder } from "../../engine/kinematics";
import { useInputArmingDelay } from "../../engine/timingLoop";
import type { StageProps, TrialRecord } from "../../types/telemetry";
import { ProbabilityBar } from "../ui/ProbabilityBar";
import {
  ArrowRight,
  Check,
  ClipboardList,
  Clock,
  Eye,
  ListOrdered,
  RotateCcw,
} from "lucide-react";

/* -------------------------------------------------------------------------- */
/* Constants & Types                                                          */
/* -------------------------------------------------------------------------- */

const TRIAGE_DURATION_MS = 45_000;
const OPTION_KEYS: readonly OptionLetter[] = ["A", "B", "C", "D"] as const;

type Stage8Phase =
  | "BRIEFING"
  | "PART_8A_INVENTORY"
  | "PART_8B_INTRO"
  | "PART_8B_TRIAGE"
  | "PART_8C_INTRO"
  | "PART_8C_RETEST";

type RetestSubStep = "STEM_ONLY" | "CHOICES" | "CONFIDENCE";
type HoverZone8C = "stem" | OptionLetter | null;

const TRIAGE_MOTIVES = [
  { id: "blank_recall", label: "Felt blankest during recall" },
  { id: "mechanism_confusion", label: "Confused the causal steps" },
  { id: "transfer_uncertainty", label: "Unsure on applied scenarios" },
  { id: "system_complexity", label: "Most intricate system overall" },
] as const;

interface TriageCandidate {
  systemId: string;
  title: string;
  compositeMastery: number;
  compositeMasteryRank: number; // 1 (strongest) .. 16 (weakest)
  isWeakItem: boolean; // ranks 13..16
  day1Confidence: number;
}

function makeSeededRng(seed: number): () => number {
  let s = ((Math.imul(seed + 131, 2654435761) ^ 0x85ebca6b) >>> 0) || 1;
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

/* -------------------------------------------------------------------------- */
/* Stage 8 Component                                                          */
/* -------------------------------------------------------------------------- */

export const Stage8_InventoryTriageRetest: React.FC<StageProps> = ({
  payload,
  onSaveStageTrials,
  onUpdateMeta,
  onCompleteStage,
  coachMode = false,
}) => {
  const seed = payload.meta.counterbalance_seed;
  const sessionUid = payload.meta.session_uid;
  const studyCode = payload.intake.study_code || "SM-01";
  const baselineMdOverD = payload.motor_baseline.baseline_md_over_d;

  const briefingArmed = useInputArmingDelay(450);
  const [phase, setPhase] = useState<Stage8Phase>("BRIEFING");

  /* ---------------------- Part 8A: 60-Item Inventory State ----------------- */
  const [invPage, setInvPage] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [invResponses, setInvResponses] = useState<Record<string, number>>({});
  const invRtsRef = useRef<Record<string, number>>({});
  const lastInvClickPerfRef = useRef<number>(performance.now());

  /* ---------------------- Part 8B: Rank-4 Revision Triage State ------------ */
  const triageCandidates = useMemo<TriageCandidate[]>(() => {
    const schedule16 = buildStage6Schedule(seed);
    const stage6Rows = payload.trials.filter(
      (t) => t.stage_id === 6 && t.paradigm === "CROSSOVER_SYSTEM"
    );
    const bySystemId = new Map<string, TrialRecord>();
    for (const r of stage6Rows) {
      if (r.stimulus_id) bySystemId.set(r.stimulus_id, r);
    }

    // Build mastery record for all 16 systems with deterministic standalone fallback
    const all16 = schedule16.map((cell, idx) => {
      const row = bySystemId.get(cell.system.systemId);
      let mastery: number;
      let conf: number;
      if (row) {
        const t1 = Math.min(3, Math.max(0, row.tier1_score_0_3 ?? 0));
        const t2 = Math.min(3, Math.max(0, row.tier2_score_0_3 ?? t1));
        const tr = row.transfer_4afc_correct ? 1 : 0;
        mastery = Number((0.5 * (t1 / 3) + 0.3 * (t2 / 3) + 0.2 * tr).toFixed(4));
        conf = row.confidence_pct ?? 50;
      } else {
        // Standalone Coach Sandbox deterministic mastery gradient
        const fallbackIdx = (idx * 7 + seed * 3) % 16;
        mastery = Number(((15 - fallbackIdx) / 15).toFixed(4));
        conf = 45 + (fallbackIdx % 5) * 10;
      }
      return {
        systemId: cell.system.systemId,
        title: cell.system.title,
        compositeMastery: mastery,
        day1Confidence: conf,
        slotIndex: cell.slotIndex,
      };
    });

    // Sort strongest (rank 1) -> weakest (rank 16); tie-break by higher confidence first (lower confidence = weaker)
    all16.sort((a, b) => {
      if (b.compositeMastery !== a.compositeMastery) {
        return b.compositeMastery - a.compositeMastery;
      }
      if (b.day1Confidence !== a.day1Confidence) {
        return b.day1Confidence - a.day1Confidence;
      }
      return a.slotIndex - b.slotIndex;
    });

    const ranked: TriageCandidate[] = all16.map((item, idx) => ({
      systemId: item.systemId,
      title: item.title,
      compositeMastery: item.compositeMastery,
      compositeMasteryRank: idx + 1,
      isWeakItem: idx >= 12, // ranks 13..16
      day1Confidence: item.day1Confidence,
    }));

    // Select Top-4 Strongest (1..4) and Bottom-4 Weakest (13..16), then shuffle titles
    const eight = [...ranked.slice(0, 4), ...ranked.slice(12, 16)];
    return shuffleWithRng(eight, makeSeededRng(seed * 521 + 37));
  }, [payload.trials, seed]);

  // Map systemId -> assigned urgency rank 1 | 2 | 3 | 4
  const [triageAssignments, setTriageAssignments] = useState<Record<string, number>>({});
  const [triageMotive, setTriageMotive] = useState<string | null>(null);
  const [triageElapsedMs, setTriageElapsedMs] = useState<number>(0);
  const triageStartPerfRef = useRef<number>(0);
  const triageAssignRef = useRef<Record<string, number>>({});
  const triageMotiveRef = useRef<string | null>(null);
  const triageFlushedRef = useRef<boolean>(false);

  useEffect(() => {
    triageAssignRef.current = triageAssignments;
  }, [triageAssignments]);
  useEffect(() => {
    triageMotiveRef.current = triageMotive;
  }, [triageMotive]);

  /* ---------------------- Part 8C: Deranged 8-Item Retest State ------------ */
  const stage7ScoredById = useMemo(() => {
    const map = new Map<string, TrialRecord>();
    for (const r of payload.trials) {
      if (r.stage_id === 7 && r.paradigm === "STEM_4AFC" && r.stimulus_id && !r.is_burn_in) {
        map.set(r.stimulus_id, r);
      }
    }
    return map;
  }, [payload.trials]);

  const retestStems = useMemo<DerangedStemSpec[]>(() => {
    // 1. Check STAGE7_SUMMARY extra_json.selected8Ids
    let targetIds: string[] = [];
    const s7Summary = payload.trials.find(
      (t) => t.stage_id === 7 && t.paradigm === "STAGE7_SUMMARY"
    );
    if (s7Summary?.extra_json) {
      try {
        const parsed = JSON.parse(s7Summary.extra_json) as { selected8Ids?: unknown };
        if (Array.isArray(parsed.selected8Ids) && parsed.selected8Ids.length === 8) {
          targetIds = parsed.selected8Ids.filter((x): x is string => typeof x === "string");
        }
      } catch {
        // Fallback below
      }
    }

    // 2. Else compute via select8HypercorrectionTargets on Stage 7 scored rows
    if (targetIds.length !== 8 && stage7ScoredById.size > 0) {
      targetIds = select8HypercorrectionTargets(Array.from(stage7ScoredById.values()));
    }

    // 3. Standalone Coach Sandbox fallback: STEM_01..STEM_08
    if (targetIds.length !== 8) {
      targetIds = STAGE7C_SCORED_STEMS.slice(0, 8).map((s) => s.stimulusId);
    }

    const specById = new Map(STAGE7C_SCORED_STEMS.map((s) => [s.stimulusId, s]));
    const resolved = targetIds
      .map((id) => specById.get(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    // Guarantee exact 8 items
    const final8 =
      resolved.length === 8 ? resolved : STAGE7C_SCORED_STEMS.slice(0, 8);

    return final8.map((spec, idx) => derangeStemForRetest(spec, idx, seed));
  }, [payload.trials, seed, stage7ScoredById]);

  const [retestIdx, setRetestIdx] = useState(0); // 0..7
  const [retestSubStep, setRetestSubStep] = useState<RetestSubStep>("STEM_ONLY");
  const [hoveredZone, setHoveredZone] = useState<HoverZone8C>(null);
  const [highlightedOption, setHighlightedOption] = useState<OptionLetter | null>(null);
  const [lockedOption, setLockedOption] = useState<OptionLetter | null>(null);
  const [retestConfidence, setRetestConfidence] = useState<number | null>(null);

  const retestStartPerfRef = useRef<number>(0);
  const retestLockPerfRef = useRef<number>(0);
  const retestEncodingMsRef = useRef<number>(0);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const trajRecorderRef = useRef<TrajectoryRecorder>(new TrajectoryRecorder());
  const trajStartedRef = useRef<boolean>(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const mvRef = useRef({
    currentZone: null as HoverZone8C,
    enteredPerf: 0,
    visitedAnyOption: false,
    firstHoveredOption: undefined as OptionLetter | undefined,
    lastQualifiedOption: null as OptionLetter | null,
    lureOscillations: 0,
    dwell: { stem: 0, A: 0, B: 0, C: 0, D: 0 } as Record<"stem" | OptionLetter, number>,
    reinspectionDwellMs: 0,
    regressiveReinspections: 0,
    firstChoice: null as OptionLetter | null,
    changedAnswer: false,
  });

  // Accumulated Stage 8 telemetry rows
  const invRowsRef = useRef<TrialRecord[]>([]);
  const invSummaryRef = useRef<TrialRecord | null>(null);
  const triageRowsRef = useRef<TrialRecord[]>([]);
  const triageSummaryRef = useRef<TrialRecord | null>(null);
  const retestRowsRef = useRef<TrialRecord[]>([]);
  const hasFinalizedRef = useRef<boolean>(false);

  /* ------------------------------------------------------------------------ */
  /* Part 8A Logic: 60-Item Inventory                                         */
  /* ------------------------------------------------------------------------ */

  const pageItems = useMemo(
    () => STAGE8A_INVENTORY_60.filter((it) => it.page === invPage),
    [invPage]
  );

  useEffect(() => {
    if (phase === "PART_8A_INVENTORY") {
      lastInvClickPerfRef.current = performance.now();
    }
  }, [phase, invPage]);

  const handleSelectLikert = (itemId: string, val: number) => {
    const now = performance.now();
    const rt = Math.max(0, Math.round(now - lastInvClickPerfRef.current));
    lastInvClickPerfRef.current = now;
    invRtsRef.current[itemId] = rt;
    setInvResponses((prev) => ({ ...prev, [itemId]: val }));
  };

  const commitInventoryAndAdvance = useCallback(
    (finalResponses: Record<string, number>) => {
      const rows: TrialRecord[] = [];
      const subscaleBuckets: Record<InventorySubscale, number[]> = {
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

      const coreRawValues: number[] = [];
      let fastClickCount = 0;
      let attnPassed = 0;
      let infreqFlags = 0;
      let synARaw = 3;
      let synBRaw = 3;
      let maxLongstring = 1;

      // Compute max consecutive identical clicks per 10-item page
      for (let p = 1; p <= 6; p++) {
        const pItems = STAGE8A_INVENTORY_60.filter((it) => it.page === p);
        let run = 1;
        for (let i = 1; i < pItems.length; i++) {
          const prevVal = finalResponses[pItems[i - 1].itemId] ?? 3;
          const curVal = finalResponses[pItems[i].itemId] ?? 3;
          if (curVal === prevVal) {
            run += 1;
            if (run > maxLongstring) maxLongstring = run;
          } else {
            run = 1;
          }
        }
      }

      for (const item of STAGE8A_INVENTORY_60) {
        const raw = finalResponses[item.itemId] ?? 3;
        const rt = invRtsRef.current[item.itemId] ?? 2400;
        if (rt < 900) fastClickCount += 1;

        const scored = item.isReverse ? 6 - raw : raw;
        let correctVal: number | undefined = undefined;

        if (!item.isValidity) {
          coreRawValues.push(raw);
          subscaleBuckets[item.subscale as InventorySubscale].push(scored);
        } else {
          if (item.subscale === "VALIDITY_ATTN_1" || item.subscale === "VALIDITY_ATTN_2") {
            const ok = raw === item.expectedAttentionValue ? 1 : 0;
            correctVal = ok;
            attnPassed += ok;
          } else if (
            item.subscale === "VALIDITY_INFREQ_1" ||
            item.subscale === "VALIDITY_INFREQ_2"
          ) {
            const flagged = raw > 2;
            if (flagged) infreqFlags += 1;
            correctVal = flagged ? 0 : 1;
          } else if (item.subscale === "VALIDITY_SYN_A") {
            synARaw = raw;
          } else if (item.subscale === "VALIDITY_SYN_B") {
            synBRaw = raw;
          }
        }

        rows.push({
          session_uid: sessionUid,
          study_code: studyCode,
          counterbalance_seed: seed,
          is_synthetic: false,
          stage_id: 8,
          paradigm: "LIKERT_INVENTORY",
          block: `PAGE_${item.page}`,
          trial_index: item.globalIndex,
          presentation_pos: item.indexOnPage,
          stimulus_id: item.itemId,
          category: item.subscale,
          condition: item.isValidity ? "VALIDITY" : item.isReverse ? "REVERSE" : "FORWARD",
          rt_ms: rt,
          response_value: raw,
          correct: correctVal,
          fast_guess_flag: rt < 900,
          extra_json: JSON.stringify({
            scored_value: scored,
            is_reverse: item.isReverse,
            is_validity: item.isValidity,
          }),
        });
      }

      const subscaleMeans: Record<string, number> = {};
      for (const sub of INVENTORY_SUBSCALES) {
        subscaleMeans[sub] = Number(meanOf(subscaleBuckets[sub]).toFixed(3));
      }
      const acquiescenceIndex = Number((meanOf(coreRawValues) - 3.0).toFixed(4));
      const synonymAbsDiff = Math.abs(synARaw - synBRaw);

      invRowsRef.current = rows;
      invSummaryRef.current = {
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 8,
        paradigm: "STAGE8A_SUMMARY",
        block: "SUMMARY",
        trial_index: 1,
        extra_json: JSON.stringify({
          subscale_means: subscaleMeans,
          acquiescence_index: acquiescenceIndex,
          max_longstring: maxLongstring,
          longstring_flagged: maxLongstring >= 8,
          fast_click_count: fastClickCount,
          attention_checks_passed: attnPassed,
          infrequency_flags: infreqFlags,
          synonym_abs_diff: synonymAbsDiff,
        }),
      };

      setPhase("PART_8B_INTRO");
    },
    [seed, sessionUid, studyCode]
  );

  /* ------------------------------------------------------------------------ */
  /* Part 8B Logic: Zero-Contamination Rank-4 Revision Triage (45.0s)         */
  /* ------------------------------------------------------------------------ */

  const flushTriageAndAdvance = useCallback(
    (overrideAssign?: Record<string, number>, overrideMotive?: string | null) => {
      if (triageFlushedRef.current) return;
      triageFlushedRef.current = true;

      const assign = overrideAssign ?? triageAssignRef.current;
      const motive = overrideMotive ?? triageMotiveRef.current ?? "unspecified";
      const elapsedMs = Math.min(
        TRIAGE_DURATION_MS,
        Math.max(0, Math.round(performance.now() - triageStartPerfRef.current))
      );

      let weakCaptured = 0;
      const weaknessScores: number[] = [];
      const urgencyScores: number[] = [];

      const rows: TrialRecord[] = triageCandidates.map((cand, idx) => {
        const assignedRank = assign[cand.systemId] ?? 0; // 1..4 or 0
        if (assignedRank >= 1 && assignedRank <= 4 && cand.isWeakItem) {
          weakCaptured += 1;
        }
        // Higher compositeMasteryRank = weaker item (16 weakest, 1 strongest)
        weaknessScores.push(cand.compositeMasteryRank);
        // Higher urgency score = higher priority assigned (Priority #1 -> 5, #2 -> 4, #3 -> 3, #4 -> 2, unranked -> 0)
        urgencyScores.push(assignedRank >= 1 ? 6 - assignedRank : 0);

        return {
          session_uid: sessionUid,
          study_code: studyCode,
          counterbalance_seed: seed,
          is_synthetic: false,
          stage_id: 8,
          paradigm: "REVISION_TRIAGE",
          block: "TRIAGE_8",
          trial_index: idx + 1,
          presentation_pos: idx + 1,
          stimulus_id: cand.systemId,
          composite_mastery_rank: cand.compositeMasteryRank,
          triage_rank_1_to_4: assignedRank,
          triage_was_weak_item: cand.isWeakItem,
          rt_ms: elapsedMs,
          response_value: assignedRank,
          correct: (assignedRank >= 1 && assignedRank <= 4) === cand.isWeakItem ? 1 : 0,
          extra_json: JSON.stringify({
            system_title: cand.title,
            composite_mastery: cand.compositeMastery,
            motive,
          }),
        };
      });

      const spearmanRho = computeSpearmanRho(weaknessScores, urgencyScores);

      triageRowsRef.current = rows;
      triageSummaryRef.current = {
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 8,
        paradigm: "STAGE8B_SUMMARY",
        block: "SUMMARY",
        trial_index: 1,
        rt_ms: elapsedMs,
        correct: Number((weakCaptured / 4).toFixed(4)),
        extra_json: JSON.stringify({
          weak_capture_count_0_4: weakCaptured,
          triage_spearman_rho: spearmanRho,
          triage_motive: motive,
        }),
      };

      setRetestIdx(0);
      setPhase("PART_8C_INTRO");
    },
    [seed, sessionUid, studyCode, triageCandidates]
  );

  // 45.0s Hairline Triage Countdown
  useEffect(() => {
    if (phase !== "PART_8B_TRIAGE") return;
    triageFlushedRef.current = false;
    triageStartPerfRef.current = performance.now();
    setTriageElapsedMs(0);

    let rafId = 0;
    const tick = () => {
      if (triageFlushedRef.current) return;
      const elapsed = performance.now() - triageStartPerfRef.current;
      if (elapsed >= TRIAGE_DURATION_MS) {
        flushTriageAndAdvance();
        return;
      }
      setTriageElapsedMs(elapsed);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [phase, flushTriageAndAdvance]);

  const handleToggleTriageCard = (systemId: string) => {
    setTriageAssignments((prev) => {
      const next = { ...prev };
      if (next[systemId]) {
        delete next[systemId];
        return next;
      }
      // Assign lowest unused priority rank in 1..4
      const used = new Set(Object.values(next));
      for (const r of [1, 2, 3, 4]) {
        if (!used.has(r)) {
          next[systemId] = r;
          return next;
        }
      }
      return prev;
    });
  };

  /* ------------------------------------------------------------------------ */
  /* Part 8C Logic: Deranged 8-Item MouseView Surprise Hypercorrection Retest */
  /* ------------------------------------------------------------------------ */

  const currentRetestStem: DerangedStemSpec | undefined =
    phase === "PART_8C_RETEST" ? retestStems[retestIdx] : undefined;

  const commitMouseViewZone = useCallback((now = performance.now()) => {
    const mv = mvRef.current;
    if (!mv.currentZone) return;
    const elapsed = Math.max(0, now - mv.enteredPerf);
    if (elapsed >= MOUSEVIEW_DWELL_GATE_MS) {
      mv.dwell[mv.currentZone] += elapsed;
      if (mv.currentZone === "stem") {
        if (mv.visitedAnyOption) {
          mv.reinspectionDwellMs += elapsed;
          mv.regressiveReinspections += 1;
        }
      } else {
        mv.visitedAnyOption = true;
        if (!mv.firstHoveredOption) {
          mv.firstHoveredOption = mv.currentZone;
        }
        if (mv.lastQualifiedOption && mv.lastQualifiedOption !== mv.currentZone) {
          mv.lureOscillations += 1;
        }
        mv.lastQualifiedOption = mv.currentZone;
      }
    }
    mv.currentZone = null;
  }, []);

  const handleEnter8CZone = (zone: "stem" | OptionLetter) => {
    if (retestSubStep !== "CHOICES") return;
    const now = performance.now();
    if (mvRef.current.currentZone !== zone) {
      commitMouseViewZone(now);
      mvRef.current.currentZone = zone;
      mvRef.current.enteredPerf = now;
      setHoveredZone(zone);
    }
  };

  const handleLeave8CZone = (zone: "stem" | OptionLetter) => {
    if (mvRef.current.currentZone === zone) {
      commitMouseViewZone(performance.now());
      setHoveredZone(null);
    }
  };

  const resetRetestTransient = useCallback(() => {
    mvRef.current = {
      currentZone: null,
      enteredPerf: 0,
      visitedAnyOption: false,
      firstHoveredOption: undefined,
      lastQualifiedOption: null,
      lureOscillations: 0,
      dwell: { stem: 0, A: 0, B: 0, C: 0, D: 0 },
      reinspectionDwellMs: 0,
      regressiveReinspections: 0,
      firstChoice: null,
      changedAnswer: false,
    };
    trajRecorderRef.current = new TrajectoryRecorder();
    trajStartedRef.current = false;
    retestStartPerfRef.current = performance.now();
    retestLockPerfRef.current = 0;
    retestEncodingMsRef.current = 0;

    setRetestSubStep("STEM_ONLY");
    setHoveredZone(null);
    setHighlightedOption(null);
    setLockedOption(null);
    setRetestConfidence(null);
  }, []);

  useEffect(() => {
    if (phase === "PART_8C_RETEST") {
      resetRetestTransient();
    }
  }, [phase, retestIdx, resetRetestTransient]);

  const revealRetestChoices = useCallback(() => {
    if (retestSubStep !== "STEM_ONLY") return;
    const now = performance.now();
    retestEncodingMsRef.current = Math.max(0, Math.round(now - retestStartPerfRef.current));
    setRetestSubStep("CHOICES");
  }, [retestSubStep]);

  useEffect(() => {
    if (phase !== "PART_8C_RETEST" || retestSubStep !== "STEM_ONLY") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) revealRetestChoices();
      }
    };
    window.addEventListener("keydown", onKeyDown, { passive: false });
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, retestSubStep, revealRetestChoices]);

  const handleGridPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (retestSubStep !== "CHOICES") return;
    const rect = gridContainerRef.current?.getBoundingClientRect();
    const x = rect ? e.clientX - rect.left : e.clientX;
    const y = rect ? e.clientY - rect.top : e.clientY;
    lastPointerRef.current = { x, y };
    if (!trajStartedRef.current) {
      trajRecorderRef.current.start(x, y, performance.now());
      trajStartedRef.current = true;
    } else {
      trajRecorderRef.current.push(x, y, performance.now());
    }
  };

  const handleSelectRetestCard = (opt: OptionLetter) => {
    if (retestSubStep !== "CHOICES") return;
    const mv = mvRef.current;
    if (mv.firstChoice === null) {
      mv.firstChoice = opt;
    } else if (mv.firstChoice !== opt) {
      mv.changedAnswer = true;
    }
    setHighlightedOption(opt);
  };

  const lockInRetestChoice = useCallback(
    (explicit?: OptionLetter) => {
      const chosen = explicit ?? highlightedOption;
      if (!chosen) return;
      const now = performance.now();
      commitMouseViewZone(now);
      setHoveredZone(null);
      if (mvRef.current.firstChoice === null) {
        mvRef.current.firstChoice = chosen;
      }
      retestLockPerfRef.current = now;
      setLockedOption(chosen);
      setRetestSubStep("CONFIDENCE");
    },
    [commitMouseViewZone, highlightedOption]
  );

  const finalizeAndSaveStage8 = useCallback(() => {
    if (hasFinalizedRef.current) return;
    hasFinalizedRef.current = true;

    const retestRows = retestRowsRef.current;

    // Compute hypercorrection, high-confidence error correction, and fragile-hit survival rates
    let priorErrors = 0;
    let errorsCorrected = 0;
    let highConfErrors = 0;
    let highConfErrorsCorrected = 0;
    let priorHits = 0;
    let hitsSurvived = 0;

    for (const r of retestRows) {
      const orig = r.stimulus_id ? stage7ScoredById.get(r.stimulus_id) : undefined;
      const retestCorrect = Boolean(r.correct);
      if (orig) {
        const origCorrect = Boolean(orig.correct);
        const origConf = orig.confidence_pct ?? 50;
        if (!origCorrect) {
          priorErrors += 1;
          if (retestCorrect) errorsCorrected += 1;
          if (origConf >= 70) {
            highConfErrors += 1;
            if (retestCorrect) highConfErrorsCorrected += 1;
          }
        } else {
          priorHits += 1;
          if (retestCorrect) hitsSurvived += 1;
        }
      } else {
        priorErrors += 1;
        if (retestCorrect) errorsCorrected += 1;
      }
    }

    const hypercorrectionRate =
      priorErrors > 0 ? Number((errorsCorrected / priorErrors).toFixed(4)) : 1;
    const highConfCorrectionRate =
      highConfErrors > 0
        ? Number((highConfErrorsCorrected / highConfErrors).toFixed(4))
        : hypercorrectionRate;
    const fragileHitSurvivalRate =
      priorHits > 0 ? Number((hitsSurvived / priorHits).toFixed(4)) : 1;

    const stage8cSummary: TrialRecord = {
      session_uid: sessionUid,
      study_code: studyCode,
      counterbalance_seed: seed,
      is_synthetic: false,
      stage_id: 8,
      paradigm: "STAGE8C_SUMMARY",
      block: "SUMMARY",
      trial_index: 1,
      is_retest: true,
      correct: Number(meanOf(retestRows.map((r) => Number(r.correct ?? 0))).toFixed(4)),
      extra_json: JSON.stringify({
        hypercorrection_rate: hypercorrectionRate,
        high_conf_error_correction_rate: highConfCorrectionRate,
        fragile_hit_survival_rate: fragileHitSurvivalRate,
        prior_errors_tested: priorErrors,
        errors_corrected: errorsCorrected,
        high_conf_errors_tested: highConfErrors,
        prior_hits_tested: priorHits,
        hits_survived: hitsSurvived,
      }),
    };

    onSaveStageTrials(8, "LIKERT_INVENTORY", invRowsRef.current);
    if (invSummaryRef.current) {
      onSaveStageTrials(8, "STAGE8A_SUMMARY", [invSummaryRef.current]);
    }
    onSaveStageTrials(8, "REVISION_TRIAGE", triageRowsRef.current);
    if (triageSummaryRef.current) {
      onSaveStageTrials(8, "STAGE8B_SUMMARY", [triageSummaryRef.current]);
    }
    onSaveStageTrials(8, "STEM_4AFC_RETEST", retestRows);
    onSaveStageTrials(8, "STAGE8C_SUMMARY", [stage8cSummary]);

    onUpdateMeta?.({ day1_completed_epoch_ms: Date.now() });
    onCompleteStage();
  }, [
    onCompleteStage,
    onSaveStageTrials,
    onUpdateMeta,
    seed,
    sessionUid,
    stage7ScoredById,
    studyCode,
  ]);

  const handleSubmitRetestConfidence = useCallback(
    (overrideConf?: number, overrideChoice?: OptionLetter) => {
      if (!currentRetestStem) return;
      const chosen = overrideChoice ?? lockedOption;
      const conf = overrideConf ?? retestConfidence;
      if (!chosen || conf === null) return;

      const mv = mvRef.current;
      const endPerf = retestLockPerfRef.current || performance.now();
      const totalRtMs = Math.max(0, Math.round(endPerf - retestStartPerfRef.current));
      const stemEncMs =
        retestEncodingMsRef.current > 0
          ? retestEncodingMsRef.current
          : Math.round(totalRtMs * 0.45);
      const choiceDelibMs = Math.max(0, totalRtMs - stemEncMs);
      const kin = trajRecorderRef.current.compute(
        lastPointerRef.current.x,
        lastPointerRef.current.y,
        baselineMdOverD
      );

      const isCorrect = chosen === currentRetestStem.correctOption;
      const lureCaptured = chosen === currentRetestStem.heuristicLureOption;
      const firstPassWpm =
        stemEncMs >= 500
          ? Number(((currentRetestStem.stemWordCount / stemEncMs) * 60_000).toFixed(1))
          : undefined;

      retestRowsRef.current.push({
        session_uid: sessionUid,
        study_code: studyCode,
        counterbalance_seed: seed,
        is_synthetic: false,
        stage_id: 8,
        paradigm: "STEM_4AFC_RETEST",
        block: "RETEST_8",
        trial_index: retestIdx + 1,
        presentation_pos: retestIdx + 1,
        stimulus_id: currentRetestStem.stimulusId,
        condition: "UNTIMED_DERANGED",
        is_retest: true,
        time_pressured: false,
        qualifier_family: currentRetestStem.qualifierFamily,
        heuristic_lure_option: currentRetestStem.heuristicLureOption,
        heuristic_lure_captured: lureCaptured,
        onset_perf_ms: Number(retestStartPerfRef.current.toFixed(2)),
        response_perf_ms: Number(endPerf.toFixed(2)),
        rt_ms: totalRtMs,
        response_value: chosen,
        correct: isCorrect ? 1 : 0,
        confidence_pct: conf,
        chance_floor_pct: 25,
        changed_answer: mv.changedAnswer,
        first_choice_correct:
          mv.firstChoice !== null
            ? mv.firstChoice === currentRetestStem.correctOption
            : isCorrect,
        stem_encoding_ms: stemEncMs,
        choice_deliberation_ms: choiceDelibMs,
        first_hovered_option: mv.firstHoveredOption,
        option_dwell_a_ms: Math.round(mv.dwell.A),
        option_dwell_b_ms: Math.round(mv.dwell.B),
        option_dwell_c_ms: Math.round(mv.dwell.C),
        option_dwell_d_ms: Math.round(mv.dwell.D),
        lure_oscillations: mv.lureOscillations,
        first_pass_wpm: firstPassWpm,
        reinspection_dwell_ms: Math.round(mv.reinspectionDwellMs),
        regressive_reinspections: mv.regressiveReinspections,
        md_px: kin.md_px,
        md_over_chord: kin.md_over_chord,
        normalized_md_ratio: kin.normalized_md_ratio,
        auc_px_ms: kin.auc_px_ms,
        x_flips: kin.x_flips,
        extra_json: JSON.stringify({
          derangement_index: currentRetestStem.derangementIndex,
          derangement_map: currentRetestStem.derangementMap,
          orig_correct: currentRetestStem.originalCorrectOption,
          remapped_correct: currentRetestStem.correctOption,
        }),
      });

      if (retestIdx + 1 < retestStems.length) {
        setRetestIdx(retestIdx + 1);
      } else {
        finalizeAndSaveStage8();
      }
    },
    [
      baselineMdOverD,
      currentRetestStem,
      finalizeAndSaveStage8,
      lockedOption,
      retestConfidence,
      retestIdx,
      retestStems.length,
      seed,
      sessionUid,
      studyCode,
    ]
  );

  /* ------------------------------------------------------------------------ */
  /* Unified Coach Top-Right Stepper Handlers                                 */
  /* ------------------------------------------------------------------------ */

  const autoFillRemainingInventory = (upToPage: number): Record<string, number> => {
    const merged = { ...invResponses };
    for (const item of STAGE8A_INVENTORY_60) {
      if (item.page > upToPage) continue;
      if (merged[item.itemId] !== undefined) continue;
      invRtsRef.current[item.itemId] = 1950 + (item.globalIndex % 5) * 210;
      if (item.expectedAttentionValue !== undefined) {
        merged[item.itemId] = item.expectedAttentionValue;
      } else if (
        item.subscale === "VALIDITY_INFREQ_1" ||
        item.subscale === "VALIDITY_INFREQ_2"
      ) {
        merged[item.itemId] = 1;
      } else if (item.subscale === "VALIDITY_SYN_A" || item.subscale === "VALIDITY_SYN_B") {
        merged[item.itemId] = 4;
      } else {
        merged[item.itemId] = item.isReverse ? 2 : 4;
      }
    }
    return merged;
  };

  const handleCoachNextStep = () => {
    if (phase === "BRIEFING") {
      setInvPage(1);
      setPhase("PART_8A_INVENTORY");
      return;
    }
    if (phase === "PART_8A_INVENTORY") {
      const filled = autoFillRemainingInventory(invPage);
      setInvResponses(filled);
      if (invPage < 6) {
        setInvPage((invPage + 1) as 1 | 2 | 3 | 4 | 5 | 6);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        commitInventoryAndAdvance(filled);
      }
      return;
    }
    if (phase === "PART_8B_INTRO") {
      setPhase("PART_8B_TRIAGE");
      return;
    }
    if (phase === "PART_8B_TRIAGE") {
      const assign = { ...triageAssignments };
      const weakIds = triageCandidates.filter((c) => c.isWeakItem).map((c) => c.systemId);
      let rank = 1;
      for (const id of weakIds) {
        if (Object.keys(assign).length < 4 && !assign[id]) {
          while (Object.values(assign).includes(rank) && rank <= 4) rank += 1;
          if (rank <= 4) assign[id] = rank++;
        }
      }
      flushTriageAndAdvance(assign, triageMotive ?? "blank_recall");
      return;
    }
    if (phase === "PART_8C_INTRO") {
      setRetestIdx(0);
      setPhase("PART_8C_RETEST");
      return;
    }
    if (phase === "PART_8C_RETEST" && currentRetestStem) {
      if (retestSubStep === "STEM_ONLY") {
        revealRetestChoices();
        return;
      }
      if (retestSubStep === "CHOICES") {
        lockInRetestChoice(highlightedOption ?? currentRetestStem.correctOption);
        return;
      }
      if (retestSubStep === "CONFIDENCE") {
        handleSubmitRetestConfidence(
          retestConfidence ?? 82,
          lockedOption ?? currentRetestStem.correctOption
        );
      }
    }
  };

  const handleCoachJumpSubPhase = () => {
    if (phase === "BRIEFING") {
      setInvPage(1);
      setPhase("PART_8A_INVENTORY");
      return;
    }
    if (phase === "PART_8A_INVENTORY") {
      const filled = autoFillRemainingInventory(6);
      setInvResponses(filled);
      commitInventoryAndAdvance(filled);
      return;
    }
    if (phase === "PART_8B_INTRO" || phase === "PART_8B_TRIAGE") {
      const assign: Record<string, number> = {};
      triageCandidates
        .filter((c) => c.isWeakItem)
        .slice(0, 4)
        .forEach((c, idx) => {
          assign[c.systemId] = idx + 1;
        });
      triageStartPerfRef.current = performance.now() - 18_500;
      flushTriageAndAdvance(assign, "blank_recall");
      return;
    }
    if (phase === "PART_8C_INTRO") {
      setRetestIdx(0);
      setPhase("PART_8C_RETEST");
      return;
    }
    if (phase === "PART_8C_RETEST") {
      for (let i = retestIdx; i < retestStems.length; i++) {
        const st = retestStems[i];
        const ok = i % 5 !== 0;
        const chosen: OptionLetter = ok ? st.correctOption : st.heuristicLureOption;
        retestRowsRef.current.push({
          session_uid: sessionUid,
          study_code: studyCode,
          counterbalance_seed: seed,
          is_synthetic: false,
          stage_id: 8,
          paradigm: "STEM_4AFC_RETEST",
          block: "RETEST_8",
          trial_index: i + 1,
          presentation_pos: i + 1,
          stimulus_id: st.stimulusId,
          condition: "UNTIMED_DERANGED",
          is_retest: true,
          time_pressured: false,
          qualifier_family: st.qualifierFamily,
          heuristic_lure_option: st.heuristicLureOption,
          heuristic_lure_captured: chosen === st.heuristicLureOption,
          rt_ms: 14_200,
          response_value: chosen,
          correct: ok ? 1 : 0,
          confidence_pct: ok ? 84 : 68,
          chance_floor_pct: 25,
          changed_answer: false,
          first_choice_correct: ok,
          stem_encoding_ms: 6_400,
          choice_deliberation_ms: 7_800,
          first_hovered_option: chosen,
          option_dwell_a_ms: 1200,
          option_dwell_b_ms: 1400,
          option_dwell_c_ms: 1100,
          option_dwell_d_ms: 1050,
          lure_oscillations: 1,
          extra_json: JSON.stringify({
            coach_fast_forward: true,
            derangement_index: st.derangementIndex,
          }),
        });
      }
      finalizeAndSaveStage8();
    }
  };

  /* ------------------------------------------------------------------------ */
  /* Phase Renderer                                                           */
  /* ------------------------------------------------------------------------ */

  const renderPhaseContent = () => {
    if (phase === "BRIEFING") {
      return (
        <section className="max-w-3xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="space-y-2 border-b border-[var(--sm-border)] pb-5">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                Part 8 of 9 · last part for today · about 8.5 minutes
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--sm-ink)]">
                How You Study, What to Review First, and a Final Check
              </h1>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                This is the last part for today. You will answer 60 statements about how you study, choose what you would review first (45 seconds), then finish with 8 short questions.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                  8A · 60 statements
                </div>
                <p className="text-sm text-[var(--sm-ink)] leading-snug">
                  Rate how true each statement is for you, from Strongly Disagree to Strongly Agree. 6 short pages, 10 statements each. Go with your first instinct.
                </p>
              </div>
              <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                  8B · Choose what to review (45 seconds)
                </div>
                <p className="text-sm text-[var(--sm-ink)] leading-snug">
                  Pick the 4 system titles from Part 6 you would review first if you had very little time before tomorrow’s recall check. You have 45 seconds.
                </p>
              </div>
              <div className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-4 space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)]">
                  8C · 8 final questions
                </div>
                <p className="text-sm text-[var(--sm-ink)] leading-snug">
                  Answer 8 questions with no time limit. The answer choices are in a new order.
                </p>
              </div>
            </div>

            <div role="note" className="rounded-lg border border-[var(--sm-sage)] px-4 py-3 text-sm text-[var(--sm-ink)]" style={{ background: "rgba(63, 122, 92, 0.10)" }}>
              <strong className="text-[var(--sm-forest)]">Safe Pause Point.</strong> Your progress is saved. Before starting this part, feel free to take 1–2 minutes for water, the restroom, or stretching.
            </div>

            <p className="text-sm text-[var(--sm-ink-secondary)]">
              It is completely okay if the timer runs out. Anything you have typed is saved automatically.
            </p>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={!briefingArmed}
                onClick={() => {
                  setInvPage(1);
                  setPhase("PART_8A_INVENTORY");
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-45 cursor-pointer"
              >
                <span>{"Start the 60 statements"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 8A: 60-ITEM LIKERT ------------------- */
    if (phase === "PART_8A_INVENTORY") {
      const answeredOnPage = pageItems.filter((it) => invResponses[it.itemId] !== undefined).length;
      const allAnsweredOnPage = answeredOnPage === pageItems.length;

      return (
        <section className="max-w-4xl mx-auto space-y-4">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
            <div className="h-1.5 w-full bg-[var(--sm-muted)]">
              <div
                className="h-full bg-[var(--sm-forest)] transition-all"
                style={{ width: `${(invPage / 6) * 100}%` }}
              />
            </div>

            <div className="px-6 py-4 border-b border-[var(--sm-border)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                <ClipboardList className="w-4 h-4" />
                <span>Part 8A · Study-Architecture Inventory · Page {invPage} of 6</span>
              </div>
              <span className="text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]">
                {answeredOnPage} / 10 answered on this page
              </span>
            </div>

            {/* Sticky Scale Legend */}
            <div className="px-6 py-2.5 bg-[var(--sm-muted)] border-b border-[var(--sm-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--sm-ink-secondary)]">
              <span>1 = Strongly Disagree</span>
              <span>2 = Disagree</span>
              <span>3 = Neutral</span>
              <span>4 = Agree</span>
              <span>5 = Strongly Agree</span>
            </div>

            <div className="divide-y divide-[var(--sm-border)]">
              {pageItems.map((item) => {
                const chosen = invResponses[item.itemId];
                return (
                  <div
                    key={item.itemId}
                    className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[var(--sm-canvas)]/50 transition-colors"
                  >
                    <div className="flex items-start gap-3 flex-1">
                      <span className="font-mono text-xs text-[var(--sm-ink-secondary)] w-6 shrink-0 pt-0.5 tabular-nums">
                        {item.globalIndex}.
                      </span>
                      <p className="text-sm sm:text-[15px] text-[var(--sm-ink)] leading-snug">
                        {item.prompt}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 pl-9 md:pl-0">
                      {LIKERT_LABELS.map((opt) => {
                        const active = chosen === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            title={opt.full}
                            aria-label={`${opt.full} (${opt.value})`}
                            onClick={() => handleSelectLikert(item.itemId, opt.value)}
                            className={`w-10 h-10 rounded-lg border font-mono text-sm font-semibold transition-colors cursor-pointer ${
                              active
                                ? "border-[var(--sm-forest)] bg-[var(--sm-forest)] text-[#FBF9F5]"
                                : "border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink)] hover:border-[var(--sm-forest)]"
                            }`}
                          >
                            {opt.short}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-6 py-4 bg-[var(--sm-muted)]/60 border-t border-[var(--sm-border)] flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--sm-ink-secondary)]">
                Answer honestly based on your actual behavior over the past 6 months.
              </span>
              <button
                type="button"
                disabled={!allAnsweredOnPage}
                onClick={() => {
                  if (invPage < 6) {
                    setInvPage((invPage + 1) as 1 | 2 | 3 | 4 | 5 | 6);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  } else {
                    commitInventoryAndAdvance(invResponses);
                  }
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-5 py-2.5 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-40 cursor-pointer"
              >
                <span>{invPage < 6 ? `Next Page (${invPage + 1}/6)` : "Complete Inventory → Part 8B"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 8B: TRIAGE INTRO --------------------- */
    if (phase === "PART_8B_INTRO") {
      return (
        <section className="max-w-2xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="space-y-2 border-b border-[var(--sm-border)] pb-4">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                Part 8B · Revision Triage Allocation (45.0 Seconds)
              </div>
              <h2 className="font-serif text-2xl font-bold text-[var(--sm-ink)]">
                Choose Your Top 4 Systems to Re-Study
              </h2>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                Suppose you have time to review only <strong>4 of the 8 system titles</strong>{" "}
                before tomorrow&apos;s recall check. On the next screen, click the{" "}
                <strong>4 most urgent systems</strong> in rank order (Priority #1 through #4) and
                select your main triage reason within 45 seconds.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setTriageAssignments({});
                  setTriageMotive(null);
                  setPhase("PART_8B_TRIAGE");
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
              >
                <span>Start 45-Second Triage</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 8B: ZERO-CONTAMINATION TRIAGE -------- */
    if (phase === "PART_8B_TRIAGE") {
      const assignedCount = Object.keys(triageAssignments).length;
      const remainSec = Math.max(0, (TRIAGE_DURATION_MS - triageElapsedMs) / 1000);
      const barPct = Math.min(100, (triageElapsedMs / TRIAGE_DURATION_MS) * 100);
      const readyToSubmit = assignedCount === 4 && triageMotive !== null;

      return (
        <section className="max-w-4xl mx-auto space-y-4">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
            <div className="h-1.5 w-full bg-[var(--sm-muted)]">
              <div
                className={`h-full transition-none ${
                  remainSec <= 10 ? "bg-[var(--sm-ochre)]" : "bg-[var(--sm-forest)]"
                }`}
                style={{ width: `${barPct}%` }}
              />
            </div>

            <div className="px-6 py-4 border-b border-[var(--sm-border)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                <ListOrdered className="w-4 h-4" />
                <span>Part 8B · Assign Priority #1 to #4 Most Urgent Systems</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
                  Assigned: {assignedCount} / 4
                </span>
                <div
                  className={`flex items-center gap-1 font-mono tabular-nums text-sm font-bold ${
                    remainSec <= 10 ? "text-[var(--sm-ochre)]" : "text-[var(--sm-ink)]"
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  <span>{remainSec.toFixed(1)}s</span>
                </div>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              <p className="text-sm text-[var(--sm-ink-secondary)]">
                Click <strong>4 system titles</strong> you most urgently need to re-study (Priority
                #1 = highest urgency). Click any selected tile again to unassign it.
              </p>

              {/* Strictly ZERO definitions, cues, or scores — System Titles ONLY */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {triageCandidates.map((cand) => {
                  const rank = triageAssignments[cand.systemId];
                  return (
                    <button
                      key={cand.systemId}
                      type="button"
                      onClick={() => handleToggleTriageCard(cand.systemId)}
                      className={`min-h-[96px] rounded-xl border-2 p-4 text-left flex flex-col justify-between transition-colors cursor-pointer ${
                        rank
                          ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/12"
                          : "border-[var(--sm-border)] bg-[var(--sm-canvas)] hover:border-[var(--sm-forest)]/60"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--sm-ink-secondary)]">
                          System Title
                        </span>
                        {rank && (
                          <span className="px-2 py-0.5 rounded bg-[var(--sm-forest)] text-[#FBF9F5] font-mono text-xs font-bold">
                            #{rank}
                          </span>
                        )}
                      </div>
                      <div className="font-serif text-base font-bold text-[var(--sm-ink)] leading-snug pt-2">
                        {cand.title}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* 1-Click Triage Motive Selection */}
              <div className="space-y-2.5 pt-2 border-t border-[var(--sm-border)]">
                <div className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
                  Primary reason driving your top picks:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {TRIAGE_MOTIVES.map((m) => {
                    const active = triageMotive === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setTriageMotive(m.id)}
                        className={`rounded-lg border px-4 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--sm-forest)] bg-[var(--sm-forest)] text-[#FBF9F5] font-medium"
                            : "border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink)] hover:border-[var(--sm-forest)]"
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setTriageAssignments({})}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] px-3.5 py-2 text-xs font-mono text-[var(--sm-ink-secondary)] hover:text-[var(--sm-ink)] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Clear Ranks</span>
                </button>
                <button
                  type="button"
                  disabled={!readyToSubmit}
                  onClick={() => flushTriageAndAdvance()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-40 cursor-pointer"
                >
                  <span>Confirm Priority Allocation</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 8C: RETEST INTRO --------------------- */
    if (phase === "PART_8C_INTRO") {
      return (
        <section className="max-w-2xl mx-auto">
          <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-7 sm:p-9 space-y-6">
            <div className="space-y-2 border-b border-[var(--sm-border)] pb-4">
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--sm-forest)]">
                Part 8C · Final Qualifier Mastery Check (8 Untimed Stems)
              </div>
              <h2 className="font-serif text-2xl font-bold text-[var(--sm-ink)]">
                Applied Qualifier Re-Verification
              </h2>
              <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
                Complete 8 untimed qualifier scenarios using the same Stem-First hover-reveal and
                Lock-In flow. Answer positions have been freshly shuffled so rely strictly on the
                exact logical rule in each stem.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setRetestIdx(0);
                  setPhase("PART_8C_RETEST");
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
              >
                <span>Begin 8-Item Check</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      );
    }

    /* -------------------------- PART 8C: DERANGED MOUSEVIEW 4AFC ---------- */
    if (!currentRetestStem) return null;

    return (
      <section className="max-w-4xl mx-auto space-y-4">
        <div className="rounded-2xl border border-[var(--sm-border)] bg-[var(--sm-card)] overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--sm-border)] flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono uppercase tracking-wider text-[var(--sm-forest)] font-semibold">
              Part 8C · Qualifier Check · Item {retestIdx + 1} of {retestStems.length}
            </span>
            <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
              UNTIMED · Zero mid-test feedback
            </span>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div
              onMouseEnter={() => handleEnter8CZone("stem")}
              onMouseLeave={() => handleLeave8CZone("stem")}
              className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-5"
            >
              <p className="font-serif text-base sm:text-lg leading-relaxed text-[var(--sm-ink)]">
                {currentRetestStem.stem}
              </p>
            </div>

            {retestSubStep === "STEM_ONLY" && (
              <div className="flex flex-col items-center justify-center py-6 gap-3">
                <button
                  type="button"
                  onClick={revealRetestChoices}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  <span>Reveal 4 Answer Choices</span>
                </button>
                <span className="text-xs font-mono text-[var(--sm-ink-secondary)]">
                  Or press <kbd className="px-1.5 py-0.5 rounded bg-[var(--sm-muted)]">Space</kbd>{" "}
                  when ready
                </span>
              </div>
            )}

            {retestSubStep === "CHOICES" && (
              <div className="space-y-5">
                <div
                  ref={gridContainerRef}
                  onPointerMove={handleGridPointerMove}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-[28px]"
                >
                  {OPTION_KEYS.map((key) => {
                    const isHovered = hoveredZone === key;
                    const isSelected = highlightedOption === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onMouseEnter={() => handleEnter8CZone(key)}
                        onMouseLeave={() => handleLeave8CZone(key)}
                        onClick={() => handleSelectRetestCard(key)}
                        className={`min-h-[116px] text-left rounded-xl border-2 p-4 flex items-start gap-3 transition-colors select-none cursor-pointer ${
                          isSelected
                            ? "border-[var(--sm-forest)] bg-[var(--sm-forest)]/12"
                            : "border-[var(--sm-border)] bg-[var(--sm-canvas)] hover:border-[var(--sm-forest)]/55"
                        }`}
                      >
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[var(--sm-muted)] text-[var(--sm-forest)] shrink-0 mt-0.5">
                          {key}
                        </span>
                        <span
                          className={`text-sm leading-snug text-[var(--sm-ink)] transition-[filter] duration-100 ${
                            isHovered ? "blur-none" : "blur-[9px]"
                          }`}
                        >
                          {currentRetestStem.options[key]}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!highlightedOption}
                    onClick={() => lockInRetestChoice()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-7 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-40 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {highlightedOption
                        ? `Lock In Choice ${highlightedOption}`
                        : "Click an Option to Highlight"}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {retestSubStep === "CONFIDENCE" && lockedOption && (
              <div className="space-y-5 pt-2 border-t border-[var(--sm-border)]">
                <div className="rounded-xl border border-[var(--sm-forest)]/40 bg-[var(--sm-muted)] px-5 py-3 text-sm font-semibold text-[var(--sm-ink)]">
                  Locked Choice: {lockedOption}
                </div>

                <ProbabilityBar
                  chanceFloorPct={25}
                  value={retestConfidence}
                  onChange={setRetestConfidence}
                  label="Estimate your probability that your locked choice is correct"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={retestConfidence === null}
                    onClick={() => handleSubmitRetestConfidence()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--sm-forest)] px-6 py-3 text-sm font-semibold text-[#FBF9F5] hover:opacity-95 disabled:opacity-40 cursor-pointer"
                  >
                    <span>
                      {retestIdx + 1 < retestStems.length
                        ? "Next Item"
                        : "Finish Day-1 Assessment → Stage 9"}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-4">
      {coachMode && (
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
