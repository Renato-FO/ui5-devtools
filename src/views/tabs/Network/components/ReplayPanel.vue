<script setup>
import { ref, computed, watch } from "vue";
import { executePageFetch } from "@/utils/pageBridge.js";
import {
  normalizeRequest,
  normalizeHeaders,
  resolveRequestUrl,
} from "@/utils/requestNormalizer.js";
import { buildBatchPayload } from "@/utils/batchParser.js";
import ResponseTab from "./responseTab.vue";

const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  targetRequest: {
    type: Object,
    default: null,
  },
  parentRequest: {
    type: Object,
    default: null,
  },
  initialUrl: {
    type: String,
    default: "",
  },
  tabId: {
    type: Number,
    default: null,
  },
});

const emit = defineEmits(["close", "replayed"]);

const draft = ref({
  method: "GET",
  url: "",
  headers: [],
  body: "",
  fetchCsrfToken: false,
  csrfUrl: "",
});

const isBatchEditMode = ref(false);
const sendViaBatch = ref(false);
const batchParts = ref([]);
const isSending = ref(false);
const replayResult = ref(null);
const replayError = ref("");

function cloneHeaders(headers) {
  return normalizeHeaders(headers).map((h) => ({
    name: h.name,
    value: h.value,
  }));
}

function mergeSubRequestHeaders(parentHeaders, childHeaders) {
  const skip = new Set(["content-type", "content-length", "host"]);
  const merged = [];
  const seen = new Set();

  for (const h of cloneHeaders(childHeaders)) {
    if (!h.name) continue;
    seen.add(h.name.toLowerCase());
    merged.push(h);
  }
  for (const h of cloneHeaders(parentHeaders)) {
    if (!h.name) continue;
    const key = h.name.toLowerCase();
    if (skip.has(key) || seen.has(key)) continue;
    seen.add(key);
    merged.push(h);
  }
  return merged;
}

function initFromProps() {
  replayResult.value = null;
  replayError.value = "";
  isSending.value = false;
  sendViaBatch.value = false;

  if (props.initialUrl && props.initialUrl.trim() !== "") {
    isBatchEditMode.value = false;
    batchParts.value = [];
    const baseReq = props.targetRequest;
    const inheritedHeaders = baseReq
      ? baseReq.isSubRequest
        ? mergeSubRequestHeaders(props.parentRequest?.requestHeaders, baseReq.requestHeaders)
        : cloneHeaders(baseReq.requestHeaders)
      : [];
    draft.value = {
      method: "GET",
      url: props.initialUrl.trim(),
      headers:
        inheritedHeaders.length > 0
          ? inheritedHeaders
          : [{ name: "Accept", value: "application/json" }],
      body: "",
      fetchCsrfToken: false,
      csrfUrl: "",
    };
    return;
  }

  const req = props.targetRequest;
  if (!req) {
    isBatchEditMode.value = false;
    batchParts.value = [];
    draft.value = {
      method: "GET",
      url: "",
      headers: [],
      body: "",
      fetchCsrfToken: false,
      csrfUrl: "",
    };
    return;
  }

  const method = String(req.method || "GET").toUpperCase();
  const isWriteMethod = method !== "GET" && method !== "HEAD";
  const resolvedUrl = req.isSubRequest
    ? resolveRequestUrl(req.url, req.serviceRoot || "")
    : req.resolvedUrl || req.url || "";

  if (req.isBatch && Array.isArray(req.children) && req.children.length > 0) {
    isBatchEditMode.value = true;
    batchParts.value = req.children.map((child, idx) => ({
      id: child.id || `sub_${idx}`,
      changesetId: child.changesetId || "",
      method: String(child.method || "GET").toUpperCase(),
      url: child.url || "",
      headers: cloneHeaders(child.requestHeaders),
      bodyRaw: child.requestBodyRaw || "",
    }));
  } else {
    isBatchEditMode.value = false;
    batchParts.value = [];
  }

  const initialHeaders = req.isSubRequest
    ? mergeSubRequestHeaders(props.parentRequest?.requestHeaders, req.requestHeaders)
    : cloneHeaders(req.requestHeaders);

  draft.value = {
    method,
    url: resolvedUrl,
    headers: initialHeaders,
    body: req.requestBodyRaw ?? "",
    fetchCsrfToken: Boolean(isWriteMethod || req.isBatch),
    csrfUrl: req.serviceRoot ? `${req.serviceRoot.replace(/\/+$/, "")}/` : "",
  };
}

watch(
  () => [props.open, props.targetRequest?.id, props.initialUrl],
  ([isOpen]) => {
    if (isOpen) {
      initFromProps();
    }
  },
  { immediate: true }
);

function addHeader() {
  draft.value.headers.push({ name: "", value: "" });
}

function removeHeader(idx) {
  draft.value.headers.splice(idx, 1);
}

function addBatchSubRequest() {
  batchParts.value.push({
    id: `sub_${Date.now()}`,
    changesetId: "",
    method: "GET",
    url: "",
    headers: [{ name: "Accept", value: "application/json" }],
    bodyRaw: "",
  });
}

function removeBatchSubRequest(idx) {
  batchParts.value.splice(idx, 1);
}

function switchBatchMode(useStructured) {
  if (useStructured === isBatchEditMode.value) return;
  if (!useStructured && batchParts.value.length > 0) {
    const built = buildBatchPayload(batchParts.value);
    draft.value.body = built.body;
    setContentTypeHeader(built.contentType);
  }
  isBatchEditMode.value = useStructured;
}

function setContentTypeHeader(value) {
  const existing = draft.value.headers.find(
    (h) => h.name.toLowerCase() === "content-type"
  );
  if (existing) {
    existing.value = value;
  } else {
    draft.value.headers.push({ name: "Content-Type", value });
  }
}

const replayNormalized = computed(() => {
  if (!replayResult.value) return null;
  return replayResult.value;
});

async function executeReplay() {
  const targetUrl = draft.value.url.trim();
  if (!targetUrl) {
    replayError.value = "Informe uma URL para enviar a requisição.";
    return;
  }

  isSending.value = true;
  replayError.value = "";

  let bodyToSend = draft.value.body;
  const headersToSend = cloneHeaders(draft.value.headers).filter(
    (h) => h.name.trim() !== ""
  );

  if (isBatchEditMode.value && batchParts.value.length > 0) {
    const built = buildBatchPayload(batchParts.value);
    bodyToSend = built.body;
    const ctIdx = headersToSend.findIndex(
      (h) => h.name.toLowerCase() === "content-type"
    );
    if (ctIdx >= 0) {
      headersToSend[ctIdx].value = built.contentType;
    } else {
      headersToSend.push({ name: "Content-Type", value: built.contentType });
    }
  }

  let method = String(draft.value.method || "GET").toUpperCase();
  let effectiveUrl = targetUrl;
  let effectiveBody =
    method === "GET" || method === "HEAD" ? null : bodyToSend;

  if (!isBatchEditMode.value && sendViaBatch.value) {
    const baseRoot =
      props.targetRequest?.serviceRoot?.replace(/\/+$/, "") ||
      targetUrl.replace(/\/[^/]*(\?.*)?$/, "");
    let subUrl = targetUrl;
    if (baseRoot && targetUrl.startsWith(baseRoot)) {
      subUrl = targetUrl.slice(baseRoot.length).replace(/^\/+/, "") || "/";
    }
    const built = buildBatchPayload([
      {
        method,
        url: subUrl,
        headers: headersToSend,
        bodyRaw: effectiveBody || "",
      },
    ]);
    effectiveUrl = `${baseRoot}/$batch`;
    method = "POST";
    effectiveBody = built.body;
    const ctIdx = headersToSend.findIndex(
      (h) => h.name.toLowerCase() === "content-type"
    );
    if (ctIdx >= 0) {
      headersToSend[ctIdx].value = built.contentType;
    } else {
      headersToSend.push({ name: "Content-Type", value: built.contentType });
    }
  }

  try {
    const res = await executePageFetch({
      tabId: props.tabId,
      url: effectiveUrl,
      method,
      headers: headersToSend,
      body: effectiveBody,
      fetchCsrfToken: draft.value.fetchCsrfToken,
      csrfUrl: draft.value.csrfUrl?.trim() || null,
    });

    if (res.error && res.status === 0) {
      replayError.value = res.error;
    }

    const normalized = normalizeRequest({
      id: `replay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      tabId: props.tabId,
      timestamp: Date.now(),
      durationMs: res.durationMs ?? 0,
      method,
      url: targetUrl,
      resolvedUrl: targetUrl,
      status: res.status ?? 0,
      statusText: res.statusText || (res.error ? "Erro" : ""),
      requestHeaders: headersToSend,
      responseHeaders: res.headers || [],
      requestBodyRaw: effectiveBody,
      responseBodyRaw: res.body ?? "",
      isReplayed: true,
    });

    replayResult.value = normalized;
    emit("replayed", normalized);
  } catch (err) {
    replayError.value = err?.message || String(err);
  } finally {
    isSending.value = false;
  }
}
</script>

<template>
  <div
    v-if="open"
    @keydown.esc="emit('close')"
    class="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
  >
    <div
      class="bg-gray-900 border border-gray-700 rounded-lg shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col text-gray-200"
    >
      <div
        class="flex items-center justify-between px-4 py-3 border-b border-gray-700 bg-gray-800 rounded-t-lg"
      >
        <h2 class="text-sm font-bold text-white">
          Replay / Editar Requisição
        </h2>
        <button
          type="button"
          @click="emit('close')"
          title="Fechar"
          aria-label="Fechar"
          class="px-2 py-1 text-xs text-gray-400 hover:text-white hover:bg-gray-700 rounded"
        >
          ×
        </button>
      </div>

      <div class="flex-1 overflow-y-auto p-4 space-y-4 font-mono text-xs">
        <div class="flex items-center gap-2">
          <select
            v-model="draft.method"
            aria-label="Método HTTP"
            class="px-2.5 py-1.5 bg-gray-800 text-white border border-gray-600 rounded focus:outline-none focus:border-blue-500"
          >
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="PATCH">PATCH</option>
            <option value="MERGE">MERGE</option>
            <option value="DELETE">DELETE</option>
          </select>

          <input
            v-model="draft.url"
            type="text"
            placeholder="URL / Endpoint"
            aria-label="URL"
            class="flex-1 px-2.5 py-1.5 bg-gray-800 text-white border border-gray-600 rounded focus:outline-none focus:border-blue-500"
          />

          <button
            type="button"
            @click="executeReplay"
            :disabled="isSending"
            class="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold rounded"
          >
            {{ isSending ? "Enviando..." : "Enviar" }}
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-3 p-2 bg-gray-800/40 rounded border border-gray-700/60">
          <label class="flex items-center gap-1.5 cursor-pointer">
            <input
              v-model="draft.fetchCsrfToken"
              type="checkbox"
              class="rounded bg-gray-800 border-gray-600"
            />
            <span>Buscar X-CSRF-Token automaticamente</span>
          </label>
          <label
            v-if="!isBatchEditMode"
            class="flex items-center gap-2 text-gray-300 cursor-pointer"
          >
            <input
              v-model="sendViaBatch"
              type="checkbox"
              class="rounded bg-gray-800 border-gray-600"
            />
            <span>Enviar via $batch</span>
          </label>
          <input
            v-if="draft.fetchCsrfToken"
            v-model="draft.csrfUrl"
            type="text"
            placeholder="URL opcional para token CSRF"
            class="flex-1 min-w-[200px] px-2 py-1 bg-gray-900 text-white border border-gray-600 rounded"
          />
        </div>

        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-bold text-gray-300">
              Cabeçalhos ({{ draft.headers.length }})
            </span>
            <button
              type="button"
              @click="addHeader"
              class="px-2 py-0.5 bg-gray-700 hover:bg-gray-600 text-white rounded"
            >
              + Cabeçalho
            </button>
          </div>
          <div
            v-for="(h, idx) in draft.headers"
            :key="`hdr-${idx}`"
            class="flex items-center gap-2"
          >
            <input
              v-model="h.name"
              type="text"
              placeholder="Nome"
              class="w-1/3 px-2 py-1 bg-gray-800 text-purple-300 border border-gray-600 rounded"
            />
            <input
              v-model="h.value"
              type="text"
              placeholder="Valor"
              class="w-2/3 px-2 py-1 bg-gray-800 text-white border border-gray-600 rounded"
            />
            <button
              type="button"
              @click="removeHeader(idx)"
              class="px-2 py-1 text-red-400 hover:text-red-200"
            >
              ×
            </button>
          </div>
        </div>

        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-bold text-gray-300">Corpo (Payload)</span>
            <div v-if="batchParts.length > 0" class="flex items-center gap-1">
              <button
                type="button"
                @click="switchBatchMode(true)"
                :class="[
                  'px-2 py-0.5 rounded',
                  isBatchEditMode
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-700 text-gray-300',
                ]"
              >
                Editor $batch ({{ batchParts.length }})
              </button>
              <button
                type="button"
                @click="switchBatchMode(false)"
                :class="[
                  'px-2 py-0.5 rounded',
                  !isBatchEditMode
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-700 text-gray-300',
                ]"
              >
                Raw
              </button>
            </div>
          </div>

          <div v-if="isBatchEditMode && batchParts.length > 0" class="space-y-2">
            <div
              v-for="(part, idx) in batchParts"
              :key="part.id"
              class="p-2 bg-gray-800/50 border border-gray-700 rounded space-y-1.5"
            >
              <div class="flex items-center gap-2">
                <select
                  v-model="part.method"
                  class="px-2 py-1 bg-gray-900 text-white border border-gray-600 rounded"
                >
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                  <option value="PATCH">PATCH</option>
                  <option value="MERGE">MERGE</option>
                  <option value="DELETE">DELETE</option>
                </select>
                <input
                  v-model="part.url"
                  type="text"
                  placeholder="URL relativa da sub-requisição"
                  class="flex-1 px-2 py-1 bg-gray-900 text-white border border-gray-600 rounded"
                />
                <input
                  v-model="part.changesetId"
                  type="text"
                  placeholder="changesetId (opcional)"
                  class="w-36 px-2 py-1 bg-gray-900 text-purple-300 border border-gray-600 rounded"
                />
                <button
                  type="button"
                  @click="removeBatchSubRequest(idx)"
                  class="px-2 py-1 text-red-400 hover:text-red-200"
                >
                  ×
                </button>
              </div>
              <textarea
                v-if="part.method !== 'GET'"
                v-model="part.bodyRaw"
                rows="2"
                placeholder="Corpo JSON da sub-requisição..."
                class="w-full p-1.5 bg-gray-900 text-green-300 border border-gray-600 rounded"
              />
            </div>
            <button
              type="button"
              @click="addBatchSubRequest"
              class="px-2.5 py-1 bg-gray-700 hover:bg-gray-600 text-white rounded"
            >
              + Sub-requisição
            </button>
          </div>

          <textarea
            v-else
            v-model="draft.body"
            rows="5"
            placeholder="Corpo da requisição (JSON / texto)..."
            aria-label="Corpo da requisição"
            class="w-full p-2 bg-gray-800 text-white border border-gray-600 rounded focus:outline-none focus:border-blue-500"
          />
        </div>

        <div
          v-if="replayError"
          class="p-2.5 bg-red-900/40 border border-red-700 text-red-200 rounded"
        >
          Erro no Replay: {{ replayError }}
        </div>

        <div
          v-if="replayNormalized"
          class="border border-gray-700 rounded bg-gray-950/60 overflow-hidden"
        >
          <div
            class="flex items-center justify-between px-3 py-2 bg-gray-800 border-b border-gray-700"
          >
            <div class="flex items-center gap-2">
              <span class="font-bold text-white">Resposta do Replay</span>
              <span
                :class="[
                  'px-2 py-0.5 rounded font-bold',
                  replayNormalized.status >= 200 && replayNormalized.status < 300
                    ? 'bg-green-900 text-green-300'
                    : 'bg-red-900 text-red-300',
                ]"
              >
                {{ replayNormalized.status }} {{ replayNormalized.statusText }}
              </span>
            </div>
            <span v-if="replayNormalized.durationMs != null" class="text-gray-400">
              {{ Math.round(replayNormalized.durationMs) }}ms
            </span>
          </div>
          <ResponseTab :selectedRequest="replayNormalized" />
        </div>
      </div>
    </div>
  </div>
</template>
