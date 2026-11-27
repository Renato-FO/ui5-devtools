import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { reactive } from "vue";

import {
  MAX_BUFFER_SIZE,
  buildCapturedRequestData,
  createCaptureController,
} from "../devTools.js";
import {
  normalizeRequest,
  normalizeSubRequest,
  registerBatchParsers,
  inferServiceRoot,
  resolveRequestUrl,
  normalizeHeaders,
  tryParseJson,
} from "../utils/requestNormalizer.js";
import {
  useCrossTabSearch,
  resetCrossTabSearch,
} from "../composables/useCrossTabSearch.js";
import {
  MOCK_RULES_KEY,
  MOCK_ENABLED_KEY,
  createDefaultRule,
  normalizeMockRule,
  validateMockRule,
  getRules,
  setRules,
  saveRule,
  deleteRule,
  toggleRule,
  clearRules,
  getGlobalEnabled,
  setGlobalEnabled,
  resetMemoryStorage,
} from "../utils/mockStorage.js";
import { executePageFetch, syncMockRulesToTab } from "../utils/pageBridge.js";

const ROOT_DIR = resolve(__dirname, "../..");

function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT_DIR, relPath), "utf8");
}

function evalClassicScript(relPath) {
  const code = readRepoFile(relPath);
  const fn = new Function(code);
  fn();
}

describe("M1 Classic Script Compliance", () => {
  it("background.js, content.js, and networkHook.js contain zero ES import/export syntax", () => {
    for (const file of [
      "background.js",
      "src/scripts/content.js",
      "public/utils/networkHook.js",
    ]) {
      const src = readRepoFile(file);
      expect(src).not.toMatch(/^\s*(import|export)\s/m);
    }
  });
});

describe("F2: src/devTools.js", () => {
  it("buildCapturedRequestData extracts full capture metadata", () => {
    const req = {
      startedDateTime: "2026-11-26T12:00:00.000Z",
      time: 42.5,
      request: {
        url: "https://sap.example.com/odata/ZSRV/EmployeeSet?$top=5",
        method: "GET",
        headers: [{ name: "Accept", value: "application/json" }],
        postData: { text: "" },
      },
      response: {
        status: 200,
        statusText: "OK",
        headers: [{ name: "content-type", value: "application/json" }],
        content: { mimeType: "application/json" },
      },
    };

    const data = buildCapturedRequestData(req, '{"d":[]}', "", 77);
    expect(data).toEqual({
      tabId: 77,
      timestamp: Date.parse("2026-11-26T12:00:00.000Z"),
      durationMs: 42.5,
      mimeType: "application/json",
      encoding: "",
      url: "https://sap.example.com/odata/ZSRV/EmployeeSet?$top=5",
      method: "GET",
      status: 200,
      statusText: "OK",
      requestHeaders: [{ name: "Accept", value: "application/json" }],
      responseHeaders: [{ name: "content-type", value: "application/json" }],
      payload: { text: "" },
      responseBody: '{"d":[]}',
    });
  });

  it("buffers pre-panel requests with FIFO cap and flushes on get-buffered-requests", async () => {
    expect(MAX_BUFFER_SIZE).toBe(500);

    let panelShownCb = null;
    let requestFinishedCb = null;
    let messageCb = null;
    const sendMessage = vi.fn().mockResolvedValue(undefined);

    const mockChrome = {
      devtools: {
        inspectedWindow: { tabId: 12 },
        panels: {
          create: vi.fn((_title, _icon, _page, cb) => {
            cb({
              onShown: {
                addListener: (fn) => {
                  panelShownCb = fn;
                },
              },
            });
          }),
        },
        network: {
          onRequestFinished: {
            addListener: (fn) => {
              requestFinishedCb = fn;
            },
          },
        },
      },
      runtime: {
        sendMessage,
        onMessage: {
          addListener: (fn) => {
            messageCb = fn;
          },
        },
      },
    };

    const controller = createCaptureController(mockChrome, {
      maxBufferSize: 3,
    });
    controller.attach();

    expect(mockChrome.devtools.panels.create).toHaveBeenCalledWith(
      "UI5 Debugger",
      "icons/icon48.png",
      "index.html",
      expect.any(Function)
    );

    for (let i = 1; i <= 4; i++) {
      requestFinishedCb({
        request: { url: `https://example.com/${i}`, method: "GET", headers: [] },
        response: { status: 200, statusText: "OK", headers: [], content: {} },
        getContent: (cb) => cb(`body-${i}`, ""),
      });
    }

    expect(sendMessage).not.toHaveBeenCalled();
    expect(controller.getBuffer().map((m) => m.data.url)).toEqual([
      "https://example.com/2",
      "https://example.com/3",
      "https://example.com/4",
    ]);

    // Wrong tabId should NOT flush
    const wrongTabReply = vi.fn();
    messageCb({ type: "get-buffered-requests", tabId: 99 }, {}, wrongTabReply);
    expect(wrongTabReply).not.toHaveBeenCalled();
    expect(controller.getBuffer()).toHaveLength(3);

    // Matching tabId flushes and marks panel ready
    const reply = vi.fn();
    messageCb({ type: "get-buffered-requests", tabId: 12 }, {}, reply);
    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply.mock.calls[0][0].requests).toHaveLength(3);
    expect(controller.getBuffer()).toHaveLength(0);
    expect(controller.isPanelReady()).toBe(true);

    // Live request sends immediately
    requestFinishedCb({
      request: { url: "https://example.com/5", method: "POST", headers: [] },
      response: { status: 201, statusText: "Created", headers: [], content: {} },
      getContent: (cb) => cb("created", ""),
    });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0][0].data.url).toBe("https://example.com/5");

    // Receiving end error re-queues and flushes on panel.onShown WITHOUT manual setPanelReady(true)
    sendMessage.mockRejectedValueOnce(
      new Error("Could not establish connection. Receiving end does not exist.")
    );
    await controller.dispatchOrBuffer({ url: "https://example.com/6" });
    expect(controller.isPanelReady()).toBe(false);
    expect(controller.getBuffer()).toHaveLength(1);

    // If sendMessage fails again during panel.onShown, reverts panelReady to false and re-queues
    sendMessage.mockRejectedValueOnce(
      new Error("Could not establish connection. Receiving end does not exist.")
    );
    panelShownCb();
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.isPanelReady()).toBe(false);
    expect(controller.getBuffer()).toHaveLength(1);

    // When panel.onShown succeeds, flushes buffer automatically and keeps panelReady true
    sendMessage.mockResolvedValueOnce(undefined);
    panelShownCb();
    await Promise.resolve();
    expect(controller.getBuffer()).toHaveLength(0);
    expect(controller.isPanelReady()).toBe(true);
    expect(sendMessage).toHaveBeenCalledTimes(4);
  });

  it("handlePanelShown with empty buffer after Receiving end error sets panelReady=true for subsequent requests", async () => {
    let panelShownCb = null;
    const sendMessage = vi
      .fn()
      .mockRejectedValueOnce(
        new Error("Could not establish connection. Receiving end does not exist.")
      )
      .mockResolvedValue(undefined);

    const mockChrome = {
      devtools: {
        inspectedWindow: { tabId: 21 },
        panels: {
          create: vi.fn((_t, _i, _p, cb) => {
            cb({
              onShown: {
                addListener: (fn) => {
                  panelShownCb = fn;
                },
              },
            });
          }),
        },
        network: { onRequestFinished: { addListener: vi.fn() } },
      },
      runtime: {
        sendMessage,
        onMessage: { addListener: vi.fn() },
      },
    };

    const controller = createCaptureController(mockChrome, {
      initialPanelReady: true,
    });
    controller.attach();

    await controller.dispatchOrBuffer({ url: "https://example.com/fail" });
    expect(controller.isPanelReady()).toBe(false);
    expect(controller.getBuffer()).toHaveLength(1);

    // Drain buffer externally (e.g. via flushBuffer) so buffer is empty when panel.onShown fires
    controller.flushBuffer();
    expect(controller.getBuffer()).toHaveLength(0);

    panelShownCb();
    expect(controller.isPanelReady()).toBe(true);

    // Subsequent request should be dispatched immediately instead of buffered
    await controller.dispatchOrBuffer({ url: "https://example.com/after-shown" });
    expect(controller.getBuffer()).toHaveLength(0);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage.mock.calls[1][0].data.url).toBe(
      "https://example.com/after-shown"
    );
  });
});

describe("F2: src/utils/requestNormalizer.js", () => {
  afterEach(() => {
    registerBatchParsers({ parseBatchRequest: null, parseBatchResponse: null });
  });

  it("normalizes raw capture into full NormalizedRequest contract without crashing on non-JSON", () => {
    const raw = {
      tabId: 5,
      timestamp: 1700000000000,
      durationMs: 18.4,
      method: "get",
      url: "https://host/sap/opu/odata/sap/ZSRV/EmployeeSet('100')?$format=json",
      status: 200,
      statusText: "OK",
      requestHeaders: [{ name: "Accept", value: "application/json" }],
      responseHeaders: [{ name: "Content-Type", value: "application/xml" }],
      payload: { text: "" },
      responseBody: "<edmx:Edmx></edmx:Edmx>",
      isMocked: true,
      mockRuleId: "rule-1",
    };

    const norm = normalizeRequest(raw);
    expect(norm).toMatchObject({
      tabId: 5,
      timestamp: 1700000000000,
      durationMs: 18.4,
      method: "GET",
      url: raw.url,
      resolvedUrl: raw.url,
      serviceRoot: "https://host/sap/opu/odata/sap/ZSRV",
      name: "EmployeeSet",
      subtitle: raw.url,
      status: 200,
      statusText: "OK",
      mimeType: "application/xml",
      requestBodyRaw: "",
      requestBodyJson: null,
      responseBodyRaw: "<edmx:Edmx></edmx:Edmx>",
      responseBodyJson: null,
      isBatch: false,
      isSubRequest: false,
      parentId: null,
      changesetId: null,
      isReplayed: false,
      isMocked: true,
      mockRuleId: "rule-1",
      children: [],
    });
    expect(typeof norm.id).toBe("string");
    expect(norm.id.length).toBeGreaterThan(0);
  });

  it("infers serviceRoot, resolves relative URLs, and handles headers/JSON safely", () => {
    expect(inferServiceRoot("https://host/sap/opu/odata/sap/ZSRV/$batch")).toBe(
      "https://host/sap/opu/odata/sap/ZSRV"
    );
    expect(
      inferServiceRoot("https://host/sap/opu/odata/sap/ZSRV/$metadata")
    ).toBe("https://host/sap/opu/odata/sap/ZSRV");
    expect(
      inferServiceRoot("https://host/sap/opu/odata/sap/ZSRV/Orders(1)/$value")
    ).toBe("https://host/sap/opu/odata/sap/ZSRV");
    expect(
      resolveRequestUrl(
        "EmployeeSet?$top=10",
        "https://host/sap/opu/odata/sap/ZSRV"
      )
    ).toBe("https://host/sap/opu/odata/sap/ZSRV/EmployeeSet?$top=10");
    expect(normalizeHeaders({ Accept: "application/json" })).toEqual([
      { name: "Accept", value: "application/json" },
    ]);
    expect(tryParseJson("{bad")).toBeNull();
    expect(tryParseJson('{"ok":true}')).toEqual({ ok: true });
  });

  it("supports pluggable $batch parsers and falls back to empty children if absent or throwing", () => {
    const batchRaw = {
      id: "batch-1",
      method: "POST",
      url: "https://host/sap/opu/odata/sap/ZSRV/$batch",
      status: 202,
      statusText: "Accepted",
      requestHeaders: [
        { name: "Content-Type", value: "multipart/mixed; boundary=batch_1" },
      ],
      responseHeaders: [
        { name: "Content-Type", value: "multipart/mixed; boundary=batch_r" },
      ],
      requestBodyRaw: "--batch_1--",
      responseBodyRaw: "--batch_r--",
    };

    expect(normalizeRequest(batchRaw).isBatch).toBe(true);
    expect(normalizeRequest(batchRaw).children).toEqual([]);

    const normWithParser = normalizeRequest(batchRaw, {
      parseBatchRequest: () => ({
        parts: [
          {
            method: "POST",
            url: "EmployeeSet",
            changesetId: "changeset_1",
            headers: [{ name: "content-type", value: "application/json" }],
            bodyRaw: '{"Name":"Ana"}',
          },
        ],
      }),
      parseBatchResponse: () => ({
        parts: [
          {
            status: 201,
            statusText: "Created",
            headers: [{ name: "content-type", value: "application/json" }],
            bodyRaw: '{"d":{"Name":"Ana"}}',
          },
        ],
      }),
    });

    expect(normWithParser.children).toHaveLength(1);
    expect(normWithParser.children[0]).toMatchObject({
      id: "batch-1-0",
      isSubRequest: true,
      parentId: "batch-1",
      changesetId: "changeset_1",
      method: "POST",
      url: "EmployeeSet",
      resolvedUrl: "https://host/sap/opu/odata/sap/ZSRV/EmployeeSet",
      status: 201,
      requestBodyJson: { Name: "Ana" },
      responseBodyJson: { d: { Name: "Ana" } },
    });

    // Global registration + throwing parser resilience
    registerBatchParsers({
      parseBatchRequest: () => {
        throw new Error("corrupt");
      },
    });
    expect(normalizeRequest(batchRaw).children).toEqual([]);
    expect(normalizeSubRequest({ url: "FooSet" }, {}, { id: "p" }, 2).id).toBe(
      "p-2"
    );
  });

  it("preserves requestBodyRaw/responseBodyRaw and headers when re-normalizing sub-requests lacking parentId", () => {
    const renorm = normalizeRequest({
      id: "batch-renorm",
      method: "POST",
      url: "https://host/sap/opu/odata/sap/ZSRV/$batch",
      isBatch: true,
      children: [
        {
          isSubRequest: true,
          parentId: null,
          method: "POST",
          url: "OrderSet",
          status: 201,
          requestHeaders: [{ name: "Content-Type", value: "application/json" }],
          responseHeaders: [{ name: "Content-Type", value: "application/json" }],
          requestBodyRaw: '{"a":1}',
          responseBodyRaw: '{"b":2}',
        },
      ],
    });

    expect(renorm.children).toHaveLength(1);
    expect(renorm.children[0]).toMatchObject({
      parentId: "batch-renorm",
      requestBodyRaw: '{"a":1}',
      requestBodyJson: { a: 1 },
      responseBodyRaw: '{"b":2}',
      responseBodyJson: { b: 2 },
      requestHeaders: [{ name: "Content-Type", value: "application/json" }],
      responseHeaders: [{ name: "Content-Type", value: "application/json" }],
    });
  });
});

describe("F2: src/composables/useCrossTabSearch.js", () => {
  beforeEach(() => {
    resetCrossTabSearch();
  });

  it("switches activeTab and manages pendingSearch consumption", () => {
    const {
      activeTab,
      pendingSearch,
      setActiveTab,
      requestComponentSearch,
      consumePendingSearch,
      clearPendingSearch,
    } = useCrossTabSearch();

    expect(activeTab.value).toBe("Network");
    expect(pendingSearch.value).toBeNull();

    setActiveTab("Components");
    expect(activeTab.value).toBe("Components");
    setActiveTab("InvalidTab");
    expect(activeTab.value).toBe("Components");

    setActiveTab("Network");
    const created = requestComponentSearch({
      query: "  EmployeeName  ",
      mode: "model",
      source: "responseTab",
    });
    expect(activeTab.value).toBe("Components");
    expect(created).toMatchObject({
      query: "EmployeeName",
      mode: "model",
      source: "responseTab",
    });

    const consumed = consumePendingSearch();
    expect(consumed?.query).toBe("EmployeeName");
    expect(pendingSearch.value).toBeNull();

    requestComponentSearch({ query: "Test", mode: "unknown" });
    expect(pendingSearch.value?.mode).toBe("all");
    clearPendingSearch();
    expect(pendingSearch.value).toBeNull();
  });
});

describe("F3: src/utils/mockStorage.js", () => {
  beforeEach(() => {
    resetMemoryStorage();
    delete globalThis.chrome;
  });

  afterEach(() => {
    delete globalThis.chrome;
  });

  it("validates and normalizes mock rules", () => {
    const def = createDefaultRule({ urlPattern: "EmployeeSet", status: 999 });
    expect(def.status).toBe(599);
    expect(def.method).toBe("ALL");
    expect(validateMockRule(def).valid).toBe(true);

    const badRegex = normalizeMockRule({
      urlPattern: "[unclosed",
      matchType: "regex",
    });
    const res = validateMockRule(badRegex);
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);

    expect(validateMockRule({ urlPattern: "", matchType: "substring", status: 200 }).valid).toBe(
      false
    );
  });

  it("performs CRUD in memory fallback with deep-clone isolation", async () => {
    const saved = await saveRule({
      urlPattern: "EmployeeSet",
      method: "get",
      body: '{"ok":true}',
    });
    saved.urlPattern = "MUTATED_LOCALLY";

    const list = await getRules();
    expect(list).toHaveLength(1);
    expect(list[0].urlPattern).toBe("EmployeeSet");
    expect(list[0].method).toBe("GET");

    const toggled = await toggleRule(list[0].id);
    expect(toggled?.enabled).toBe(false);

    await deleteRule(list[0].id);
    expect(await getRules()).toEqual([]);

    await setRules([createDefaultRule({ urlPattern: "A" })]);
    expect(await getRules()).toHaveLength(1);
    await clearRules();
    expect(await getRules()).toEqual([]);

    expect(await getGlobalEnabled()).toBe(true);
    await setGlobalEnabled(false);
    expect(await getGlobalEnabled()).toBe(false);
  });

  it("persists to chrome.storage.local with both Promise and callback mocks", async () => {
    const store = {};
    globalThis.chrome = {
      storage: {
        local: {
          get: vi.fn((keys) =>
            Promise.resolve(
              keys.reduce((acc, k) => ({ ...acc, [k]: store[k] }), {})
            )
          ),
          set: vi.fn((items) => {
            Object.assign(store, items);
            return Promise.resolve();
          }),
        },
      },
    };

    await saveRule({ id: "r1", urlPattern: "/Orders" });
    expect(store[MOCK_RULES_KEY]).toHaveLength(1);
    expect((await getRules())[0].id).toBe("r1");

    await setGlobalEnabled(false);
    expect(store[MOCK_ENABLED_KEY]).toBe(false);
    expect(await getGlobalEnabled()).toBe(false);

    // Callback-style mock
    const cbStore = { [MOCK_RULES_KEY]: [{ id: "cb1", urlPattern: "/CB" }] };
    globalThis.chrome = {
      runtime: {},
      storage: {
        local: {
          get: vi.fn((keys, cb) => {
            cb({ [keys[0]]: cbStore[keys[0]] });
          }),
          set: vi.fn((items, cb) => {
            Object.assign(cbStore, items);
            cb();
          }),
        },
      },
    };
    const cbRules = await getRules();
    expect(cbRules[0].id).toBe("cb1");
    await saveRule({ id: "cb2", urlPattern: "/CB2" });
    expect(cbStore[MOCK_RULES_KEY]).toHaveLength(2);
  });
});

describe("F3: src/utils/pageBridge.js", () => {
  afterEach(() => {
    delete globalThis.chrome;
    vi.restoreAllMocks();
  });

  it("returns structured error when chrome.scripting or tabId is unavailable", async () => {
    const res = await executePageFetch({ url: "/sap/opu/odata/ZSRV" });
    expect(res.ok).toBe(false);
    expect(res.error).toBeTruthy();
  });

  it("executes page fetch in MAIN world with forbidden header stripping, CSRF pre-flight, 403 retry, and GET body suppression", async () => {
    const fetchMock = vi
      .fn()
      // 1. Pre-flight CSRF fetch (strips /$batch)
      .mockResolvedValueOnce(
        new Response("", {
          status: 200,
          statusText: "OK",
          headers: { "x-csrf-token": "stale-token" },
        })
      )
      // 2. Main POST fails with 403 x-csrf-token: required
      .mockResolvedValueOnce(
        new Response("CSRF validation failed", {
          status: 403,
          statusText: "Forbidden",
          headers: { "x-csrf-token": "required" },
        })
      )
      // 3. Auto-retry pre-flight CSRF fetch
      .mockResolvedValueOnce(
        new Response("", {
          status: 200,
          statusText: "OK",
          headers: { "x-csrf-token": "fresh-token-123" },
        })
      )
      // 4. Retried POST succeeds
      .mockResolvedValueOnce(
        new Response('{"d":{"ok":true}}', {
          status: 202,
          statusText: "Accepted",
          headers: { "content-type": "application/json" },
        })
      );

    globalThis.fetch = fetchMock;
    globalThis.chrome = {
      devtools: { inspectedWindow: { tabId: 42 } },
      scripting: {
        executeScript: vi.fn(async ({ func, args }) => [
          { result: await func(...args) },
        ]),
      },
    };

    const res = await executePageFetch({
      url: "/sap/opu/odata/sap/ZSRV/$batch",
      method: "POST",
      headers: [
        { name: "Host", value: "evil.example.com" },
        { name: "Cookie", value: "secret=1" },
        { name: "Sec-Fetch-Mode", value: "cors" },
        { name: "Content-Type", value: "multipart/mixed; boundary=b1" },
      ],
      body: "--b1--",
      fetchCsrfToken: true,
    });

    expect(res.ok).toBe(true);
    expect(res.status).toBe(202);
    expect(res.csrfToken).toBe("fresh-token-123");
    expect(res.body).toBe('{"d":{"ok":true}}');
    expect(fetchMock).toHaveBeenCalledTimes(4);

    // Pre-flight URL stripped /$batch
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/sap\/opu\/odata\/sap\/ZSRV\/$/);
    expect(fetchMock.mock.calls[0][1].headers["x-csrf-token"]).toBe("Fetch");

    // Forbidden headers stripped from main call
    const sentHeaders = fetchMock.mock.calls[1][1].headers;
    expect(sentHeaders.Host).toBeUndefined();
    expect(sentHeaders.Cookie).toBeUndefined();
    expect(sentHeaders["Sec-Fetch-Mode"]).toBeUndefined();
    expect(sentHeaders["Content-Type"]).toBe("multipart/mixed; boundary=b1");
    expect(sentHeaders["x-csrf-token"]).toBe("stale-token");

    // Retried call uses fresh token
    expect(fetchMock.mock.calls[3][1].headers["x-csrf-token"]).toBe(
      "fresh-token-123"
    );

    // GET omits body even if passed
    fetchMock.mockResolvedValueOnce(new Response("ok", { status: 200 }));
    await executePageFetch({
      tabId: 42,
      url: "https://example.com/EntitySet",
      method: "GET",
      body: "should-not-be-sent",
    });
    expect(fetchMock.mock.calls[4][1].body).toBeUndefined();
  });

  it("drops invalid RFC 7230 header names after CRLF stripping and blocks extended WHATWG forbidden headers", async () => {
    const fetchMock = vi.fn(async (_url, init) => {
      // Enforce WHATWG Headers validation just like browser fetch()
      new Headers(init.headers);
      return new Response("ok", { status: 200 });
    });

    globalThis.fetch = fetchMock;
    globalThis.chrome = {
      devtools: { inspectedWindow: { tabId: 42 } },
      scripting: {
        executeScript: vi.fn(async ({ func, args }) => [
          { result: await func(...args) },
        ]),
      },
    };

    const res = await executePageFetch({
      url: "https://example.com/EntitySet",
      method: "POST",
      headers: [
        { name: "X-Foo\r\nX-Evil: bar", value: "123" },
        { name: "Accept-Charset", value: "utf-8" },
        { name: "Cookie2", value: "old=1" },
        { name: "Set-Cookie", value: "a=b" },
        { name: "Access-Control-Request-Headers", value: "x-test" },
        { name: "Access-Control-Request-Method", value: "POST" },
        { name: "Date", value: "Wed, 21 Oct 2015 07:28:00 GMT" },
        { name: "DNT", value: "1" },
        { name: "Expect", value: "100-continue" },
        { name: "Transfer-Encoding", value: "chunked" },
        { name: "X-Custom", value: "safe\r\nvalue" },
      ],
      body: "{}",
    });

    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
    const sentHeaders = fetchMock.mock.calls[0][1].headers;
    expect(Object.keys(sentHeaders)).toEqual(["X-Custom"]);
    expect(sentHeaders["X-Custom"]).toBe("safe value");
  });

  it("syncMockRulesToTab injects networkHook.js when missing and strips Vue reactive Proxies", async () => {
    const calls = [];
    let installed = false;
    let appliedRules = null;
    let appliedEnabled = null;

    globalThis.chrome = {
      scripting: {
        executeScript: vi.fn(async (spec) => {
          calls.push(spec);
          if (spec.files) {
            installed = true;
            return [{ result: true }];
          }
          if (spec.args) {
            appliedRules = spec.args[0];
            appliedEnabled = spec.args[1];
            return [{ result: true }];
          }
          return [{ result: installed }];
        }),
      },
    };

    const reactiveRules = reactive([
      createDefaultRule({ id: "r1", urlPattern: "EmployeeSet" }),
    ]);

    const res1 = await syncMockRulesToTab(9, reactiveRules, { enabled: true });
    expect(res1).toEqual({ ok: true, applied: true, count: 1, enabled: true });
    expect(calls.some((c) => c.files?.[0] === "utils/networkHook.js")).toBe(
      true
    );
    expect(appliedRules).toHaveLength(1);
    expect(appliedEnabled).toBe(true);
    // Ensure cloned plain object (not Vue proxy)
    expect(Object.getPrototypeOf(appliedRules[0])).toBe(Object.prototype);

    // Second sync skips file injection because hook is already installed
    calls.length = 0;
    const res2 = await syncMockRulesToTab(9, reactiveRules, { enabled: false });
    expect(res2).toEqual({ ok: true, applied: true, count: 1, enabled: false });
    expect(calls.some((c) => Boolean(c.files))).toBe(false);
  });

  it("syncMockRulesToTab injects networkHook.js into unhooked subframes when frame 0 is already hooked", async () => {
    const installedByFrame = new Map([
      [0, true],
      [5, false],
    ]);
    const rulesByFrame = new Map();
    const calls = [];

    globalThis.chrome = {
      scripting: {
        executeScript: vi.fn(async (spec) => {
          calls.push(spec);
          const frames = spec.target?.frameIds || [0, 5];
          if (spec.files) {
            for (const fid of frames) installedByFrame.set(fid, true);
            return frames.map((frameId) => ({ frameId, result: true }));
          }
          if (spec.args) {
            return frames.map((frameId) => {
              const ok = Boolean(installedByFrame.get(frameId));
              if (ok) rulesByFrame.set(frameId, spec.args[0]);
              return { frameId, result: ok };
            });
          }
          return frames.map((frameId) => ({
            frameId,
            result: Boolean(installedByFrame.get(frameId)),
          }));
        }),
      },
    };

    const res = await syncMockRulesToTab(
      15,
      [{ id: "r1", urlPattern: "Orders" }],
      { enabled: true, frameIds: [0, 5] }
    );

    expect(res).toEqual({ ok: true, applied: true, count: 1, enabled: true });
    const injectCall = calls.find((c) => c.files?.[0] === "utils/networkHook.js");
    expect(injectCall).toBeDefined();
    expect(injectCall.target).toEqual({ tabId: 15, frameIds: [5] });
    expect(installedByFrame.get(5)).toBe(true);
    expect(rulesByFrame.get(0)).toHaveLength(1);
    expect(rulesByFrame.get(5)).toHaveLength(1);

    // If any frame fails applyResults, ok & applied are false
    installedByFrame.set(5, false);
    // Simulate probe saying true for 0, false for 5, then injection failing to set installedByFrame
    globalThis.chrome.scripting.executeScript = vi.fn(async (spec) => {
      const frames = spec.target?.frameIds || [0, 5];
      if (spec.files) return frames.map((frameId) => ({ frameId, result: true }));
      if (spec.args) {
        return frames.map((frameId) => ({
          frameId,
          result: frameId === 0,
        }));
      }
      return frames.map((frameId) => ({
        frameId,
        result: frameId === 0,
      }));
    });
    const partialFail = await syncMockRulesToTab(
      15,
      [{ id: "r1", urlPattern: "Orders" }],
      { enabled: true, frameIds: [0, 5] }
    );
    expect(partialFail).toEqual({
      ok: false,
      applied: false,
      count: 1,
      enabled: true,
    });
  });
});

describe("F3: public/utils/networkHook.js", () => {
  let realFetchSpy;
  let originalWindowFetch;
  let postedMessages;

  beforeEach(() => {
    originalWindowFetch = window.fetch;
    realFetchSpy = vi.fn(async () =>
      new Response('{"real":true}', {
        status: 200,
        statusText: "OK",
        headers: { "content-type": "application/json" },
      })
    );
    window.fetch = realFetchSpy;

    postedMessages = [];
    vi.spyOn(window, "postMessage").mockImplementation((msg) => {
      postedMessages.push(msg);
    });

    evalClassicScript("public/utils/networkHook.js");
  });

  afterEach(() => {
    window.__ui5DevtoolsMockHook?.uninstall();
    window.fetch = originalWindowFetch;
    vi.restoreAllMocks();
  });

  it("installs idempotently, supports enable toggle and uninstall", async () => {
    const hook = window.__ui5DevtoolsMockHook;
    expect(hook.__installed).toBe(true);

    // Second eval is a no-op
    evalClassicScript("public/utils/networkHook.js");
    expect(window.__ui5DevtoolsMockHook).toBe(hook);

    hook.setRules([
      {
        id: "r1",
        enabled: true,
        matchType: "substring",
        urlPattern: "EmployeeSet",
        method: "GET",
        status: 200,
        statusText: "OK",
        headers: [{ name: "content-type", value: "application/json" }],
        body: '{"mocked":true}',
      },
    ]);

    const res1 = await window.fetch("https://sap.local/odata/EmployeeSet");
    expect(await res1.json()).toEqual({ mocked: true });
    expect(realFetchSpy).not.toHaveBeenCalled();

    hook.setEnabled(false);
    const res2 = await window.fetch("https://sap.local/odata/EmployeeSet");
    expect(await res2.json()).toEqual({ real: true });
    expect(realFetchSpy).toHaveBeenCalledTimes(1);

    hook.uninstall();
    expect(window.__ui5DevtoolsMockHook).toBeUndefined();
    expect(window.fetch).toBe(realFetchSpy);
  });

  it("intercepts fetch with exact, regex, Request/URL inputs, 204 null-body, delay+AbortSignal, and emits [MOCKED] telemetry", async () => {
    const hook = window.__ui5DevtoolsMockHook;
    hook.setRules([
      {
        id: "exact-rule",
        enabled: true,
        matchType: "exact",
        urlPattern: "https://sap.local/odata/ExactSet",
        method: "GET",
        status: 200,
        statusText: "OK",
        headers: [{ name: "content-type", value: "application/json" }],
        body: '{"exact":1}',
      },
      {
        id: "bad-regex",
        enabled: true,
        matchType: "regex",
        urlPattern: "[broken",
        method: "ALL",
        status: 500,
        body: "err",
      },
      {
        id: "regex-204",
        enabled: true,
        matchType: "regex",
        urlPattern: "DeleteItem\\(\\d+\\)$",
        method: "DELETE",
        status: 204,
        statusText: "No Content",
        headers: [],
        body: "ignored-for-204",
      },
      {
        id: "slow-rule",
        enabled: true,
        matchType: "substring",
        urlPattern: "SlowSet",
        method: "GET",
        status: 200,
        delayMs: 200,
        body: "ok",
      },
    ]);

    const exactRes = await window.fetch(
      new URL("https://sap.local/odata/ExactSet")
    );
    expect(await exactRes.json()).toEqual({ exact: 1 });
    expect(postedMessages.at(-1)).toMatchObject({
      source: "ui5-devtools-mock",
      payload: {
        isMocked: true,
        mockRuleId: "exact-rule",
        status: 200,
        isBatch: false,
      },
    });

    const delRes = await window.fetch(
      new Request("https://sap.local/odata/DeleteItem(42)", {
        method: "DELETE",
      })
    );
    expect(delRes.status).toBe(204);
    expect(await delRes.text()).toBe("");

    const ac = new AbortController();
    const slowPromise = window.fetch("https://sap.local/odata/SlowSet", {
      signal: ac.signal,
    });
    ac.abort();
    await expect(slowPromise).rejects.toThrow();
  });

  it("intercepts XMLHttpRequest including responseType variants, headers, and abort()", async () => {
    const hook = window.__ui5DevtoolsMockHook;
    hook.setRules([
      {
        id: "xhr-json",
        enabled: true,
        matchType: "substring",
        urlPattern: "XhrJson",
        method: "GET",
        status: 200,
        statusText: "OK",
        headers: [{ name: "content-type", value: "application/json" }],
        body: '{"hello":"ui5"}',
      },
      {
        id: "xhr-slow",
        enabled: true,
        matchType: "substring",
        urlPattern: "XhrSlow",
        method: "GET",
        status: 200,
        delayMs: 200,
        body: "late",
      },
    ]);

    const states = [];
    const jsonResult = await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.responseType = "json";
      xhr.addEventListener("readystatechange", () => states.push(xhr.readyState));
      xhr.addEventListener("load", () => {
        resolve({
          status: xhr.status,
          statusText: xhr.statusText,
          response: xhr.response,
          ct: xhr.getResponseHeader("Content-Type"),
          allHeaders: xhr.getAllResponseHeaders(),
        });
      });
      xhr.open("GET", "https://sap.local/odata/XhrJson");
      xhr.send();
    });

    expect(states).toEqual([1, 2, 3, 4]);
    expect(jsonResult.status).toBe(200);
    expect(jsonResult.response).toEqual({ hello: "ui5" });
    expect(jsonResult.ct).toBe("application/json");
    expect(jsonResult.allHeaders).toContain("content-type: application/json");

    // ArrayBuffer & Blob responseType variants
    const abResult = await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.responseType = "arraybuffer";
      xhr.addEventListener("load", () => resolve(xhr.response));
      xhr.open("GET", "https://sap.local/odata/XhrJson");
      xhr.send();
    });
    expect(abResult).toBeInstanceOf(ArrayBuffer);
    expect(abResult.byteLength).toBe(15);

    const blobResult = await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.responseType = "blob";
      xhr.addEventListener("load", () => resolve(xhr.response));
      xhr.open("GET", "https://sap.local/odata/XhrJson");
      xhr.send();
    });
    expect(blobResult).toBeInstanceOf(Blob);

    // Abort mid-delay
    let aborted = false;
    const xhr2 = new XMLHttpRequest();
    xhr2.addEventListener("abort", () => {
      aborted = true;
    });
    xhr2.open("GET", "https://sap.local/odata/XhrSlow");
    xhr2.send();
    xhr2.abort();
    expect(aborted).toBe(true);
  });

  it("intercepts XMLHttpRequest $batch requests when all sub-requests match", async () => {
    const hook = window.__ui5DevtoolsMockHook;
    hook.setRules([
      {
        id: "xhr-batch-emp",
        enabled: true,
        matchType: "substring",
        urlPattern: "EmployeeSet",
        method: "GET",
        status: 200,
        statusText: "OK",
        headers: [{ name: "content-type", value: "application/json" }],
        body: '{"d":{"Ename":"XhrMock"}}',
        matchBatchSubRequests: true,
      },
    ]);

    const batchPayload = [
      "--batch_xhr",
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      "GET EmployeeSet HTTP/1.1",
      "",
      "",
      "--batch_xhr--",
    ].join("\r\n");

    const xhrResult = await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.addEventListener("load", () => {
        resolve({
          status: xhr.status,
          text: xhr.responseText,
          ct: xhr.getResponseHeader("content-type"),
        });
      });
      xhr.open("POST", "https://sap.local/sap/opu/odata/ZSRV/$batch");
      xhr.setRequestHeader("Content-Type", "multipart/mixed; boundary=batch_xhr");
      xhr.send(batchPayload);
    });

    expect(xhrResult.status).toBe(202);
    expect(xhrResult.ct).toContain("multipart/mixed; boundary=");
    expect(xhrResult.text).toContain('{"d":{"Ename":"XhrMock"}}');
  });

  it("intercepts $batch sub-requests for zero, all, and partial matches (flat + nested changeset)", async () => {
    const hook = window.__ui5DevtoolsMockHook;
    const batchPayload = [
      "--batch_123",
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      "GET EmployeeSet?$top=1 HTTP/1.1",
      "Accept: application/json",
      "",
      "",
      "--batch_123",
      "Content-Type: multipart/mixed; boundary=changeset_abc",
      "",
      "--changeset_abc",
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      "POST OrderSet HTTP/1.1",
      "Content-Type: application/json",
      "",
      '{"Order":"1"}',
      "--changeset_abc--",
      "--batch_123--",
    ].join("\r\n");

    // 1. Zero matches -> passthrough
    hook.setRules([
      {
        id: "other",
        enabled: true,
        matchType: "substring",
        urlPattern: "UnmatchedEntity",
        method: "ALL",
        status: 200,
        body: "{}",
      },
    ]);
    await window.fetch("https://sap.local/sap/opu/odata/ZSRV/$batch", {
      method: "POST",
      headers: { "content-type": "multipart/mixed; boundary=batch_123" },
      body: batchPayload,
    });
    expect(realFetchSpy).toHaveBeenCalledTimes(1);

    // 2. Partial match (EmployeeSet mocked, OrderSet forwarded & spliced)
    realFetchSpy.mockClear();
    realFetchSpy.mockResolvedValueOnce(
      new Response(
        [
          "--batch_real_1",
          "Content-Type: application/http",
          "Content-Transfer-Encoding: binary",
          "",
          "HTTP/1.1 201 Created",
          "content-type: application/json",
          "",
          '{"d":{"Order":"real"}}',
          "--batch_real_1--",
        ].join("\r\n"),
        {
          status: 202,
          statusText: "Accepted",
          headers: { "content-type": "multipart/mixed; boundary=batch_real_1" },
        }
      )
    );

    hook.setRules([
      {
        id: "emp-mock",
        enabled: true,
        matchType: "substring",
        urlPattern: "EmployeeSet",
        method: "GET",
        status: 200,
        statusText: "OK",
        headers: [{ name: "content-type", value: "application/json" }],
        body: '{"d":{"Ename":"Mocked"}}',
        matchBatchSubRequests: true,
      },
    ]);

    const partialRes = await window.fetch(
      "https://sap.local/sap/opu/odata/ZSRV/$batch",
      {
        method: "POST",
        headers: { "content-type": "multipart/mixed; boundary=batch_123" },
        body: batchPayload,
      }
    );
    expect(partialRes.status).toBe(202);
    expect(realFetchSpy).toHaveBeenCalledTimes(1);
    const forwardedBody = realFetchSpy.mock.calls[0][1].body;
    expect(forwardedBody).toContain("POST OrderSet HTTP/1.1");
    expect(forwardedBody).not.toContain("EmployeeSet");

    const partialText = await partialRes.text();
    expect(partialText).toContain('{"d":{"Ename":"Mocked"}}');
    expect(partialText).toContain('{"d":{"Order":"real"}}');
    expect(partialText.indexOf("Mocked")).toBeLessThan(
      partialText.indexOf("real")
    );

    // 3. Full match -> zero backend calls
    realFetchSpy.mockClear();
    hook.setRules([
      {
        id: "emp-mock",
        enabled: true,
        matchType: "substring",
        urlPattern: "EmployeeSet",
        method: "GET",
        status: 200,
        body: '{"d":{"Ename":"Mocked"}}',
        matchBatchSubRequests: true,
      },
      {
        id: "order-mock",
        enabled: true,
        matchType: "substring",
        urlPattern: "OrderSet",
        method: "POST",
        status: 201,
        statusText: "Created",
        body: '{"d":{"Order":"Mocked"}}',
        matchBatchSubRequests: true,
      },
    ]);

    const fullRes = await window.fetch(
      "https://sap.local/sap/opu/odata/ZSRV/$batch",
      {
        method: "POST",
        headers: { "content-type": "multipart/mixed; boundary=batch_123" },
        body: batchPayload,
      }
    );
    expect(fullRes.status).toBe(202);
    expect(realFetchSpy).not.toHaveBeenCalled();
    const fullText = await fullRes.text();
    expect(fullText).toContain('{"d":{"Ename":"Mocked"}}');
    expect(fullText).toContain('{"d":{"Order":"Mocked"}}');
    expect(fullText).toContain("Content-Type: multipart/mixed; boundary=changesetresponse_");
    expect(postedMessages.at(-1)?.payload?.isBatch).toBe(true);
  });

  it("resets XHR mock own-properties when reusing an XHR instance after a mocked request", async () => {
    const hook = window.__ui5DevtoolsMockHook;
    hook.setRules([
      {
        id: "xhr-reuse-mock",
        enabled: true,
        matchType: "substring",
        urlPattern: "MockFirst",
        method: "GET",
        status: 200,
        statusText: "OK",
        headers: [{ name: "content-type", value: "application/json" }],
        body: '{"mock":1}',
      },
    ]);

    const xhr = new XMLHttpRequest();
    await new Promise((resolve) => {
      xhr.addEventListener("load", resolve, { once: true });
      xhr.open("GET", "https://sap.local/odata/MockFirst");
      xhr.send();
    });
    expect(xhr.readyState).toBe(4);
    expect(xhr.status).toBe(200);
    expect(xhr.responseText).toBe('{"mock":1}');

    // Reuse the same XHR instance for a real (unmocked) request
    xhr.open("GET", "https://sap.local/odata/RealSecond");
    expect(xhr.readyState).toBe(1);
    expect(xhr.status).toBe(0);
    expect(xhr.responseText).toBe("");
    expect(xhr.getResponseHeader("content-type")).toBeNull();
    expect(xhr.getAllResponseHeaders()).toBe("");
  });

  it("handles $batch boundary prefix collision, params before boundary=, single changeset grouping, and pre-aborted AbortSignal", async () => {
    const hook = window.__ui5DevtoolsMockHook;
    hook.setRules([
      {
        id: "mock-cs-item-1",
        enabled: true,
        matchType: "substring",
        urlPattern: "Items('1')",
        method: "POST",
        status: 201,
        statusText: "Created",
        headers: [{ name: "content-type", value: "application/json" }],
        body: '{"mocked":1}',
        delayMs: 0,
        matchBatchSubRequests: true,
      },
      {
        id: "mock-cs-item-3",
        enabled: true,
        matchType: "substring",
        urlPattern: "Items('3')",
        method: "PUT",
        status: 204,
        statusText: "No Content",
        headers: [],
        body: "",
        delayMs: 0,
        matchBatchSubRequests: true,
      },
    ]);

    // 1. Boundary prefix '--batch' inside JSON ('--batch_note'), charset before boundary=, and 2 sibling unmatched parts in same changeset
    const batchBody = [
      "--batch",
      'Content-Type: multipart/mixed; charset=utf-8; boundary="cs_p"',
      "",
      "--cs_p",
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      "POST Items('1') HTTP/1.1",
      "Content-Type: application/json",
      "",
      '{"x":1}',
      "--cs_p",
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      "PATCH Items('2') HTTP/1.1",
      "Content-Type: application/json",
      "",
      '{"comment":"contains --batch_note inside json"}',
      "--cs_p",
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      "PUT Items('3') HTTP/1.1",
      "Content-Type: application/json",
      "",
      '{"x":3}',
      "--cs_p",
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      "MERGE Items('4') HTTP/1.1",
      "Content-Type: application/json",
      "",
      '{"y":4}',
      "--cs_p--",
      "--batch--",
    ].join("\r\n");

    realFetchSpy.mockResolvedValueOnce(
      new Response(
        [
          "--batch_real",
          "Content-Type: multipart/mixed; boundary=cs_resp",
          "",
          "--cs_resp",
          "Content-Type: application/http",
          "Content-Transfer-Encoding: binary",
          "",
          "HTTP/1.1 204 No Content",
          "",
          "",
          "--cs_resp",
          "Content-Type: application/http",
          "Content-Transfer-Encoding: binary",
          "",
          "HTTP/1.1 204 No Content",
          "",
          "",
          "--cs_resp--",
          "--batch_real--",
        ].join("\r\n"),
        {
          status: 202,
          statusText: "Accepted",
          headers: { "content-type": "multipart/mixed; boundary=batch_real" },
        }
      )
    );

    const res = await window.fetch("https://sap.local/sap/opu/odata/ZSRV/$batch", {
      method: "POST",
      headers: { "content-type": "multipart/mixed; boundary=batch" },
      body: batchBody,
    });
    expect(res.status).toBe(202);
    expect(realFetchSpy).toHaveBeenCalledTimes(1);

    const forwarded = realFetchSpy.mock.calls[0][1].body;
    // '--batch_note' was NOT split as a boundary
    expect(forwarded).toContain('{"comment":"contains --batch_note inside json"}');
    // Both unmatched sibling parts grouped into ONE changeset block with ONE closing marker
    expect(forwarded).toContain("PATCH Items('2') HTTP/1.1");
    expect(forwarded).toContain("MERGE Items('4') HTTP/1.1");
    const closingMatches = forwarded.match(/--cs_p--/g) || [];
    expect(closingMatches).toHaveLength(1);

    // Response groups changeset parts under multipart/mixed; boundary=changesetresponse_...
    const respText = await res.text();
    expect(respText).toContain("Content-Type: multipart/mixed; boundary=changesetresponse_");
    expect(respText).toContain('{"mocked":1}');

    // 2. Pre-aborted AbortSignal on $batch with delayMs: 0 rejects with AbortError
    realFetchSpy.mockClear();
    const ac = new AbortController();
    ac.abort();
    await expect(
      window.fetch("https://sap.local/sap/opu/odata/ZSRV/$batch", {
        method: "POST",
        headers: { "content-type": "multipart/mixed; boundary=batch" },
        body: batchBody,
        signal: ac.signal,
      })
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(realFetchSpy).not.toHaveBeenCalled();
  });

  it("fast-paths empty rules and passes through backend >= 400 errors on partial $batch", async () => {
    const hook = window.__ui5DevtoolsMockHook;

    // Fast-path when rules.length === 0 does not clone Request body
    hook.setRules([]);
    const req = new Request("https://sap.local/odata/Create", {
      method: "POST",
      body: '{"x":1}',
    });
    const cloneSpy = vi.spyOn(req, "clone");
    await window.fetch(req);
    expect(cloneSpy).not.toHaveBeenCalled();
    expect(realFetchSpy).toHaveBeenCalledTimes(1);

    // Partial $batch backend 403 error passthrough
    realFetchSpy.mockClear();
    realFetchSpy.mockResolvedValueOnce(
      new Response("CSRF validation failed", {
        status: 403,
        statusText: "Forbidden",
        headers: { "x-csrf-token": "required" },
      })
    );
    hook.setRules([
      {
        id: "emp-mock",
        enabled: true,
        matchType: "substring",
        urlPattern: "EmployeeSet",
        method: "GET",
        status: 200,
        body: '{"d":{"Ename":"Mocked"}}',
        matchBatchSubRequests: true,
      },
    ]);
    const partialBatch = [
      "--batch_err",
      "Content-Type: application/http",
      "",
      "GET EmployeeSet HTTP/1.1",
      "",
      "",
      "--batch_err",
      "Content-Type: application/http",
      "",
      "POST OrderSet HTTP/1.1",
      "",
      "{}",
      "--batch_err--",
    ].join("\r\n");

    const errRes = await window.fetch("https://sap.local/sap/opu/odata/ZSRV/$batch", {
      method: "POST",
      headers: { "content-type": "multipart/mixed; boundary=batch_err" },
      body: partialBatch,
    });
    expect(errRes.status).toBe(403);
    expect(errRes.headers.get("x-csrf-token")).toBe("required");
    expect(await errRes.text()).toBe("CSRF validation failed");
  });

  it("partial $batch XHR transitions readyState to 4 on network error and propagates withCredentials", async () => {
    window.__ui5DevtoolsMockHook.uninstall();

    const forwardedWithCredentials = [];
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    const openSpy = vi
      .spyOn(XMLHttpRequest.prototype, "open")
      .mockImplementation(function (...args) {
        return origOpen.apply(this, args);
      });
    const sendSpy = vi
      .spyOn(XMLHttpRequest.prototype, "send")
      .mockImplementation(function () {
        forwardedWithCredentials.push(this.withCredentials);
        queueMicrotask(() => {
          this.dispatchEvent(new Event("error"));
        });
      });

    try {
      evalClassicScript("public/utils/networkHook.js");
      const hook = window.__ui5DevtoolsMockHook;
      hook.setRules([
        {
          id: "emp-mock",
          enabled: true,
          matchType: "substring",
          urlPattern: "EmployeeSet",
          method: "GET",
          status: 200,
          body: '{"d":{"Ename":"Mocked"}}',
          matchBatchSubRequests: true,
        },
      ]);

      const partialBatch = [
        "--batch_xhr_err",
        "Content-Type: application/http",
        "",
        "GET EmployeeSet HTTP/1.1",
        "",
        "",
        "--batch_xhr_err",
        "Content-Type: application/http",
        "",
        "POST OrderSet HTTP/1.1",
        "",
        "{}",
        "--batch_xhr_err--",
      ].join("\r\n");

      const events = [];
      let readyStateAtError = null;
      let statusAtError = null;
      let readyStateAtLoadend = null;

      await new Promise((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.withCredentials = true;
        xhr.addEventListener("readystatechange", () => {
          events.push(`rs:${xhr.readyState}`);
        });
        xhr.addEventListener("error", () => {
          events.push("error");
          readyStateAtError = xhr.readyState;
          statusAtError = xhr.status;
        });
        xhr.addEventListener("loadend", () => {
          events.push("loadend");
          readyStateAtLoadend = xhr.readyState;
          resolve();
        });
        xhr.open("POST", "https://sap.local/sap/opu/odata/ZSRV/$batch");
        xhr.setRequestHeader(
          "Content-Type",
          "multipart/mixed; boundary=batch_xhr_err"
        );
        xhr.send(partialBatch);
      });

      expect(forwardedWithCredentials).toEqual([true]);
      expect(readyStateAtError).toBe(4);
      expect(statusAtError).toBe(0);
      expect(readyStateAtLoadend).toBe(4);
      expect(events).toEqual(["rs:1", "rs:4", "error", "loadend"]);
    } finally {
      window.__ui5DevtoolsMockHook?.uninstall();
      sendSpy.mockRestore();
      openSpy.mockRestore();
      evalClassicScript("public/utils/networkHook.js");
    }
  });

  it("preserves block order in partial/full $batch responses when a changeset boundary repeats non-contiguously", async () => {
    const hook = window.__ui5DevtoolsMockHook;
    hook.setRules([
      {
        id: "emp-mock",
        enabled: true,
        matchType: "substring",
        urlPattern: "EmployeeSet",
        method: "GET",
        status: 200,
        headers: [{ name: "content-type", value: "application/json" }],
        body: '{"item":"get"}',
        matchBatchSubRequests: true,
      },
      {
        id: "order-mock",
        enabled: true,
        matchType: "substring",
        urlPattern: "OrderSet",
        method: "POST",
        status: 201,
        statusText: "Created",
        headers: [{ name: "content-type", value: "application/json" }],
        body: '{"item":"post"}',
        matchBatchSubRequests: true,
      },
    ]);

    const batchDup = [
      "--batch_dup",
      "Content-Type: multipart/mixed; boundary=cs_dup",
      "",
      "--cs_dup",
      "Content-Type: application/http",
      "",
      "POST OrderSet('1') HTTP/1.1",
      "",
      "{}",
      "--cs_dup--",
      "--batch_dup",
      "Content-Type: application/http",
      "",
      "GET EmployeeSet HTTP/1.1",
      "",
      "",
      "--batch_dup",
      "Content-Type: multipart/mixed; boundary=cs_dup",
      "",
      "--cs_dup",
      "Content-Type: application/http",
      "",
      "POST OrderSet('2') HTTP/1.1",
      "",
      "{}",
      "--cs_dup--",
      "--batch_dup--",
    ].join("\r\n");

    const res = await window.fetch("https://sap.local/sap/opu/odata/ZSRV/$batch", {
      method: "POST",
      headers: { "content-type": "multipart/mixed; boundary=batch_dup" },
      body: batchDup,
    });
    const text = await res.text();
    const firstPostIdx = text.indexOf('{"item":"post"}');
    const getIdx = text.indexOf('{"item":"get"}');
    const secondPostIdx = text.lastIndexOf('{"item":"post"}');

    expect(firstPostIdx).toBeGreaterThan(-1);
    expect(getIdx).toBeGreaterThan(firstPostIdx);
    expect(secondPostIdx).toBeGreaterThan(getIdx);
    const csBlocks = text.match(/boundary=changesetresponse_/g) || [];
    expect(csBlocks).toHaveLength(2);
  });
});

describe("F3: src/scripts/content.js & background.js", () => {
  afterEach(() => {
    delete window.__ui5DevtoolsContentLoaded;
    delete globalThis.chrome;
    vi.restoreAllMocks();
  });

  it("content.js validates event.source === window, relays telemetry/picker, and sends content-ready", () => {
    const listeners = [];
    const origAdd = window.addEventListener.bind(window);
    vi.spyOn(window, "addEventListener").mockImplementation((type, fn) => {
      if (type === "message") listeners.push(fn);
      return origAdd(type, fn);
    });

    const sendMessage = vi.fn().mockResolvedValue(undefined);
    globalThis.chrome = {
      runtime: { sendMessage },
    };

    evalClassicScript("src/scripts/content.js");
    expect(sendMessage).toHaveBeenCalledWith({ type: "content-ready" });
    expect(listeners).toHaveLength(1);

    const onMessage = listeners[0];
    // Foreign source ignored
    onMessage({
      source: {},
      data: { source: "ui5-devtools-mock", payload: { url: "/x" } },
    });
    expect(sendMessage).toHaveBeenCalledTimes(1);

    // Same window mock telemetry relayed
    onMessage({
      source: window,
      data: {
        source: "ui5-devtools-mock",
        payload: { url: "/odata/Emp", status: 200 },
      },
    });
    expect(sendMessage).toHaveBeenLastCalledWith({
      type: "network-request",
      data: { url: "/odata/Emp", status: 200, isMocked: true },
    });

    // Element picker event relayed
    onMessage({
      source: window,
      data: {
        type: "ui5-element-picked",
        controlId: "__button0",
        framePath: [0],
      },
    });
    expect(sendMessage).toHaveBeenLastCalledWith({
      type: "ui5-element-picked",
      controlId: "__button0",
      framePath: [0],
    });
  });

  it("background.js registers document_start MAIN hook, syncs on storage.onChanged and content-ready", async () => {
    let storageChangedCb = null;
    let runtimeMessageCb = null;

    const executeScript = vi.fn(async (spec) => {
      if (spec.files) return [{ result: true }];
      if (spec.args) return [{ result: true }];
      return [{ result: false }];
    });

    const registerContentScripts = vi.fn().mockResolvedValue(undefined);
    const getRegisteredContentScripts = vi.fn().mockResolvedValue([]);

    globalThis.chrome = {
      runtime: {
        onInstalled: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
        onMessage: {
          addListener: (fn) => {
            runtimeMessageCb = fn;
          },
        },
      },
      storage: {
        local: {
          get: vi.fn().mockResolvedValue({
            [MOCK_RULES_KEY]: [{ id: "bg1", urlPattern: "Emp" }],
            [MOCK_ENABLED_KEY]: true,
          }),
        },
        onChanged: {
          addListener: (fn) => {
            storageChangedCb = fn;
          },
        },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 101 }]),
      },
      scripting: {
        getRegisteredContentScripts,
        registerContentScripts,
        updateContentScripts: vi.fn(),
        executeScript,
      },
    };

    evalClassicScript("background.js");
    await Promise.resolve();
    await Promise.resolve();

    expect(registerContentScripts).toHaveBeenCalledWith([
      {
        id: "ui5-devtools-network-hook",
        matches: ["<all_urls>"],
        js: ["utils/networkHook.js"],
        runAt: "document_start",
        world: "MAIN",
        allFrames: true,
      },
    ]);

    // Trigger content-ready
    const sendResponse = vi.fn();
    const keepOpen = runtimeMessageCb(
      { type: "content-ready" },
      { tab: { id: 55 }, frameId: 0 },
      sendResponse
    );
    expect(keepOpen).toBe(true);
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({ ok: true });
    });
    expect(
      executeScript.mock.calls.some(
        (c) =>
          c[0].target?.tabId === 55 &&
          c[0].files?.[0] === "utils/networkHook.js"
      )
    ).toBe(true);

    // Trigger storage.onChanged (syncRulesToTarget uses allFrames: true when frameIds omitted)
    executeScript.mockClear();
    storageChangedCb(
      { [MOCK_RULES_KEY]: { newValue: [{ id: "bg2" }] } },
      "local"
    );
    await vi.waitFor(() => {
      expect(
        executeScript.mock.calls.some(
          (c) => c[0].target?.tabId === 101 && c[0].target?.allFrames === true
        )
      ).toBe(true);
    });
  });

  it("background.js injects networkHook.js into unhooked subframe when frame 0 is already hooked", async () => {
    let storageChangedCb = null;
    const installedByFrame = new Map([
      [0, true],
      [5, false],
    ]);
    const rulesByFrame = new Map();

    const executeScript = vi.fn(async (spec) => {
      const frames = spec.target?.frameIds || [0, 5];
      if (spec.files) {
        for (const fid of frames) installedByFrame.set(fid, true);
        return frames.map((frameId) => ({ frameId, result: true }));
      }
      if (spec.args) {
        return frames.map((frameId) => {
          const ok = Boolean(installedByFrame.get(frameId));
          if (ok) rulesByFrame.set(frameId, spec.args[0]);
          return { frameId, result: ok };
        });
      }
      return frames.map((frameId) => ({
        frameId,
        result: Boolean(installedByFrame.get(frameId)),
      }));
    });

    globalThis.chrome = {
      runtime: {
        onInstalled: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn() },
      },
      storage: {
        local: {
          get: vi.fn().mockResolvedValue({
            [MOCK_RULES_KEY]: [{ id: "bg-mf", urlPattern: "Orders" }],
            [MOCK_ENABLED_KEY]: true,
          }),
        },
        onChanged: {
          addListener: (fn) => {
            storageChangedCb = fn;
          },
        },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 202 }]),
      },
      scripting: {
        getRegisteredContentScripts: vi.fn().mockResolvedValue([]),
        registerContentScripts: vi.fn().mockResolvedValue(undefined),
        updateContentScripts: vi.fn(),
        executeScript,
      },
    };

    evalClassicScript("background.js");
    await Promise.resolve();
    await Promise.resolve();
    executeScript.mockClear();

    // Reset frame 5 to simulate newly navigated iframe while frame 0 remains hooked
    installedByFrame.set(5, false);
    rulesByFrame.clear();

    storageChangedCb(
      { [MOCK_RULES_KEY]: { newValue: [{ id: "bg-mf", urlPattern: "Orders" }] } },
      "local"
    );

    await vi.waitFor(() => {
      expect(rulesByFrame.get(5)).toEqual([
        { id: "bg-mf", urlPattern: "Orders" },
      ]);
    });

    const injectCall = executeScript.mock.calls.find(
      (c) => c[0].files?.[0] === "utils/networkHook.js"
    );
    expect(injectCall).toBeDefined();
    expect(injectCall[0].target).toEqual({ tabId: 202, frameIds: [5] });
    expect(installedByFrame.get(5)).toBe(true);
    expect(rulesByFrame.get(0)).toEqual([{ id: "bg-mf", urlPattern: "Orders" }]);
  });

  it("src/main.js propagates sender.tab.id onto network-request telemetry when data.tabId is absent", async () => {
    let runtimeListener = null;
    const mockChrome = {
      runtime: {
        onMessage: {
          addListener: (fn) => {
            runtimeListener = fn;
          },
        },
      },
    };
    const dispatched = [];
    const onNetReq = (e) => dispatched.push(e.detail);
    window.addEventListener("network-request", onNetReq);

    try {
      const { installRuntimeMessageBridge } = await import("../main.js");
      installRuntimeMessageBridge(mockChrome, window);
      expect(typeof runtimeListener).toBe("function");

      runtimeListener(
        {
          type: "network-request",
          data: { url: "/odata/Emp", status: 200, isMocked: true },
        },
        { tab: { id: 88 } }
      );
      expect(dispatched).toHaveLength(1);
      expect(dispatched[0]).toMatchObject({
        url: "/odata/Emp",
        isMocked: true,
        tabId: 88,
      });

      runtimeListener(
        {
          type: "network-request",
          data: { url: "/odata/Emp2", status: 200, tabId: 42 },
        },
        { tab: { id: 88 } }
      );
      expect(dispatched[1].tabId).toBe(42);
    } finally {
      window.removeEventListener("network-request", onNetReq);
    }
  });
});
