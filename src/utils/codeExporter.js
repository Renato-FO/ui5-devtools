import {
  normalizeHeaders,
  resolveRequestUrl,
  tryParseJson,
} from "./requestNormalizer.js";

const HTTP_TOKEN_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

const CURL_TRANSPORT_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "transfer-encoding",
  "keep-alive",
  "te",
  "trailer",
  "upgrade",
]);

const FETCH_FORBIDDEN_EXACT = new Set([
  "host",
  "content-length",
  "connection",
  "accept-charset",
  "accept-encoding",
  "access-control-request-headers",
  "access-control-request-method",
  "cookie",
  "cookie2",
  "set-cookie",
  "date",
  "dnt",
  "expect",
  "origin",
  "referer",
  "user-agent",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "via",
  "keep-alive",
]);

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "cookie2",
  "set-cookie",
  "x-csrf-token",
  "x-xsrf-token",
]);

function isFetchForbiddenHeader(name) {
  const lower = name.toLowerCase();
  return (
    FETCH_FORBIDDEN_EXACT.has(lower) ||
    lower.startsWith("sec-") ||
    lower.startsWith("proxy-")
  );
}

function resolveRelativePreservingQuery(target, base) {
  const cleanTarget = String(target ?? "").trim();
  if (!cleanTarget) return resolveRequestUrl("", base);
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(cleanTarget)) {
    return cleanTarget;
  }
  const hashIdx = cleanTarget.indexOf("#");
  const hash = hashIdx >= 0 ? cleanTarget.slice(hashIdx) : "";
  const withoutHash = hashIdx >= 0 ? cleanTarget.slice(0, hashIdx) : cleanTarget;
  const qIdx = withoutHash.indexOf("?");
  const pathPart = qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
  const query = qIdx >= 0 ? withoutHash.slice(qIdx) : "";

  const resolvedPath = resolveRequestUrl(pathPart, base).split("#")[0].split("?")[0];
  return `${resolvedPath}${query}${hash}`;
}

function safeDecodeUriComponent(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function deriveBaseFromResolved(resolved, rawUrl) {
  if (!resolved || !/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(resolved)) return "";
  try {
    const u = new URL(resolved);
    if (rawUrl.startsWith("/")) {
      return u.origin;
    }
    const rawPath = rawUrl.split("#")[0].split("?")[0];
    if (!rawPath) {
      return `${u.origin}${u.pathname}`;
    }
    const rawParts = rawPath.split("/").filter(Boolean);
    let dotDotCount = 0;
    const rawSegments = [];
    for (const seg of rawParts) {
      if (seg === ".") continue;
      if (seg === "..") {
        if (rawSegments.length > 0) {
          rawSegments.pop();
        } else {
          dotDotCount += 1;
        }
      } else {
        rawSegments.push(seg);
      }
    }
    const uSegments = u.pathname.split("/").filter(Boolean);
    if (rawSegments.length === 0) {
      if (dotDotCount === 0) {
        return `${u.origin}${u.pathname}`;
      }
      const baseSegs = [
        ...uSegments,
        ...Array.from({ length: dotDotCount }, () => "_"),
      ];
      return `${u.origin}/${baseSegs.join("/")}/`;
    }
    if (dotDotCount === 0) {
      const joined = rawSegments.join("/");
      if (u.pathname.endsWith(`/${joined}`)) {
        const basePath = u.pathname.slice(0, u.pathname.length - joined.length);
        return `${u.origin}${basePath}`;
      }
    }
    if (rawSegments.length <= uSegments.length) {
      const tail = uSegments.slice(uSegments.length - rawSegments.length);
      const matches = tail.every(
        (seg, idx) =>
          safeDecodeUriComponent(seg) === safeDecodeUriComponent(rawSegments[idx])
      );
      if (matches) {
        const baseSegs = [
          ...uSegments.slice(0, uSegments.length - rawSegments.length),
          ...Array.from({ length: dotDotCount }, () => "_"),
        ];
        return baseSegs.length > 0
          ? `${u.origin}/${baseSegs.join("/")}/`
          : `${u.origin}/`;
      }
    }
    const lastSlash = u.pathname.lastIndexOf("/");
    return `${u.origin}${lastSlash >= 0 ? u.pathname.slice(0, lastSlash + 1) : "/"}`;
  } catch {
    return "";
  }
}

function resolveTargetUrl(req, options = {}) {
  const rawUrl = String(req?.url ?? "").trim();
  const resolved = String(req?.resolvedUrl ?? "").trim();
  const explicitBase = String(options?.baseUrl ?? "").trim();
  const serviceRoot = String(req?.serviceRoot ?? "").trim();
  const hasAbsoluteRaw = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(rawUrl);
  const hasAbsoluteResolved = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(resolved);

  if (rawUrl && !hasAbsoluteRaw) {
    const base =
      explicitBase ||
      serviceRoot ||
      deriveBaseFromResolved(resolved, rawUrl);
    if (base) {
      return resolveRelativePreservingQuery(rawUrl, base);
    }
  }

  if (hasAbsoluteRaw) {
    return rawUrl;
  }

  if (hasAbsoluteResolved) {
    return resolved;
  }

  return resolveRelativePreservingQuery(
    resolved || rawUrl,
    explicitBase || serviceRoot
  );
}

function extractBodyString(req, method) {
  if (method === "GET" || method === "HEAD") {
    return null;
  }

  let body = null;
  if (typeof req?.requestBodyRaw === "string") {
    body = req.requestBodyRaw;
  } else if (req?.requestBodyJson != null) {
    body = JSON.stringify(req.requestBodyJson);
  } else if (typeof req?.payload?.text === "string") {
    body = req.payload.text;
  } else if (typeof req?.bodyRaw === "string") {
    body = req.bodyRaw;
  } else if (typeof req?.body === "string") {
    body = req.body;
  } else if (req?.body != null && typeof req.body === "object") {
    body = JSON.stringify(req.body);
  }

  if (body == null || body === "") {
    return null;
  }
  return body;
}

function filterAndRedactHeaders(rawHeaders, { mode, redactAuth }) {
  const normalized = normalizeHeaders(rawHeaders);
  const map = new Map();

  for (const item of normalized) {
    const cleanName = String(item?.name ?? "")
      .replace(/[\r\n]+/g, "")
      .trim();
    if (!cleanName || cleanName.startsWith(":")) continue;
    if (!HTTP_TOKEN_RE.test(cleanName)) continue;

    const lower = cleanName.toLowerCase();
    if (mode === "curl" && CURL_TRANSPORT_HEADERS.has(lower)) continue;
    if (mode === "fetch" && isFetchForbiddenHeader(lower)) continue;

    let cleanValue = String(item?.value ?? "").replace(/[\r\n]+/g, " ");
    if (redactAuth && SENSITIVE_HEADERS.has(lower)) {
      cleanValue = "<REDACTED>";
    }

    map.set(lower, { name: cleanName, value: cleanValue });
  }

  return Array.from(map.values());
}

function quoteBash(str) {
  const text = String(str ?? "");
  if (/[\r\n]/.test(text)) {
    const escaped = text
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n")
      .replace(/\t/g, "\\t");
    return `$'${escaped}'`;
  }
  return `'${text.replace(/'/g, "'\\''")}'`;
}

function escapeNativeArgForPs51(text) {
  let out = text.replace(/(\\*)"/g, (_, bs) => `${bs}${bs}\\"`);
  if (/[ \t\r\n]/.test(text)) {
    out = out.replace(/(\\+)$/, (_, bs) => `${bs}${bs}`);
  }
  return out;
}

function willPs51SplitArg(text) {
  if (!text || !/[ \t]/.test(text) || !text.includes('"')) {
    return false;
  }
  let inDoubleQuote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
    } else if (
      !inDoubleQuote &&
      (ch === " " || ch === "\t" || ch === "\r" || ch === "\n")
    ) {
      return false;
    }
  }
  return true;
}

function quotePowerShellLiteral(str) {
  const text = String(str ?? "");
  if (/[\r\n]/.test(text)) {
    const escaped = text
      .replace(/`/g, "``")
      .replace(/"/g, '`"')
      .replace(/\$/g, "`$")
      .replace(/\r/g, "`r")
      .replace(/\n/g, "`n");
    return `"${escaped}"`;
  }
  return `'${text.replace(/'/g, "''")}'`;
}

function quotePowerShell(str) {
  const text = String(str ?? "");
  const nativeSafe = escapeNativeArgForPs51(text);
  if (/[\r\n]/.test(nativeSafe)) {
    const escaped = nativeSafe
      .replace(/`/g, "``")
      .replace(/"/g, '`"')
      .replace(/\$/g, "`$")
      .replace(/\r/g, "`r")
      .replace(/\n/g, "`n");
    return `"${escaped}"`;
  }
  return `'${nativeSafe.replace(/'/g, "''")}'`;
}

export function toCurl(normalizedReq = {}, options = {}) {
  const shell =
    String(options?.shell ?? "bash").toLowerCase() === "powershell"
      ? "powershell"
      : "bash";
  const redactAuth = Boolean(options?.redactAuth);

  const method =
    String(normalizedReq?.method ?? "GET")
      .trim()
      .toUpperCase() || "GET";
  let targetUrl = resolveTargetUrl(normalizedReq, options);
  if (shell === "powershell" && willPs51SplitArg(targetUrl)) {
    targetUrl = targetUrl
      .replace(/"/g, "%22")
      .replace(/ /g, "%20")
      .replace(/\t/g, "%09");
  }
  const headers = filterAndRedactHeaders(
    normalizedReq?.requestHeaders ?? normalizedReq?.headers,
    { mode: "curl", redactAuth }
  );
  const body = extractBodyString(normalizedReq, method);

  const quote = shell === "powershell" ? quotePowerShell : quoteBash;
  const executable = shell === "powershell" ? "curl.exe" : "curl";
  const continuation = shell === "powershell" ? " `\n  " : " \\\n  ";

  const parts = [`${executable} -X ${quote(method)} ${quote(targetUrl)}`];
  for (const h of headers) {
    parts.push(`-H ${quote(`${h.name}: ${h.value}`)}`);
  }

  let stdinPrefix = "";
  if (body !== null) {
    if (shell === "powershell") {
      const contentTypeHeader = headers.find(
        (h) => h.name.toLowerCase() === "content-type"
      );
      const isMultipart =
        contentTypeHeader &&
        contentTypeHeader.value.toLowerCase().includes("multipart/mixed");
      const parsedJson = !isMultipart ? tryParseJson(body) : null;

      if (parsedJson !== null && typeof parsedJson === "object") {
        const psBody = JSON.stringify(parsedJson, null, 2);
        parts.push(`--data-raw ${quotePowerShell(psBody)}`);
      } else if (willPs51SplitArg(body)) {
        const needsUtf8 = /[^\x00-\x7f]/.test(body);
        stdinPrefix = `${needsUtf8 ? "$OutputEncoding = [System.Text.UTF8Encoding]::new($false); " : ""}${quotePowerShellLiteral(body)} | `;
        parts.push("--data-binary '@-'");
      } else {
        parts.push(`--data-raw ${quotePowerShell(body)}`);
      }
    } else {
      parts.push(`--data-raw ${quote(body)}`);
    }
  }

  return `${stdinPrefix}${parts.join(continuation)}`;
}

export function toFetch(normalizedReq = {}, options = {}) {
  const redactAuth = Boolean(options?.redactAuth);
  const method =
    String(normalizedReq?.method ?? "GET")
      .trim()
      .toUpperCase() || "GET";
  const targetUrl = resolveTargetUrl(normalizedReq, options);
  const headers = filterAndRedactHeaders(
    normalizedReq?.requestHeaders ?? normalizedReq?.headers,
    { mode: "fetch", redactAuth }
  );
  const body = extractBodyString(normalizedReq, method);

  const contentTypeHeader = headers.find(
    (h) => h.name.toLowerCase() === "content-type"
  );
  const isMultipart =
    contentTypeHeader &&
    contentTypeHeader.value.toLowerCase().includes("multipart/mixed");

  const optionLines = [`  method: ${JSON.stringify(method)}`];

  if (headers.length > 0) {
    const headerEntries = headers
      .map((h) => `    ${JSON.stringify(h.name)}: ${JSON.stringify(h.value)}`)
      .join(",\n");
    optionLines.push(`  headers: {\n${headerEntries}\n  }`);
  }

  if (body !== null) {
    const parsedJson = !isMultipart ? tryParseJson(body) : null;
    if (parsedJson !== null && typeof parsedJson === "object") {
      const pretty = JSON.stringify(parsedJson, null, 2).replace(/\n/g, "\n  ");
      optionLines.push(`  body: JSON.stringify(${pretty})`);
    } else {
      optionLines.push(`  body: ${JSON.stringify(body)}`);
    }
  }

  return `fetch(${JSON.stringify(targetUrl)}, {\n${optionLines.join(",\n")}\n});`;
}
