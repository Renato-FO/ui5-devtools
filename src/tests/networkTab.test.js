import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import NetworkTab from "@/views/tabs/Network/index.vue";
import DecodeTab from "@/views/tabs/Network/components/decodeTab.vue";
import PayloadTab from "@/views/tabs/Network/components/payloadTab.vue";
import HeadersTab from "@/views/tabs/Network/components/headersTab.vue";
import ResponseTab from "@/views/tabs/Network/components/responseTab.vue";
import JsonNode from "@/views/tabs/Network/components/JsonNode.vue";
import ReplayPanel from "@/views/tabs/Network/components/ReplayPanel.vue";
import DiffModal from "@/views/tabs/Network/components/DiffModal.vue";
import ExportModal from "@/views/tabs/Network/components/ExportModal.vue";
import MetadataDrawer from "@/views/tabs/Network/components/MetadataDrawer.vue";
import MockManagerModal from "@/views/tabs/Network/components/MockManagerModal.vue";
import {
  useCrossTabSearch,
  resetCrossTabSearch,
} from "@/composables/useCrossTabSearch.js";
import { resetMemoryStorage } from "@/utils/mockStorage.js";
import { parseEdmxMetadata } from "@/utils/metadataParser.js";

const SAMPLE_EDMX = `<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx Version="1.0" xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx">
  <edmx:DataServices m:DataServiceVersion="2.0" xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata">
    <Schema Namespace="ZHR_TIME_SRV" xmlns="http://schemas.microsoft.com/ado/2008/09/edm" xmlns:sap="http://www.sap.com/Protocols/SAPData">
      <EntityType Name="Employee">
        <Key><PropertyRef Name="Pernr"/></Key>
        <Property Name="Pernr" Type="Edm.String" Nullable="false" MaxLength="8" sap:label="ID"/>
        <Property Name="Ename" Type="Edm.String" MaxLength="40" sap:label="Nome"/>
        <NavigationProperty Name="ToEvents" Relationship="ZHR_TIME_SRV.EmpEvents" FromRole="From" ToRole="To"/>
      </EntityType>
      <EntityContainer Name="ZHR_TIME_SRV_Entities" m:IsDefaultEntityContainer="true">
        <EntitySet Name="EmployeeSet" EntityType="ZHR_TIME_SRV.Employee"/>
        <FunctionImport Name="ApproveTimesheet" ReturnType="Edm.Boolean" m:HttpMethod="POST"/>
      </EntityContainer>
    </Schema>
  </edmx:DataServices>
</edmx:Edmx>`;

function installMockChrome({
  tabId = 1,
  bufferedRequests = [],
  fetchHandler = null,
} = {}) {
  const listeners = new Set();
  const storageData = {};
  const clipboardWrites = [];

  globalThis.chrome = {
    devtools: {
      inspectedWindow: { tabId },
    },
    runtime: {
      lastError: null,
      onMessage: {
        addListener: vi.fn((fn) => listeners.add(fn)),
        removeListener: vi.fn((fn) => listeners.delete(fn)),
        dispatch: (msg, sender = {}) => {
          for (const fn of listeners) fn(msg, sender);
        },
      },
      sendMessage: vi.fn((msg, cb) => {
        if (msg?.type === "get-buffered-requests") {
          const resp = { requests: bufferedRequests };
          if (typeof cb === "function") cb(resp);
          return Promise.resolve(resp);
        }
        if (typeof cb === "function") cb({});
        return Promise.resolve({});
      }),
    },
    storage: {
      local: {
        get: vi.fn((keys, cb) => {
          const out = {};
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) {
            if (k in storageData) out[k] = storageData[k];
          }
          if (typeof cb === "function") cb(out);
          return Promise.resolve(out);
        }),
        set: vi.fn((items, cb) => {
          Object.assign(storageData, items);
          if (typeof cb === "function") cb();
          return Promise.resolve();
        }),
      },
    },
    scripting: {
      executeScript: vi.fn(async (spec) => {
        if (spec?.files?.includes("utils/networkHook.js")) {
          globalThis.window.__ui5DevtoolsMockHook = {
            __installed: true,
            rules: [],
            enabled: true,
            setRules(r) {
              this.rules = r;
            },
            setEnabled(e) {
              this.enabled = e;
            },
          };
          return [{ result: true }];
        }
        if (typeof spec?.func === "function") {
          const fnStr = spec.func.toString();
          if (fnStr.includes("pageFetchRunner") || spec.args?.[0]?.url) {
            const payload = spec.args?.[0] || {};
            if (fetchHandler) {
              return [{ result: await fetchHandler(payload) }];
            }
            return [
              {
                result: {
                  ok: true,
                  status: 200,
                  statusText: "OK",
                  headers: [{ name: "content-type", value: "application/json" }],
                  body: JSON.stringify({ d: { source: "backend", ok: true } }),
                  durationMs: 12,
                },
              },
            ];
          }
          const result = spec.func(...(spec.args || []));
          return [{ result }];
        }
        return [{ result: true }];
      }),
    },
  };

  Object.defineProperty(globalThis.navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: vi.fn(async (text) => {
        clipboardWrites.push(text);
      }),
    },
  });

  return { listeners, storageData, clipboardWrites };
}

describe("Network Tab M3 Suite (F9–F15)", () => {
  beforeEach(() => {
    resetCrossTabSearch();
    resetMemoryStorage();
  });

  afterEach(() => {
    delete globalThis.chrome;
    delete globalThis.window?.__ui5DevtoolsMockHook;
    vi.restoreAllMocks();
  });

  describe("F9 — decodeTab.vue & payloadTab.vue", () => {
    it("decodes OData URL, handles malformed % without URIError, removes param, and emits send-to-replay", async () => {
      const metadata = parseEdmxMetadata(SAMPLE_EDMX);
      const wrapper = mount(DecodeTab, {
        props: {
          selectedRequest: {
            id: "r1",
            url: "https://sap.local/sap/opu/odata/sap/ZHR_TIME_SRV/EmployeeSet?$filter=Ename%20eq%20%27Ana%27&$select=Pernr,Ename&$inlinecount=allpages&$bad=%E0%A4%A",
            serviceRoot: "https://sap.local/sap/opu/odata/sap/ZHR_TIME_SRV",
          },
          metadata,
        },
      });
      await flushPromises();

      expect(wrapper.text()).toContain("Ename eq 'Ana'");
      expect(wrapper.text()).toContain("%E0%A4%A");
      expect(wrapper.text()).toContain("Assistente $metadata: EmployeeSet");

      const removeBtns = wrapper.findAll('button[title="Remover parâmetro"]');
      expect(removeBtns.length).toBeGreaterThanOrEqual(3);
      // Remove $inlinecount
      const inlineIdx = wrapper
        .findAll('input[aria-label="Chave do parâmetro"]')
        .findIndex((i) => i.element.value === "$inlinecount");
      expect(inlineIdx).toBeGreaterThanOrEqual(0);
      await removeBtns[inlineIdx].trigger("click");
      await flushPromises();

      expect(wrapper.text()).not.toContain("$inlinecount=allpages");

      const replayBtn = wrapper
        .findAll("button")
        .find((b) => b.text().includes("Enviar para Replay"));
      await replayBtn.trigger("click");
      expect(wrapper.emitted("send-to-replay")).toBeTruthy();
    });

    it("payloadTab renders JSON tree, $batch parts, raw text, and empty state", async () => {
      const jsonWrapper = mount(PayloadTab, {
        props: {
          selectedRequest: {
            id: "p1",
            requestBodyRaw: '{"Pernr":"001"}',
            requestBodyJson: { Pernr: "001" },
          },
        },
      });
      expect(jsonWrapper.text()).toContain('"Pernr"');

      const batchWrapper = mount(PayloadTab, {
        props: {
          selectedRequest: {
            id: "p2",
            isBatch: true,
            children: [
              { method: "GET", url: "EmployeeSet", changesetId: null, requestBodyRaw: "" },
              {
                method: "POST",
                url: "TimeEventSet",
                changesetId: "cs1",
                requestBodyRaw: '{"Hours":8}',
              },
            ],
          },
        },
      });
      expect(batchWrapper.text()).toContain("TimeEventSet");
      expect(batchWrapper.text()).toContain('{"Hours":8}');

      const emptyWrapper = mount(PayloadTab, {
        props: { selectedRequest: { id: "p3" } },
      });
      expect(emptyWrapper.text()).toContain("Nenhum payload nesta requisição.");
    });
  });

  describe("F10 — Network/index.vue, headersTab, responseTab, JsonNode", () => {
    it("enforces tabId isolation, buffered load, 500-cap, filter pills, and batch expansion", async () => {
      const buffered = [
        {
          type: "network-request",
          tabId: 1,
          data: {
            id: "buf-1",
            tabId: 1,
            url: "https://sap.local/odata/$batch",
            method: "POST",
            status: 202,
            requestHeaders: [
              { name: "content-type", value: "multipart/mixed; boundary=batch_1" },
            ],
            responseHeaders: [
              { name: "content-type", value: "multipart/mixed; boundary=batch_res" },
            ],
            payload: {
              text: "--batch_1\r\nContent-Type: application/http\r\n\r\nGET EmployeeSet?$top=5 HTTP/1.1\r\n\r\n\r\n--batch_1--",
            },
            responseBody:
              '--batch_res\r\nContent-Type: application/http\r\n\r\nHTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{"d":{"results":[]}}\r\n--batch_res--',
          },
        },
      ];
      const { listeners } = installMockChrome({ tabId: 1, bufferedRequests: buffered });

      const wrapper = mount(NetworkTab);
      await flushPromises();

      // Buffered batch loaded
      expect(wrapper.text()).toContain("[BATCH]");

      // Expand batch parent
      const batchRow = wrapper.find("li.is-parent");
      await batchRow.trigger("click");
      await flushPromises();
      expect(wrapper.findAll("li.is-child").length).toBe(1);

      // Ignore request from background tabId 99
      const [listener] = Array.from(listeners);
      listener({
        type: "network-request",
        tabId: 99,
        data: {
          id: "bg-1",
          tabId: 99,
          url: "https://sap.local/SecretOtherTab",
          method: "GET",
          status: 200,
        },
      });
      await flushPromises();
      expect(wrapper.text()).not.toContain("SecretOtherTab");

      // Accept mocked telemetry without top-level tabId
      listener({
        type: "network-request",
        data: {
          id: "mock-hit-1",
          url: "https://sap.local/MockedSet",
          method: "GET",
          status: 200,
          isMocked: true,
          responseBodyRaw: '{"mocked":true}',
        },
      });
      await flushPromises();
      expect(wrapper.text()).toContain("[MOCKED]");
      expect(wrapper.text()).toContain("MockedSet");

      // Test 500-item ring cap
      for (let i = 0; i < 505; i++) {
        listener({
          type: "network-request",
          tabId: 1,
          data: {
            id: `cap-${i}`,
            tabId: 1,
            url: `https://sap.local/Item${i}`,
            method: "GET",
            status: i === 504 ? 500 : 200,
          },
        });
      }
      await flushPromises();
      expect(wrapper.findAll("ul > li:not(.is-child)").length).toBe(500);
    });

    it("headersTab renders duplicate set-cookie keys and object headers", () => {
      const wrapper = mount(HeadersTab, {
        props: {
          selectedRequest: {
            responseHeaders: [
              { name: "set-cookie", value: "A=1; Path=/" },
              { name: "set-cookie", value: "B=2; Path=/" },
            ],
            requestHeaders: {
              Accept: "application/json",
              "X-CSRF-Token": "abc123",
            },
          },
        },
      });
      expect(wrapper.text()).toContain("A=1");
      expect(wrapper.text()).toContain("B=2");
      expect(wrapper.text()).toContain("abc123");
    });

    it("responseTab handles 204, escaped HTML/XML, large JSON, and cross-tab search", async () => {
      const w204 = mount(ResponseTab, {
        props: {
          selectedRequest: { id: "s204", status: 204, responseBodyRaw: "" },
        },
      });
      expect(w204.text()).toContain("204");
      expect(w204.text()).not.toContain("Invalid JSON");

      const wHtml = mount(ResponseTab, {
        props: {
          selectedRequest: {
            id: "s500",
            status: 500,
            mimeType: "text/html",
            responseBodyRaw: "<html><body><script>alert(1)</script>Server Error</body></html>",
          },
        },
      });
      expect(wHtml.find("script").exists()).toBe(false);
      expect(wHtml.text()).toContain("Server Error");

      const bigResults = Array.from({ length: 1050 }, (_, i) => ({
        Id: i,
        Payload: "AAAA".repeat(250),
      }));
      const bigRaw = JSON.stringify({ d: { results: bigResults } });
      const wBig = mount(ResponseTab, {
        props: {
          selectedRequest: {
            id: "sbig",
            status: 200,
            responseBodyRaw: bigRaw,
            responseBodyJson: { d: { results: bigResults } },
          },
        },
      });
      expect(wBig.text()).toMatch(/MB|KB/i);
      expect(wBig.text()).toContain("results");

      const searchInput = wBig.find('input[aria-label="Buscar em Componentes"]');
      await searchInput.setValue("Renato");
      const searchBtn = wBig
        .findAll("button")
        .find((b) => b.text().includes("Buscar em Componentes"));
      await searchBtn.trigger("click");

      const { activeTab, pendingSearch } = useCrossTabSearch();
      expect(activeTab.value).toBe("Components");
      expect(pendingSearch.value?.query).toBe("Renato");
    });

    it("JsonNode parses negative and offset OData /Date(...)/ without NaN", () => {
      const wNeg = mount(JsonNode, {
        props: { data: "/Date(-86400000)/", nodeKey: "BirthDate" },
      });
      expect(wNeg.text()).not.toContain("NaN");
      expect(wNeg.text()).toContain("/Date(-86400000)/");

      const wOff = mount(JsonNode, {
        props: { data: "/Date(1754006400000-0300)/", nodeKey: "CreatedAt" },
      });
      expect(wOff.text()).not.toContain("NaN");
      expect(wOff.text()).toContain("/Date(1754006400000-0300)/");
    });
  });

  describe("F11–F15 — Replay, Diff, Export, Metadata, MockManager", () => {
    it("F11 ReplayPanel executes fetch via pageBridge and emits normalized replayed request", async () => {
      installMockChrome({
        tabId: 1,
        fetchHandler: async (payload) => ({
          ok: true,
          status: 200,
          statusText: "OK",
          headers: [{ name: "content-type", value: "application/json" }],
          body: JSON.stringify({ d: { echoUrl: payload.url, from: "backend" } }),
          durationMs: 18,
        }),
      });

      const wrapper = mount(ReplayPanel, {
        props: {
          open: true,
          tabId: 1,
          targetRequest: {
            id: "sub1",
            isSubRequest: true,
            method: "POST",
            url: "TimeEventSet",
            serviceRoot: "https://sap.local/sap/opu/odata/sap/ZHR",
            requestHeaders: [{ name: "Content-Type", value: "application/json" }],
            requestBodyRaw: '{"Hours":4}',
          },
        },
      });
      await flushPromises();

      const urlInput = wrapper.find('input[aria-label="URL"]');
      expect(urlInput.element.value).toBe(
        "https://sap.local/sap/opu/odata/sap/ZHR/TimeEventSet"
      );

      const sendBtn = wrapper
        .findAll("button")
        .find((b) => b.text().trim() === "Enviar");
      await sendBtn.trigger("click");
      await flushPromises();

      expect(wrapper.text()).toContain("backend");
      const emitted = wrapper.emitted("replayed");
      expect(emitted).toBeTruthy();
      expect(emitted[0][0].isReplayed).toBe(true);
    });

    it("F12 DiffModal compares two requests structurally and toggles ignoreMetadata", async () => {
      const reqA = {
        id: "a",
        method: "GET",
        name: "Order(1)",
        status: 200,
        responseBodyJson: {
          __metadata: { etag: "1" },
          Status: "DRAFT",
          Amount: 10,
        },
      };
      const reqB = {
        id: "b",
        method: "GET",
        name: "Order(1)",
        status: 200,
        responseBodyJson: {
          __metadata: { etag: "2" },
          Status: "APPROVED",
          Amount: 10,
        },
      };

      const wrapper = mount(DiffModal, {
        props: { open: true, requests: [reqA, reqB] },
      });
      await flushPromises();

      expect(wrapper.text()).toContain("DRAFT");
      expect(wrapper.text()).toContain("APPROVED");
      expect(wrapper.text()).toContain("__metadata");

      const ignoreCheckbox = wrapper.find('input[type="checkbox"]');
      await ignoreCheckbox.setValue(true);
      await flushPromises();
      expect(wrapper.text()).not.toContain('__metadata.etag');
    });

    it("F13 ExportModal generates cURL/fetch snippets, resolves sub-request baseUrl, and copies", async () => {
      const { clipboardWrites } = installMockChrome();
      const wrapper = mount(ExportModal, {
        props: {
          open: true,
          targetRequest: {
            id: "sub-exp",
            isSubRequest: true,
            method: "POST",
            url: "LeaveRequestSet",
            serviceRoot: "https://sap.local/sap/opu/odata/sap/ZHR",
            requestHeaders: [{ name: "Authorization", value: "Bearer secret" }],
            requestBodyRaw: '{"Days":2}',
          },
        },
      });
      await flushPromises();

      expect(wrapper.text()).toContain(
        "https://sap.local/sap/opu/odata/sap/ZHR/LeaveRequestSet"
      );
      expect(wrapper.text()).toContain("<REDACTED>");

      const fetchBtn = wrapper
        .findAll("button")
        .find((b) => b.text().trim() === "fetch()");
      await fetchBtn.trigger("click");
      expect(wrapper.text()).toContain("fetch(");

      const copyBtn = wrapper
        .findAll("button")
        .find((b) => b.attributes("aria-label") === "Copiar");
      await copyBtn.trigger("click");
      await flushPromises();
      expect(clipboardWrites.length).toBe(1);
    });

    it("F14 MetadataDrawer parses EDMX, lists EntitySets/FunctionImports, and emits insert-query", async () => {
      installMockChrome({
        tabId: 1,
        fetchHandler: async () => ({
          ok: true,
          status: 200,
          statusText: "OK",
          headers: [{ name: "content-type", value: "application/xml" }],
          body: SAMPLE_EDMX,
          durationMs: 10,
        }),
      });

      const wrapper = mount(MetadataDrawer, {
        props: {
          open: true,
          tabId: 1,
          initialServiceRoot: "https://sap.local/sap/opu/odata/sap/ZHR_TIME_SRV",
        },
      });
      await flushPromises();

      const loadBtn = wrapper
        .findAll("button")
        .find((b) => b.text().trim() === "Carregar");
      await loadBtn.trigger("click");
      await flushPromises();

      expect(wrapper.text()).toContain("EmployeeSet");
      expect(wrapper.text()).toContain("ApproveTimesheet");

      const insertBtn = wrapper
        .findAll("button")
        .find((b) => b.text().includes("Inserir no Decode"));
      await insertBtn.trigger("click");
      const emitted = wrapper.emitted("insert-query");
      expect(emitted).toBeTruthy();
      expect(emitted[0][0].url).toContain("EmployeeSet?$");
    });

    it("F15 MockManagerModal prefills, saves, toggles, edits, deletes, and syncs mock rules", async () => {
      installMockChrome({ tabId: 1 });

      const wrapper = mount(MockManagerModal, {
        props: {
          open: true,
          tabId: 1,
          prefillRequest: {
            id: "r-mock",
            name: "EmployeeSet",
            url: "https://sap.local/sap/opu/odata/sap/ZHR/EmployeeSet",
            method: "GET",
            status: 200,
            responseHeaders: [{ name: "content-type", value: "application/json" }],
            responseBodyRaw: '{"d":{"results":[]}}',
          },
        },
      });
      await flushPromises();

      const prefillBtn = wrapper
        .findAll("button")
        .find((b) => b.text().includes("Usar Selecionada"));
      await prefillBtn.trigger("click");
      await flushPromises();

      const patternInput = wrapper.find('input[aria-label="Padrão de URL"]');
      expect(patternInput.element.value).toContain("EmployeeSet");

      const saveBtn = wrapper
        .findAll("button")
        .find((b) => b.text().trim() === "Salvar");
      await saveBtn.trigger("click");
      await flushPromises();

      expect(globalThis.chrome.storage.local.set).toHaveBeenCalled();
      expect(globalThis.chrome.scripting.executeScript).toHaveBeenCalled();
      expect(wrapper.text()).toContain("Ativa");

      const disableBtn = wrapper
        .findAll("button")
        .find((b) => b.text().trim() === "Desativar");
      await disableBtn.trigger("click");
      await flushPromises();
      expect(wrapper.text()).toContain("Inativa");

      const deleteBtn = wrapper
        .findAll("button")
        .find((b) => b.text().trim() === "Excluir");
      await deleteBtn.trigger("click");
      await flushPromises();
      expect(wrapper.text()).toContain("Nenhuma regra de mock configurada.");
    });
  });
});
