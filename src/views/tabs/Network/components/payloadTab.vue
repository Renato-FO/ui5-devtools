<script setup>
import { ref, computed } from "vue";
import JsonViewer from "./JsonViewer.vue";
import { tryParseJson, normalizeHeaders } from "@/utils/requestNormalizer.js";
import { parseBatchRequest } from "@/utils/batchParser.js";

const props = defineProps({
  selectedRequest: {
    type: Object,
    default: () => ({}),
  },
});

const emit = defineEmits(["send-to-replay", "export-request"]);

const viewMode = ref("structured"); // 'structured' | 'raw'
const copied = ref(false);

const rawPayload = computed(() => {
  const req = props.selectedRequest;
  if (!req) return "";
  if (typeof req.requestBodyRaw === "string") return req.requestBodyRaw;
  if (req.requestBodyJson != null) {
    try {
      return JSON.stringify(req.requestBodyJson, null, 2);
    } catch {
      return String(req.requestBodyJson);
    }
  }
  if (typeof req.payload?.text === "string") return req.payload.text;
  if (typeof req.requestBody === "string") return req.requestBody;
  if (req.requestBody && typeof req.requestBody === "object") {
    try {
      return JSON.stringify(req.requestBody, null, 2);
    } catch {
      return String(req.requestBody);
    }
  }
  return "";
});

const jsonPayload = computed(() => {
  const req = props.selectedRequest;
  if (!req) return null;
  if (req.requestBodyJson && typeof req.requestBodyJson === "object") {
    return req.requestBodyJson;
  }
  if (req.requestBody && typeof req.requestBody === "object") {
    return req.requestBody;
  }
  const parsed = tryParseJson(rawPayload.value);
  return parsed && typeof parsed === "object" ? parsed : null;
});

const requestContentType = computed(() => {
  const headers = normalizeHeaders(props.selectedRequest?.requestHeaders);
  const ct = headers.find((h) => h.name.toLowerCase() === "content-type");
  return ct ? ct.value.toLowerCase() : "";
});

const batchParts = computed(() => {
  const req = props.selectedRequest;
  if (!req) return [];
  if (req.isBatch && Array.isArray(req.children) && req.children.length > 0) {
    return req.children.map((child, idx) => ({
      index: idx,
      changesetId: child.changesetId || null,
      method: child.method,
      url: child.url,
      status: child.status,
      bodyRaw: child.requestBodyRaw || "",
    }));
  }
  if (
    rawPayload.value &&
    (req.isBatch || requestContentType.value.includes("multipart/mixed"))
  ) {
    const parsed = parseBatchRequest(rawPayload.value, requestContentType.value);
    if (Array.isArray(parsed?.parts)) return parsed.parts;
  }
  return [];
});

const formEntries = computed(() => {
  if (!rawPayload.value) return [];
  if (!requestContentType.value.includes("application/x-www-form-urlencoded")) {
    return [];
  }
  try {
    const sp = new URLSearchParams(rawPayload.value);
    return Array.from(sp.entries()).map(([key, value]) => ({ key, value }));
  } catch {
    return [];
  }
});

const hasPayload = computed(
  () =>
    rawPayload.value.trim() !== "" ||
    jsonPayload.value !== null ||
    batchParts.value.length > 0
);

async function copyPayload() {
  if (!rawPayload.value) return;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(rawPayload.value);
    } else {
      const ta = document.createElement("textarea");
      ta.value = rawPayload.value;
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, 1500);
  } catch {
    // ignore
  }
}
</script>

<template>
  <div class="space-y-3 font-mono text-sm">
    <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-800">
      <div class="flex items-center gap-2">
        <h2 class="text-sm font-bold text-white">Payload</h2>
        <div
          v-if="batchParts.length > 0 || jsonPayload"
          class="flex items-center gap-1"
        >
          <button
            type="button"
            @click="viewMode = 'structured'"
            :class="[
              'px-2 py-0.5 text-xs rounded',
              viewMode === 'structured'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-700 text-gray-300 hover:bg-gray-600',
            ]"
          >
            {{ batchParts.length > 0 ? "Partes ($batch)" : "Árvore" }}
          </button>
          <button
            type="button"
            @click="viewMode = 'raw'"
            :class="[
              'px-2 py-0.5 text-xs rounded',
              viewMode === 'raw'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-700 text-gray-300 hover:bg-gray-600',
            ]"
          >
            Raw
          </button>
        </div>
      </div>

      <div class="flex items-center gap-1.5">
        <button
          v-if="hasPayload"
          type="button"
          @click="copyPayload"
          class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded"
        >
          {{ copied ? "Copiado!" : "Copiar Payload" }}
        </button>
        <button
          type="button"
          @click="emit('export-request', selectedRequest)"
          class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded"
        >
          Exportar
        </button>
        <button
          type="button"
          @click="emit('send-to-replay', selectedRequest)"
          class="px-2.5 py-1 text-xs bg-blue-600 hover:bg-blue-500 text-white rounded"
        >
          Reenviar / Editar
        </button>
      </div>
    </div>

    <div v-if="!hasPayload" class="text-xs text-gray-400 p-3 bg-gray-800/40 rounded">
      Nenhum payload nesta requisição.
    </div>

    <div v-else-if="batchParts.length > 0 && viewMode === 'structured'" class="space-y-2">
      <div class="text-xs text-gray-400">
        {{ batchParts.length }} sub-requisição(ões) no pacote $batch:
      </div>
      <div
        v-for="(part, idx) in batchParts"
        :key="`batch-part-${idx}`"
        class="p-2.5 bg-gray-900 border border-gray-800 rounded space-y-1 text-xs"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="px-1.5 py-0.5 rounded bg-blue-900 text-blue-200 font-bold">
              {{ part.method }}
            </span>
            <span class="text-white truncate">{{ part.url }}</span>
          </div>
          <span
            v-if="part.changesetId"
            class="px-1.5 py-0.5 rounded bg-purple-900/60 text-purple-300 text-[10px] flex-shrink-0"
          >
            {{ part.changesetId }}
          </span>
        </div>
        <pre
          v-if="part.bodyRaw"
          class="mt-1 p-2 bg-gray-950 rounded text-[11px] text-green-300 whitespace-pre-wrap break-all"
        >{{ part.bodyRaw }}</pre>
      </div>
    </div>

    <div v-else-if="jsonPayload && viewMode === 'structured'">
      <JsonViewer :data="jsonPayload" :initialExpandLevel="4" />
    </div>

    <div v-else-if="formEntries.length > 0 && viewMode === 'structured'" class="space-y-1">
      <div
        v-for="(entry, idx) in formEntries"
        :key="`form-${idx}`"
        class="flex gap-2 text-xs p-1.5 bg-gray-900 rounded"
      >
        <span class="text-purple-400 font-semibold">{{ entry.key }}:</span>
        <span class="text-green-400 break-all">{{ entry.value }}</span>
      </div>
    </div>

    <pre
      v-else
      class="p-3 bg-gray-900 border border-gray-800 rounded text-xs text-gray-200 whitespace-pre-wrap break-all overflow-x-auto"
    >{{ rawPayload }}</pre>
  </div>
</template>
