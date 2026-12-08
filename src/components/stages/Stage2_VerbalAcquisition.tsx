import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cleanAlphaToken,
  getInvariantListASchedule,
  getListBSchedule,
  scoreFreeRecallStream,
  type RawRecallSubmission,
  type ScheduledCvltItem,
} from "../../data/cvltLexicon";
import { useInputArmingDelay } from "../../engine/timingLoop";
import type { StageProps, TrialRecord } from "../../types/telemetry";
import { RecallInput } from "../ui/RecallInput";
import { ArrowRight, Clock, FastForward, Layers } from "lucide-react";

type Stage2BlockId =
  | "LIST_A_T1"
  | "LIST_A_T2"
  | "LIST_A_T3"
  | "LIST_A_T4"
  | "LIST_B"
  | "LIST_A_SDFR";

interface BlockConfig {
  id: Stage2BlockId;
  targetList: "A" | "B";
  hasPresentation: boolean;
  hasTransitionCard: boolean;
  heading: string;
  recallPrompt: string;
  transitionTitle?: string;
  transitionBody?: string;
  transitionCta?: string;
}

const STAGE2_BLOCKS: readonly BlockConfig[] = [
  {
    id: "LIST_A_T1",
    targetList: "A",
    hasPresentation: true,
    hasTransitionCard: false,
    heading: "First List — Trial 1 of 4",
    recallPrompt: "Type every word you remember from the list you just saw, in any order. Press Enter after each word.",
  },
  {
    id: "LIST_A_T2",
    targetList: "A",
    hasPresentation: true,
    hasTransitionCard: false,
    heading: "First List — Trial 2 of 4",
    recallPrompt: "Type all words you remember from the list—including words you recalled on the previous trial.",
  },
  {
    id: "LIST_A_T3",
    targetList: "A",
    hasPresentation: true,
    hasTransitionCard: false,
    heading: "First List — Trial 3 of 4",
    recallPrompt: "Type all words you remember from the list—including words you already recalled earlier.",
  },
  {
    id: "LIST_A_T4",
    targetList: "A",
    hasPresentation: true,
    hasTransitionCard: false,
    heading: "First List — Trial 4 of 4",
    recallPrompt: "Final study recall for the first list. Type every word you remember, including previously recalled words.",
  },
  {
    id: "LIST_B",
    targetList: "B",
    hasPresentation: true,
    hasTransitionCard: true,
    heading: "Second List (Interference Trial)",
    recallPrompt: "Recall words ONLY from the NEW second list you just saw. Press Enter after each word.",
    transitionTitle: "Second List",
    transitionBody:
      "You will now see a new list of 16 words. For this round only, recall words from this NEW second list.",
    transitionCta: "View Second List",
  },
  {
    id: "LIST_A_SDFR",
    targetList: "A",
    hasPresentation: false,
    hasTransitionCard: true,
    heading: "Return to First List (Short-Delay Free Recall)",
    recallPrompt: "Type every word you remember from the FIRST list—the one you studied four times. Press Enter after each word.",
    transitionTitle: "Return to First List",
    transitionBody:
      "Without seeing the list again, type as many words as you remember from the FIRST list—the one you studied four times.",
    transitionCta: "Begin First-List Recall",
  },
];

const WORD_DISPLAY_MS = 1500;
const ISI_BLANK_MS = 500;
const SLOT_MS = WORD_DISPLAY_MS + ISI_BLANK_MS; // 2000ms * 16 = 32.0s
const RECALL_LIMIT_MS = 45000;
const EARLY_FINISH_MIN_ELAPSED_MS = 15000;
const EARLY_FINISH_MIN_IDLE_MS = 6000;

type Stage2Phase = "briefing" | "transition" | "present" | "recall";

export const Stage2_VerbalAcquisition: React.FC<StageProps> = ({
  payload,
  onSaveStageTrials,
  onCompleteStage,
  coachMode = false,
}) => {
  const entryArmed = useInputArmingDelay(450);

  const listASchedule = useMemo(
    () => getInvariantListASchedule(payload.meta.counterbalance_seed),
    [payload.meta.counterbalance_seed]
  );
  const listBSchedule = useMemo(
    () => getListBSchedule(payload.meta.counterbalance_seed),
    [payload.meta.counterbalance_seed]
  );

  const [phase, setPhase] = useState<Stage2Phase>("briefing");
  const [blockIndex, setBlockIndex] = useState(0);
  const [transitionArmed, setTransitionArmed] = useState(false);

  // Presentation state
  const [presentWordIndex, setPresentWordIndex] = useState(0);
  const [isIsiBlank, setIsIsiBlank] = useState(false);
  const presentStartPerfRef = useRef<number>(0);

  // Recall state
  const [inputValue, setInputValue] = useState("");
  const [entryCount, setEntryCount] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [idleMs, setIdleMs] = useState(0);

  const inputValueRef = useRef("");
  const recallStartPerfRef = useRef<number>(0);
  const lastKeyPerfRef = useRef<number>(0);
  const lastSubmitPerfRef = useRef<number>(0);
  const submissionsRef = useRef<RawRecallSubmission[]>([]);
  const recallFinalizedRef = useRef<boolean>(false);

  // Accumulated Stage 2 rows across all 6 sub-blocks
  const allTokenRowsRef = useRef<TrialRecord[]>([]);
  const allSummaryRowsRef = useRef<TrialRecord[]>([]);
  const globalTrialCounterRef = useRef<number>(0);

  const currentBlock = STAGE2_BLOCKS[blockIndex];
  const activeSchedule: readonly ScheduledCvltItem[] =
    currentBlock.targetList === "A" ? listASchedule : listBSchedule;

  // Arming guard on transition cards so Enter never bleeds from recall
  useEffect(() => {
    if (phase !== "transition") return;
    setTransitionArmed(false);
    const id = window.setTimeout(() => setTransitionArmed(true), 450);
    return () => window.clearTimeout(id);
  }, [phase, blockIndex]);

  const enterRecallPhase = useCallback(() => {
    const now = performance.now();
    recallStartPerfRef.current = now;
    lastKeyPerfRef.current = now;
    lastSubmitPerfRef.current = now;
    submissionsRef.current = [];
    recallFinalizedRef.current = false;
    inputValueRef.current = "";
    setInputValue("");
    setEntryCount(0);
    setElapsedMs(0);
    setIdleMs(0);
    setPhase("recall");
  }, []);

  const enterPresentPhase = useCallback(() => {
    presentStartPerfRef.current = performance.now();
    setPresentWordIndex(0);
    setIsIsiBlank(false);
    setPhase("present");
  }, []);

  // Visual-only performance.now()-driven presentation loop (1500ms word + 500ms central-dot blank ISI)
  useEffect(() => {
    if (phase !== "present") return;
    let rafId: number | null = null;
    const totalMs = activeSchedule.length * SLOT_MS;

    const tick = () => {
      const elapsed = performance.now() - presentStartPerfRef.current;
      if (elapsed >= totalMs) {
        enterRecallPhase();
        return;
      }
      const idx = Math.min(activeSchedule.length - 1, Math.floor(elapsed / SLOT_MS));
      const withinSlot = elapsed - idx * SLOT_MS;
      setPresentWordIndex(idx);
      setIsIsiBlank(withinSlot >= WORD_DISPLAY_MS);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [phase, activeSchedule.length, enterRecallPhase]);

  const finalizeCurrentRecallBlock = useCallback(() => {
    if (recallFinalizedRef.current) return;
    recallFinalizedRef.current = true;

    const nowPerf = performance.now();
    const nowEpoch = Date.now();

    // Auto-flush unsubmitted text (>= 3 alpha letters) still inside RecallInput on expiry/finish
    const trailingRaw = inputValueRef.current.trim();
    if (cleanAlphaToken(trailingRaw).length >= 3) {
      const irt = Math.max(0, Math.round(nowPerf - lastSubmitPerfRef.current));
      submissionsRef.current.push({
        rawText: trailingRaw,
        submittedPerfMs: nowPerf,
        irtMs: irt,
      });
    }

    const blockCfg = STAGE2_BLOCKS[blockIndex];
    const scored = scoreFreeRecallStream(
      submissionsRef.current,
      blockCfg.targetList,
      listASchedule,
      listBSchedule
    );

    // Emit token-level TrialRecord rows (paradigm: "CVLT_ACQ")
    for (const tok of scored.tokens) {
      globalTrialCounterRef.current += 1;
      allTokenRowsRef.current.push({
        session_uid: payload.meta.session_uid,
        study_code: payload.intake.study_code,
        counterbalance_seed: payload.meta.counterbalance_seed,
        is_synthetic: false,
        stage_id: 2,
        paradigm: "CVLT_ACQ",
        block: blockCfg.id,
        trial_index: globalTrialCounterRef.current,
        presentation_pos: tok.presentationPos,
        output_pos: tok.outputPos,
        irt_ms: tok.irtMs,
        stimulus_id: tok.stimulusId,
        category: tok.categoryLabel,
        list_b_category_shared: tok.listBCategoryShared,
        condition: blockCfg.targetList === "A" ? "LIST_A" : "LIST_B",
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

    // Emit 1 CVLT_BLOCK_SUMMARY row per sub-block
    const extraPayload: Record<string, unknown> = {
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
      intrusion_breakdown: scored.intrusion_breakdown,
    };
    if (blockCfg.id === "LIST_A_SDFR") {
      extraPayload.sdfr_completed_epoch_ms = nowEpoch;
    }

    allSummaryRowsRef.current.push({
      session_uid: payload.meta.session_uid,
      study_code: payload.intake.study_code,
      counterbalance_seed: payload.meta.counterbalance_seed,
      is_synthetic: false,
      stage_id: 2,
      paradigm: "CVLT_BLOCK_SUMMARY",
      block: blockCfg.id,
      trial_index: blockIndex + 1,
      condition: blockCfg.targetList === "A" ? "LIST_A" : "LIST_B",
      onset_perf_ms: Number(recallStartPerfRef.current.toFixed(2)),
      response_perf_ms: Number(nowPerf.toFixed(2)),
      rt_ms: Math.max(0, Math.round(nowPerf - recallStartPerfRef.current)),
      response_value: scored.r_unique,
      correct: scored.r_unique,
      extra_json: JSON.stringify(extraPayload),
    });

    // Advance to next sub-block or complete Stage 2
    const nextIdx = blockIndex + 1;
    if (nextIdx >= STAGE2_BLOCKS.length) {
      onSaveStageTrials(2, "CVLT_ACQ", allTokenRowsRef.current);
      onSaveStageTrials(2, "CVLT_BLOCK_SUMMARY", allSummaryRowsRef.current);
      onCompleteStage();
      return;
    }

    setBlockIndex(nextIdx);
    const nextBlock = STAGE2_BLOCKS[nextIdx];
    if (nextBlock.hasTransitionCard) {
      setPhase("transition");
    } else if (nextBlock.hasPresentation) {
      enterPresentPhase();
    } else {
      enterRecallPhase();
    }
  }, [
    blockIndex,
    enterPresentPhase,
    enterRecallPhase,
    listASchedule,
    listBSchedule,
    onCompleteStage,
    onSaveStageTrials,
    payload.intake.study_code,
    payload.meta.counterbalance_seed,
    payload.meta.session_uid,
  ]);

  // 45.0s Free Recall countdown & idle tracker
  useEffect(() => {
    if (phase !== "recall") return;
    const interval = window.setInterval(() => {
      if (recallFinalizedRef.current) return;
      const now = performance.now();
      const el = now - recallStartPerfRef.current;
      const idl = now - lastKeyPerfRef.current;
      setElapsedMs(el);
      setIdleMs(idl);
      if (el >= RECALL_LIMIT_MS) {
        window.clearInterval(interval);
        finalizeCurrentRecallBlock();
      }
    }, 100);
    return () => window.clearInterval(interval);
  }, [phase, finalizeCurrentRecallBlock]);

  const handleInputChange = (val: string) => {
    inputValueRef.current = val;
    setInputValue(val);
    lastKeyPerfRef.current = performance.now();
    setIdleMs(0);
  };

  const handleRecallKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const raw = inputValueRef.current.trim();
    if (!raw) return;

    const now = performance.now();
    const irt = Math.max(0, Math.round(now - lastSubmitPerfRef.current));
    submissionsRef.current.push({
      rawText: raw,
      submittedPerfMs: now,
      irtMs: irt,
    });
    lastSubmitPerfRef.current = now;
    lastKeyPerfRef.current = now;
    inputValueRef.current = "";
    setInputValue("");
    setIdleMs(0);
    setEntryCount((c) => c + 1);
  };

  const handleStartBriefing = () => {
    allTokenRowsRef.current = [];
    allSummaryRowsRef.current = [];
    globalTrialCounterRef.current = 0;
    setBlockIndex(0);
    enterPresentPhase();
  };

  const handleContinueFromTransition = () => {
    if (currentBlock.hasPresentation) {
      enterPresentPhase();
    } else {
      enterRecallPhase();
    }
  };

  const remainingSec = Math.max(0, (RECALL_LIMIT_MS - elapsedMs) / 1000);
  const earlyUnlocked =
    elapsedMs >= EARLY_FINISH_MIN_ELAPSED_MS && idleMs >= EARLY_FINISH_MIN_IDLE_MS;
  const needElapsedSec = Math.ceil(Math.max(0, EARLY_FINISH_MIN_ELAPSED_MS - elapsedMs) / 1000);
  const needIdleSec = Math.ceil(Math.max(0, EARLY_FINISH_MIN_IDLE_MS - idleMs) / 1000);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Phase 0: Entry Briefing Card */}
      {phase === "briefing" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Stage 2 of 9 · Verbal Episodic Acquisition · ~8.5 min
            </div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)] leading-tight text-balance">
              Strategic Verbal Learning &amp; Interference Encoding
            </h1>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              You will study a list of 16 everyday concrete words presented one at a time, then type as many words as
              you can recall in any order. You will complete four study-and-recall rounds on the first list, followed by
              one round on a second list, and a brief final recall of the first list.
            </p>
          </div>

          <div className="p-4 rounded-lg border border-[var(--sm-ochre)]/45 bg-[var(--sm-canvas)] flex items-start gap-3">
            <Clock className="w-4 h-4 text-[var(--sm-ochre)] shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs sm:text-sm">
              <div className="font-semibold text-[var(--sm-ochre)]">
                Continuous ~26-Minute Memory Retention Zone (Stages 2–5)
              </div>
              <p className="text-[var(--sm-ink-secondary)] leading-relaxed">
                Stages 2 through 5 run continuously without extended pauses so your 20-minute delayed retention window
                remains standardized. A scheduled <strong>90-second Rest Checkpoint</strong> awaits right after Stage 5.
                Please silence notifications and settle in comfortably before starting.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-1">
              <div className="text-xs font-semibold text-[var(--sm-forest)]">Watch Steadily</div>
              <div className="text-xs sm:text-sm text-[var(--sm-ink-secondary)]">
                Each word appears for 1.5 seconds with a brief central dot between words.
              </div>
            </div>
            <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-1">
              <div className="text-xs font-semibold text-[var(--sm-forest)]">Type &amp; Press Enter</div>
              <div className="text-xs sm:text-sm text-[var(--sm-ink-secondary)]">
                During the 45-second recall window, type each word and press Enter. Logged words stay hidden so you rely
                purely on memory.
              </div>
            </div>
            <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-1">
              <div className="text-xs font-semibold text-[var(--sm-forest)]">Order Is Flexible</div>
              <div className="text-xs sm:text-sm text-[var(--sm-ink-secondary)]">
                Recall words in whatever order comes naturally—spelling slips of one letter are handled automatically.
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!entryArmed}
              onClick={handleStartBriefing}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              {entryArmed ? "Begin Verbal Learning Block" : "Arming Controls..."}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Phase 1: Explicit Transition Card (LIST_B & LIST_A_SDFR) */}
      {phase === "transition" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-10 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-ochre)] font-mono tabular-nums">
              Sub-Block {blockIndex + 1} of {STAGE2_BLOCKS.length}
            </div>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)]">
              {currentBlock.transitionTitle}
            </h2>
            <p className="text-base text-[var(--sm-ink-secondary)] leading-relaxed">
              {currentBlock.transitionBody}
            </p>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={!transitionArmed}
              onClick={handleContinueFromTransition}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {transitionArmed ? currentBlock.transitionCta : "Arming Controls..."}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Phase 2: Visual-Only Centered Editorial Serif Word Presentation */}
      {phase === "present" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-10 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--sm-sage)]">
              <Layers className="w-4 h-4" />
              <span>{currentBlock.heading}</span>
              <span aria-hidden="true">·</span>
              <span>Study Presentation</span>
            </div>
            <span className="font-mono tabular-nums text-xs text-[var(--sm-ink-secondary)]">
              Word {presentWordIndex + 1} of {activeSchedule.length}
            </span>
          </div>

          <div className="h-1 w-full rounded-full bg-[var(--sm-muted)] overflow-hidden">
            <div
              className="h-full bg-[var(--sm-forest)] transition-[width] duration-150"
              style={{ width: `${((presentWordIndex + 1) / activeSchedule.length) * 100}%` }}
            />
          </div>

          {/* Centered stimulus viewport (input strictly hidden during presentation) */}
          <div className="min-h-[280px] rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] flex items-center justify-center select-none">
            {isIsiBlank ? (
              <div
                aria-label="Inter-stimulus fixation"
                className="w-2.5 h-2.5 rounded-full bg-[var(--sm-ink-secondary)]/55"
              />
            ) : (
              <div
                className="font-editorial text-[42px] leading-none font-normal tracking-tight text-[var(--sm-ink)]"
                style={{ fontFamily: 'Georgia, "Palatino Linotype", serif' }}
              >
                {activeSchedule[presentWordIndex]?.word}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-[var(--sm-ink-secondary)]">
              Focus quietly on each word as it appears. Recall begins automatically after word 16.
            </span>

            {coachMode && (
              <button
                type="button"
                onClick={enterRecallPhase}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-[var(--sm-ochre)]/50 bg-[var(--sm-canvas)] text-[var(--sm-ochre)] hover:bg-[var(--sm-muted)] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                Fast-Forward Presentation (Coach)
              </button>
            )}
          </div>
        </section>
      )}

      {/* Phase 3: 45.0s Opaque-Chip Free Recall */}
      {phase === "recall" && (
        <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-medium text-[var(--sm-sage)] font-mono tabular-nums">
                Sub-Block {blockIndex + 1} of {STAGE2_BLOCKS.length} · {currentBlock.heading}
              </div>
              <h2 className="font-editorial text-xl sm:text-2xl font-semibold text-[var(--sm-ink)]">
                Free Recall
              </h2>
              <p className="text-sm text-[var(--sm-ink-secondary)]">{currentBlock.recallPrompt}</p>
            </div>

            <div className="text-right font-mono tabular-nums shrink-0">
              <div
                className={`text-2xl font-semibold ${
                  remainingSec <= 8 ? "text-[var(--sm-terracotta)]" : "text-[var(--sm-forest)]"
                }`}
              >
                {remainingSec.toFixed(1)}s
              </div>
              <div className="text-[11px] text-[var(--sm-ink-secondary)]">remaining</div>
            </div>
          </div>

          <RecallInput
            autoFocus
            value={inputValue}
            onChange={handleInputChange}
            onKeyDown={handleRecallKeyDown}
            placeholder="Type a remembered word and press Enter..."
            ariaLabel={`Free recall input for ${currentBlock.heading}`}
          />

          {/* Opaque non-cueing counter chips (NEVER displays recalled words) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]">
              <span>{entryCount} {entryCount === 1 ? "entry" : "entries"} logged</span>
              <span>Logged words remain hidden during recall</span>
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

          {/* Early Finish Gate (>= 15.0s elapsed AND >= 6.0s idle) */}
          <div className="pt-4 border-t border-[var(--sm-border)] flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[var(--sm-ink-secondary)] font-mono tabular-nums">
              {earlyUnlocked
                ? "If no more words come to mind, you may finish this recall round early."
                : needElapsedSec > 0
                  ? `Early finish unlocks after ${needElapsedSec}s more recall time (plus 6s pause)`
                  : `Pause typing for ${needIdleSec}s to unlock early finish`}
            </span>

            <div className="flex items-center gap-2">
              {coachMode && !earlyUnlocked && (
                <button
                  type="button"
                  onClick={finalizeCurrentRecallBlock}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--sm-ochre)]/50 bg-[var(--sm-canvas)] text-[var(--sm-ochre)] hover:bg-[var(--sm-muted)] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5" />
                  Finish Now (Coach)
                </button>
              )}

              <button
                type="button"
                disabled={!earlyUnlocked}
                onClick={finalizeCurrentRecallBlock}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-40 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                Finish Recall
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
