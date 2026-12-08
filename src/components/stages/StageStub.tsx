import React, { useState } from "react";
import { getStageById } from "../../config";
import { syncPayloadToDataPipe } from "../../engine/dataPipe";
import { useInputArmingDelay } from "../../engine/timingLoop";
import type { StageProps } from "../../types/telemetry";
import { ArrowRight, Clock, Coffee, Layers, Moon, ShieldCheck } from "lucide-react";

interface StageStubProps extends StageProps {
  stageId: number;
}

export const StageStub: React.FC<StageStubProps> = ({
  stageId,
  payload,
  onUpdateMeta,
  onUpdateSyncRecord,
  onCompleteStage,
  experimentId = "",
}) => {
  const stage = getStageById(stageId);
  const armed = useInputArmingDelay(450);

  const [day2SyncState, setDay2SyncState] = useState<"idle" | "syncing" | "done" | "error">("idle");
  const [day2SyncMsg, setDay2SyncMsg] = useState("");

  const isStage10 = stageId === 10;

  const handleCompleteStage10 = async () => {
    const now = Date.now();
    onUpdateMeta?.({ followup_24h_completed_epoch_ms: now });

    if (!payload.meta.is_synthetic_simulation && experimentId) {
      setDay2SyncState("syncing");
      const updatedPayload = {
        ...payload,
        meta: {
          ...payload.meta,
          followup_24h_completed_epoch_ms: now,
        },
      };
      const outcome = await syncPayloadToDataPipe(updatedPayload, experimentId, "day2");
      if (outcome.ok) {
        onUpdateSyncRecord?.({
          followupJsonFilename: outcome.jsonFilename,
          followupCsvFilename: outcome.csvFilename,
        });
        setDay2SyncState("done");
        setDay2SyncMsg("24-Hour Vault telemetry synchronized.");
      } else {
        setDay2SyncState("error");
        setDay2SyncMsg(outcome.error || "Day-2 sync deferred.");
      }
    }
    onCompleteStage();
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-6">
        {/* Quiet editorial metadata line */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-[var(--sm-sage)]">
          <span>
            {isStage10 ? "Day-2 Follow-Up · Stage 10" : `Day-1 Battery · Stage ${stage.id} of 9`}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{stage.durationMin} min verified duration</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">~{stage.estimatedTrials} trials</span>
        </div>

        <div className="space-y-2">
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)] leading-tight text-balance">
            {stage.title}
          </h1>
          <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed">
            {stage.subtitle}
          </p>
        </div>

        {/* Continuous CVLT Retention Zone Notice (Stages 2–5) */}
        {stage.inCvltRetentionZone && (
          <div className="p-4 rounded-lg border border-[var(--sm-ochre)]/45 bg-[var(--sm-canvas)] flex items-start gap-3">
            <Clock className="w-4 h-4 text-[var(--sm-ochre)] shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-xs sm:text-sm">
              <div className="font-semibold text-[var(--sm-ochre)]">
                Continuous CVLT Retention Zone (Stages 2–5)
              </div>
              <p className="text-[var(--sm-ink-secondary)] leading-relaxed">
                Proceed smoothly without extended breaks between Stages 2 and 5 so the 20-minute delayed
                retrieval interval remains experimentally standardized.
              </p>
            </div>
          </div>
        )}

        {/* Scheduled 90-Second Rest Checkpoint Notices */}
        {(stage.restCheckpointAfter || stage.midStageRestCheckpoint) && (
          <div className="p-4 rounded-lg border border-[var(--sm-sage)]/45 bg-[var(--sm-canvas)] flex items-start gap-3">
            <Coffee className="w-4 h-4 text-[var(--sm-sage)] shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-xs sm:text-sm">
              <div className="font-semibold text-[var(--sm-sage)]">
                Scheduled 90-Second Rest Checkpoint
              </div>
              <p className="text-[var(--sm-ink-secondary)] leading-relaxed">
                {stage.midStageRestCheckpoint
                  ? "This stage includes a built-in 90-second cognitive recovery pause between untimed and time-pressured reasoning blocks."
                  : "Completing this stage closes the Continuous CVLT Retention Zone and unlocks a scheduled 90-second Rest Checkpoint before Stage 6."}
              </p>
            </div>
          </div>
        )}

        {/* Gate-6 Verified Architecture Spec Card */}
        <div className="p-5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--sm-ink)]">
            <Layers className="w-4 h-4 text-[var(--sm-forest)]" />
            Gate-6 Verified Psychometric Specification
          </div>
          <p className="text-sm text-[var(--sm-ink-secondary)] leading-relaxed">
            {stage.specSummary}
          </p>
          <div className="pt-2 border-t border-[var(--sm-border)]/70 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-[var(--sm-ink-secondary)]">
            <span>Paradigms: {stage.paradigms.join(", ")}</span>
            <span>Seed #{payload.meta.counterbalance_seed}</span>
          </div>
        </div>

        {/* Stage 10 Day-2 Sleep Consolidation Log */}
        {isStage10 && (
          <div className="p-5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--sm-ink)]">
              <Moon className="w-4 h-4 text-[var(--sm-forest)]" />
              Overnight Sleep Consolidation Check (Required for 24-Hour Analysis)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-[var(--sm-ink)]">
                  Hours of Sleep Between Day 1 &amp; Day 2
                </span>
                <input
                  type="number"
                  min={0}
                  max={16}
                  step={0.5}
                  value={payload.meta.sleep_hours_before_day2 ?? ""}
                  onChange={(e) =>
                    onUpdateMeta?.({
                      sleep_hours_before_day2:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  placeholder="7.5"
                  className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-card)] px-3 py-2 text-sm font-mono tabular-nums text-[var(--sm-ink)]"
                />
              </label>

              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-[var(--sm-ink)]">
                  Nighttime Awakenings Last Night
                </span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  step={1}
                  value={payload.meta.sleep_awakenings_day2 ?? ""}
                  onChange={(e) =>
                    onUpdateMeta?.({
                      sleep_awakenings_day2:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  placeholder="0"
                  className="w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-card)] px-3 py-2 text-sm font-mono tabular-nums text-[var(--sm-ink)]"
                />
              </label>
            </div>
            {day2SyncMsg && (
              <div className="text-xs font-mono text-[var(--sm-sage)] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                {day2SyncMsg}
              </div>
            )}
          </div>
        )}

        {/* Primary Continue CTA with 450ms mount arming guard */}
        <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
          <span className="text-xs text-[var(--sm-ink-secondary)]">
            {isStage10
              ? "Session linked to anonymous UID " + payload.meta.session_uid
              : "Module scaffold locked to Gate-6 telemetry schema."}
          </span>
          <button
            type="button"
            disabled={!armed || day2SyncState === "syncing"}
            onClick={isStage10 ? handleCompleteStage10 : onCompleteStage}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 disabled:opacity-45 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            {!armed
              ? "Arming Controls..."
              : isStage10
                ? day2SyncState === "syncing"
                  ? "Synchronizing Day-2 Vault..."
                  : "Complete Day-2 Vault & Return to Hub"
                : `Continue to Stage ${stage.id + 1}`}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
