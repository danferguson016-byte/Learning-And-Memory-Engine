import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  buildCompactMasterJson,
  downloadTextFile,
  getTelemetryByteSizes,
  serializeToTidyCSV,
  syncPayloadToDataPipe,
} from "../../engine/dataPipe";
import { encodeReturnToken, FITTS_CELLS } from "../../engine/scoringUtils";
import type { StageProps } from "../../types/telemetry";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  KeyRound,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

export const Stage9_CompletionHub: React.FC<StageProps> = ({
  payload,
  onUpdateMeta,
  onUpdateSyncRecord,
  onJumpToStage,
  coachMode = false,
  experimentId = "",
}) => {
  const [syncStatus, setSyncStatus] = useState<
    "idle" | "syncing" | "synced" | "suppressed_synthetic" | "blocked_fallback"
  >(() => {
    if (payload.meta.is_synthetic_simulation) return "suppressed_synthetic";
    if (payload.sync_record.jsonFilename && payload.sync_record.csvFilename) return "synced";
    return "idle";
  });
  const [syncError, setSyncError] = useState("");
  const [copiedType, setCopiedType] = useState<"none" | "link" | "code">("none");
  const [inspectorOpen, setInspectorOpen] = useState(coachMode);

  const autoSyncTriggeredRef = useRef(false);

  // Ensure day1_completed_epoch_ms is stamped
  useEffect(() => {
    if (payload.meta.day1_completed_epoch_ms === null) {
      onUpdateMeta?.({ day1_completed_epoch_ms: Date.now() });
    }
  }, [payload.meta.day1_completed_epoch_ms, onUpdateMeta]);

  // Compute FNV-1a checksummed Day-2 Return Token
  const returnToken = useMemo(() => {
    if (payload.day1_return_token) return payload.day1_return_token;
    return encodeReturnToken({
      v: 1,
      u: payload.meta.session_uid,
      c: payload.intake.study_code || "NOCODE",
      s: payload.meta.counterbalance_seed,
      t: payload.meta.day1_completed_epoch_ms ?? Date.now(),
      m: Math.round(payload.meta.audio_calibrated_gain * 100),
      l: Math.round(payload.motor_baseline.typing_net_wpm ?? 0),
    });
  }, [
    payload.day1_return_token,
    payload.meta.session_uid,
    payload.meta.counterbalance_seed,
    payload.meta.day1_completed_epoch_ms,
    payload.meta.audio_calibrated_gain,
    payload.intake.study_code,
    payload.motor_baseline.typing_net_wpm,
  ]);

  const returnLink = useMemo(() => {
    if (typeof window === "undefined") return `?return=${returnToken}`;
    const url = new URL(window.location.href);
    url.searchParams.set("mode", "client");
    url.searchParams.set("return", returnToken);
    return url.toString();
  }, [returnToken]);

  // Keep the exact Day-2 link and backup code inside payload.meta so the clinician copy always has them
  useEffect(() => {
    if (payload.meta.day2_return_token !== returnToken || payload.meta.day2_return_url !== returnLink) {
      onUpdateMeta?.({ day2_return_token: returnToken, day2_return_url: returnLink });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnToken, returnLink]);

  const byteStats = useMemo(() => getTelemetryByteSizes(payload), [payload]);

  const csvPreviewText = useMemo(() => {
    if (!coachMode) return "";
    const fullCsv = serializeToTidyCSV(payload);
    const lines = fullCsv.split("\n");
    const head = lines.slice(0, 26).join("\n");
    return lines.length > 26
      ? `${head}\n... (${lines.length - 26} additional trial rows omitted from preview)`
      : head;
  }, [coachMode, payload]);

  const runSequentialSync = async () => {
    const payloadForUpload = {
      ...payload,
      meta: { ...payload.meta, day2_return_token: returnToken, day2_return_url: returnLink },
    };
    if (payload.meta.is_synthetic_simulation) {
      setSyncStatus("suppressed_synthetic");
      return;
    }
    setSyncStatus("syncing");
    setSyncError("");

    const outcome = await syncPayloadToDataPipe(payloadForUpload, experimentId, "day1");
    if (outcome.ok) {
      onUpdateSyncRecord?.({
        jsonFilename: outcome.jsonFilename,
        csvFilename: outcome.csvFilename,
      });
      setSyncStatus("synced");
    } else {
      setSyncError(
        outcome.error ||
          "Automatic cloud upload was blocked by a network filter or ad-blocker."
      );
      setSyncStatus("blocked_fallback");
    }
  };

  // Auto-upload sparse JSON + CSV sequentially ONLY when is_synthetic_simulation === false
  useEffect(() => {
    if (autoSyncTriggeredRef.current) return;
    if (payload.meta.is_synthetic_simulation) {
      setSyncStatus("suppressed_synthetic");
      return;
    }
    if (payload.sync_record.jsonFilename && payload.sync_record.csvFilename) {
      setSyncStatus("synced");
      return;
    }
    autoSyncTriggeredRef.current = true;
    void runSequentialSync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload.meta.is_synthetic_simulation]);

  const safeCopy = async (text: string, type: "link" | "code") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      window.setTimeout(() => setCopiedType("none"), 2400);
    } catch {
      // Clipboard API unavailable in restricted iframe; user can select manually
      setCopiedType("none");
    }
  };

  const handleDownloadJson = () => {
    const safeUid = payload.meta.session_uid.replace(/[^a-zA-Z0-9_-]/g, "");
    const prettyJson = buildCompactMasterJson(payload, true);
    downloadTextFile(`${safeUid}_day1_master.json`, prettyJson, "application/json");
  };

  const handleDownloadCsv = () => {
    const safeUid = payload.meta.session_uid.replace(/[^a-zA-Z0-9_-]/g, "");
    const csv = serializeToTidyCSV(payload);
    downloadTextFile(`${safeUid}_day1_trials.csv`, csv, "text/csv;charset=utf-8");
  };

  const mb = payload.motor_baseline;

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Empowering Participant Completion Card — ZERO diagnostic scores or charts shown */}
      <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-10 space-y-6">
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 rounded-full bg-[var(--sm-forest)]/12 flex items-center justify-center shrink-0 mt-0.5">
            <CheckCircle2 className="w-6 h-6 text-[var(--sm-forest)]" />
          </div>
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--sm-sage)]">
              Day-1 Assessment Complete · Signature Minds
            </div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--sm-ink)] leading-tight text-balance">
              Today’s session is done. Nice work.
            </h1>
            <p className="text-sm sm:text-base text-[var(--sm-ink-secondary)] leading-relaxed max-w-3xl">
              Your answers have been packaged for Dr. Daniel M. Ferguson’s review. Scores are not shown here on purpose, so tomorrow’s follow-up stays fair.
            </p>
          </div>
        </div>

        {/* Cloud Synchronization Status Strip */}
        <div className="pt-4 border-t border-[var(--sm-border)]/80">
          {syncStatus === "syncing" && (
            <div className="flex items-center gap-2.5 text-sm text-[var(--sm-ink-secondary)]">
              <RefreshCw className="w-4 h-4 animate-spin text-[var(--sm-forest)]" />
              <span>Saving your session to the Signature Minds archive. Please keep this page open while this finishes.</span>
            </div>
          )}

          {syncStatus === "synced" && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm font-medium text-[var(--sm-sage)]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  Archive Confirmed — Both session files were delivered safely to the Signature Minds vault.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink-secondary)] hover:text-[var(--sm-ink)] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Personal Copy (JSON)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink-secondary)] hover:text-[var(--sm-ink)] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Personal Copy (CSV)
                </button>
              </div>
            </div>
          )}

          {syncStatus === "suppressed_synthetic" && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--sm-ochre)]">
              <span>
                Synthetic simulation dataset active ({payload.meta.synthetic_phenotype}) — automatic
                DataPipe upload is suppressed to keep production Google Drive clean.
              </span>
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--sm-ochre)]/50 bg-[var(--sm-canvas)] text-[var(--sm-ochre)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Synthetic CSV
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Quota & Ad-Blocker Resilience Hero Card (Elevated Automatically When Blocked/Offline) */}
      {syncStatus === "blocked_fallback" && (
        <section className="rounded-xl border-2 border-[var(--sm-terracotta)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3.5">
            <AlertTriangle className="w-6 h-6 text-[var(--sm-terracotta)] shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h2 className="font-editorial text-2xl font-semibold text-[var(--sm-terracotta)]">
                Save Your 2 Results Files Directly
              </h2>
              <p className="text-sm text-[var(--sm-ink)] leading-relaxed">
                Your browser&apos;s privacy shield, ad-blocker, or network firewall prevented automatic
                background upload. Nothing was lost — please download both compact files below and
                send them directly to Signature Minds.
              </p>
              {syncError && (
                <p className="text-xs font-mono text-[var(--sm-ink-secondary)]">{syncError}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 cursor-pointer"
            >
              <FileJson className="w-4 h-4" />
              1. Download Master JSON ({(byteStats.wireJsonBytes / 1024).toFixed(1)} KB)
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold bg-[var(--sm-ochre)] text-[#F9F6EE] hover:opacity-90 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              2. Download Tidy Trials CSV ({(byteStats.csvBytes / 1024).toFixed(1)} KB)
            </button>
            <button
              type="button"
              onClick={runSequentialSync}
              className="inline-flex items-center gap-1.5 px-4 py-3 rounded-lg text-sm font-medium border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink)] hover:bg-[var(--sm-muted)] cursor-pointer"
            >
              <CloudUpload className="w-4 h-4" />
              Retry Cloud Upload
            </button>
          </div>
        </section>
      )}

      {/* Day-2 Checksummed Return Link & Resume Code */}
      <section className="rounded-xl border border-[var(--sm-border)] bg-[var(--sm-card)] p-6 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-editorial text-xl font-semibold text-[var(--sm-ink)] flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[var(--sm-forest)]" />
              Your link for tomorrow’s follow-up (about 6 minutes)
            </h2>
            <p className="text-sm text-[var(--sm-ink-secondary)]">
              Tomorrow, about 24 hours from now and after a full night of sleep, open this link to do a short follow-up of about 6 minutes. Add it to your calendar now so you do not have to remember it. If the link does not work, paste your backup code on the first screen.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  try {
                    const pad = (n: number) => String(n).padStart(2, "0");
                    const fmt = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
                    const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
                    const end = new Date(start.getTime() + 15 * 60 * 1000);
                    const fold = (line: string) => line.match(/.{1,70}/g)?.join("\r\n ") ?? line;
                    const ics = [
                      "BEGIN:VCALENDAR",
                      "VERSION:2.0",
                      "PRODID:-//Signature Minds//Day 2 Reminder//EN",
                      "BEGIN:VEVENT",
                      `UID:sm-day2-${Date.now()}@signatureminds`,
                      `DTSTAMP:${fmt(new Date())}`,
                      `DTSTART:${fmt(start)}`,
                      `DTEND:${fmt(end)}`,
                      "SUMMARY:Signature Minds - your 6-minute Day 2 follow-up",
                      fold(`DESCRIPTION:Open this link to start your Day 2 follow-up: ${returnLink}\\nBackup code if the link is lost: ${returnToken}`),
                      fold(`URL:${returnLink}`),
                      "BEGIN:VALARM",
                      "TRIGGER:-PT60M",
                      "ACTION:DISPLAY",
                      "DESCRIPTION:Your Day 2 follow-up starts in 1 hour",
                      "END:VALARM",
                      "BEGIN:VALARM",
                      "TRIGGER:PT0M",
                      "ACTION:DISPLAY",
                      "DESCRIPTION:Time for your Day 2 follow-up",
                      "END:VALARM",
                      "END:VEVENT",
                      "END:VCALENDAR",
                    ].join("\r\n");
                    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "signature-minds-day2-reminder.ics";
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  } catch {
                    // Download blocked: the link and backup code below still work.
                  }
                }}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 cursor-pointer"
              >
                Add tomorrow’s follow-up to my calendar
              </button>
              <button
                type="button"
                onClick={() => safeCopy(returnLink, "link")}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold border border-[var(--sm-border)] bg-[var(--sm-card)] text-[var(--sm-ink)]"
              >
                <Copy className="w-4 h-4" />
                {copiedType === "link" ? "Copied. Paste it into a text or email to yourself" : "Copy return link to text / email myself"}
              </button>
            </div>
          </div>

          {onJumpToStage && coachMode && (
            <button
              type="button"
              onClick={() => onJumpToStage(10)}
              className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink)] hover:bg-[var(--sm-muted)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Preview Stage 10 Vault
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--sm-ink)]">Your link</span>
              <button
                type="button"
                onClick={() => safeCopy(returnLink, "link")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                {copiedType === "link" ? "Copied Link" : "Copy Link"}
              </button>
            </div>
            <div className="font-mono text-xs text-[var(--sm-ink-secondary)] break-all select-all">
              {returnLink}
            </div>
          </div>

          <div className="p-4 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--sm-ink)]">
                Backup code
              </span>
              <button
                type="button"
                onClick={() => safeCopy(returnToken, "code")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-[var(--sm-forest)] text-[var(--sm-accent-ink)] hover:opacity-90 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                {copiedType === "code" ? "Copied Code" : "Copy Code"}
              </button>
            </div>
            <div className="font-mono text-xs text-[var(--sm-ink)] break-all select-all">
              {returnToken}
            </div>
          </div>
        </div>
      </section>

      {/* COACH MODE ONLY: Collapsible Clinician Telemetry & ISO Motor Inspector */}
      {coachMode && (
        <section className="rounded-xl border border-[var(--sm-ochre)]/50 bg-[var(--sm-card)] overflow-hidden">
          <button
            type="button"
            onClick={() => setInspectorOpen((o) => !o)}
            className="w-full px-6 py-4 flex items-center justify-between gap-4 bg-[var(--sm-muted)]/70 hover:bg-[var(--sm-muted)] transition-colors text-left cursor-pointer"
          >
            <div>
              <div className="text-xs font-semibold text-[var(--sm-ochre)]">
                Coach Sandbox Only · Hidden in Clean Client View
              </div>
              <div className="font-editorial text-lg font-semibold text-[var(--sm-ink)]">
                Clinician Telemetry &amp; ISO Motor Inspector
              </div>
            </div>
            {inspectorOpen ? (
              <ChevronUp className="w-5 h-5 text-[var(--sm-ink-secondary)]" />
            ) : (
              <ChevronDown className="w-5 h-5 text-[var(--sm-ink-secondary)]" />
            )}
          </button>

          {inspectorOpen && (
            <div className="p-6 space-y-6">
              {/* Row 1: Hardware, Audio & Payload Budget */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                <div className="p-3.5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)]">
                  <div className="text-[11px] text-[var(--sm-ink-secondary)]">Measured FPS</div>
                  <div className="font-mono tabular-nums text-lg font-semibold text-[var(--sm-ink)] mt-0.5">
                    {mb.measured_fps !== null ? `${mb.measured_fps} Hz` : "—"}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[var(--sm-ink-secondary)]">
                    {mb.median_frame_ms !== null ? `${mb.median_frame_ms} ms/f` : "Not sampled"}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)]">
                  <div className="text-[11px] text-[var(--sm-ink-secondary)]">IFFT |Im| Max Err</div>
                  <div className="font-mono tabular-nums text-lg font-semibold text-[var(--sm-ink)] mt-0.5">
                    {payload.meta.ifft_imag_max_err !== null
                      ? payload.meta.ifft_imag_max_err.toExponential(2)
                      : "—"}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[var(--sm-ink-secondary)]">
                    Hermitian verify
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)]">
                  <div className="text-[11px] text-[var(--sm-ink-secondary)]">Pink Buffer Dur</div>
                  <div className="font-mono tabular-nums text-lg font-semibold text-[var(--sm-ink)] mt-0.5">
                    {payload.meta.pink_buffer_duration_sec !== null
                      ? `${payload.meta.pink_buffer_duration_sec}s`
                      : "—"}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[var(--sm-ink-secondary)]">
                    SR {payload.meta.audio_sample_rate ?? "—"} Hz
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)]">
                  <div className="text-[11px] text-[var(--sm-ink-secondary)]">Typing Gross / Net</div>
                  <div className="font-mono tabular-nums text-lg font-semibold text-[var(--sm-ink)] mt-0.5">
                    {mb.typing_gross_wpm ?? "—"} / {mb.typing_net_wpm ?? "—"}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[var(--sm-ink-secondary)]">
                    WPM · Acc {mb.typing_accuracy_pct ?? "—"}%
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)]">
                  <div className="text-[11px] text-[var(--sm-ink-secondary)]">Sparse Wire JSON</div>
                  <div
                    className={`font-mono tabular-nums text-lg font-semibold mt-0.5 ${
                      byteStats.wireJsonBytes < 350_000
                        ? "text-[var(--sm-sage)]"
                        : "text-[var(--sm-ochre)]"
                    }`}
                  >
                    {(byteStats.wireJsonBytes / 1024).toFixed(1)} KB
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[var(--sm-ink-secondary)]">
                    {payload.trials.length} rows (&lt;350 KB goal)
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)]">
                  <div className="text-[11px] text-[var(--sm-ink-secondary)]">Tidy CSV Size</div>
                  <div className="font-mono tabular-nums text-lg font-semibold text-[var(--sm-ink)] mt-0.5">
                    {(byteStats.csvBytes / 1024).toFixed(1)} KB
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[var(--sm-ink-secondary)]">
                    92 cols (86 + 6 cov)
                  </div>
                </div>
              </div>

              {/* Row 2: ISO 9241-411 Fitts Motor Decomposition */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-editorial text-base font-semibold text-[var(--sm-ink)]">
                    ISO 9241-411 2×2 Factorial Fitts Kinematics
                  </h3>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-mono tabular-nums text-[var(--sm-ink-secondary)]">
                    <span>
                      TP_nominal:{" "}
                      <strong className="text-[var(--sm-ink)]">
                        {mb.fitts_nominal_tp_bps ?? "—"} bps
                      </strong>
                    </span>
                    <span>
                      TP_e,ISO:{" "}
                      <strong className="text-[var(--sm-forest)]">
                        {mb.fitts_iso_tp_1d_bps ?? "—"} bps
                      </strong>
                    </span>
                    <span>
                      Mean Undershoot ē_x:{" "}
                      <strong className="text-[var(--sm-ink)]">
                        {mb.mean_undershoot_bias_px !== null
                          ? `${mb.mean_undershoot_bias_px} px`
                          : "—"}
                      </strong>
                    </span>
                    <span>
                      baseline_md_over_d:{" "}
                      <strong className="text-[var(--sm-ink)]">
                        {mb.baseline_md_over_d ?? "—"}
                      </strong>
                    </span>
                    <span>
                      OLS a/b:{" "}
                      <strong className="text-[var(--sm-ink)]">
                        {mb.fitts_intercept_a_ms ?? "—"} ms / {mb.fitts_slope_b_ms_bit ?? "—"} ms/bit
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-lg border border-[var(--sm-border)]">
                  <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                    <thead>
                      <tr className="bg-[var(--sm-muted)] text-[var(--sm-ink-secondary)] border-b border-[var(--sm-border)]">
                        <th className="py-2.5 px-3.5 font-semibold">Cell (D, W)</th>
                        <th className="py-2.5 px-3.5 font-semibold">Effective W_e,1D (px)</th>
                        <th className="py-2.5 px-3.5 font-semibold">2D Scatter σ_2D (px)</th>
                        <th className="py-2.5 px-3.5 font-semibold">Undershoot Bias ē_x (px)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--sm-border)]/70 bg-[var(--sm-canvas)]">
                      {FITTS_CELLS.map((cell, idx) => (
                        <tr key={cell.cellIndex}>
                          <td className="py-2 px-3.5 text-[var(--sm-ink)] font-medium">
                            {cell.label}
                          </td>
                          <td className="py-2 px-3.5 text-[var(--sm-ink)]">
                            {mb.cell_we_1d_px[idx] !== undefined ? mb.cell_we_1d_px[idx].toFixed(2) : "—"}
                          </td>
                          <td className="py-2 px-3.5 text-[var(--sm-ink)]">
                            {mb.cell_sigma_2d_px[idx] !== undefined
                              ? mb.cell_sigma_2d_px[idx].toFixed(2)
                              : "—"}
                          </td>
                          <td className="py-2 px-3.5 text-[var(--sm-ink)]">
                            {mb.cell_undershoot_bias_px[idx] !== undefined
                              ? `${mb.cell_undershoot_bias_px[idx] > 0 ? "+" : ""}${mb.cell_undershoot_bias_px[idx].toFixed(2)}`
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Row 3: Tableau-Clean Tidy CSV Preview & Direct Actions */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-editorial text-base font-semibold text-[var(--sm-ink)]">
                    Tableau-Clean Tidy CSV Preview (Formula-Safe &amp; Finite-Checked)
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadJson}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink)] hover:bg-[var(--sm-muted)] cursor-pointer"
                    >
                      <FileJson className="w-3.5 h-3.5" />
                      Download Pretty JSON
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-[var(--sm-border)] bg-[var(--sm-canvas)] text-[var(--sm-ink)] hover:bg-[var(--sm-muted)] cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Download Tidy CSV
                    </button>
                  </div>
                </div>
                <pre className="max-h-64 overflow-auto rounded-lg border border-[var(--sm-border)] bg-[var(--sm-canvas)] p-3.5 text-[11px] font-mono leading-relaxed text-[var(--sm-ink-secondary)] whitespace-pre">
                  {csvPreviewText || "No trial rows recorded yet."}
                </pre>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
