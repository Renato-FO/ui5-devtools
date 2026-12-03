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
      target: { tabId: targetTabId, allFrames: true },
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

export async function startEventCapture(options = {}) {
  const targetTabId = resolveTabId(options.tabId);
  if (targetTabId === null || targetTabId === undefined) {
    return { ok: false, error: "No active tabId available." };
  }
  const eventNames = Array.isArray(options.eventNames) ? options.eventNames : [];
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: targetTabId, allFrames: true },
      world: "MAIN",
      func: (filterList) => {
        const EP = window.sap?.ui?.base?.EventProvider;
        if (!EP || !EP.prototype || typeof EP.prototype.fireEvent !== "function") {
          return { ok: false, error: "SAPUI5 EventProvider not found on page." };
        }
        const hook =
          window.__ui5DevtoolsEventHook ||
          (window.__ui5DevtoolsEventHook = {
            installed: false,
            capturing: false,
            events: [],
            maxEvents: 500,
            seq: 0,
            filterNames: [],
          });
        hook.filterNames = Array.isArray(filterList) ? filterList : [];
        hook.capturing = true;

        if (!hook.installed) {
          const origFireEvent = EP.prototype.fireEvent;
          const safeSerialize = (val, depth = 0) => {
            if (val === null || val === undefined) return val;
            const t = typeof val;
            if (t === "string" || t === "number" || t === "boolean") return val;
            if (t === "function") return "[Function]";
            if (depth > 2) return "[Object]";
            if (typeof val.getId === "function" && typeof val.getMetadata === "function") {
              return {
                __ui5Id: val.getId(),
                __ui5Type: val.getMetadata()?.getName?.() || "UI5Object",
              };
            }
            if (Array.isArray(val)) {
              return val.slice(0, 20).map((item) => safeSerialize(item, depth + 1));
            }
            const out = {};
            const keys = Object.keys(val).slice(0, 20);
            for (const k of keys) {
              try {
                out[k] = safeSerialize(val[k], depth + 1);
              } catch {
                out[k] = "[Unserializable]";
              }
            }
            return out;
          };

          EP.prototype.fireEvent = function (sEventId, oParameters) {
            try {
              if (hook.capturing) {
                const name = String(sEventId || "");
                const allowed =
                  hook.filterNames.length === 0 || hook.filterNames.includes(name);
                if (allowed) {
                  const controlId =
                    typeof this.getId === "function" ? this.getId() : null;
                  if (!controlId && name !== "dataReceived") {
                    return origFireEvent.apply(this, arguments);
                  }
                  const controlType =
                    typeof this.getMetadata === "function" &&
                    this.getMetadata()?.getName
                      ? this.getMetadata().getName()
                      : this.constructor?.name || "EventProvider";
                  const controlState = {};
                  if (typeof this.getValue === "function") controlState.value = this.getValue();
                  if (typeof this.getText === "function") controlState.text = this.getText();
                  if (typeof this.getSelectedKey === "function") controlState.selectedKey = this.getSelectedKey();
                  const rawListeners = this.mEventRegistry?.[name];
                  const listeners = Array.isArray(rawListeners)
                    ? rawListeners.map((l) => ({
                        controller:
                          l?.oListener?.getMetadata?.()?.getName?.() ||
                          l?.oListener?.constructor?.name ||
                          null,
                        handler: l?.fFunction?.name || "(anonymous)",
                      }))
                    : [];
                  hook.events.push({
                    id: ++hook.seq,
                    timestamp: Date.now(),
                    eventName: name,
                    controlId,
                    controlType,
                    controlState,
                    listeners,
                    parameters: oParameters ? safeSerialize(oParameters) : {},
                  });
                  if (hook.events.length > hook.maxEvents) {
                    hook.events.shift();
                  }
                }
              }
            } catch {
              // Never break host app event dispatch
            }
            return origFireEvent.apply(this, arguments);
          };
          hook.installed = true;
        }
        return { ok: true, capturing: true };
      },
      args: [eventNames],
    });
    const okResult = (results || []).map((r) => r?.result).find((r) => r && r.ok);
    return okResult || results?.[0]?.result || { ok: false, error: "Script execution failed." };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export async function stopEventCapture(options = {}) {
  const targetTabId = resolveTabId(options.tabId);
  if (targetTabId === null || targetTabId === undefined) {
    return { ok: false, error: "No active tabId available." };
  }
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: targetTabId, allFrames: true },
      world: "MAIN",
      func: () => {
        if (window.__ui5DevtoolsEventHook) {
          window.__ui5DevtoolsEventHook.capturing = false;
        }
        return { ok: true, capturing: false };
      },
    });
    return results?.[0]?.result || { ok: true, capturing: false };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export async function getCapturedEvents(options = {}) {
  const targetTabId = resolveTabId(options.tabId);
  if (targetTabId === null || targetTabId === undefined) {
    return { ok: false, error: "No active tabId available.", events: [] };
  }
  const sinceId = Number(options.sinceId || 0);
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: targetTabId, allFrames: true },
      world: "MAIN",
      func: (lastId) => {
        const hook = window.__ui5DevtoolsEventHook;
        if (!hook) return { ok: true, capturing: false, events: [] };
        const events = hook.events.filter((e) => e.id > lastId);
        return { ok: true, capturing: Boolean(hook.capturing), events };
      },
      args: [sinceId],
    });
    const valid = (results || []).map((r) => r?.result).filter((r) => r && r.ok);
    if (valid.length === 0) {
      return results?.[0]?.result || { ok: true, capturing: false, events: [] };
    }
    const allEvents = valid.flatMap((r) => r.events || []).sort((a, b) => a.timestamp - b.timestamp);
    return {
      ok: true,
      capturing: valid.some((r) => r.capturing),
      events: allEvents,
    };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), events: [] };
  }
}

export async function clearCapturedEvents(options = {}) {
  const targetTabId = resolveTabId(options.tabId);
  if (targetTabId === null || targetTabId === undefined) {
    return { ok: false, error: "No active tabId available." };
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: targetTabId },
      world: "MAIN",
      func: () => {
        if (window.__ui5DevtoolsEventHook) {
          window.__ui5DevtoolsEventHook.events = [];
        }
        return true;
      },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export async function inspectUi5Router(options = {}) {
  const targetTabId = resolveTabId(options.tabId);
  if (targetTabId === null || targetTabId === undefined) {
    return { ok: false, error: "No active tabId available.", routers: [], history: [] };
  }
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: targetTabId, allFrames: true },
      world: "MAIN",
      func: () => {
        const sap = window.sap;
        if (!sap?.ui) {
          return { ok: false, error: "SAPUI5 not detected on page.", routers: [], history: [] };
        }
        const history =
          window.__ui5DevtoolsNavHistory ||
          (window.__ui5DevtoolsNavHistory = []);
        let seq = window.__ui5DevtoolsNavSeq || 0;

        const componentsMap = {
          ...(sap.ui.core?.Component?.registry?.all?.() || {}),
          ...(sap.ui.getCore?.()?.oComponents || {}),
        };
        const elementsMap =
          sap.ui.core?.Element?.registry?.all?.() ||
          sap.ui.getCore?.()?.mElements ||
          {};
        for (const el of Object.values(elementsMap)) {
          if (el && typeof el.getComponentInstance === "function") {
            const ci = el.getComponentInstance();
            if (ci && typeof ci.getId === "function") {
              componentsMap[ci.getId()] = ci;
            }
          }
        }
        try {
          const appLifeCycle = sap.ushell?.Container?.getService?.("AppLifeCycle");
          const currentComp = appLifeCycle?.getCurrentApplication?.()?.componentInstance;
          if (currentComp && typeof currentComp.getId === "function") {
            componentsMap[currentComp.getId()] = currentComp;
          }
        } catch {
          // ignore ushell errors
        }
        const routers = [];

        for (const [compId, comp] of Object.entries(componentsMap)) {
          if (!comp || typeof comp.getRouter !== "function") continue;
          const router = comp.getRouter();
          if (!router) continue;

          if (!router.__ui5DevtoolsAttached) {
            router.__ui5DevtoolsAttached = true;
            const pushHistory = (entry) => {
              seq += 1;
              window.__ui5DevtoolsNavSeq = seq;
              history.push({ id: seq, timestamp: Date.now(), componentId: compId, ...entry });
              if (history.length > 200) history.shift();
            };
            if (typeof router.attachRouteMatched === "function") {
              router.attachRouteMatched((oEvent) => {
                const name = oEvent.getParameter?.("name") || "";
                const args = oEvent.getParameter?.("arguments") || {};
                const hash = router.getHashChanger?.()?.getHash?.() ?? window.location.hash;
                pushHistory({ routeName: name, arguments: args, hash, bypassed: false });
              });
            }
            if (typeof router.attachBypassed === "function") {
              router.attachBypassed((oEvent) => {
                const hash = oEvent.getParameter?.("hash") ?? window.location.hash;
                pushHistory({ routeName: "(bypassed)", arguments: {}, hash, bypassed: true });
              });
            }
          }

          const manifestRouting = comp.getManifestEntry?.("sap.ui5")?.routing || null;

          const rawRoutes = router._oRoutes || {};
          const routes = Array.isArray(manifestRouting?.routes)
            ? manifestRouting.routes.map((r) => ({
                name: String(r?.name || ""),
                pattern: String(r?.pattern ?? ""),
                target: r?.target ?? null,
                greedy: Boolean(r?.greedy),
              }))
            : Object.entries(rawRoutes).map(([key, r]) => ({
                name: String(r?._oConfig?.name || key),
                pattern: String(r?._oConfig?.pattern ?? r?.getPattern?.() ?? ""),
                target: r?._oConfig?.target ?? null,
                greedy: Boolean(r?._oConfig?.greedy),
              }));

          const rawTargets = manifestRouting?.targets || router._oTargets?._oTargets || {};
          const targets = Object.entries(rawTargets).map(([key, t]) => {
            const opts = t?._oOptions || t || {};
            return {
              name: String(opts.name || key),
              viewName: String(opts.viewName || opts.name || ""),
              viewPath: String(opts.viewPath || ""),
              controlId: String(opts.controlId || ""),
              controlAggregation: String(opts.controlAggregation || ""),
              parent: String(opts.parent || ""),
            };
          });

          const currentHash = String(
            router.getHashChanger?.()?.getHash?.() ?? window.location.hash ?? ""
          );
          let matchedRoute = null;
          if (typeof router.getRouteInfoByHash === "function") {
            try {
              const info = router.getRouteInfoByHash(currentHash);
              if (info && info.name) {
                matchedRoute = {
                  name: String(info.name),
                  arguments: info.arguments ? JSON.parse(JSON.stringify(info.arguments)) : {},
                };
              }
            } catch {
              matchedRoute = null;
            }
          }

          const rawConfig = manifestRouting?.config || router._oConfig || {};
          const safeConfig = JSON.parse(JSON.stringify(rawConfig));

          routers.push({
            componentId: String(compId),
            componentName: String(comp.getMetadata?.()?.getName?.() || "UIComponent"),
            config: safeConfig,
            routes,
            targets,
            currentHash,
            matchedRoute,
          });
        }

        return {
          ok: true,
          currentHash: window.location.hash || "",
          routers,
          history: [...history],
        };
      },
    });
    const validResults = (results || []).map((r) => r?.result).filter((r) => r && r.ok);
    if (validResults.length === 0) {
      return results?.[0]?.result || { ok: false, error: "Script execution failed.", routers: [], history: [] };
    }
    const allRouters = validResults.flatMap((r) => r.routers || []);
    const allHistory = validResults.flatMap((r) => r.history || []).sort((a, b) => a.timestamp - b.timestamp);
    const currentHash = validResults.find((r) => r.currentHash)?.currentHash || validResults[0].currentHash || "";
    return {
      ok: true,
      currentHash,
      routers: allRouters,
      history: allHistory,
    };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), routers: [], history: [] };
  }
}

export async function navigateUi5Hash(options = {}) {
  const targetTabId = resolveTabId(options.tabId);
  if (targetTabId === null || targetTabId === undefined) {
    return { ok: false, error: "No active tabId available." };
  }
  const hash = String(options.hash ?? "");
  try {
    await chrome.scripting.executeScript({
      target: { tabId: targetTabId },
      world: "MAIN",
      func: (nextHash) => {
        window.location.hash = nextHash.startsWith("#") ? nextHash : `#${nextHash}`;
        return true;
      },
      args: [hash],
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export async function clearNavHistory(options = {}) {
  const targetTabId = resolveTabId(options.tabId);
  if (targetTabId === null || targetTabId === undefined) {
    return { ok: false, error: "No active tabId available." };
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: targetTabId },
      world: "MAIN",
      func: () => {
        window.__ui5DevtoolsNavHistory = [];
        return true;
      },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}
