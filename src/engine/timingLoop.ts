import { useEffect, useState } from "react";

export const LOGICAL_W = 880;
export const LOGICAL_H = 520;

export interface DisplayFpsResult {
  measuredFps: number;
  medianFrameMs: number;
  lowPower: boolean;
  frameSamplesMs: number[];
}

/**
 * Cancel-safe 50-frame display refresh rate probe.
 * Discards frames 1-10 (JIT warm-up) and computes median across frames 11-50.
 * Flags lowPower when medianFrameMs > 22.0 ms.
 */
export function measureDisplayFps(signal?: AbortSignal): Promise<DisplayFpsResult> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("FPS probe aborted", "AbortError"));
      return;
    }

    const totalFrames = 50;
    const warmupFrames = 10;
    const timestamps: number[] = [];
    let rafId: number | null = null;

    const cleanup = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      signal?.removeEventListener("abort", onAbort);
    };

    const onAbort = () => {
      cleanup();
      reject(new DOMException("FPS probe aborted", "AbortError"));
    };

    signal?.addEventListener("abort", onAbort);

    const step = (ts: number) => {
      if (signal?.aborted) return;
      timestamps.push(ts);

      if (timestamps.length <= totalFrames) {
        rafId = requestAnimationFrame(step);
        return;
      }

      cleanup();

      // Frame deltas: frame 1 delta is timestamps[1] - timestamps[0], discard first 10 deltas
      const measuredDeltas: number[] = [];
      for (let i = warmupFrames + 1; i < timestamps.length; i++) {
        const dt = timestamps[i] - timestamps[i - 1];
        if (Number.isFinite(dt) && dt > 0.5 && dt < 250) {
          measuredDeltas.push(dt);
        }
      }

      const sorted = [...measuredDeltas].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const medianFrameMs =
        sorted.length === 0
          ? 16.67
          : sorted.length % 2 === 0
            ? (sorted[mid - 1] + sorted[mid]) / 2
            : sorted[mid];

      const measuredFps = Number((1000 / medianFrameMs).toFixed(1));
      resolve({
        measuredFps,
        medianFrameMs: Number(medianFrameMs.toFixed(2)),
        lowPower: medianFrameMs > 22.0,
        frameSamplesMs: measuredDeltas,
      });
    };

    rafId = requestAnimationFrame(step);
  });
}

/**
 * Quantizes a target presentation duration (ms) to the nearest frameMs / 2 boundary.
 */
export function quantizeDurationMs(targetMs: number, frameMs = 16.67): number {
  const safeFrame = Number.isFinite(frameMs) && frameMs > 1 ? frameMs : 16.67;
  const halfFrame = safeFrame / 2;
  return Math.max(halfFrame, Math.round(targetMs / halfFrame) * halfFrame);
}

export interface RetinaCanvasController {
  ctx: CanvasRenderingContext2D;
  getDpr: () => number;
  clientToLogical: (clientX: number, clientY: number) => { x: number; y: number };
  syncNow: () => void;
  destroy: () => void;
}

/**
 * Dynamic Retina <canvas> scaler locking logical coordinates to 880 x 520
 * via ResizeObserver + dynamic window.devicePixelRatio sync.
 */
export function setupRetinaCanvas(
  canvas: HTMLCanvasElement,
  wrapper: HTMLElement,
  onSync?: (ctx: CanvasRenderingContext2D, dpr: number) => void
): RetinaCanvasController {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to initialize 2D canvas context.");
  }

  let currentDpr = window.devicePixelRatio || 1;
  let dprMediaQuery: MediaQueryList | null = null;

  const syncNow = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    currentDpr = dpr;

    const cssW = Math.max(320, rect.width || wrapper.clientWidth || LOGICAL_W);
    const cssH = (cssW * LOGICAL_H) / LOGICAL_W;

    const backingW = Math.round(cssW * dpr);
    const backingH = Math.round(cssH * dpr);

    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    // Scale context directly into logical 880 x 520 coordinate space
    ctx.setTransform(backingW / LOGICAL_W, 0, 0, backingH / LOGICAL_H, 0, 0);
    onSync?.(ctx, dpr);
  };

  const watchDpr = () => {
    if (dprMediaQuery) {
      dprMediaQuery.removeEventListener("change", handleDprChange);
    }
    dprMediaQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    dprMediaQuery.addEventListener("change", handleDprChange);
  };

  const handleDprChange = () => {
    syncNow();
    watchDpr();
  };

  const ro = new ResizeObserver(() => {
    syncNow();
  });
  ro.observe(wrapper);
  watchDpr();
  syncNow();

  const clientToLogical = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = LOGICAL_W / (rect.width || LOGICAL_W);
    const scaleY = LOGICAL_H / (rect.height || LOGICAL_H);
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const destroy = () => {
    ro.disconnect();
    if (dprMediaQuery) {
      dprMediaQuery.removeEventListener("change", handleDprChange);
      dprMediaQuery = null;
    }
  };

  return {
    ctx,
    getDpr: () => currentDpr,
    clientToLogical,
    syncNow,
    destroy,
  };
}

export interface KeyGuardResponse {
  code: string;
  key: string;
  rtMs: number;
  osRtMs: number | undefined;
  responsePerfMs: number;
}

const GUARDED_CODES = new Set(["Space", "ArrowLeft", "ArrowRight", "KeyF", "KeyJ"]);

/**
 * Focus & Scroll Guard for timed experimental blocks:
 * - Blurs activeElement and focuses target wrapper
 * - Prevents page scroll/button activation on Space, ArrowLeft, ArrowRight, KeyF, KeyJ
 * - Ignores key repeat events
 * - Logs both performance.now() delta (rtMs) and OS e.timeStamp delta (osRtMs)
 */
export function attachFocusAndKeyGuard(
  container: HTMLElement | null,
  getOnsetPerfMs: () => number | null,
  onValidKey: (resp: KeyGuardResponse) => void
): () => void {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
  if (container) {
    if (!container.hasAttribute("tabindex")) {
      container.setAttribute("tabindex", "-1");
    }
    container.focus({ preventScroll: true });
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (GUARDED_CODES.has(e.code)) {
      e.preventDefault();
    }
    if (e.repeat) return;

    const onset = getOnsetPerfMs();
    if (onset === null) return;

    const now = performance.now();
    const rtMs = Math.max(0, Number((now - onset).toFixed(2)));
    const rawOsDelta =
      typeof e.timeStamp === "number" && Number.isFinite(e.timeStamp) ? e.timeStamp - onset : NaN;
    // Validate monotonic OS timestamp delta within plausible bounds
    const osRtMs =
      Number.isFinite(rawOsDelta) && rawOsDelta >= 0 && Math.abs(rawOsDelta - rtMs) < 5000
        ? Number(rawOsDelta.toFixed(2))
        : undefined;

    onValidKey({
      code: e.code,
      key: e.key,
      rtMs,
      osRtMs,
      responsePerfMs: Number(now.toFixed(2)),
    });
  };

  window.addEventListener("keydown", handleKeyDown, { passive: false });
  return () => {
    window.removeEventListener("keydown", handleKeyDown);
  };
}

/**
 * Enforces a mount arming guard (default 450ms) on primary stage-start buttons
 * so residual Enter keypresses or double-clicks never bleed across stage transitions.
 */
export function useInputArmingDelay(delayMs = 450): boolean {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    setArmed(false);
    const id = window.setTimeout(() => {
      setArmed(true);
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [delayMs]);

  return armed;
}

/**
 * Iframe-safe browser zoom check.
 * Never flags Retina displays (dpr === 2) as zoomed.
 */
export function detectBrowserZoom(inIframe: boolean): {
  zoomFlagged: boolean;
  detail: string;
} {
  if (typeof window === "undefined") {
    return { zoomFlagged: false, detail: "Unavailable" };
  }

  const vvScale = window.visualViewport?.scale;
  if (typeof vvScale === "number" && Math.abs(vvScale - 1.0) > 0.05) {
    return {
      zoomFlagged: true,
      detail: `Pinch/visual viewport scale ${vvScale.toFixed(2)}x detected`,
    };
  }

  if (!inIframe && window.outerWidth > 0 && window.innerWidth > 0) {
    const ratio = window.outerWidth / window.innerWidth;
    if (Math.abs(ratio - 1.0) > 0.08) {
      return {
        zoomFlagged: true,
        detail: `Browser zoom ratio ~${Math.round(ratio * 100)}% (please reset to 100%)`,
      };
    }
  }

  return {
    zoomFlagged: false,
    detail: inIframe ? "Verified (iframe-safe viewport scale 1.00x)" : "Verified (100% browser scale)",
  };
}
