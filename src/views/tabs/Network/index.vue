<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import {
  normalizeRequest,
  registerBatchParsers,
} from "@/utils/requestNormalizer.js";
import { parseBatchRequest, parseBatchResponse } from "@/utils/batchParser.js";
import { getRules, getGlobalEnabled } from "@/utils/mockStorage.js";
import { syncMockRulesToTab } from "@/utils/pageBridge.js";

import ResponseTab from "./components/responseTab.vue";
import HeadersTab from "./components/headersTab.vue";
import PayloadTab from "./components/payloadTab.vue";
import DecodeTab from "./components/decodeTab.vue";
import ReplayPanel from "./components/ReplayPanel.vue";
import DiffModal from "./components/DiffModal.vue";
import ExportModal from "./components/ExportModal.vue";
import MetadataDrawer from "./components/MetadataDrawer.vue";
import MockManagerModal from "./components/MockManagerModal.vue";
import WaterfallModal from "./components/WaterfallModal.vue";

registerBatchParsers({ parseBatchRequest, parseBatchResponse });

const MAX_REQUESTS = 500;

const requests = ref([]);
const filterText = ref("");
const selectedRequestId = ref(null);
const activeRequestTab = ref("response");
const activeFilter = ref("All");
const copySuccess = ref(false);

const showReplay = ref(false);
const replayTarget = ref(null);
const replayInitialUrl = ref("");

const showDiff = ref(false);
const diffLeftId = ref(null);
const diffRightId = ref(null);

const showExport = ref(false);
const exportTarget = ref(null);

const showMetadata = ref(false);
const metadataCache = ref({});
const activeServiceRoot = ref("");

const showMocks = ref(false);
const mockPrefill = ref(null);
const mockRules = ref([]);
const mockGlobalEnabled = ref(true);

const showWaterfall = ref(false);

const decodeOverrideRequest = ref(null);

function getInspectedTabId() {
  if (typeof chrome !== "undefined") {
    return chrome?.devtools?.inspectedWindow?.tabId ?? null;
  }
  return null;
}

const inspectedTabId = computed(() => getInspectedTabId());

let pendingWindowBridgeSig = null;

function computeMessageSignature(raw) {
  if (!raw || typeof raw !== "object") return "";
  const bodyLen =
    typeof raw.responseBodyRaw === "string"
      ? raw.responseBodyRaw.length
      : typeof raw.responseBody === "string"
        ? raw.responseBody.length
        : 0;
  return `${raw.id ?? ""}|${raw.method ?? ""}|${raw.url ?? ""}|${raw.status ?? ""}|${Boolean(raw.isMocked)}|${bodyLen}`;
}

function ingestRawRequest(raw, explicitTabId = null) {
  if (!raw || typeof raw !== "object") return;
  const currentTabId = getInspectedTabId();
  const msgTabId = explicitTabId ?? raw.tabId ?? null;
  if (
    currentTabId != null &&
    msgTabId != null &&
    msgTabId !== currentTabId
  ) {
    return;
  }

  const normalized = normalizeRequest(raw);
  if (normalized.isBatch) {
    normalized.isExpanded = false;
  }

  // Deduplicate requests arriving from both devTools.js (onRequestFinished) and networkHook.js
  const recentLimit = Math.min(requests.value.length, 20);
  for (let i = 0; i < recentLimit; i += 1) {
    const existing = requests.value[i];
    if (
      existing.method === normalized.method &&
      existing.url === normalized.url &&
      existing.status === normalized.status &&
      Math.abs((existing.timestamp || 0) - (normalized.timestamp || 0)) < 1500
    ) {
      if (normalized.isMocked && !existing.isMocked) {
        existing.isMocked = true;
        existing.mockRuleId = normalized.mockRuleId;
      }
      return;
    }
  }

  requests.value.unshift(normalized);
  if (requests.value.length > MAX_REQUESTS) {
    requests.value.length = MAX_REQUESTS;
  }
}

function onWindowNetworkRequest(event) {
  const raw = event?.detail;
  if (!raw) return;
  const sig = computeMessageSignature(raw);
  pendingWindowBridgeSig = sig;
  queueMicrotask(() => {
    if (pendingWindowBridgeSig === sig) {
      pendingWindowBridgeSig = null;
    }
  });
  ingestRawRequest(raw, raw.tabId ?? null);
}

function onRuntimeMessage(message, sender) {
  if (!message || message.type !== "network-request") return;
  const raw = message.data ?? message;
  const sig = computeMessageSignature(raw);
  if (pendingWindowBridgeSig === sig) {
    pendingWindowBridgeSig = null;
    return;
  }
  const msgTabId =
    message.tabId ?? raw?.tabId ?? sender?.tab?.id ?? null;
  ingestRawRequest(raw, msgTabId);
}

async function fetchBufferedRequests() {
  if (typeof chrome === "undefined" || !chrome?.runtime?.sendMessage) return;
  const tabId = getInspectedTabId();
  let handled = false;
  const handleResponse = (response) => {
    if (handled || !response || !Array.isArray(response.requests)) return;
    handled = true;
    for (const item of response.requests) {
      const raw = item?.data ?? item;
      const msgTabId = item?.tabId ?? raw?.tabId ?? null;
      ingestRawRequest(raw, msgTabId);
    }
  };

  try {
    const maybePromise = chrome.runtime.sendMessage(
      { type: "get-buffered-requests", tabId },
      (resp) => {
        if (chrome.runtime?.lastError) return;
        handleResponse(resp);
      }
    );
    if (maybePromise && typeof maybePromise.then === "function") {
      maybePromise.then(handleResponse).catch(() => {});
    }
  } catch {
    // ignore when background/devtools listener is absent
  }
}

async function initMocks() {
  try {
    mockRules.value = await getRules();
    mockGlobalEnabled.value = await getGlobalEnabled();
    const tabId = getInspectedTabId();
    if (tabId != null && mockRules.value.length > 0) {
      await syncMockRulesToTab(tabId, mockRules.value, {
        enabled: mockGlobalEnabled.value,
      });
    }
  } catch {
    // ignore in non-extension test environments
  }
}

onMounted(() => {
  if (typeof window !== "undefined") {
    window.addEventListener("network-request", onWindowNetworkRequest);
  }
  if (typeof chrome !== "undefined" && chrome?.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener(onRuntimeMessage);
  }
  fetchBufferedRequests();
  initMocks();
});

onBeforeUnmount(() => {
  if (typeof window !== "undefined") {
    window.removeEventListener("network-request", onWindowNetworkRequest);
  }
  if (
    typeof chrome !== "undefined" &&
    chrome?.runtime?.onMessage?.removeListener
  ) {
    chrome.runtime.onMessage.removeListener(onRuntimeMessage);
  }
});

const filteredRequests = computed(() => {
  let items = requests.value;
  const query = filterText.value.toLowerCase().trim();
  const filter = activeFilter.value;

  if (filter !== "All") {
    items = items.filter((req) => {
      if (filter === "Batch") return Boolean(req.isBatch || req.children?.length);
      if (filter === "GET") {
        return req.method === "GET" && !(req.children && req.children.length);
      }
      if (filter === "$value") {
        if (req.children?.length) {
          return req.children.some(
            (child) =>
              child.method === "GET" && (child.url || "").includes("$value")
          );
        }
        return req.method === "GET" && (req.url || "").includes("$value");
      }
      if (filter === "Error") {
        if (req.children?.length) {
          return req.status >= 400 || req.children.some((c) => c.status >= 400);
        }
        return req.status >= 400;
      }
      if (filter === "Mocked") {
        if (req.children?.length) {
          return req.isMocked || req.children.some((c) => c.isMocked);
        }
        return Boolean(req.isMocked);
      }
      if (filter === "Replayed") {
        return Boolean(req.isReplayed);
      }
      return false;
    });
  }

  if (!query) return items;

  return items
    .map((req) => {
      const parentMatches =
        (req.name || "").toLowerCase().includes(query) ||
        (req.subtitle || "").toLowerCase().includes(query) ||
        (req.url || "").toLowerCase().includes(query);

      if (!req.children || req.children.length === 0) {
        return parentMatches ? req : null;
      }

      const matchingChildren = req.children.filter(
        (child) =>
          (child.name || "").toLowerCase().includes(query) ||
          (child.subtitle || "").toLowerCase().includes(query) ||
          (child.url || "").toLowerCase().includes(query)
      );

      if (parentMatches || matchingChildren.length > 0) {
        return {
          ...req,
          children: parentMatches ? req.children : matchingChildren,
          isExpanded: true,
        };
      }
      return null;
    })
    .filter(Boolean);
});

const selectedRequest = computed(() => {
  if (!selectedRequestId.value) return null;
  for (const req of requests.value) {
    if (req.id === selectedRequestId.value) return req;
    if (req.children?.length) {
      const child = req.children.find((c) => c.id === selectedRequestId.value);
      if (child) return child;
    }
  }
  return null;
});

const effectiveDetailRequest = computed(
  () => selectedRequest.value || decodeOverrideRequest.value
);

const decodeTargetRequest = computed(() => {
  if (decodeOverrideRequest.value) return decodeOverrideRequest.value;
  return selectedRequest.value;
});

const availableServiceRoots = computed(() => {
  const set = new Set();
  for (const req of requests.value) {
    if (req.serviceRoot) set.add(req.serviceRoot);
    if (req.children?.length) {
      for (const child of req.children) {
        if (child.serviceRoot) set.add(child.serviceRoot);
      }
    }
  }
  return Array.from(set);
});

const activeMetadata = computed(() => {
  const root =
    selectedRequest.value?.serviceRoot || activeServiceRoot.value || "";
  if (root && metadataCache.value[root]) {
    return metadataCache.value[root];
  }
  const keys = Object.keys(metadataCache.value);
  return keys.length > 0 ? metadataCache.value[keys[0]] : null;
});

function selectRequest(id) {
  selectedRequestId.value = id;
  decodeOverrideRequest.value = null;
  copySuccess.value = false;
}

function handleParentClick(req) {
  selectRequest(req.id);
  if (req.children?.length) {
    req.isExpanded = !req.isExpanded;
  }
}

function toggleRequestExpansion(id) {
  const req = requests.value.find((r) => r.id === id);
  if (req) {
    req.isExpanded = !req.isExpanded;
  }
}

function formatListSubtitle(req) {
  const raw = req?.subtitle || req?.url || "";
  const qIdx = raw.indexOf("?");
  return qIdx >= 0 ? raw.slice(0, qIdx) : raw;
}

function clearRequests() {
  requests.value = [];
  selectedRequestId.value = null;
  decodeOverrideRequest.value = null;
  filterText.value = "";
  activeFilter.value = "All";
}

function getRawBodyForCopy(type) {
  const req = effectiveDetailRequest.value;
  if (!req) return "";
  if (type === "response") {
    if (req.responseBodyJson != null) {
      try {
        return JSON.stringify(req.responseBodyJson, null, 2);
      } catch {
        // fallback
      }
    }
    return req.responseBodyRaw || "";
  }
  if (type === "payload") {
    if (req.requestBodyJson != null) {
      try {
        return JSON.stringify(req.requestBodyJson, null, 2);
      } catch {
        // fallback
      }
    }
    return req.requestBodyRaw || "";
  }
  if (type === "decode") {
    return req.resolvedUrl || req.url || "";
  }
  return "";
}

async function copyContent(type) {
  const content = getRawBodyForCopy(type);
  if (!content) return;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(content);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = content;
      textarea.style.position = "fixed";
      textarea.style.top = "-9999px";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    copySuccess.value = true;
    setTimeout(() => {
      copySuccess.value = false;
    }, 2000);
  } catch {
    // ignore clipboard errors
  }
}

function openReplay(req = null) {
  replayTarget.value = req || selectedRequest.value || null;
  replayInitialUrl.value = "";
  showReplay.value = true;
}

function openReplayWithUrl(url) {
  replayTarget.value = selectedRequest.value || null;
  replayInitialUrl.value = typeof url === "string" ? url : "";
  showReplay.value = true;
}

function handleReplayed(replayedReq) {
  if (!replayedReq) return;
  requests.value.unshift(replayedReq);
  if (requests.value.length > MAX_REQUESTS) {
    requests.value.length = MAX_REQUESTS;
  }
  selectedRequestId.value = replayedReq.id;
}

function openDiff(leftReq = null) {
  diffLeftId.value = leftReq?.id || selectedRequest.value?.id || null;
  diffRightId.value = null;
  showDiff.value = true;
}

function openExport(req = null) {
  exportTarget.value = req || selectedRequest.value || null;
  showExport.value = true;
}

function openMetadata() {
  activeServiceRoot.value =
    selectedRequest.value?.serviceRoot || availableServiceRoots.value[0] || "";
  showMetadata.value = true;
}

function handleMetadataLoaded({ serviceRoot, metadata }) {
  const key = serviceRoot || activeServiceRoot.value || "__default__";
  metadataCache.value = {
    ...metadataCache.value,
    [key]: metadata,
  };
  if (serviceRoot) {
    activeServiceRoot.value = serviceRoot;
  }
}

function handleInsertQuery({ url, target }) {
  showMetadata.value = false;
  if (target === "replay") {
    openReplayWithUrl(url);
    return;
  }
  decodeOverrideRequest.value = {
    ...(selectedRequest.value || {
      id: `meta_query_${Date.now()}`,
      method: "GET",
      requestHeaders: [],
      responseHeaders: [],
      status: 0,
      statusText: "",
    }),
    url,
    resolvedUrl: url,
    serviceRoot: activeServiceRoot.value || "",
  };
  activeRequestTab.value = "decode";
}

function openMocks(req = null) {
  mockPrefill.value = req || selectedRequest.value || null;
  showMocks.value = true;
}

function handleMocksUpdated({ rules, enabled }) {
  mockRules.value = Array.isArray(rules) ? rules : [];
  mockGlobalEnabled.value = Boolean(enabled);
}
</script>

<template>
  <div class="flex w-full h-full">
    <div class="w-2/5 flex flex-col border-r border-gray-700 bg-gray-800/50">
      <div class="p-3 border-b border-gray-700 space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <h1 class="text-lg font-bold text-white">Requisições</h1>
            <span class="text-xs px-2 py-0.5 rounded-full bg-gray-700 text-gray-300">
              {{ requests.length }}
            </span>
          </div>
          <button
            type="button"
            @click="clearRequests"
            title="Limpar"
            aria-label="Limpar"
            class="p-1.5 text-gray-400 hover:text-white hover:bg-gray-700 rounded-full"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
            </svg>
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            @click="openReplay(selectedRequest)"
            class="px-2.5 py-1 text-xs bg-blue-600 hover:bg-blue-500 text-white rounded"
          >
            Replay
          </button>
          <button
            type="button"
            @click="openDiff(selectedRequest)"
            class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded"
          >
            Diff
          </button>
          <button
            type="button"
            @click="openExport(selectedRequest)"
            class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded"
          >
            Exportar
          </button>
          <button
            type="button"
            @click="openMetadata()"
            class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded"
          >
            $metadata
          </button>
          <button
            type="button"
            @click="openMocks(selectedRequest)"
            class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded flex items-center gap-1"
          >
            <span>Mocks</span>
            <span
              v-if="mockRules.length > 0"
              :class="[
                'px-1.5 py-0.2 rounded-full text-[10px]',
                mockGlobalEnabled
                  ? 'bg-green-700 text-white'
                  : 'bg-gray-600 text-gray-300',
              ]"
            >
              {{ mockRules.length }}
            </span>
          </button>
          <button
            type="button"
            @click="showWaterfall = true"
            class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded"
          >
            Timeline
          </button>
        </div>

        <input
          type="text"
          v-model="filterText"
          placeholder="Pesquisar requisições..."
          class="w-full p-2 text-xs bg-gray-900/50 text-white border border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
        />

        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            @click="activeFilter = 'All'"
            class="px-2.5 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === 'All'
                ? 'bg-blue-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            Todas
          </button>
          <button
            type="button"
            @click="activeFilter = 'Batch'"
            class="px-2.5 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === 'Batch'
                ? 'bg-blue-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            Batch
          </button>
          <button
            type="button"
            @click="activeFilter = 'GET'"
            class="px-2.5 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === 'GET'
                ? 'bg-blue-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            GET
          </button>
          <button
            type="button"
            @click="activeFilter = '$value'"
            class="px-2.5 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === '$value'
                ? 'bg-teal-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            $value
          </button>
          <button
            type="button"
            @click="activeFilter = 'Error'"
            class="px-2.5 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === 'Error'
                ? 'bg-red-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            Erro
          </button>
          <button
            type="button"
            @click="activeFilter = 'Mocked'"
            class="px-2.5 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === 'Mocked'
                ? 'bg-amber-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            Mocked
          </button>
          <button
            type="button"
            @click="activeFilter = 'Replayed'"
            class="px-2.5 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === 'Replayed'
                ? 'bg-cyan-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            Replayed
          </button>
        </div>
      </div>

      <ul class="flex-grow overflow-y-auto">
        <template v-for="r in filteredRequests" :key="r.id">
          <li
            @click="handleParentClick(r)"
            class="p-2 border-b border-gray-800 cursor-pointer flex items-center transition-colors duration-150 group"
            :class="{
              selected: selectedRequestId === r.id && !r.isSubRequest,
              'is-parent': Boolean(r.children && r.children.length),
            }"
          >
            <div class="w-6 flex-shrink-0 flex justify-center items-center">
              <button
                v-if="r.children && r.children.length"
                type="button"
                @click.stop="toggleRequestExpansion(r.id)"
                aria-label="Expandir batch"
                class="p-0.5 text-gray-400 hover:text-white"
              >
                <svg
                  class="w-4 h-4 transition-transform duration-200"
                  :class="{ 'rotate-90': r.isExpanded }"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M9 5l7 7-7 7"
                  ></path>
                </svg>
              </button>
            </div>
            <div class="flex-grow truncate pr-2">
              <div class="flex items-center gap-1.5">
                <span class="font-semibold text-white truncate">{{ r.name }}</span>
                <span
                  v-if="r.isBatch"
                  class="px-1 py-0.2 text-[10px] rounded bg-purple-900/70 text-purple-200"
                >
                  [BATCH]
                </span>
                <span
                  v-if="r.isMocked"
                  class="px-1 py-0.2 text-[10px] rounded bg-amber-900/80 text-amber-200"
                >
                  [MOCKED]
                </span>
                <span
                  v-if="r.isReplayed"
                  class="px-1 py-0.2 text-[10px] rounded bg-cyan-900/80 text-cyan-200"
                >
                  [REPLAY]
                </span>
              </div>
              <div class="text-xs text-gray-400 truncate" :title="r.subtitle">{{ formatListSubtitle(r) }}</div>
            </div>
            <div class="flex flex-col items-end flex-shrink-0 w-20">
              <span
                :class="[
                  'font-bold text-xs px-2 py-0.5 rounded-full',
                  {
                    'bg-green-900 text-green-300':
                      r.status >= 200 && r.status < 300,
                    'bg-yellow-900 text-yellow-300':
                      r.status >= 400 && r.status < 500,
                    'bg-red-900 text-red-300': r.status >= 500,
                    'bg-blue-900 text-blue-300':
                      r.status < 200 || (r.status >= 300 && r.status < 400),
                  },
                ]"
                >{{ r.method }}</span
              >
              <div class="flex items-center gap-1 mt-1">
                <span
                  v-if="r.durationMs != null"
                  class="text-[10px] text-gray-500"
                >
                  {{ Math.round(r.durationMs) }}ms
                </span>
                <span
                  :class="[
                    'font-semibold text-xs',
                    {
                      'text-green-400': r.status >= 200 && r.status < 300,
                      'text-yellow-400': r.status >= 400 && r.status < 500,
                      'text-red-400': r.status >= 500,
                      'text-blue-400':
                        r.status < 200 || (r.status >= 300 && r.status < 400),
                    },
                  ]"
                  >{{ r.status }}</span
                >
              </div>
            </div>
          </li>

          <ul v-if="r.isExpanded && r.children && r.children.length" class="bg-gray-800/30">
            <li
              v-for="child in r.children"
              :key="child.id"
              @click.stop="selectRequest(child.id)"
              class="p-2 border-b border-gray-900 cursor-pointer flex items-center transition-colors duration-150 group is-child"
              :class="{ selected: selectedRequestId === child.id }"
            >
              <div class="w-6 flex-shrink-0"></div>
              <div class="flex-grow truncate pr-2 pl-2">
                <div class="flex items-center gap-1.5">
                  <span class="font-semibold text-white truncate">
                    {{ child.name }}
                  </span>
                  <span
                    v-if="child.isMocked"
                    class="px-1 py-0.2 text-[10px] rounded bg-amber-900/80 text-amber-200"
                  >
                    [MOCKED]
                  </span>
                </div>
                <div class="text-xs text-gray-400 truncate" :title="child.subtitle">
                  {{ formatListSubtitle(child) }}
                </div>
              </div>
              <div class="flex flex-col items-end flex-shrink-0 w-16">
                <span
                  :class="[
                    'font-bold text-xs px-2 py-0.5 rounded-full',
                    {
                      'bg-green-900 text-green-300':
                        child.status >= 200 && child.status < 300,
                      'bg-yellow-900 text-yellow-300':
                        child.status >= 400 && child.status < 500,
                      'bg-red-900 text-red-300': child.status >= 500,
                      'bg-blue-900 text-blue-300':
                        child.status < 200 ||
                        (child.status >= 300 && child.status < 400),
                    },
                  ]"
                  >{{ child.method }}</span
                >
                <span
                  :class="[
                    'font-semibold text-xs mt-1',
                    {
                      'text-green-400':
                        child.status >= 200 && child.status < 300,
                      'text-yellow-400':
                        child.status >= 400 && child.status < 500,
                      'text-red-400': child.status >= 500,
                      'text-blue-400':
                        child.status < 200 ||
                        (child.status >= 300 && child.status < 400),
                    },
                  ]"
                  >{{ child.status }}</span
                >
              </div>
            </li>
          </ul>
        </template>
      </ul>
    </div>

    <div class="w-3/5 flex flex-col">
      <div
        v-if="!effectiveDetailRequest"
        class="flex items-center justify-center h-full text-gray-500"
      >
        Selecione uma requisição para ver os detalhes.
      </div>
      <div v-else class="flex flex-col h-full">
        <div
          class="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700 p-2 bg-gray-800"
        >
          <div class="flex space-x-1">
            <button
              type="button"
              @click="activeRequestTab = 'headers'"
              :class="[
                'px-3 py-1.5 text-xs rounded-md',
                activeRequestTab === 'headers'
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-400 hover:bg-gray-700',
              ]"
            >
              Cabeçalhos
            </button>
            <button
              type="button"
              @click="activeRequestTab = 'payload'"
              :class="[
                'px-3 py-1.5 text-xs rounded-md',
                activeRequestTab === 'payload'
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-400 hover:bg-gray-700',
              ]"
            >
              Payload
            </button>
            <button
              type="button"
              @click="activeRequestTab = 'response'"
              :class="[
                'px-3 py-1.5 text-xs rounded-md',
                activeRequestTab === 'response'
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-400 hover:bg-gray-700',
              ]"
            >
              Resposta
            </button>
            <button
              type="button"
              @click="activeRequestTab = 'decode'"
              :class="[
                'px-3 py-1.5 text-xs rounded-md',
                activeRequestTab === 'decode'
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-400 hover:bg-gray-700',
              ]"
            >
              Decodificar
            </button>
          </div>

          <div class="flex items-center gap-1.5 relative">
            <button
              type="button"
              @click="openReplay(effectiveDetailRequest)"
              class="px-2.5 py-1 text-xs bg-blue-700 hover:bg-blue-600 text-white rounded"
            >
              Reenviar
            </button>
            <button
              type="button"
              @click="openMocks(effectiveDetailRequest)"
              class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded"
            >
              Mockar
            </button>
            <button
              v-if="activeRequestTab !== 'headers'"
              type="button"
              @click="copyContent(activeRequestTab)"
              class="px-2.5 py-1 text-xs bg-gray-600 hover:bg-gray-500 text-white rounded"
            >
              Copiar
            </button>
            <span
              v-if="copySuccess"
              class="absolute top-full mt-1 right-0 text-xs bg-green-600 text-white px-2 py-1 rounded-md z-10"
            >
              Copiado!
            </span>
          </div>
        </div>

        <div class="flex-grow overflow-auto font-mono text-sm">
          <div v-if="activeRequestTab === 'headers'" class="p-3 space-y-4">
            <HeadersTab :selectedRequest="effectiveDetailRequest" />
          </div>
          <div v-if="activeRequestTab === 'payload'" class="p-3">
            <PayloadTab
              :selectedRequest="effectiveDetailRequest"
              @send-to-replay="openReplay(effectiveDetailRequest)"
              @export-request="openExport(effectiveDetailRequest)"
            />
          </div>
          <div v-if="activeRequestTab === 'response'">
            <ResponseTab
              :selectedRequest="effectiveDetailRequest"
              :data="effectiveDetailRequest.responseBodyJson"
            />
          </div>
          <div v-if="activeRequestTab === 'decode'" class="p-4 space-y-4">
            <DecodeTab
              :selectedRequest="decodeTargetRequest"
              :metadata="activeMetadata"
              @send-to-replay="openReplayWithUrl"
              @open-metadata="openMetadata()"
            />
          </div>
        </div>
      </div>
    </div>

    <ReplayPanel
      :open="showReplay"
      :targetRequest="replayTarget"
      :parentRequest="selectedRequest"
      :initialUrl="replayInitialUrl"
      :tabId="inspectedTabId"
      @close="showReplay = false"
      @replayed="handleReplayed"
    />
    <DiffModal
      :open="showDiff"
      :requests="requests"
      :initialLeftId="diffLeftId"
      :initialRightId="diffRightId"
      @close="showDiff = false"
    />
    <ExportModal
      :open="showExport"
      :targetRequest="exportTarget"
      @close="showExport = false"
    />
    <MetadataDrawer
      :open="showMetadata"
      :serviceRoots="availableServiceRoots"
      :initialServiceRoot="activeServiceRoot"
      :cachedMetadata="activeMetadata"
      :tabId="inspectedTabId"
      @close="showMetadata = false"
      @metadata-loaded="handleMetadataLoaded"
      @insert-query="handleInsertQuery"
    />
    <MockManagerModal
      :open="showMocks"
      :prefillRequest="mockPrefill"
      :tabId="inspectedTabId"
      @close="showMocks = false"
      @rules-updated="handleMocksUpdated"
    />
    <WaterfallModal
      :open="showWaterfall"
      :requests="requests"
      @close="showWaterfall = false"
      @select-request="selectedRequestId = $event"
    />
  </div>
</template>

<style>
.json-key {
  color: #9cdcfe;
}
.json-colon {
  color: #d4d4d4;
}
.json-string {
  color: #ce9178;
}
.json-number {
  color: #b5cea8;
}
.json-boolean,
.json-null {
  color: #569cd6;
}
.json-date {
  color: #c586c0;
}
.json-comma {
  color: #d4d4d4;
}
.header-key {
  color: #9cdcfe;
  font-weight: bold;
}
.header-value {
  color: #ce9178;
}

.is-parent {
  background-color: rgba(75, 85, 99, 0.6);
}
.is-child {
  padding-left: 2rem;
  background-color: rgba(55, 65, 81, 0.2);
}
.selected {
  background-color: rgba(30, 64, 175, 0.6) !important;
  border-left: 4px solid #3b82f6;
}
.is-child.selected {
  background-color: rgba(30, 64, 175, 0.8) !important;
}
</style>
