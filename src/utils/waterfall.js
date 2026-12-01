/**
 * Computes timeline / waterfall metrics for a list of normalized network requests.
 * Zero external dependencies.
 */

export function buildWaterfallData(requests = [], { slowThresholdMs = 1000 } = {}) {
  const valid = Array.isArray(requests)
    ? requests.filter((r) => r && typeof r.timestamp === "number" && Number.isFinite(r.timestamp))
    : [];

  if (valid.length === 0) {
    return {
      rows: [],
      minStartMs: 0,
      maxEndMs: 0,
      totalSpanMs: 0,
      summary: {
        totalRequests: 0,
        slowCount: 0,
        duplicateCount: 0,
        batchCount: 0,
        maxDurationMs: 0,
      },
    };
  }

  const sorted = [...valid].sort((a, b) => a.timestamp - b.timestamp);

  // Count occurrences of method + url to flag redundant/duplicate OData calls
  const signatureCounts = new Map();
  for (const req of sorted) {
    const sig = `${(req.method || "GET").toUpperCase()} ${req.url || ""}`;
    signatureCounts.set(sig, (signatureCounts.get(sig) || 0) + 1);
  }

  let minStartMs = sorted[0].timestamp;
  let maxEndMs = minStartMs;

  for (const req of sorted) {
    const dur =
      typeof req.durationMs === "number" && Number.isFinite(req.durationMs) && req.durationMs > 0
        ? req.durationMs
        : 0;
    const end = req.timestamp + dur;
    if (req.timestamp < minStartMs) minStartMs = req.timestamp;
    if (end > maxEndMs) maxEndMs = end;
  }

  const totalSpanMs = Math.max(1, maxEndMs - minStartMs);

  let slowCount = 0;
  let duplicateCount = 0;
  let batchCount = 0;
  let maxDurationMs = 0;

  const rows = sorted.map((req) => {
    const dur =
      typeof req.durationMs === "number" && Number.isFinite(req.durationMs) && req.durationMs >= 0
        ? req.durationMs
        : null;
    const effectiveDur = dur ?? 0;
    const offsetMs = Math.max(0, req.timestamp - minStartMs);
    const leftPct = Math.min(100, (offsetMs / totalSpanMs) * 100);
    const rawWidthPct = (effectiveDur / totalSpanMs) * 100;
    const widthPct = Math.max(0.6, Math.min(100 - leftPct, rawWidthPct));

    const sig = `${(req.method || "GET").toUpperCase()} ${req.url || ""}`;
    const isDuplicate = (signatureCounts.get(sig) || 0) > 1;
    const isSlow = dur !== null && dur >= slowThresholdMs;

    if (isSlow) slowCount += 1;
    if (isDuplicate) duplicateCount += 1;
    if (req.isBatch) batchCount += 1;
    if (effectiveDur > maxDurationMs) maxDurationMs = effectiveDur;

    return {
      id: req.id,
      method: (req.method || "GET").toUpperCase(),
      url: req.url || "",
      shortName: req.shortName || req.url || "(request)",
      status: req.status ?? 0,
      isBatch: Boolean(req.isBatch),
      isMocked: Boolean(req.isMocked),
      timestamp: req.timestamp,
      offsetMs,
      durationMs: dur,
      leftPct,
      widthPct,
      isSlow,
      isDuplicate,
    };
  });

  return {
    rows,
    minStartMs,
    maxEndMs,
    totalSpanMs,
    summary: {
      totalRequests: rows.length,
      slowCount,
      duplicateCount,
      batchCount,
      maxDurationMs,
    },
  };
}
