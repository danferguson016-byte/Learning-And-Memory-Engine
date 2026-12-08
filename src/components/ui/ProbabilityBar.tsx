import React, { useCallback, useRef } from "react";

export interface ProbabilityBarProps {
  chanceFloorPct: 0 | 25 | 50;
  value: number | null;
  onChange: (pct: number) => void;
  label?: string;
  disabled?: boolean;
}

/**
 * Thumb-less click-to-set calibrated probability bar.
 * Deliberately starts unselected (`value === null`) to eliminate anchoring at 50%.
 */
export const ProbabilityBar: React.FC<ProbabilityBarProps> = ({
  chanceFloorPct,
  value,
  onChange,
  label = "Estimate your probability of being correct",
  disabled = false,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const floorLabel =
    chanceFloorPct === 0
      ? "0% (No recall)"
      : chanceFloorPct === 25
        ? "25% (4-choice chance)"
        : "50% (Pure guess)";

  const computePctFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return chanceFloorPct;
      const rect = el.getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
      const raw = chanceFloorPct + frac * (100 - chanceFloorPct);
      return Math.round(raw);
    },
    [chanceFloorPct]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    onChange(computePctFromClientX(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !draggingRef.current) return;
    onChange(computePctFromClientX(e.clientX));
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? 10 : 5;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      const base = value === null ? chanceFloorPct : value;
      onChange(Math.min(100, base + step));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      const base = value === null ? 100 : value;
      onChange(Math.max(chanceFloorPct, base - step));
    }
  };

  const fillFrac =
    value === null
      ? 0
      : Math.min(1, Math.max(0, (value - chanceFloorPct) / (100 - chanceFloorPct)));

  const ticks =
    chanceFloorPct === 0
      ? [0, 25, 50, 75, 100]
      : chanceFloorPct === 25
        ? [25, 50, 75, 100]
        : [50, 65, 80, 90, 100];

  return (
    <div className="w-full space-y-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-sm font-medium text-[var(--sm-ink)]">{label}</span>
        <span className="font-mono tabular-nums text-sm font-semibold text-[var(--sm-forest)]">
          {value === null ? "Click bar to set" : `${value}%`}
        </span>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={chanceFloorPct}
        aria-valuemax={100}
        aria-valuenow={value ?? undefined}
        aria-valuetext={value === null ? "Not yet selected" : `${value} percent`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={handleKeyDown}
        className={`relative h-11 w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-muted)] overflow-hidden select-none ${
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
        }`}
      >
        {/* Filled calibrated probability bar (thumb-less) */}
        {value !== null && (
          <div
            className="absolute inset-y-0 left-0 bg-[var(--sm-forest)]/85 transition-[width] duration-75"
            style={{ width: `${fillFrac * 100}%` }}
          />
        )}

        {/* Vertical hairline tick marks */}
        <div className="absolute inset-0 pointer-events-none flex justify-between px-0">
          {ticks.map((t) => {
            const leftPct = ((t - chanceFloorPct) / (100 - chanceFloorPct)) * 100;
            return (
              <div
                key={t}
                className="absolute top-0 bottom-0 w-px bg-[var(--sm-border)]/70"
                style={{ left: `${leftPct}%` }}
              />
            );
          })}
        </div>

        {/* Center instruction prompt when unselected */}
        {value === null && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <span className="text-xs font-medium text-[var(--sm-ink-secondary)]">
              Click anywhere along the scale ({chanceFloorPct}% to 100%)
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-xs text-[var(--sm-ink-secondary)] font-mono tabular-nums">
        <span>{floorLabel}</span>
        <span>100% (Certain)</span>
      </div>
    </div>
  );
};
