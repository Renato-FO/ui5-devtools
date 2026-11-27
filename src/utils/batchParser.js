import { normalizeHeaders, tryParseJson } from "./requestNormalizer.js";

const HTTP_METHODS = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "MERGE",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

const REQUEST_LINE_RE =
  /^(GET|POST|PUT|PATCH|MERGE|DELETE|HEAD|OPTIONS)\s+(.+?)(?:\s+(HTTP\/\d+(?:\.\d+)?))?\s*$/i;
const STATUS_LINE_RE = /^(HTTP\/\d+(?:\.\d+)?)\s+(\d{3})(?:\s+(.*))?$/i;

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeNewlines(text) {
  return String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function getContentTypeString(contentTypeHeader) {
  if (!contentTypeHeader) return "";
  if (typeof contentTypeHeader === "string") return contentTypeHeader;
  if (typeof contentTypeHeader === "object") {
    return String(contentTypeHeader.value ?? contentTypeHeader.contentType ?? "");
  }
  return String(contentTypeHeader);
}

export function extractBoundary(contentTypeHeader, bodyText = "") {
  const ct = getContentTypeString(contentTypeHeader);
  if (ct) {
    const match = ct.match(
      /(?:^|;)\s*boundary\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i
    );
    if (match) {
      return (match[1] ?? match[2] ?? match[3] ?? "").trim() || null;
    }
  }

  if (typeof bodyText === "string" && bodyText.trim()) {
    const normalized = normalizeNewlines(bodyText);
    const lines = normalized.split("\n");
    let closingCandidate = null;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("--") || line.length <= 2) continue;
      if (/\s/.test(line)) continue;
      if (line.endsWith("--") && line.length > 4) {
        if (!closingCandidate) {
          closingCandidate = line.slice(2, -2);
        }
        continue;
      }
      return line.slice(2);
    }
    if (closingCandidate) return closingCandidate;
  }

  return null;
}

function splitMultipartParts(text, boundary) {
  if (!text || !boundary) return [];

  const normalized = normalizeNewlines(text);
  const escaped = escapeRegExp(boundary);
  const delimiterRe = new RegExp(
    `(?:^|\\n)--${escaped}(--)?[ \\t]*(?=\\n|$)`,
    "g"
  );

  const parts = [];
  let started = false;
  let lastContentStart = 0;
  let match;

  while ((match = delimiterRe.exec(normalized)) !== null) {
    const isClosing = Boolean(match[1]);
    if (started) {
      let chunk = normalized.slice(lastContentStart, match.index);
      if (chunk.startsWith("\n")) {
        chunk = chunk.slice(1);
      }
      if (chunk.trim() !== "") {
        parts.push(chunk);
      }
    }
    if (isClosing) {
      started = false;
      break;
    }
    started = true;
    lastContentStart = delimiterRe.lastIndex;
    if (normalized[lastContentStart] === "\n") {
      lastContentStart += 1;
    }
  }

  if (started && lastContentStart < normalized.length) {
    let trailing = normalized.slice(lastContentStart);
    if (trailing.startsWith("\n")) {
      trailing = trailing.slice(1);
    }
    if (trailing.trim() !== "") {
      parts.push(trailing);
    }
  }

  return parts;
}

function parseHeaderLines(blockText) {
  const headers = [];
  if (!blockText) return headers;
  const lines = blockText.split("\n");
  for (const line of lines) {
    if (!line.trim()) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const name = line.slice(0, colonIdx).trim();
    const value = line.slice(colonIdx + 1).trim();
    if (name) {
      headers.push({ name, value });
    }
  }
  return headers;
}

function findHeader(headers, targetName) {
  const lower = targetName.toLowerCase();
  const hit = headers.find((h) => h.name.toLowerCase() === lower);
  return hit ? hit.value : "";
}

function normalizeContentId(val) {
  if (val == null) return null;
  let str = String(val).replace(/[\r\n]+/g, "").trim();
  if (!str) return null;
  if (str.startsWith("<") && str.endsWith(">") && str.length >= 2) {
    str = str.slice(1, -1).trim();
  }
  return str || null;
}

function isMimeEnvelopeBlock(firstLine, headers) {
  if (!firstLine) return false;
  if (REQUEST_LINE_RE.test(firstLine) || STATUS_LINE_RE.test(firstLine)) {
    return false;
  }
  if (headers.length === 0) return false;
  return headers.some((h) => {
    const lower = h.name.toLowerCase();
    return (
      lower === "content-type" ||
      lower === "content-transfer-encoding" ||
      lower === "content-id"
    );
  });
}

function separateMimeAndHttp(rawPart, mode) {
  const trimmed = normalizeNewlines(rawPart).replace(/^\n+/, "");
  if (!trimmed) {
    return {
      mimeHeaders: [],
      contentId: null,
      httpStartLine: "",
      httpHeaders: [],
      bodyRaw: "",
    };
  }

  const firstSep = trimmed.indexOf("\n\n");
  const firstBlock = firstSep >= 0 ? trimmed.slice(0, firstSep) : trimmed;
  const firstBlockLines = firstBlock.split("\n");
  const firstLine = (firstBlockLines[0] || "").trim();

  const startLineMatches =
    mode === "request"
      ? REQUEST_LINE_RE.test(firstLine)
      : STATUS_LINE_RE.test(firstLine);

  let mimeHeaders = [];
  let httpSection = trimmed;

  if (!startLineMatches) {
    const candidateHeaders = parseHeaderLines(firstBlock);
    if (isMimeEnvelopeBlock(firstLine, candidateHeaders)) {
      mimeHeaders = candidateHeaders;
      httpSection =
        firstSep >= 0 ? trimmed.slice(firstSep + 2).replace(/^\n+/, "") : "";
    }
  }

  const mimeContentId = findHeader(mimeHeaders, "content-id") || null;

  if (!httpSection) {
    return {
      mimeHeaders,
      contentId: mimeContentId,
      httpStartLine: "",
      httpHeaders: [],
      bodyRaw: "",
    };
  }

  const httpFirstLine = (httpSection.split("\n")[0] || "").trim();
  const httpStartMatches =
    mode === "request"
      ? REQUEST_LINE_RE.test(httpFirstLine)
      : STATUS_LINE_RE.test(httpFirstLine);

  if (mimeHeaders.length > 0 && !httpStartMatches) {
    return {
      mimeHeaders,
      contentId: mimeContentId,
      httpStartLine: "",
      httpHeaders: [],
      bodyRaw: httpSection.trim() === "" ? "" : httpSection,
    };
  }

  const secondSep = httpSection.indexOf("\n\n");
  const httpBlock =
    secondSep >= 0 ? httpSection.slice(0, secondSep) : httpSection;
  let bodyRaw = secondSep >= 0 ? httpSection.slice(secondSep + 2) : "";
  if (bodyRaw.trim() === "") {
    bodyRaw = "";
  }

  const httpLines = httpBlock.split("\n");
  const httpStartLine = (httpLines[0] || "").trim();
  const httpHeaders = parseHeaderLines(httpLines.slice(1).join("\n"));
  const innerContentId = findHeader(httpHeaders, "content-id") || null;

  return {
    mimeHeaders,
    contentId: mimeContentId ?? innerContentId,
    httpStartLine,
    httpHeaders,
    bodyRaw,
  };
}

function detectNestedChangeset(rawPart, parentBoundary) {
  const trimmed = normalizeNewlines(rawPart).replace(/^\n+/, "");
  const sep = trimmed.indexOf("\n\n");
  if (sep < 0) return null;

  const outerBlock = trimmed.slice(0, sep);
  const firstLine = (outerBlock.split("\n")[0] || "").trim();
  if (REQUEST_LINE_RE.test(firstLine) || STATUS_LINE_RE.test(firstLine)) {
    return null;
  }

  const outerHeaders = parseHeaderLines(outerBlock);
  const ct = findHeader(outerHeaders, "content-type");
  if (!/^multipart\/mixed\b/i.test(ct)) return null;

  const body = trimmed.slice(sep + 2);
  const nestedBoundary = extractBoundary(ct, body);
  if (!nestedBoundary || nestedBoundary === parentBoundary) return null;

  return {
    boundary: nestedBoundary,
    body,
  };
}

function collectSubParts(rawParts, parentBoundary, changesetId, mode, visitedBoundaries) {
  const collected = [];

  for (const rawPart of rawParts) {
    const nested = detectNestedChangeset(rawPart, parentBoundary);
    if (nested && !visitedBoundaries.has(nested.boundary)) {
      const nextVisited = new Set(visitedBoundaries);
      nextVisited.add(nested.boundary);
      const innerRawParts = splitMultipartParts(nested.body, nested.boundary);
      const innerParsed = collectSubParts(
        innerRawParts,
        nested.boundary,
        nested.boundary,
        mode,
        nextVisited
      );
      collected.push(...innerParsed);
      continue;
    }

    const { mimeHeaders, contentId, httpStartLine, httpHeaders, bodyRaw } =
      separateMimeAndHttp(rawPart, mode);

    if (mode === "request") {
      const reqMatch = httpStartLine.match(REQUEST_LINE_RE);
      const method = reqMatch ? reqMatch[1].toUpperCase() : "";
      const url = reqMatch ? reqMatch[2].trim() : "";
      const httpVersion = reqMatch && reqMatch[3] ? reqMatch[3].toUpperCase() : "HTTP/1.1";

      collected.push({
        index: 0,
        changesetId: changesetId ?? null,
        contentId: normalizeContentId(contentId),
        method,
        url,
        httpVersion,
        headers: httpHeaders,
        bodyRaw,
        bodyJson: tryParseJson(bodyRaw),
        rawPart,
      });
    } else {
      const resMatch = httpStartLine.match(STATUS_LINE_RE);
      const status = resMatch ? Number(resMatch[2]) : 0;
      const statusText = resMatch ? (resMatch[3] || "").trim() : "";

      let effectiveBody = bodyRaw;
      if (!resMatch) {
        if (mimeHeaders.length > 0) {
          effectiveBody = bodyRaw;
        } else if (!httpStartLine && rawPart.trim()) {
          effectiveBody = normalizeNewlines(rawPart).trim();
        } else if (httpStartLine) {
          effectiveBody = bodyRaw
            ? `${httpStartLine}\n${bodyRaw}`
            : normalizeNewlines(rawPart).trim();
        }
      }

      collected.push({
        index: 0,
        changesetId: changesetId ?? null,
        contentId: normalizeContentId(contentId),
        status,
        statusText,
        headers: resMatch ? httpHeaders : mimeHeaders,
        bodyRaw: effectiveBody,
        bodyJson: tryParseJson(effectiveBody),
        rawPart,
      });
    }
  }

  return collected;
}

export function parseBatchRequest(payloadText, contentTypeHeader = "") {
  if (typeof payloadText !== "string" || !payloadText.trim()) {
    const boundary = extractBoundary(contentTypeHeader, "");
    return { boundary, parts: [] };
  }

  const boundary = extractBoundary(contentTypeHeader, payloadText);
  if (!boundary) {
    return { boundary: null, parts: [] };
  }

  const rawParts = splitMultipartParts(payloadText, boundary);
  const visited = new Set([boundary]);
  const parts = collectSubParts(rawParts, boundary, null, "request", visited).map(
    (part, idx) => ({
      ...part,
      index: idx,
    })
  );

  return { boundary, parts };
}

export function parseBatchResponse(responseText, contentTypeHeader = "") {
  if (typeof responseText !== "string" || !responseText.trim()) {
    const boundary = extractBoundary(contentTypeHeader, "");
    return { boundary, parts: [] };
  }

  const boundary = extractBoundary(contentTypeHeader, responseText);
  if (!boundary) {
    return { boundary: null, parts: [] };
  }

  const rawParts = splitMultipartParts(responseText, boundary);
  const visited = new Set([boundary]);
  const parts = collectSubParts(rawParts, boundary, null, "response", visited).map(
    (part, idx) => ({
      ...part,
      index: idx,
    })
  );

  return { boundary, parts };
}

function serializeSubRequestPart(subReq = {}) {
  const rawMethod = String(subReq.method || "GET")
    .replace(/[\r\n]+/g, "")
    .trim()
    .toUpperCase();
  const method = HTTP_METHODS.has(rawMethod) ? rawMethod : rawMethod || "GET";
  const url = String(subReq.url || "/").replace(/[\r\n]+/g, "").trim() || "/";
  const httpVersion =
    String(subReq.httpVersion || "HTTP/1.1").replace(/[\r\n]+/g, "").trim() ||
    "HTTP/1.1";

  const lines = [
    "Content-Type: application/http",
    "Content-Transfer-Encoding: binary",
  ];

  const cleanContentId =
    subReq.contentId != null
      ? String(subReq.contentId).replace(/[\r\n]+/g, "").trim()
      : "";
  if (cleanContentId !== "") {
    lines.push(`Content-ID: ${cleanContentId}`);
  }

  lines.push("");
  lines.push(`${method} ${url} ${httpVersion}`);

  const headers = normalizeHeaders(subReq.headers ?? subReq.requestHeaders);
  for (const h of headers) {
    const name = String(h.name || "").replace(/[\r\n]+/g, "").trim();
    if (!name) continue;
    const value = String(h.value ?? "").replace(/[\r\n]+/g, " ");
    lines.push(`${name}: ${value}`);
  }

  lines.push("");

  const rawTextCandidate =
    typeof subReq.bodyRaw === "string" && subReq.bodyRaw !== ""
      ? subReq.bodyRaw
      : typeof subReq.requestBodyRaw === "string" && subReq.requestBodyRaw !== ""
        ? subReq.requestBodyRaw
        : typeof subReq.body === "string" && subReq.body !== ""
          ? subReq.body
          : null;

  const jsonCandidate =
    subReq.bodyJson !== undefined
      ? subReq.bodyJson
      : subReq.requestBodyJson !== undefined
        ? subReq.requestBodyJson
        : subReq.body != null && typeof subReq.body === "object"
          ? subReq.body
          : null;

  const isGetOrHead = method === "GET" || method === "HEAD";
  const isEmptyJson =
    jsonCandidate == null ||
    (typeof jsonCandidate === "object" &&
      !Array.isArray(jsonCandidate) &&
      Object.keys(jsonCandidate).length === 0);

  let bodyStr = "";
  if (rawTextCandidate !== null) {
    bodyStr = rawTextCandidate;
  } else if (jsonCandidate != null && !(isGetOrHead && isEmptyJson)) {
    bodyStr = JSON.stringify(jsonCandidate);
  }

  if (bodyStr !== "") {
    lines.push(bodyStr.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n"));
  } else {
    lines.push("");
  }

  return lines.join("\r\n");
}

function sanitizeBoundaryToken(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\x00-\x20\x7f\s;"'\\]+/g, "").trim();
}

export function buildBatchPayload(subRequests = [], boundary) {
  const sanitizedBoundary = sanitizeBoundaryToken(boundary);
  const effectiveBoundary =
    sanitizedBoundary ||
    `batch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const list = Array.isArray(subRequests) ? subRequests : [];
  const chunks = [];

  const usedCsIds = new Set();
  for (const item of list) {
    if (typeof item?.changesetId === "string") {
      const cleaned = sanitizeBoundaryToken(item.changesetId);
      if (cleaned) usedCsIds.add(cleaned);
    }
  }
  const remappedCsIds = new Map();

  const getCleanCsId = (item) => {
    if (typeof item?.changesetId !== "string") return null;
    const cleaned = sanitizeBoundaryToken(item.changesetId);
    if (!cleaned) return null;
    if (
      cleaned !== effectiveBoundary &&
      cleaned !== `${effectiveBoundary}--` &&
      `${cleaned}--` !== effectiveBoundary
    ) {
      return cleaned;
    }
    if (remappedCsIds.has(cleaned)) {
      return remappedCsIds.get(cleaned);
    }
    let candidate = `cs_${cleaned}`;
    let suffix = 1;
    while (
      candidate === effectiveBoundary ||
      candidate === `${effectiveBoundary}--` ||
      `${candidate}--` === effectiveBoundary ||
      usedCsIds.has(candidate)
    ) {
      candidate = `cs_${cleaned}_${suffix++}`;
    }
    usedCsIds.add(candidate);
    remappedCsIds.set(cleaned, candidate);
    return candidate;
  };

  let i = 0;
  while (i < list.length) {
    const item = list[i] || {};
    const csId = getCleanCsId(item);

    if (!csId) {
      chunks.push(`--${effectiveBoundary}`);
      chunks.push(serializeSubRequestPart(item));
      i += 1;
      continue;
    }

    const group = [];
    while (i < list.length) {
      const candidate = list[i] || {};
      if (getCleanCsId(candidate) !== csId) break;
      group.push(candidate);
      i += 1;
    }

    chunks.push(`--${effectiveBoundary}`);
    chunks.push(`Content-Type: multipart/mixed; boundary=${csId}`);
    chunks.push("");
    for (const sub of group) {
      chunks.push(`--${csId}`);
      chunks.push(serializeSubRequestPart(sub));
    }
    chunks.push(`--${csId}--`);
  }

  chunks.push(`--${effectiveBoundary}--`);

  return {
    boundary: effectiveBoundary,
    contentType: `multipart/mixed; boundary=${effectiveBoundary}`,
    body: chunks.join("\r\n"),
  };
}
