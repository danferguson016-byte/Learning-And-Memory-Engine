import {
  CSV_TRIAL_COLUMNS,
  type MasterTelemetryPayload,
  type TrialRecord,
} from "../types/telemetry";

export const DATAPIPE_ENDPOINT = "https://pipe.jspsych.org/api/data/";
export const MAX_WIRE_JSON_BYTES = 950_000;

/**
 * Strips null, undefined, and empty string keys from a trial row before JSON serialization,
 * keeping full-battery payloads compact (~320 KB instead of 1.35 MB).
 */
export function compactTrialRow(row: TrialRecord): Partial<TrialRecord> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(row)) {
    if (val === null || val === undefined || val === "") continue;
    if (typeof val === "number" && !Number.isFinite(val)) continue;
    out[key] = val;
  }
  return out as Partial<TrialRecord>;
}

/**
 * Builds sparse master JSON: minified by default for localStorage and wire upload;
 * pretty-printed (`null, 2`) ONLY for local user downloads.
 */
export function buildCompactMasterJson(
  payload: MasterTelemetryPayload,
  pretty = false
): string {
  const compactPayload = {
    ...payload,
    trials: payload.trials.map(compactTrialRow),
  };
  return pretty ? JSON.stringify(compactPayload, null, 2) : JSON.stringify(compactPayload);
}

/**
 * Formats numbers safely for CSV output: emits "" for null/undefined/NaN/Infinity.
 */
export function finiteOrEmpty(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "";
  return String(n);
}

/**
 * Formula-injection safe CSV escaper:
 * - Strips CR/LF newlines
 * - Prefixes leading ^[=+\-@] with a single space to defeat Excel/Tableau formula injection
 * - Applies standard RFC-4180 quoting
 */
export function escapeCsvString(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (typeof raw === "number") return finiteOrEmpty(raw);
  if (typeof raw === "boolean") return raw ? "1" : "0";

  let s = String(raw).replace(/[\r\n]+/g, " ");
  if (/^[=+\-@]/.test(s)) {
    s = ` ${s}`;
  }
  if (/[",\t]/.test(s) || s.includes(",")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const DENORMALIZED_COVARIATE_COLUMNS = [
  "cov_typing_net_wpm",
  "cov_fitts_iso_tp",
  "cov_undershoot_px",
  "cov_baseline_md_over_d",
  "cov_measured_fps",
  "cov_hours_awake",
] as const;

/**
 * Projects every trial row across all frozen CSV_TRIAL_COLUMNS + 6 denormalized scalar covariates.
 */
export function serializeToTidyCSV(payload: MasterTelemetryPayload): string {
  const header = [...CSV_TRIAL_COLUMNS, ...DENORMALIZED_COVARIATE_COLUMNS].join(",");

  const covVals = [
    finiteOrEmpty(payload.motor_baseline.typing_net_wpm),
    finiteOrEmpty(payload.motor_baseline.fitts_iso_tp_1d_bps),
    finiteOrEmpty(payload.motor_baseline.mean_undershoot_bias_px),
    finiteOrEmpty(payload.motor_baseline.baseline_md_over_d),
    finiteOrEmpty(payload.motor_baseline.measured_fps),
    finiteOrEmpty(payload.intake.hours_awake_at_test),
  ];

  const lines: string[] = [header];

  for (const row of payload.trials) {
    const rec = row as unknown as Record<string, unknown>;
    const cells = CSV_TRIAL_COLUMNS.map((col) => escapeCsvString(rec[col]));
    lines.push([...cells, ...covVals].join(","));
  }

  return lines.join("\n");
}

export function getTelemetryByteSizes(payload: MasterTelemetryPayload): {
  wireJsonBytes: number;
  csvBytes: number;
  withinWireLimit: boolean;
} {
  const wireJson = buildCompactMasterJson(payload, false);
  const csv = serializeToTidyCSV(payload);
  const wireJsonBytes = new Blob([wireJson]).size;
  const csvBytes = new Blob([csv]).size;
  return {
    wireJsonBytes,
    csvBytes,
    withinWireLimit: wireJsonBytes < MAX_WIRE_JSON_BYTES,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function uploadToDataPipe(
  experimentId: string,
  filename: string,
  data: string
): Promise<{ ok: boolean; status: number; message: string }> {
  const cleanId = experimentId.trim();
  if (!cleanId) {
    return { ok: false, status: 0, message: "Missing DataPipe Experiment ID." };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 14000);

  try {
    const resp = await fetch(DATAPIPE_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "*/*",
      },
      body: JSON.stringify({
        experimentID: cleanId,
        filename,
        data,
      }),
      signal: controller.signal,
    });

    window.clearTimeout(timer);

    if (resp.ok) {
      return { ok: true, status: resp.status, message: `Uploaded ${filename}` };
    }
    const errText = await resp.text().catch(() => "");
    return {
      ok: false,
      status: resp.status,
      message: errText || `DataPipe HTTP ${resp.status}`,
    };
  } catch (err) {
    window.clearTimeout(timer);
    const msg =
      err instanceof Error && err.name === "AbortError"
        ? "Upload timed out after 14s (network or ad-blocker)."
        : err instanceof Error
          ? err.message
          : "Network request blocked or offline.";
    return { ok: false, status: 0, message: msg };
  }
}

export interface DataPipeSyncOutcome {
  ok: boolean;
  jsonFilename: string | null;
  csvFilename: string | null;
  wireJsonBytes: number;
  csvBytes: number;
  error?: string;
}

/**
 * Sequentially uploads anonymous `_master.json` -> 400ms -> `_trials.csv` to DataPipe.
 * Never embeds participant names or initials in filenames.
 */
export async function syncPayloadToDataPipe(
  payload: MasterTelemetryPayload,
  experimentId: string,
  slot: "day1" | "day2" = "day1"
): Promise<DataPipeSyncOutcome> {
  const safeUid = payload.meta.session_uid.replace(/[^a-zA-Z0-9_-]/g, "");
  const suffix = slot === "day2" ? "day2" : "day1";
  const targetJsonName = `${safeUid}_${suffix}_master.json`;
  const targetCsvName = `${safeUid}_${suffix}_trials.csv`;

  const wireJson = buildCompactMasterJson(payload, false);
  const csv = serializeToTidyCSV(payload);
  const wireJsonBytes = new Blob([wireJson]).size;
  const csvBytes = new Blob([csv]).size;

  if (wireJsonBytes >= MAX_WIRE_JSON_BYTES) {
    return {
      ok: false,
      jsonFilename: null,
      csvFilename: null,
      wireJsonBytes,
      csvBytes,
      error: `Payload size ${(wireJsonBytes / 1024).toFixed(1)} KB exceeds 950 KB DataPipe limit.`,
    };
  }

  const alreadyJson =
    slot === "day2" ? payload.sync_record.followupJsonFilename : payload.sync_record.jsonFilename;
  const alreadyCsv =
    slot === "day2" ? payload.sync_record.followupCsvFilename : payload.sync_record.csvFilename;

  let uploadedJsonName = alreadyJson;
  if (!uploadedJsonName) {
    const res1 = await uploadToDataPipe(experimentId, targetJsonName, wireJson);
    if (!res1.ok) {
      return {
        ok: false,
        jsonFilename: null,
        csvFilename: alreadyCsv,
        wireJsonBytes,
        csvBytes,
        error: res1.message,
      };
    }
    uploadedJsonName = targetJsonName;
    await sleep(400);
  }

  let uploadedCsvName = alreadyCsv;
  if (!uploadedCsvName) {
    const res2 = await uploadToDataPipe(experimentId, targetCsvName, csv);
    if (!res2.ok) {
      return {
        ok: false,
        jsonFilename: uploadedJsonName,
        csvFilename: null,
        wireJsonBytes,
        csvBytes,
        error: res2.message,
      };
    }
    uploadedCsvName = targetCsvName;
  }

  return {
    ok: true,
    jsonFilename: uploadedJsonName,
    csvFilename: uploadedCsvName,
    wireJsonBytes,
    csvBytes,
  };
}

export async function testDataPipePing(
  experimentId: string
): Promise<{ ok: boolean; message: string }> {
  const pingName = `sm_ping_${Date.now().toString(36)}.json`;
  const body = JSON.stringify({
    ping: true,
    instrument: "SignatureMinds_Gate6_V1",
    timestamp_iso: new Date().toISOString(),
  });
  const res = await uploadToDataPipe(experimentId, pingName, body);
  return {
    ok: res.ok,
    message: res.ok
      ? `Connected (${pingName} written to DataPipe / Google Drive)`
      : `Ping failed: ${res.message}`,
  };
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
