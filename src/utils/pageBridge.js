function toPlainHeaders(headers) {
  if (!headers) return [];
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

function resolveTabId(tabId) {
  if (tabId !== undefined && tabId !== null) return tabId;
  if (typeof chrome !== "undefined") {
    return chrome?.devtools?.inspectedWindow?.tabId ?? null;
  }
  return null;
}

function pageFetchRunner(options) {
  const FORBIDDEN_EXACT = new Set([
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
  const HTTP_TOKEN_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

  function isForbiddenHeader(name) {
    const lower = name.toLowerCase();
    return (
      FORBIDDEN_EXACT.has(lower) ||
      lower.startsWith("sec-") ||
      lower.startsWith("proxy-")
    );
  }

  function sanitizeHeaders(list) {
    const map = {};
    const keyMap = {};
    for (const item of list || []) {
      const rawName = String(item?.name ?? "")
        .replace(/[\r\n]+/g, "")
        .trim();
      if (!rawName || !HTTP_TOKEN_RE.test(rawName) || isForbiddenHeader(rawName)) {
        continue;
      }
      const cleanVal = String(item?.value ?? "").replace(/[\r\n]+/g, " ");
      const lower = rawName.toLowerCase();
      if (keyMap[lower] && keyMap[lower] !== rawName) {
        delete map[keyMap[lower]];
      }
      keyMap[lower] = rawName;
      map[rawName] = cleanVal;
    }
    return { map, keyMap };
  }

  function setHeaderCaseInsensitive(headerObj, headerKey, value) {
    const lower = headerKey.toLowerCase();
    for (const existing of Object.keys(headerObj)) {
      if (existing.toLowerCase() === lower) {
        delete headerObj[existing];
      }
    }
    headerObj[headerKey] = value;
  }

  function resolvePreflightUrl(targetUrl, explicitCsrfUrl) {
    if (explicitCsrfUrl) {
      return new URL(explicitCsrfUrl, window.location.href).toString();
    }
    const parsed = new URL(targetUrl);
    if (/\/\$batch$/i.test(parsed.pathname)) {
      parsed.pathname = parsed.pathname.replace(/\/\$batch$/i, "/");
      parsed.search = "";
      parsed.hash = "";
    }
    return parsed.toString();
  }

  async function fetchCsrfTokenFromPage(targetUrl, explicitCsrfUrl, credentials) {
    const preflightUrl = resolvePreflightUrl(targetUrl, explicitCsrfUrl);
    const csrfResp = await fetch(preflightUrl, {
      method: "GET",
      headers: { "x-csrf-token": "Fetch" },
      credentials,
    });
    const token = csrfResp.headers.get("x-csrf-token");
    if (token && token.toLowerCase() !== "required") {
      return token;
    }
    return null;
  }

  return (async () => {
    const started =
      typeof performance !== "undefined" && performance.now
        ? performance.now()
        : Date.now();
    try {
      const resolvedUrl = new URL(
        String(options.url || ""),
        window.location.href
      ).toString();
      const method = String(options.method || "GET").toUpperCase();
      const credentials = options.credentials || "same-origin";
      const { map: headersMap } = sanitizeHeaders(options.headers);

      let acquiredToken = null;
      if (options.fetchCsrfToken) {
        acquiredToken = await fetchCsrfTokenFromPage(
          resolvedUrl,
          options.csrfUrl,
          credentials
        );
        if (acquiredToken) {
          setHeaderCaseInsensitive(headersMap, "x-csrf-token", acquiredToken);
        }
      }

      const buildInit = (hdrs) => {
        const init = {
          method,
          headers: { ...hdrs },
          credentials,
        };
        if (
          method !== "GET" &&
          method !== "HEAD" &&
          options.body !== null &&
          options.body !== undefined
        ) {
          init.body = options.body;
        }
        return init;
      };

      let resp = await fetch(resolvedUrl, buildInit(headersMap));

      const requiredHeader = resp.headers.get("x-csrf-token") || "";
      if (
        resp.status === 403 &&
        requiredHeader.toLowerCase() === "required"
      ) {
        const retryToken = await fetchCsrfTokenFromPage(
          resolvedUrl,
          options.csrfUrl,
          credentials
        );
        if (retryToken) {
          acquiredToken = retryToken;
          setHeaderCaseInsensitive(headersMap, "x-csrf-token", retryToken);
          resp = await fetch(resolvedUrl, buildInit(headersMap));
        }
      }

      const body = await resp.text();
      const respHeaders = [];
      resp.headers.forEach((value, name) => {
        respHeaders.push({ name, value });
      });

      const ended =
        typeof performance !== "undefined" && performance.now
          ? performance.now()
          : Date.now();

      const out = {
        ok: Boolean(resp.ok),
        status: resp.status,
        statusText: resp.statusText || "",
        headers: respHeaders,
        body,
        durationMs: Math.max(0, Math.round((ended - started) * 100) / 100),
      };
      if (acquiredToken) {
        out.csrfToken = acquiredToken;
      }
      return out;
    } catch (err) {
      const ended =
        typeof performance !== "undefined" && performance.now
          ? performance.now()
          : Date.now();
      return {
        ok: false,
        status: 0,
        statusText: "",
        headers: [],
        body: "",
        durationMs: Math.max(0, Math.round((ended - started) * 100) / 100),
        error: err?.message || String(err),
      };
    }
  })();
}

export async function executePageFetch({
  tabId,
  url,
  method = "GET",
  headers = [],
  body = null,
  fetchCsrfToken = false,
  csrfUrl = null,
  credentials = "same-origin",
} = {}) {
  const targetTabId = resolveTabId(tabId);
  if (
    targetTabId == null ||
    typeof chrome === "undefined" ||
    !chrome?.scripting?.executeScript
  ) {
    return {
      ok: false,
      status: 0,
      statusText: "",
      headers: [],
      body: "",
      durationMs: 0,
      error: "chrome.scripting.executeScript indisponível ou tabId ausente.",
    };
  }

  if (!url || typeof url !== "string") {
    return {
      ok: false,
      status: 0,
      statusText: "",
      headers: [],
      body: "",
      durationMs: 0,
      error: "URL da requisição é obrigatória.",
    };
  }

  const serializedPayload = JSON.parse(
    JSON.stringify({
      url,
      method,
      headers: toPlainHeaders(headers),
      body: body ?? null,
      fetchCsrfToken: Boolean(fetchCsrfToken),
      csrfUrl: csrfUrl ?? null,
      credentials,
    })
  );

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: targetTabId },
      world: "MAIN",
      func: pageFetchRunner,
      args: [serializedPayload],
    });

    const result = results?.[0]?.result;
    if (!result) {
      return {
        ok: false,
        status: 0,
        statusText: "",
        headers: [],
        body: "",
        durationMs: 0,
        error:
          chrome.runtime?.lastError?.message ||
          "Sem resposta da execução na página.",
      };
    }
    return result;
  } catch (err) {
    return {
      ok: false,
      status: 0,
      statusText: "",
      headers: [],
      body: "",
      durationMs: 0,
      error: err?.message || String(err),
    };
  }
}

export async function syncMockRulesToTab(tabId, rules, options = {}) {
  const targetTabId = resolveTabId(tabId);
  if (
    targetTabId == null ||
    typeof chrome === "undefined" ||
    !chrome?.scripting?.executeScript
  ) {
    return {
      ok: false,
      error: "chrome.scripting.executeScript indisponível ou tabId ausente.",
    };
  }

  const cleanRules = JSON.parse(
    JSON.stringify(Array.isArray(rules) ? rules : [])
  );
  const enabled = options.enabled !== undefined ? Boolean(options.enabled) : true;
  const target = Array.isArray(options.frameIds)
    ? { tabId: targetTabId, frameIds: options.frameIds }
    : { tabId: targetTabId };

  try {
    const probeResults = await chrome.scripting.executeScript({
      target,
      world: "MAIN",
      func: () => Boolean(window.__ui5DevtoolsMockHook?.__installed),
    });

    if (!Array.isArray(probeResults) || probeResults.length === 0) {
      await chrome.scripting.executeScript({
        target,
        world: "MAIN",
        files: ["utils/networkHook.js"],
      });
    } else {
      const missingEntries = probeResults.filter((entry) => !entry?.result);
      if (missingEntries.length > 0) {
        const missingFrameIds = missingEntries
          .filter((entry) => typeof entry?.frameId === "number")
          .map((entry) => entry.frameId);
        const injectTarget =
          missingFrameIds.length === missingEntries.length
            ? { tabId: targetTabId, frameIds: missingFrameIds }
            : target;
        await chrome.scripting.executeScript({
          target: injectTarget,
          world: "MAIN",
          files: ["utils/networkHook.js"],
        });
      }
    }

    const applyResults = await chrome.scripting.executeScript({
      target,
      world: "MAIN",
      func: (nextRules, nextEnabled) => {
        if (!window.__ui5DevtoolsMockHook) return false;
        window.__ui5DevtoolsMockHook.setRules(nextRules);
        window.__ui5DevtoolsMockHook.setEnabled(nextEnabled);
        return true;
      },
      args: [cleanRules, enabled],
    });

    const applied = Array.isArray(applyResults)
      ? applyResults.length > 0 && applyResults.every((r) => Boolean(r?.result))
      : false;

    return {
      ok: applied,
      applied,
      count: cleanRules.length,
      enabled,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || String(err),
    };
  }
}
