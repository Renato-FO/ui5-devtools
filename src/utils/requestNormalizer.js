import { parseBatchRequest, parseBatchResponse } from "./batchParser.js";

const registeredParsers = {
  parseBatchRequest,
  parseBatchResponse,
};

function generateId() {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function registerBatchParsers({
  parseBatchRequest = null,
  parseBatchResponse = null,
} = {}) {
  registeredParsers.parseBatchRequest =
    typeof parseBatchRequest === "function" ? parseBatchRequest : null;
  registeredParsers.parseBatchResponse =
    typeof parseBatchResponse === "function" ? parseBatchResponse : null;
}

export function normalizeHeaders(headers) {
  if (!headers) return [];

  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    const out = [];
    headers.forEach((value, name) => {
      out.push({ name: String(name), value: String(value) });
    });
    return out;
  }

  if (Array.isArray(headers)) {
    return headers
      .filter((h) => h && (h.name != null || h.key != null))
      .map((h) => ({
        name: String(h.name ?? h.key ?? ""),
        value: String(h.value ?? ""),
      }));
  }

  if (typeof headers === "object") {
    return Object.entries(headers).map(([name, value]) => ({
      name: String(name),
      value: String(value ?? ""),
    }));
  }

  return [];
}

function findHeaderValue(headers, headerName) {
  const target = headerName.toLowerCase();
  const found = headers.find((h) => h.name.toLowerCase() === target);
  return found ? found.value : "";
}

export function tryParseJson(value) {
  if (value == null) return null;
  if (typeof value === "object") return value;
  if (typeof value !== "string") return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

export function inferServiceRoot(url) {
  if (!url || typeof url !== "string") return "";

  const clean = url.split("#")[0].split("?")[0].replace(/\/+$/, "");
  if (!clean) return "";

  if (/\/\$batch$/i.test(clean)) {
    return clean.slice(0, -"/\$batch".length);
  }
  if (/\/\$metadata$/i.test(clean)) {
    return clean.slice(0, -"/\$metadata".length);
  }

  const withoutSpecial = clean.replace(/\/\$(value|count|ref)$/i, "");

  try {
    const parsed = new URL(withoutSpecial);
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length > 0) {
      segments.pop();
    }
    parsed.pathname = segments.length > 0 ? `/${segments.join("/")}` : "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    const lastSlash = withoutSpecial.lastIndexOf("/");
    if (lastSlash > 0) {
      return withoutSpecial.slice(0, lastSlash);
    }
    return "";
  }
}

export function resolveRequestUrl(url, baseUrl = "") {
  const target = String(url ?? "").trim();
  if (!target) return String(baseUrl || "");

  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(target)) {
    return target;
  }

  const base = String(baseUrl ?? "").trim();
  if (!base) return target;

  try {
    if (target.startsWith("/")) {
      return new URL(target, base).toString();
    }
    const baseWithSlash = base.endsWith("/") ? base : `${base}/`;
    return new URL(target, baseWithSlash).toString();
  } catch {
    if (target.startsWith("/")) {
      const originMatch = base.match(/^([a-zA-Z][a-zA-Z\d+\-.]*:\/\/[^/]+)/);
      return originMatch ? `${originMatch[1]}${target}` : target;
    }
    const cleanBase = base.replace(/\/+$/, "");
    const cleanTarget = target.replace(/^\.\//, "");
    return `${cleanBase}/${cleanTarget}`;
  }
}

function getRequestName(urlString, isBatch = false) {
  if (!urlString || typeof urlString !== "string") {
    return isBatch ? "BATCH - Request" : "Request";
  }

  try {
    let path = urlString.split("#")[0].split("?")[0];
    path = path.split("(")[0];

    if (isBatch || path.toLowerCase().includes("$batch")) {
      const parts = path.split("/").filter(Boolean);
      const batchIdx = parts.findIndex((p) => p.toLowerCase() === "$batch");
      const serviceName = batchIdx > 0 ? parts[batchIdx - 1] : "Request";
      return `BATCH - ${serviceName}`;
    }

    const clean = path.replace(/\/+$/, "");
    const lastSegment = clean.substring(clean.lastIndexOf("/") + 1);
    return lastSegment || urlString;
  } catch {
    return urlString;
  }
}

function extractBodyRaw(rawBody) {
  if (rawBody == null) return null;
  if (typeof rawBody === "string") return rawBody;
  if (typeof rawBody === "object") {
    if (typeof rawBody.text === "string") return rawBody.text;
    try {
      return JSON.stringify(rawBody);
    } catch {
      return String(rawBody);
    }
  }
  return String(rawBody);
}

export function normalizeSubRequest(subReq = {}, subRes = {}, parentReq = {}, index = 0) {
  const url = String(subReq?.url ?? "");
  const method = String(subReq?.method ?? "GET").toUpperCase();
  const baseForSub =
    parentReq?.serviceRoot || parentReq?.resolvedUrl || parentReq?.url || "";
  const resolvedUrl = resolveRequestUrl(url, baseForSub);
  const serviceRoot = parentReq?.serviceRoot || inferServiceRoot(resolvedUrl);

  const requestHeaders = normalizeHeaders(
    subReq?.headers ?? subReq?.requestHeaders
  );
  const responseHeaders = normalizeHeaders(
    subRes?.headers ?? subRes?.responseHeaders
  );
  const mimeType =
    subRes?.mimeType ||
    findHeaderValue(responseHeaders, "content-type") ||
    "";

  const requestBodyRaw = extractBodyRaw(
    subReq?.bodyRaw ??
      subReq?.requestBodyRaw ??
      subReq?.body ??
      subReq?.rawPart ??
      null
  );
  const requestBodyJson =
    subReq?.bodyJson !== undefined
      ? subReq.bodyJson
      : subReq?.requestBodyJson !== undefined
        ? subReq.requestBodyJson
        : tryParseJson(requestBodyRaw);

  let responseBodyRaw = null;
  if (subRes?.bodyRaw !== undefined) {
    responseBodyRaw = extractBodyRaw(subRes.bodyRaw);
  } else if (subRes?.responseBodyRaw !== undefined) {
    responseBodyRaw = extractBodyRaw(subRes.responseBodyRaw);
  } else if (subRes?.body !== undefined && subRes?.body !== null) {
    responseBodyRaw = extractBodyRaw(subRes.body);
  } else if (subRes?.responseBody !== undefined) {
    responseBodyRaw = extractBodyRaw(subRes.responseBody);
  }

  const responseBodyJson =
    subRes?.bodyJson !== undefined
      ? subRes.bodyJson
      : subRes?.responseBodyJson !== undefined
        ? subRes.responseBodyJson
        : subRes?.body && typeof subRes.body === "object"
          ? subRes.body
          : tryParseJson(responseBodyRaw);

  const parentId = parentReq?.id ?? null;

  return {
    id: subReq?.id || `${parentId || "batch"}-${index}`,
    tabId: parentReq?.tabId ?? null,
    timestamp: parentReq?.timestamp ?? Date.now(),
    durationMs:
      typeof subRes?.durationMs === "number" ? subRes.durationMs : null,
    method,
    url,
    resolvedUrl,
    serviceRoot,
    name: getRequestName(url, false),
    subtitle: url,
    status: Number(subRes?.status ?? 0),
    statusText: String(subRes?.statusText ?? ""),
    mimeType,
    requestHeaders,
    responseHeaders,
    requestBodyRaw,
    requestBodyJson,
    responseBodyRaw,
    responseBodyJson,
    isBatch: false,
    isSubRequest: true,
    parentId,
    changesetId: subReq?.changesetId ?? subRes?.changesetId ?? null,
    contentId: subReq?.contentId ?? subRes?.contentId ?? null,
    isReplayed: Boolean(parentReq?.isReplayed),
    isMocked: Boolean(subRes?.isMocked ?? parentReq?.isMocked),
    mockRuleId: subRes?.mockRuleId ?? parentReq?.mockRuleId ?? null,
    children: [],
  };
}

function normalizeBatchContentId(val) {
  if (val == null) return null;
  let str = String(val).replace(/[\r\n]+/g, "").trim();
  if (!str) return null;
  if (str.startsWith("<") && str.endsWith(">") && str.length >= 2) {
    str = str.slice(1, -1).trim();
  }
  return str || null;
}

function isAtomicChangesetErrorResponse(
  res,
  resIdx,
  usedResIndices,
  resParts,
  resCsGroupIds
) {
  if (!res) return false;
  const status = Number(res.status ?? 0);
  const isError =
    status >= 400 ||
    (status === 0 &&
      (Boolean(res.bodyJson?.error) ||
        (typeof res.bodyRaw === "string" && res.bodyRaw.trim() !== "")));
  if (!isError) return false;
  const candGroupId =
    resIdx >= 0 && resIdx < resCsGroupIds.length ? resCsGroupIds[resIdx] : null;
  if (candGroupId !== null) {
    const hasUnusedInSameResCs = resParts.some(
      (_, rIdx) =>
        !usedResIndices.has(rIdx) && resCsGroupIds[rIdx] === candGroupId
    );
    if (hasUnusedInSameResCs) return false;
  }
  return true;
}

function pairBatchParts(reqParts, resParts) {
  const pairedResponses = new Array(reqParts.length).fill(null);
  const pairedResIndices = new Array(reqParts.length).fill(-1);
  const usedResIndices = new Set();

  const csGroupIds = new Array(reqParts.length).fill(null);
  let currentCs = null;
  let currentGroup = -1;
  for (let i = 0; i < reqParts.length; i++) {
    const cs = reqParts[i]?.changesetId || null;
    if (!cs) {
      currentCs = null;
    } else {
      if (cs !== currentCs) {
        currentCs = cs;
        currentGroup += 1;
      }
      csGroupIds[i] = currentGroup;
    }
  }

  const resCsGroupIds = new Array(resParts.length).fill(null);
  let currentResCs = null;
  let currentResGroup = -1;
  for (let i = 0; i < resParts.length; i++) {
    const cs = resParts[i]?.changesetId || null;
    if (!cs) {
      currentResCs = null;
    } else {
      if (cs !== currentResCs) {
        currentResCs = cs;
        currentResGroup += 1;
      }
      resCsGroupIds[i] = currentResGroup;
    }
  }

  // Pass 1: Match Content-ID-tagged requests first so untagged requests never steal tagged responses
  for (let idx = 0; idx < reqParts.length; idx++) {
    const reqCid = normalizeBatchContentId(reqParts[idx]?.contentId);
    if (reqCid === null) continue;

    if (
      resParts[idx] &&
      !usedResIndices.has(idx) &&
      normalizeBatchContentId(resParts[idx]?.contentId) === reqCid
    ) {
      usedResIndices.add(idx);
      pairedResponses[idx] = resParts[idx];
      pairedResIndices[idx] = idx;
    } else {
      const matchIdx = resParts.findIndex(
        (r, rIdx) =>
          !usedResIndices.has(rIdx) &&
          normalizeBatchContentId(r?.contentId) === reqCid
      );
      if (matchIdx >= 0) {
        usedResIndices.add(matchIdx);
        pairedResponses[idx] = resParts[matchIdx];
        pairedResIndices[idx] = matchIdx;
      }
    }
  }

  // Pass 1b: Propagate atomic changeset errors from Pass 1 across each contiguous changeset group
  const groupErrorFromPass1 = new Map();
  for (let idx = 0; idx < reqParts.length; idx++) {
    const gid = csGroupIds[idx];
    if (gid === null || groupErrorFromPass1.has(gid)) continue;
    if (
      isAtomicChangesetErrorResponse(
        pairedResponses[idx],
        pairedResIndices[idx],
        usedResIndices,
        resParts,
        resCsGroupIds
      )
    ) {
      groupErrorFromPass1.set(gid, {
        res: pairedResponses[idx],
        resIdx: pairedResIndices[idx],
      });
    }
  }
  for (let idx = 0; idx < reqParts.length; idx++) {
    if (pairedResponses[idx] === null && csGroupIds[idx] !== null) {
      const errEntry = groupErrorFromPass1.get(csGroupIds[idx]);
      if (errEntry) {
        pairedResponses[idx] = errEntry.res;
        pairedResIndices[idx] = errEntry.resIdx;
      }
    }
  }

  // Pass 2: Pair remaining requests in order with unused responses, respecting atomic changeset errors
  let nextResIdx = 0;
  const findNextUnusedRes = (preferUntagged = true) => {
    if (preferUntagged) {
      for (let r = nextResIdx; r < resParts.length; r++) {
        if (
          !usedResIndices.has(r) &&
          normalizeBatchContentId(resParts[r]?.contentId) === null
        ) {
          return r;
        }
      }
    }
    for (let r = nextResIdx; r < resParts.length; r++) {
      if (!usedResIndices.has(r)) {
        return r;
      }
    }
    return -1;
  };

  for (let idx = 0; idx < reqParts.length; idx++) {
    if (pairedResponses[idx] !== null) continue;

    const gid = csGroupIds[idx];
    if (gid !== null) {
      let csErrorRes = null;
      let csErrorResIdx = -1;
      for (let k = 0; k < reqParts.length; k++) {
        if (csGroupIds[k] !== gid) continue;
        const candidate = pairedResponses[k];
        if (
          isAtomicChangesetErrorResponse(
            candidate,
            pairedResIndices[k],
            usedResIndices,
            resParts,
            resCsGroupIds
          )
        ) {
          csErrorRes = candidate;
          csErrorResIdx = pairedResIndices[k];
          break;
        }
      }
      if (csErrorRes) {
        pairedResponses[idx] = csErrorRes;
        pairedResIndices[idx] = csErrorResIdx;
        continue;
      }
    }

    let chosenIdx = findNextUnusedRes(true);
    if (chosenIdx < 0) chosenIdx = findNextUnusedRes(false);

    if (chosenIdx >= 0) {
      usedResIndices.add(chosenIdx);
      pairedResponses[idx] = resParts[chosenIdx];
      pairedResIndices[idx] = chosenIdx;
      while (nextResIdx < resParts.length && usedResIndices.has(nextResIdx)) {
        nextResIdx += 1;
      }
    }
  }

  // Pass 3: Propagate atomic changeset errors & handle single-response batch fallback
  for (let idx = 0; idx < reqParts.length; idx++) {
    if (pairedResponses[idx] !== null) continue;
    const gid = csGroupIds[idx];
    if (gid !== null) {
      for (let k = 0; k < reqParts.length; k++) {
        if (
          csGroupIds[k] === gid &&
          isAtomicChangesetErrorResponse(
            pairedResponses[k],
            pairedResIndices[k],
            usedResIndices,
            resParts,
            resCsGroupIds
          )
        ) {
          pairedResponses[idx] = pairedResponses[k];
          pairedResIndices[idx] = pairedResIndices[k];
          break;
        }
      }
    }
    if (pairedResponses[idx] === null) {
      if (resParts.length === 1 && reqParts.length > 1) {
        pairedResponses[idx] = resParts[0];
      } else {
        pairedResponses[idx] = {};
      }
    }
  }

  return pairedResponses;
}

export function normalizeRequest(raw = {}, options = {}) {
  const id = raw?.id || generateId();
  const url = String(raw?.url ?? "");
  const method = String(raw?.method ?? "GET").toUpperCase();
  const resolvedUrl =
    raw?.resolvedUrl || resolveRequestUrl(url, options.baseUrl || "");
  const serviceRoot =
    raw?.serviceRoot || inferServiceRoot(resolvedUrl || url);

  const requestHeaders = normalizeHeaders(raw?.requestHeaders);
  const responseHeaders = normalizeHeaders(raw?.responseHeaders);

  const reqContentType = findHeaderValue(requestHeaders, "content-type");
  const resContentType = findHeaderValue(responseHeaders, "content-type");
  const mimeType = raw?.mimeType || resContentType || "";

  const requestBodyRaw = extractBodyRaw(
    raw?.requestBodyRaw !== undefined ? raw.requestBodyRaw : raw?.payload
  );
  const responseBodyRaw = extractBodyRaw(
    raw?.responseBodyRaw !== undefined
      ? raw.responseBodyRaw
      : raw?.responseBody
  );

  const requestBodyJson =
    raw?.requestBodyJson !== undefined
      ? raw.requestBodyJson
      : tryParseJson(requestBodyRaw);
  const responseBodyJson =
    raw?.responseBodyJson !== undefined
      ? raw.responseBodyJson
      : tryParseJson(responseBodyRaw);

  const urlPath = url.split("#")[0].split("?")[0].toLowerCase();
  const isBatch = Boolean(
    raw?.isBatch ||
      urlPath.endsWith("/$batch") ||
      reqContentType.toLowerCase().includes("multipart/mixed") ||
      resContentType.toLowerCase().includes("multipart/mixed")
  );

  const normalized = {
    id,
    tabId: raw?.tabId ?? null,
    timestamp:
      typeof raw?.timestamp === "number" && Number.isFinite(raw.timestamp)
        ? raw.timestamp
        : Date.now(),
    durationMs:
      typeof raw?.durationMs === "number" && Number.isFinite(raw.durationMs)
        ? raw.durationMs
        : null,
    method,
    url,
    resolvedUrl,
    serviceRoot,
    name: raw?.name || getRequestName(url, isBatch),
    subtitle: raw?.subtitle || url,
    status: Number(raw?.status ?? 0),
    statusText: String(raw?.statusText ?? ""),
    mimeType,
    requestHeaders,
    responseHeaders,
    requestBodyRaw,
    requestBodyJson,
    responseBodyRaw,
    responseBodyJson,
    isBatch,
    isSubRequest: Boolean(raw?.isSubRequest),
    parentId: raw?.parentId ?? null,
    changesetId: raw?.changesetId ?? null,
    isReplayed: Boolean(raw?.isReplayed),
    isMocked: Boolean(raw?.isMocked),
    mockRuleId: raw?.mockRuleId ?? null,
    children: [],
  };

  if (Array.isArray(raw?.children) && raw.children.length > 0) {
    normalized.children = raw.children.map((child, idx) =>
      child && child.isSubRequest && child.parentId
        ? { ...child, parentId: id }
        : normalizeSubRequest(child, child, normalized, idx)
    );
    return normalized;
  }

  const parseReq =
    options.parseBatchRequest || registeredParsers.parseBatchRequest;
  const parseRes =
    options.parseBatchResponse || registeredParsers.parseBatchResponse;

  if (isBatch && typeof parseReq === "function" && requestBodyRaw) {
    try {
      const parsedReq = parseReq(requestBodyRaw, reqContentType);
      const reqParts = Array.isArray(parsedReq)
        ? parsedReq
        : Array.isArray(parsedReq?.parts)
          ? parsedReq.parts
          : [];

      let resParts = [];
      if (typeof parseRes === "function" && responseBodyRaw) {
        const parsedRes = parseRes(responseBodyRaw, resContentType);
        resParts = Array.isArray(parsedRes)
          ? parsedRes
          : Array.isArray(parsedRes?.parts)
            ? parsedRes.parts
            : [];
      }

      const pairedResponses = pairBatchParts(reqParts, resParts);
      normalized.children = reqParts.map((subReq, idx) =>
        normalizeSubRequest(subReq, pairedResponses[idx] || {}, normalized, idx)
      );
    } catch {
      normalized.children = [];
    }
  }

  return normalized;
}
