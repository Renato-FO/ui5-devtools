(() => {
  if (window.__ui5DevtoolsMockHook && window.__ui5DevtoolsMockHook.__installed) {
    return;
  }

  const NULL_BODY_STATUSES = new Set([204, 205, 304]);

  const originals = {
    rawFetch: window.fetch || null,
    fetch: window.fetch ? window.fetch.bind(window) : null,
    xhrOpen: XMLHttpRequest.prototype.open,
    xhrSetRequestHeader: XMLHttpRequest.prototype.setRequestHeader,
    xhrOverrideMimeType: XMLHttpRequest.prototype.overrideMimeType,
    xhrSend: XMLHttpRequest.prototype.send,
    xhrAbort: XMLHttpRequest.prototype.abort,
    xhrGetResponseHeader: XMLHttpRequest.prototype.getResponseHeader,
    xhrGetAllResponseHeaders: XMLHttpRequest.prototype.getAllResponseHeaders,
  };

  let rules = [];
  let enabled = true;
  const xhrMeta = new WeakMap();

  function cloneHeaders(headers) {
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
        .filter((h) => h && h.name != null)
        .map((h) => ({ name: String(h.name), value: String(h.value ?? "") }));
    }
    if (typeof headers === "object") {
      return Object.entries(headers).map(([name, value]) => ({
        name: String(name),
        value: String(value ?? ""),
      }));
    }
    return [];
  }

  function cloneRules(nextRules) {
    if (!Array.isArray(nextRules)) return [];
    return nextRules.map((r) => ({
      id: r?.id ? String(r.id) : "",
      name: String(r?.name ?? ""),
      enabled: r?.enabled !== false,
      matchType: ["substring", "exact", "regex"].includes(r?.matchType)
        ? r.matchType
        : "substring",
      urlPattern: String(r?.urlPattern ?? ""),
      method: String(r?.method ?? "ALL").toUpperCase(),
      status: Number.isFinite(Number(r?.status)) ? Number(r.status) : 200,
      statusText: String(r?.statusText ?? "OK"),
      headers: cloneHeaders(r?.headers),
      body: r?.body == null ? "" : String(r.body),
      delayMs:
        Number.isFinite(Number(r?.delayMs)) && Number(r.delayMs) >= 0
          ? Number(r.delayMs)
          : 0,
      matchBatchSubRequests: r?.matchBatchSubRequests !== false,
    }));
  }

  function resolveFullUrl(rawUrl) {
    try {
      return new URL(String(rawUrl || ""), window.location.href).toString();
    } catch {
      return String(rawUrl || "");
    }
  }

  function inferBatchBase(batchUrl) {
    const resolved = resolveFullUrl(batchUrl);
    const clean = resolved.split("#")[0].split("?")[0];
    const stripped = clean.replace(/\/\$batch$/i, "");
    return stripped.endsWith("/") ? stripped : `${stripped}/`;
  }

  function resolveBatchSubUrl(subUrl, batchBaseUrl) {
    const raw = String(subUrl || "").trim();
    if (!raw) return "";
    if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(raw)) return raw;
    try {
      return new URL(raw, batchBaseUrl).toString();
    } catch {
      return raw;
    }
  }

  function findHeader(headers, targetName) {
    const lower = targetName.toLowerCase();
    const found = (headers || []).find((h) => h.name.toLowerCase() === lower);
    return found ? found.value : "";
  }

  function headersToObject(headers) {
    const obj = {};
    for (const h of headers || []) {
      if (h && h.name) {
        obj[h.name] = String(h.value ?? "");
      }
    }
    return obj;
  }

  function matchRequest(url, method = "GET", options = {}) {
    if (!enabled) return null;
    const upperMethod = String(method || "GET").toUpperCase();
    const rawStr = String(url || "");
    const resolvedStr = options.resolvedUrl || resolveFullUrl(rawStr);
    const forBatchSub = Boolean(options.forBatchSub);

    for (const rule of rules) {
      if (!rule.enabled || !rule.urlPattern) continue;
      if (forBatchSub && !rule.matchBatchSubRequests) continue;
      if (rule.method !== "ALL" && rule.method !== upperMethod) continue;

      if (rule.matchType === "exact") {
        if (rawStr === rule.urlPattern || resolvedStr === rule.urlPattern) {
          return rule;
        }
      } else if (rule.matchType === "regex") {
        try {
          const regex = new RegExp(rule.urlPattern);
          if (regex.test(rawStr) || regex.test(resolvedStr)) {
            return rule;
          }
        } catch {
          // Ignore malformed regex
        }
      } else {
        if (
          rawStr.includes(rule.urlPattern) ||
          resolvedStr.includes(rule.urlPattern)
        ) {
          return rule;
        }
      }
    }
    return null;
  }

  function emitTelemetry(info) {
    try {
      window.postMessage(
        {
          source: "ui5-devtools-mock",
          payload: {
            url: info.url,
            resolvedUrl: info.resolvedUrl,
            method: info.method,
            status: info.status,
            statusText: info.statusText,
            requestHeaders: info.requestHeaders || [],
            responseHeaders: info.responseHeaders || [],
            requestBodyRaw: info.requestBodyRaw ?? null,
            responseBodyRaw: info.responseBodyRaw ?? "",
            mimeType: info.mimeType || "",
            durationMs: info.durationMs ?? 0,
            timestamp: Date.now(),
            isMocked: true,
            mockRuleId: info.mockRuleId || null,
            isBatch: Boolean(info.isBatch),
          },
        },
        "*"
      );
    } catch {
      // Ignore postMessage failure
    }
  }

  function delayWithAbort(ms, signal) {
    if (signal && signal.aborted) {
      const err = new DOMException("The operation was aborted.", "AbortError");
      return Promise.reject(err);
    }
    if (!ms || ms <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      let timerId = null;
      const onAbort = () => {
        if (timerId !== null) clearTimeout(timerId);
        reject(new DOMException("The operation was aborted.", "AbortError"));
      };
      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }
      timerId = setTimeout(() => {
        if (signal) {
          signal.removeEventListener("abort", onAbort);
        }
        resolve();
      }, ms);
    });
  }

  function normalizeLineEndings(text) {
    return String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  }

  function extractBoundary(contentType, bodyText) {
    if (contentType) {
      const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
      if (match) return (match[1] || match[2]).trim();
    }
    if (bodyText) {
      const firstLine = normalizeLineEndings(bodyText)
        .split("\n")
        .find((l) => l.trim().startsWith("--"));
      if (firstLine) {
        return firstLine.trim().replace(/^--/, "").replace(/--$/, "");
      }
    }
    return null;
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function splitMultipartParts(text, boundary) {
    if (!text || !boundary) return [];
    const normalized = normalizeLineEndings(text);
    const delimiterRegex = new RegExp(
      `(?:^|\\n)--${escapeRegExp(boundary)}(--)?[ \\t]*(?=\\n|$)`,
      "g"
    );
    const parts = [];
    let partStart = -1;
    let closed = false;
    let match;

    while ((match = delimiterRegex.exec(normalized)) !== null) {
      if (partStart !== -1 && match.index > partStart) {
        const chunk = normalized.slice(partStart, match.index);
        if (chunk.trim() !== "" && chunk.trim() !== "--") {
          parts.push(chunk);
        }
      }
      if (match[1] === "--") {
        closed = true;
        break;
      }
      const afterMatch = match.index + match[0].length;
      partStart = normalized[afterMatch] === "\n" ? afterMatch + 1 : afterMatch;
    }

    if (!closed && partStart !== -1 && partStart < normalized.length) {
      const tail = normalized.slice(partStart);
      if (tail.trim() !== "" && tail.trim() !== "--") {
        parts.push(tail);
      }
    }

    return parts;
  }

  function parseRawHeaders(block) {
    const headers = [];
    for (const line of block.split("\n")) {
      const idx = line.indexOf(":");
      if (idx > 0) {
        headers.push({
          name: line.slice(0, idx).trim(),
          value: line.slice(idx + 1).trim(),
        });
      }
    }
    return headers;
  }

  function parseSingleHttpRequestPart(partText, changesetId) {
    const normalized = normalizeLineEndings(partText);
    const firstSep = normalized.indexOf("\n\n");
    let afterMime = normalized;
    if (firstSep !== -1) {
      const maybeMimeHeaders = normalized.slice(0, firstSep);
      if (/content-type\s*:\s*application\/http/i.test(maybeMimeHeaders)) {
        afterMime = normalized.slice(firstSep + 2);
      }
    }

    const reqLineSep = afterMime.indexOf("\n\n");
    const reqHeadBlock =
      reqLineSep !== -1 ? afterMime.slice(0, reqLineSep) : afterMime;
    const reqBody =
      reqLineSep !== -1 ? afterMime.slice(reqLineSep + 2) : "";

    const lines = reqHeadBlock.split("\n").filter((l) => l.length > 0);
    const requestLineIndex = lines.findIndex((l) =>
      /^(GET|POST|PUT|PATCH|MERGE|DELETE|HEAD|OPTIONS)\s+\S+\s+HTTP\/\d\.\d/i.test(
        l.trim()
      )
    );
    if (requestLineIndex === -1) return null;

    const reqLineMatch = lines[requestLineIndex]
      .trim()
      .match(
        /^(GET|POST|PUT|PATCH|MERGE|DELETE|HEAD|OPTIONS)\s+(\S+)\s+(HTTP\/\d\.\d)/i
      );
    if (!reqLineMatch) return null;

    const headers = parseRawHeaders(
      lines.slice(requestLineIndex + 1).join("\n")
    );

    return {
      changesetId: changesetId || null,
      method: reqLineMatch[1].toUpperCase(),
      url: reqLineMatch[2],
      httpVersion: reqLineMatch[3],
      headers,
      body: reqBody,
      rawPart: partText,
    };
  }

  function extractChangesetBoundary(outerHeaders) {
    if (!outerHeaders) return null;
    const headers = parseRawHeaders(outerHeaders);
    const ct = findHeader(headers, "content-type");
    if (!ct || !/^multipart\/mixed\b/i.test(ct.trim())) {
      return null;
    }
    const bMatch = ct.match(/(?:^|;)\s*boundary=(?:"([^"]+)"|([^;\s]+))/i);
    return bMatch ? (bMatch[1] || bMatch[2]).trim() : null;
  }

  function parseBatchRequestParts(bodyText, contentType) {
    const boundary = extractBoundary(contentType, bodyText);
    if (!boundary) return null;

    const topParts = splitMultipartParts(bodyText, boundary);
    const subRequests = [];

    for (const part of topParts) {
      const normalized = normalizeLineEndings(part);
      const firstSep = normalized.indexOf("\n\n");
      const outerHeaders = firstSep !== -1 ? normalized.slice(0, firstSep) : "";
      const csBoundary = extractChangesetBoundary(outerHeaders);
      if (csBoundary && firstSep !== -1) {
        const innerBody = normalized.slice(firstSep + 2);
        const innerParts = splitMultipartParts(innerBody, csBoundary);
        for (const inner of innerParts) {
          const parsed = parseSingleHttpRequestPart(inner, csBoundary);
          if (parsed) subRequests.push(parsed);
        }
      } else {
        const parsed = parseSingleHttpRequestPart(part, null);
        if (parsed) subRequests.push(parsed);
      }
    }

    return subRequests.length > 0 ? { boundary, parts: subRequests } : null;
  }

  function parseSingleHttpResponsePart(partText) {
    const normalized = normalizeLineEndings(partText);
    const httpIdx = normalized.search(/HTTP\/\d\.\d\s+\d{3}/);
    if (httpIdx === -1) return null;
    const httpBlock = normalized.slice(httpIdx);
    const sep = httpBlock.indexOf("\n\n");
    const head = sep !== -1 ? httpBlock.slice(0, sep) : httpBlock;
    const body = sep !== -1 ? httpBlock.slice(sep + 2) : "";
    const statusMatch = head
      .split("\n")[0]
      .match(/HTTP\/\d\.\d\s+(\d{3})\s*(.*)/);
    const status = statusMatch ? Number.parseInt(statusMatch[1], 10) : 200;
    const statusText = statusMatch ? statusMatch[2].trim() : "OK";
    const headers = parseRawHeaders(head.split("\n").slice(1).join("\n"));

    return {
      status,
      statusText,
      headers,
      body,
      rawHttp: httpBlock.replace(/\n/g, "\r\n"),
    };
  }

  function parseBatchResponseParts(respText, contentType) {
    const boundary = extractBoundary(contentType, respText);
    if (!boundary) return [];
    const topParts = splitMultipartParts(respText, boundary);
    const results = [];

    for (const part of topParts) {
      const normalized = normalizeLineEndings(part);
      const firstSep = normalized.indexOf("\n\n");
      const outerHeaders = firstSep !== -1 ? normalized.slice(0, firstSep) : "";
      const csBoundary = extractChangesetBoundary(outerHeaders);
      if (csBoundary && firstSep !== -1) {
        const innerBody = normalized.slice(firstSep + 2);
        const innerParts = splitMultipartParts(innerBody, csBoundary);
        for (const inner of innerParts) {
          const parsed = parseSingleHttpResponsePart(inner);
          if (parsed) results.push(parsed);
        }
      } else {
        const parsed = parseSingleHttpResponsePart(part);
        if (parsed) results.push(parsed);
      }
    }
    return results;
  }

  function formatRuleAsHttpPart(rule) {
    const headersList = rule.headers && rule.headers.length
      ? rule.headers
      : [{ name: "content-type", value: "application/json" }];
    const headerLines = headersList
      .map((h) => `${h.name}: ${h.value}`)
      .join("\r\n");
    const bodyText = NULL_BODY_STATUSES.has(rule.status)
      ? ""
      : String(rule.body ?? "");

    return [
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      `HTTP/1.1 ${rule.status} ${rule.statusText || "OK"}`,
      headerLines,
      "",
      bodyText,
    ].join("\r\n");
  }

  function formatRawHttpAsPart(rawHttp) {
    return [
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      rawHttp,
    ].join("\r\n");
  }

  function serializeBatchResponseItems(items, boundary) {
    const groups = [];

    for (const item of items) {
      const prevGroup = groups[groups.length - 1];
      if (item.changesetId) {
        if (prevGroup && prevGroup.changesetId === item.changesetId) {
          prevGroup.partBodies.push(item.partBody);
        } else {
          groups.push({
            changesetId: item.changesetId,
            partBodies: [item.partBody],
          });
        }
      } else {
        groups.push({ changesetId: null, partBodies: [item.partBody] });
      }
    }

    const chunks = [];
    let csIndex = 0;
    for (const group of groups) {
      if (group.changesetId) {
        csIndex += 1;
        const csRespBoundary = `changesetresponse_${Date.now()}_${csIndex}_${Math.random()
          .toString(36)
          .slice(2, 6)}`;
        const inner = group.partBodies
          .map((p) => `--${csRespBoundary}\r\n${p}\r\n`)
          .join("");
        chunks.push(
          [
            `--${boundary}`,
            `Content-Type: multipart/mixed; boundary=${csRespBoundary}`,
            "",
            `${inner}--${csRespBoundary}--`,
          ].join("\r\n") + "\r\n"
        );
      } else {
        chunks.push(`--${boundary}\r\n${group.partBodies[0]}\r\n`);
      }
    }
    return `${chunks.join("")}--${boundary}--\r\n`;
  }

  function formatRequestPartLines(part) {
    const headerLines = (part.headers || [])
      .map((h) => `${h.name}: ${h.value}`)
      .join("\r\n");
    const lines = [
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      `${part.method} ${part.url} ${part.httpVersion || "HTTP/1.1"}`,
    ];
    if (headerLines) {
      lines.push(headerLines);
    }
    lines.push("", part.body || "");
    return lines.join("\r\n");
  }

  function serializeUnmatchedBatchRequest(unmatchedParts, boundary) {
    const groups = [];

    for (const part of unmatchedParts) {
      const prevGroup = groups[groups.length - 1];
      if (part.changesetId) {
        if (prevGroup && prevGroup.changesetId === part.changesetId) {
          prevGroup.parts.push(part);
        } else {
          groups.push({ changesetId: part.changesetId, parts: [part] });
        }
      } else {
        groups.push({ changesetId: null, parts: [part] });
      }
    }

    const chunks = [];
    for (const group of groups) {
      if (group.changesetId) {
        const csBoundary = group.changesetId;
        const innerChunks = group.parts
          .map((p) => `--${csBoundary}\r\n${formatRequestPartLines(p)}\r\n`)
          .join("");
        chunks.push(
          [
            `--${boundary}`,
            `Content-Type: multipart/mixed; boundary=${csBoundary}`,
            "",
            `${innerChunks}--${csBoundary}--`,
          ].join("\r\n") + "\r\n"
        );
      } else {
        chunks.push(
          `--${boundary}\r\n${formatRequestPartLines(group.parts[0])}\r\n`
        );
      }
    }
    return `${chunks.join("")}--${boundary}--\r\n`;
  }

  function buildSyntheticResponse(rule) {
    const headersObj = headersToObject(rule.headers);
    const bodyArg = NULL_BODY_STATUSES.has(rule.status) ? null : rule.body;
    return new Response(bodyArg, {
      status: rule.status,
      statusText: rule.statusText || "OK",
      headers: headersObj,
    });
  }

  function isBatchCandidate(url, method, headers, bodyText) {
    if (String(method || "GET").toUpperCase() !== "POST") return false;
    const ct = findHeader(headers, "content-type").toLowerCase();
    const cleanPath = String(url || "").split("#")[0].split("?")[0].toLowerCase();
    return (
      cleanPath.endsWith("/$batch") ||
      ct.includes("multipart/mixed") ||
      (typeof bodyText === "string" && bodyText.trim().startsWith("--batch"))
    );
  }

  function matchBatchParts(parsedBatch, batchUrl) {
    const batchBase = inferBatchBase(batchUrl);
    const matches = [];
    let matchedCount = 0;

    for (const part of parsedBatch.parts) {
      const resolvedSub = resolveBatchSubUrl(part.url, batchBase);
      const matchedRule = matchRequest(part.url, part.method, {
        resolvedUrl: resolvedSub,
        forBatchSub: true,
      });
      if (matchedRule) matchedCount += 1;
      matches.push({ part, matchedRule });
    }

    return { matches, matchedCount };
  }

  async function hookedFetch(input, init = {}) {
    const started = performance.now();
    const isRequestObj = typeof Request !== "undefined" && input instanceof Request;
    const url = isRequestObj ? input.url : String(input || "");
    const resolvedUrl = resolveFullUrl(url);
    const method = String(
      init?.method || (isRequestObj ? input.method : "GET")
    ).toUpperCase();
    const requestHeaders = cloneHeaders(
      init?.headers || (isRequestObj ? input.headers : [])
    );
    const signal = init?.signal || (isRequestObj ? input.signal : undefined);

    let requestBodyRaw = null;
    if (init && init.body !== undefined && init.body !== null) {
      requestBodyRaw =
        typeof init.body === "string" ? init.body : String(init.body);
    } else if (enabled && rules.length > 0 && isRequestObj && method !== "GET" && method !== "HEAD") {
      try {
        requestBodyRaw = await input.clone().text();
      } catch {
        requestBodyRaw = null;
      }
    }

    const observeFetch = (promise) =>
      promise.then((resp) => {
        try {
          resp
            .clone()
            .text()
            .then((text) => {
              emitTelemetry({
                url: resolvedUrl,
                method,
                status: resp.status,
                statusText: resp.statusText || "",
                requestHeaders,
                responseHeaders: Array.from(resp.headers?.entries?.() || []).map(
                  ([name, value]) => ({ name, value })
                ),
                requestBodyRaw,
                responseBodyRaw: text,
                mocked: false,
                durationMs: Math.round(performance.now() - started),
                isBatch: isBatchCandidate(url, method, requestHeaders, requestBodyRaw),
              });
            })
            .catch(() => {});
        } catch {
          // ignore clone errors
        }
        return resp;
      });

    if (!enabled || rules.length === 0) {
      return observeFetch(originals.fetch(input, init));
    }

    const directRule = matchRequest(url, method, { resolvedUrl });
    if (directRule) {
      const started = performance.now();
      await delayWithAbort(directRule.delayMs, signal);
      const response = buildSyntheticResponse(directRule);
      const durationMs = Math.max(0, Math.round((performance.now() - started) * 100) / 100);
      emitTelemetry({
        url,
        resolvedUrl,
        method,
        status: directRule.status,
        statusText: directRule.statusText,
        requestHeaders,
        responseHeaders: directRule.headers,
        requestBodyRaw,
        responseBodyRaw: NULL_BODY_STATUSES.has(directRule.status)
          ? ""
          : directRule.body,
        mimeType: findHeader(directRule.headers, "content-type"),
        durationMs,
        mockRuleId: directRule.id,
        isBatch: false,
      });
      return response;
    }

    if (isBatchCandidate(url, method, requestHeaders, requestBodyRaw)) {
      const reqCt = findHeader(requestHeaders, "content-type");
      const parsedBatch = parseBatchRequestParts(requestBodyRaw, reqCt);
      if (parsedBatch && parsedBatch.parts.length > 0) {
        const { matches, matchedCount } = matchBatchParts(parsedBatch, url);
        if (matchedCount > 0) {
          const started = performance.now();
          const maxDelay = matches.reduce(
            (acc, m) =>
              m.matchedRule ? Math.max(acc, m.matchedRule.delayMs || 0) : acc,
            0
          );
          await delayWithAbort(maxDelay, signal);

          const respBoundary = `batch_mock_${Date.now()}_${Math.random()
            .toString(36)
            .slice(2, 8)}`;
          const firstRuleId =
            matches.find((m) => m.matchedRule)?.matchedRule?.id || null;

          if (matchedCount === matches.length) {
            const responseItems = matches.map((m) => ({
              changesetId: m.part.changesetId,
              partBody: formatRuleAsHttpPart(m.matchedRule),
            }));
            const batchRespBody = serializeBatchResponseItems(
              responseItems,
              respBoundary
            );
            const respHeaders = [
              {
                name: "content-type",
                value: `multipart/mixed; boundary=${respBoundary}`,
              },
            ];
            const durationMs = Math.max(
              0,
              Math.round((performance.now() - started) * 100) / 100
            );
            emitTelemetry({
              url,
              resolvedUrl,
              method,
              status: 202,
              statusText: "Accepted",
              requestHeaders,
              responseHeaders: respHeaders,
              requestBodyRaw,
              responseBodyRaw: batchRespBody,
              mimeType: respHeaders[0].value,
              durationMs,
              mockRuleId: firstRuleId,
              isBatch: true,
            });
            return new Response(batchRespBody, {
              status: 202,
              statusText: "Accepted",
              headers: headersToObject(respHeaders),
            });
          }

          const unmatchedParts = matches
            .filter((m) => !m.matchedRule)
            .map((m) => m.part);
          const forwardBoundary = `batch_fwd_${Date.now()}`;
          const forwardBody = serializeUnmatchedBatchRequest(
            unmatchedParts,
            forwardBoundary
          );
          const forwardHeaders = headersToObject(
            requestHeaders.filter(
              (h) => h.name.toLowerCase() !== "content-type"
            )
          );
          forwardHeaders["content-type"] = `multipart/mixed; boundary=${forwardBoundary}`;

          const forwardInit = {
            method: "POST",
            headers: forwardHeaders,
            body: forwardBody,
            credentials: init?.credentials || (isRequestObj ? input.credentials : undefined),
            signal,
          };

          const realResp = await originals.fetch(url, forwardInit);
          const realText =
            typeof realResp.clone === "function"
              ? await realResp.clone().text()
              : await realResp.text();
          const realCt = realResp.headers.get("content-type") || "";
          const realParts = parseBatchResponseParts(realText, realCt);

          if (realResp.status >= 400 && realParts.length === 0) {
            if (typeof realResp.clone === "function") {
              return realResp;
            }
            return new Response(
              NULL_BODY_STATUSES.has(realResp.status) ? null : realText,
              {
                status: realResp.status,
                statusText: realResp.statusText,
                headers: realResp.headers,
              }
            );
          }

          let realIdx = 0;
          const splicedItems = matches.map((m) => {
            if (m.matchedRule) {
              return {
                changesetId: m.part.changesetId,
                partBody: formatRuleAsHttpPart(m.matchedRule),
              };
            }
            const realPart = realParts[realIdx++];
            return {
              changesetId: m.part.changesetId,
              partBody: realPart
                ? formatRawHttpAsPart(realPart.rawHttp)
                : formatRawHttpAsPart(
                    "HTTP/1.1 502 Bad Gateway\r\ncontent-type: text/plain\r\n\r\nMissing batch response part"
                  ),
            };
          });

          const batchRespBody = serializeBatchResponseItems(
            splicedItems,
            respBoundary
          );
          const respHeaders = [
            {
              name: "content-type",
              value: `multipart/mixed; boundary=${respBoundary}`,
            },
          ];
          const durationMs = Math.max(
            0,
            Math.round((performance.now() - started) * 100) / 100
          );
          emitTelemetry({
            url,
            resolvedUrl,
            method,
            status: 202,
            statusText: "Accepted",
            requestHeaders,
            responseHeaders: respHeaders,
            requestBodyRaw,
            responseBodyRaw: batchRespBody,
            mimeType: respHeaders[0].value,
            durationMs,
            mockRuleId: firstRuleId,
            isBatch: true,
          });
          return new Response(batchRespBody, {
            status: 202,
            statusText: "Accepted",
            headers: headersToObject(respHeaders),
          });
        }
      }
    }

    return originals.fetch(input, init);
  }

  function convertXhrResponse(bodyText, responseType, mimeType) {
    const type = responseType || "";
    if (type === "" || type === "text") {
      return bodyText;
    }
    if (type === "json") {
      try {
        return JSON.parse(bodyText);
      } catch {
        return null;
      }
    }
    if (type === "arraybuffer") {
      const encoded = new TextEncoder().encode(bodyText);
      const buffer = new ArrayBuffer(encoded.byteLength);
      new Uint8Array(buffer).set(encoded);
      return buffer;
    }
    if (type === "blob") {
      return new Blob([bodyText], {
        type: mimeType || "application/octet-stream",
      });
    }
    if (type === "document") {
      try {
        return new DOMParser().parseFromString(
          bodyText,
          mimeType && mimeType.includes("xml") ? "text/xml" : "text/html"
        );
      } catch {
        return null;
      }
    }
    return bodyText;
  }

  const MOCK_XHR_OWN_KEYS = [
    "readyState",
    "status",
    "statusText",
    "responseURL",
    "responseText",
    "response",
    "responseXML",
    "getResponseHeader",
    "getAllResponseHeaders",
  ];

  function clearMockXhrProperties(xhr) {
    for (const key of MOCK_XHR_OWN_KEYS) {
      if (Object.prototype.hasOwnProperty.call(xhr, key)) {
        try {
          delete xhr[key];
        } catch {
          // Ignore non-configurable own properties
        }
      }
    }
  }

  function defineMockXhrProperties(xhr, state) {
    const props = {
      readyState: { configurable: true, get: () => state.readyState },
      status: { configurable: true, get: () => state.status },
      statusText: { configurable: true, get: () => state.statusText },
      responseURL: { configurable: true, get: () => state.responseURL },
      responseText: {
        configurable: true,
        get: () => {
          if (
            state.responseType &&
            state.responseType !== "" &&
            state.responseType !== "text"
          ) {
            throw new DOMException(
              "Failed to read 'responseText' when responseType is not text.",
              "InvalidStateError"
            );
          }
          return state.responseText;
        },
      },
      response: { configurable: true, get: () => state.response },
      responseXML: { configurable: true, get: () => state.responseXML },
    };
    Object.defineProperties(xhr, props);

    xhr.getResponseHeader = function (name) {
      if (!name || state.readyState < 2) return null;
      const lower = String(name).toLowerCase();
      const matched = state.responseHeaders.filter(
        (h) => h.name.toLowerCase() === lower
      );
      return matched.length > 0
        ? matched.map((h) => h.value).join(", ")
        : null;
    };

    xhr.getAllResponseHeaders = function () {
      if (state.readyState < 2) return "";
      return state.responseHeaders
        .map((h) => `${h.name.toLowerCase()}: ${h.value}\r\n`)
        .join("");
    };
  }

  function deliverMockXhr(xhr, meta, opts) {
    const state = {
      readyState: 1,
      status: 0,
      statusText: "",
      responseURL: meta.resolvedUrl,
      responseText: "",
      response: "",
      responseXML: null,
      responseType: xhr.responseType || "",
      responseHeaders: opts.responseHeaders || [],
    };
    meta.mockState = state;
    meta.mocked = true;
    defineMockXhrProperties(xhr, state);

    const started = performance.now();
    const finalize = () => {
      if (meta.aborted) return;
      state.responseType = xhr.responseType || "";
      state.status = opts.status;
      state.statusText = opts.statusText || "OK";
      state.responseHeaders = opts.responseHeaders || [];
      const bodyStr = NULL_BODY_STATUSES.has(opts.status)
        ? ""
        : String(opts.body ?? "");
      state.responseText = bodyStr;
      const mimeType =
        meta.overrideMime ||
        findHeader(state.responseHeaders, "content-type");
      state.response = convertXhrResponse(bodyStr, state.responseType, mimeType);
      state.responseXML =
        state.responseType === "document" ? state.response : null;

      state.readyState = 2;
      xhr.dispatchEvent(new Event("readystatechange"));
      if (meta.aborted) return;

      state.readyState = 3;
      xhr.dispatchEvent(new Event("readystatechange"));
      if (meta.aborted) return;

      state.readyState = 4;
      xhr.dispatchEvent(new Event("readystatechange"));
      xhr.dispatchEvent(new Event("load"));
      xhr.dispatchEvent(new Event("loadend"));

      const durationMs = Math.max(
        0,
        Math.round((performance.now() - started) * 100) / 100
      );
      emitTelemetry({
        url: meta.url,
        resolvedUrl: meta.resolvedUrl,
        method: meta.method,
        status: opts.status,
        statusText: opts.statusText,
        requestHeaders: meta.requestHeaders,
        responseHeaders: state.responseHeaders,
        requestBodyRaw: opts.requestBodyRaw,
        responseBodyRaw: bodyStr,
        mimeType,
        durationMs,
        mockRuleId: opts.mockRuleId,
        isBatch: Boolean(opts.isBatch),
      });
    };

    const delayMs = opts.delayMs || 0;
    if (delayMs > 0) {
      meta.timerId = setTimeout(() => {
        meta.timerId = null;
        finalize();
      }, delayMs);
    } else {
      Promise.resolve().then(finalize);
    }
  }

  function sendInternalRealXhr(url, headersObj, body, meta, withCredentials) {
    return new Promise((resolve, reject) => {
      const internal = new XMLHttpRequest();
      if (meta) {
        meta.cancelInternal = () => {
          try {
            originals.xhrAbort.call(internal);
          } catch {
            // Ignore abort error on internal XHR
          }
        };
      }
      xhrMeta.set(internal, {
        bypass: true,
        method: "POST",
        url,
        resolvedUrl: resolveFullUrl(url),
        requestHeaders: [],
      });
      internal.addEventListener("load", () => {
        const rawHdrs = internal.getAllResponseHeaders() || "";
        const parsedHdrs = parseRawHeaders(normalizeLineEndings(rawHdrs));
        resolve({
          status: internal.status,
          statusText: internal.statusText,
          contentType: internal.getResponseHeader("content-type") || "",
          headers: parsedHdrs,
          body: internal.responseText || "",
        });
      });
      internal.addEventListener("error", () => {
        reject(new Error("Network error forwarding partial $batch XHR"));
      });
      originals.xhrOpen.call(internal, "POST", url, true);
      internal.withCredentials = Boolean(withCredentials);
      for (const [k, v] of Object.entries(headersObj)) {
        originals.xhrSetRequestHeader.call(internal, k, v);
      }
      originals.xhrSend.call(internal, body);
    });
  }

  XMLHttpRequest.prototype.open = function (method, url, async, user, password) {
    const existing = xhrMeta.get(this);
    if (!existing?.bypass) {
      if (existing?.timerId !== null && existing?.timerId !== undefined) {
        clearTimeout(existing.timerId);
      }
      if (existing?.cancelInternal) {
        existing.cancelInternal();
      }
      if (existing) {
        existing.aborted = true;
        existing.mocked = false;
        existing.mockState = null;
      }
      clearMockXhrProperties(this);
      xhrMeta.set(this, {
        bypass: false,
        method: String(method || "GET").toUpperCase(),
        url: String(url || ""),
        resolvedUrl: resolveFullUrl(url),
        async: async !== false,
        requestHeaders: [],
        overrideMime: "",
        aborted: false,
        mocked: false,
        mockState: null,
        timerId: null,
        cancelInternal: null,
      });
    }
    return originals.xhrOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    const meta = xhrMeta.get(this);
    if (meta && !meta.bypass) {
      meta.requestHeaders.push({
        name: String(name),
        value: String(value ?? ""),
      });
    }
    return originals.xhrSetRequestHeader.apply(this, arguments);
  };

  XMLHttpRequest.prototype.overrideMimeType = function (mime) {
    const meta = xhrMeta.get(this);
    if (meta && !meta.bypass) {
      meta.overrideMime = String(mime || "");
    }
    return originals.xhrOverrideMimeType.apply(this, arguments);
  };

  XMLHttpRequest.prototype.abort = function () {
    const meta = xhrMeta.get(this);
    if (meta && !meta.bypass && meta.mocked) {
      meta.aborted = true;
      if (meta.timerId !== null) {
        clearTimeout(meta.timerId);
        meta.timerId = null;
      }
      if (meta.cancelInternal) {
        meta.cancelInternal();
      }
      if (meta.mockState) {
        meta.mockState.readyState = 0;
      }
      this.dispatchEvent(new Event("abort"));
      this.dispatchEvent(new Event("loadend"));
      return;
    }
    return originals.xhrAbort.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function (body) {
    const meta = xhrMeta.get(this);
    const requestBodyRaw =
      body === undefined || body === null
        ? null
        : typeof body === "string"
          ? body
          : String(body);

    const observeXhr = () => {
      if (meta && !meta.bypass) {
        const started = performance.now();
        try {
          this.addEventListener("loadend", () => {
            try {
              const respText =
                !this.responseType || this.responseType === "text"
                  ? this.responseText || ""
                  : "";
              emitTelemetry({
                url: meta.resolvedUrl || resolveFullUrl(meta.url),
                method: meta.method,
                status: this.status || 0,
                statusText: this.statusText || "",
                requestHeaders: cloneHeaders(meta.headers),
                responseHeaders: [],
                requestBodyRaw,
                responseBodyRaw: respText,
                mocked: false,
                durationMs: Math.round(performance.now() - started),
                isBatch: isBatchCandidate(
                  meta.url,
                  meta.method,
                  meta.headers,
                  requestBodyRaw
                ),
              });
            } catch {
              // ignore telemetry errors
            }
          });
        } catch {
          // ignore listener errors
        }
      }
      return originals.xhrSend.apply(this, arguments);
    };

    if (!meta || meta.bypass || !enabled || rules.length === 0) {
      return observeXhr();
    }

    const directRule = matchRequest(meta.url, meta.method, {
      resolvedUrl: meta.resolvedUrl,
    });
    if (directRule) {
      deliverMockXhr(this, meta, {
        status: directRule.status,
        statusText: directRule.statusText,
        responseHeaders: directRule.headers,
        body: directRule.body,
        delayMs: directRule.delayMs,
        requestBodyRaw,
        mockRuleId: directRule.id,
        isBatch: false,
      });
      return;
    }

    if (
      isBatchCandidate(
        meta.url,
        meta.method,
        meta.requestHeaders,
        requestBodyRaw
      )
    ) {
      const reqCt = findHeader(meta.requestHeaders, "content-type");
      const parsedBatch = parseBatchRequestParts(requestBodyRaw, reqCt);
      if (parsedBatch && parsedBatch.parts.length > 0) {
        const { matches, matchedCount } = matchBatchParts(parsedBatch, meta.url);
        if (matchedCount > 0) {
          const maxDelay = matches.reduce(
            (acc, m) =>
              m.matchedRule ? Math.max(acc, m.matchedRule.delayMs || 0) : acc,
            0
          );
          const respBoundary = `batch_mock_${Date.now()}_${Math.random()
            .toString(36)
            .slice(2, 8)}`;
          const firstRuleId =
            matches.find((m) => m.matchedRule)?.matchedRule?.id || null;
          const respHeaders = [
            {
              name: "content-type",
              value: `multipart/mixed; boundary=${respBoundary}`,
            },
          ];

          if (matchedCount === matches.length) {
            const responseItems = matches.map((m) => ({
              changesetId: m.part.changesetId,
              partBody: formatRuleAsHttpPart(m.matchedRule),
            }));
            const batchRespBody = serializeBatchResponseItems(
              responseItems,
              respBoundary
            );
            deliverMockXhr(this, meta, {
              status: 202,
              statusText: "Accepted",
              responseHeaders: respHeaders,
              body: batchRespBody,
              delayMs: maxDelay,
              requestBodyRaw,
              mockRuleId: firstRuleId,
              isBatch: true,
            });
            return;
          }

          meta.mocked = true;
          const self = this;
          const state = {
            readyState: 1,
            status: 0,
            statusText: "",
            responseURL: meta.resolvedUrl,
            responseText: "",
            response: "",
            responseXML: null,
            responseType: self.responseType || "",
            responseHeaders: respHeaders,
          };
          meta.mockState = state;
          defineMockXhrProperties(self, state);

          const unmatchedParts = matches
            .filter((m) => !m.matchedRule)
            .map((m) => m.part);
          const forwardBoundary = `batch_fwd_${Date.now()}`;
          const forwardBody = serializeUnmatchedBatchRequest(
            unmatchedParts,
            forwardBoundary
          );
          const forwardHeaders = headersToObject(
            meta.requestHeaders.filter(
              (h) => h.name.toLowerCase() !== "content-type"
            )
          );
          forwardHeaders["content-type"] = `multipart/mixed; boundary=${forwardBoundary}`;

          const started = performance.now();
          sendInternalRealXhr(
            meta.url,
            forwardHeaders,
            forwardBody,
            meta,
            Boolean(self.withCredentials)
          )
            .then((realResp) => {
              if (meta.aborted) return;
              const realParts = parseBatchResponseParts(
                realResp.body,
                realResp.contentType
              );
              if (realResp.status >= 400 && realParts.length === 0) {
                const errHeaders =
                  realResp.headers && realResp.headers.length > 0
                    ? realResp.headers
                    : realResp.contentType
                      ? [{ name: "content-type", value: realResp.contentType }]
                      : [];
                const finishErrorPassthrough = () => {
                  if (meta.aborted) return;
                  state.responseType = self.responseType || "";
                  state.status = realResp.status;
                  state.statusText = realResp.statusText || "";
                  state.responseHeaders = errHeaders;
                  state.responseText = realResp.body;
                  state.response = convertXhrResponse(
                    realResp.body,
                    state.responseType,
                    realResp.contentType
                  );
                  state.responseXML =
                    state.responseType === "document" ? state.response : null;
                  state.readyState = 2;
                  self.dispatchEvent(new Event("readystatechange"));
                  if (meta.aborted) return;
                  state.readyState = 3;
                  self.dispatchEvent(new Event("readystatechange"));
                  if (meta.aborted) return;
                  state.readyState = 4;
                  self.dispatchEvent(new Event("readystatechange"));
                  self.dispatchEvent(new Event("load"));
                  self.dispatchEvent(new Event("loadend"));
                };
                if (maxDelay > 0) {
                  meta.timerId = setTimeout(finishErrorPassthrough, maxDelay);
                } else {
                  finishErrorPassthrough();
                }
                return;
              }

              let realIdx = 0;
              const splicedItems = matches.map((m) => {
                if (m.matchedRule) {
                  return {
                    changesetId: m.part.changesetId,
                    partBody: formatRuleAsHttpPart(m.matchedRule),
                  };
                }
                const realPart = realParts[realIdx++];
                return {
                  changesetId: m.part.changesetId,
                  partBody: realPart
                    ? formatRawHttpAsPart(realPart.rawHttp)
                    : formatRawHttpAsPart(
                        "HTTP/1.1 502 Bad Gateway\r\ncontent-type: text/plain\r\n\r\nMissing batch response part"
                      ),
                };
              });

              const batchRespBody = serializeBatchResponseItems(
                splicedItems,
                respBoundary
              );
              const finishPartial = () => {
                if (meta.aborted) return;
                state.responseType = self.responseType || "";
                state.status = 202;
                state.statusText = "Accepted";
                state.responseHeaders = respHeaders;
                state.responseText = batchRespBody;
                state.response = convertXhrResponse(
                  batchRespBody,
                  state.responseType,
                  respHeaders[0].value
                );
                state.readyState = 2;
                self.dispatchEvent(new Event("readystatechange"));
                if (meta.aborted) return;
                state.readyState = 3;
                self.dispatchEvent(new Event("readystatechange"));
                if (meta.aborted) return;
                state.readyState = 4;
                self.dispatchEvent(new Event("readystatechange"));
                self.dispatchEvent(new Event("load"));
                self.dispatchEvent(new Event("loadend"));
                emitTelemetry({
                  url: meta.url,
                  resolvedUrl: meta.resolvedUrl,
                  method: meta.method,
                  status: 202,
                  statusText: "Accepted",
                  requestHeaders: meta.requestHeaders,
                  responseHeaders: respHeaders,
                  requestBodyRaw,
                  responseBodyRaw: batchRespBody,
                  mimeType: respHeaders[0].value,
                  durationMs: Math.max(
                    0,
                    Math.round((performance.now() - started) * 100) / 100
                  ),
                  mockRuleId: firstRuleId,
                  isBatch: true,
                });
              };

              if (maxDelay > 0) {
                meta.timerId = setTimeout(finishPartial, maxDelay);
              } else {
                finishPartial();
              }
            })
            .catch(() => {
              if (!meta.aborted) {
                state.status = 0;
                state.statusText = "";
                state.responseHeaders = [];
                state.readyState = 4;
                self.dispatchEvent(new Event("readystatechange"));
                self.dispatchEvent(new Event("error"));
                self.dispatchEvent(new Event("loadend"));
              }
            });
          return;
        }
      }
    }

    return originals.xhrSend.apply(this, arguments);
  };

  if (originals.fetch) {
    window.fetch = hookedFetch;
  }

  window.__ui5DevtoolsMockHook = {
    __installed: true,
    setRules(nextRules) {
      rules = cloneRules(nextRules);
    },
    getRules() {
      return cloneRules(rules);
    },
    setEnabled(nextEnabled) {
      enabled = Boolean(nextEnabled);
    },
    isEnabled() {
      return enabled;
    },
    matchRequest(url, method, options) {
      return matchRequest(url, method, options);
    },
    uninstall() {
      if (originals.rawFetch) {
        window.fetch = originals.rawFetch;
      }
      XMLHttpRequest.prototype.open = originals.xhrOpen;
      XMLHttpRequest.prototype.setRequestHeader = originals.xhrSetRequestHeader;
      XMLHttpRequest.prototype.overrideMimeType = originals.xhrOverrideMimeType;
      XMLHttpRequest.prototype.send = originals.xhrSend;
      XMLHttpRequest.prototype.abort = originals.xhrAbort;
      XMLHttpRequest.prototype.getResponseHeader = originals.xhrGetResponseHeader;
      XMLHttpRequest.prototype.getAllResponseHeaders =
        originals.xhrGetAllResponseHeaders;
      delete window.__ui5DevtoolsMockHook;
    },
  };
})();
