import React, { useState } from "react";
import { STAGES } from "../config";
import { testDataPipePing } from "../engine/dataPipe";
import { SYNTHETIC_PHENOTYPES, type SyntheticPhenotype } from "../engine/syntheticSimulator";
import { ChevronLeft, ChevronRight, Eye, FastForward, RotateCcw, Send, Zap } from "lucide-react";

interface CoachSandboxBarProps {
  currentStage: number;
  completedStages: number[];
  experimentId: string;
  onExperimentIdChange: (id: string) => void;
  onSelectStage: (stageId: number) => void;
  onPrevStage: () => void;
  onNextStage: () => void;
  onSkipAutoComplete: () => void;
  onSimulateDataset: (phenotype: SyntheticPhenotype) => void;
  onResetSession: () => void;
  onToggleClientPreview: () => void;
  isSynthetic: boolean;
}

export const CoachSandboxBar: React.FC<CoachSandboxBarProps> = ({
  currentStage,
  completedStages,
  experimentId,
  onExperimentIdChange,
  onSelectStage,
  onPrevStage,
  onNextStage,
  onSkipAutoComplete,
  onSimulateDataset,
  onResetSession,
  onToggleClientPreview,
  isSynthetic,
}) => {
  const [selectedPhenotype, setSelectedPhenotype] = useState<SyntheticPhenotype>(
    SYNTHETIC_PHENOTYPES[0]
  );
  const [pingStatus, setPingStatus] = useState<{
    state: "idle" | "testing" | "ok" | "error";
    text: string;
  }>({ state: "idle", text: "" });

  const handlePing = async () => {
    setPingStatus({ state: "testing", text: "Pinging DataPipe..." });
    const res = await testDataPipePing(experimentId);
    setPingStatus({
      state: res.ok ? "ok" : "error",
      text: res.message,
    });
  };

  return (
    <div className="border-b border-[var(--sm-border)] bg-[var(--sm-muted)] text-[var(--sm-ink)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 space-y-2.5">
        {/* Row 1: Stage navigation + Quick Coach Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-[var(--sm-ochre)] mr-1.5 whitespace-nowrap">
              Coach Sandbox (Shift+Alt+C)
            </span>
            {STAGES.map((st) => {
              const isActive = st.id === currentStage;
              const isDone = completedStages.includes(st.id);
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectStage(st.id)}
                  title={st.title}
                  className={`px-2 py-1 rounded text-xs font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? "bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] font-semibold"
                      : isDone
                        ? "bg-[var(--sm-card)] text-[var(--sm-sage)] border border-[var(--sm-sage)]/50 hover:bg-[var(--sm-card)]"
                        : "bg-[var(--sm-card)]/70 text-[var(--sm-ink-secondary)] border border-[var(--sm-border)] hover:text-[var(--sm-ink)]"
                  }`}
                >
                  {st.id}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={onPrevStage}
              disabled={currentStage <= 0}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)] hover:bg-[var(--sm-canvas)] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              onClick={onNextStage}
              disabled={currentStage >= 10}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)] hover:bg-[var(--sm-canvas)] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onSkipAutoComplete}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border border-[var(--sm-ochre)]/50 bg-[var(--sm-card)] text-[var(--sm-ochre)] hover:bg-[var(--sm-canvas)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FastForward className="w-3.5 h-3.5" />
              Skip / Auto-Complete Stage (Coach)
            </button>
            <button
              type="button"
              onClick={onResetSession}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border border-[var(--sm-terracotta)]/50 bg-[var(--sm-card)] text-[var(--sm-terracotta)] hover:bg-[var(--sm-canvas)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Clean Session
            </button>
            <button
              type="button"
              onClick={onToggleClientPreview}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              Preview Clean Client View
            </button>
          </div>
        </div>

        {/* Row 2: Live DataPipe Experiment ID + Synthetic 78-Min Dataset Simulator */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[var(--sm-border)]/70">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="coach-datapipe-id"
              className="text-xs font-medium text-[var(--sm-ink-secondary)] whitespace-nowrap"
            >
              DataPipe Experiment ID:
            </label>
            <input
              id="coach-datapipe-id"
              type="text"
              value={experimentId}
              onChange={(e) => onExperimentIdChange(e.target.value)}
              className="w-36 px-2.5 py-1 rounded text-xs font-mono border border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)]"
              placeholder="UVxkScfsYKj2"
            />
            <button
              type="button"
              onClick={handlePing}
              disabled={pingStatus.state === "testing"}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)] hover:bg-[var(--sm-canvas)] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-3 h-3" />
              {pingStatus.state === "testing" ? "Testing..." : "Test Google Drive Ping"}
            </button>
            {pingStatus.text && (
              <span
                className={`text-xs font-mono ${
                  pingStatus.state === "ok"
                    ? "text-[var(--sm-sage)]"
                    : pingStatus.state === "error"
                      ? "text-[var(--sm-terracotta)]"
                      : "text-[var(--sm-ink-secondary)]"
                }`}
              >
                {pingStatus.text}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Synthetic clinical phenotype"
              value={selectedPhenotype}
              onChange={(e) => setSelectedPhenotype(e.target.value as SyntheticPhenotype)}
              className="px-2.5 py-1 rounded text-xs border border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)] max-w-[260px]"
            >
              {SYNTHETIC_PHENOTYPES.map((ph) => (
                <option key={ph} value={ph}>
                  {ph}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onSimulateDataset(selectedPhenotype)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium bg-[var(--sm-ochre)] text-[#F9F6EE] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              Simulate Full 78-Min Dataset &amp; Inspect Stage 9
            </button>
            {isSynthetic && (
              <span className="text-xs font-mono text-[var(--sm-ochre)] whitespace-nowrap">
                Synthetic active (auto-upload suppressed)
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
