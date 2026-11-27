<script setup>
import { ref, computed, watch } from "vue";
import JsonViewer from "./JsonViewer.vue";
import { tryParseJson } from "@/utils/requestNormalizer.js";
import { useCrossTabSearch } from "@/composables/useCrossTabSearch.js";

const LARGE_PAYLOAD_THRESHOLD = 250_000;
const LARGE_ARRAY_PREVIEW_LIMIT = 25;

const props = defineProps({
  data: {
    type: null,
    default: undefined,
  },
  selectedRequest: {
    type: Object,
    default: null,
  },
});

const { requestComponentSearch } = useCrossTabSearch();

const viewMode = ref("tree"); // 'tree' | 'raw'
const forceFullRender = ref(false);
const reverseSearchQuery = ref("");

watch(
  () => props.selectedRequest?.id,
  () => {
    forceFullRender.value = false;
    viewMode.value = "tree";
  }
);

const status = computed(() => Number(props.selectedRequest?.status ?? 0));

const mimeType = computed(() => {
  const explicit = props.selectedRequest?.mimeType;
  if (explicit) return String(explicit).toLowerCase();
  const headers = props.selectedRequest?.responseHeaders;
  if (Array.isArray(headers)) {
    const ct = headers.find((h) => h?.name?.toLowerCase() === "content-type");
    if (ct?.value) return String(ct.value).toLowerCase();
  }
  return "";
});

const rawText = computed(() => {
  if (props.selectedRequest) {
    if (typeof props.selectedRequest.responseBodyRaw === "string") {
      return props.selectedRequest.responseBodyRaw;
    }
    if (typeof props.selectedRequest.responseBody === "string") {
      return props.selectedRequest.responseBody;
    }
    if (
      props.selectedRequest.responseBodyJson !== null &&
      props.selectedRequest.responseBodyJson !== undefined
    ) {
      try {
        return JSON.stringify(props.selectedRequest.responseBodyJson, null, 2);
      } catch {
        return String(props.selectedRequest.responseBodyJson);
      }
    }
    return null;
  }

  if (props.data !== undefined && props.data !== null) {
    if (typeof props.data === "string") return props.data;
    try {
      return JSON.stringify(props.data, null, 2);
    } catch {
      return String(props.data);
    }
  }
  return null;
});

const parsedJson = computed(() => {
  if (props.selectedRequest) {
    if (
      props.selectedRequest.responseBodyJson !== null &&
      props.selectedRequest.responseBodyJson !== undefined
    ) {
      return props.selectedRequest.responseBodyJson;
    }
    if (
      typeof props.selectedRequest.responseBodyRaw === "string" &&
      props.selectedRequest.responseBodyRaw.trim() !== ""
    ) {
      return tryParseJson(props.selectedRequest.responseBodyRaw);
    }
    if (
      typeof props.selectedRequest.responseBody === "string" &&
      props.selectedRequest.responseBody.trim() !== ""
    ) {
      return tryParseJson(props.selectedRequest.responseBody);
    }
  }

  if (props.data !== undefined && props.data !== null) {
    if (typeof props.data === "object") return props.data;
    if (typeof props.data === "string") return tryParseJson(props.data);
  }
  return null;
});

const isTreeRenderableJson = computed(
  () => parsedJson.value !== null && typeof parsedJson.value === "object"
);

const isEmptyResponse = computed(() => {
  if (status.value === 204) {
    const emptyRaw = rawText.value == null || rawText.value.trim() === "";
    if (emptyRaw && !isTreeRenderableJson.value) return true;
  }
  const hasRaw = typeof rawText.value === "string" && rawText.value.trim() !== "";
  return !hasRaw && parsedJson.value == null;
});

const isImageResponse = computed(
  () => mimeType.value.startsWith("image/") && typeof rawText.value === "string" && rawText.value.trim() !== ""
);

const imageSrc = computed(() => {
  if (!isImageResponse.value) return "";
  const raw = rawText.value.trim();
  if (raw.startsWith("data:")) return raw;
  const cleanMime = mimeType.value.split(";")[0].trim() || "image/png";
  return `data:${cleanMime};base64,${raw}`;
});

const contentKind = computed(() => {
  if (isEmptyResponse.value) return "empty";
  if (isImageResponse.value) return "image";
  if (isTreeRenderableJson.value) return "json";
  const text = (rawText.value || "").trim();
  if (mimeType.value.includes("html") || /^<!doctype\s+html|^<html[\s>]/i.test(text)) {
    return "html";
  }
  if (mimeType.value.includes("xml") || text.startsWith("<?xml") || text.startsWith("<")) {
    return "xml";
  }
  return "text";
});

function estimateArraySize(val) {
  if (!val || typeof val !== "object") return 0;
  if (Array.isArray(val)) return val.length;
  if (Array.isArray(val.d?.results)) return val.d.results.length;
  if (Array.isArray(val.value)) return val.value.length;
  return 0;
}

const estimatedBytes = computed(() => {
  if (typeof rawText.value === "string") return rawText.value.length;
  const arrLen = estimateArraySize(parsedJson.value);
  if (arrLen > 500) return arrLen * 500;
  return 0;
});

const isLargePayload = computed(() => {
  if (estimatedBytes.value > LARGE_PAYLOAD_THRESHOLD) return true;
  return estimateArraySize(parsedJson.value) > 400;
});

const formattedSize = computed(() => {
  const bytes = estimatedBytes.value;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
});

function summarizeLargeJson(val) {
  if (!val || typeof val !== "object") return val;
  if (Array.isArray(val)) {
    const sliced = val.slice(0, LARGE_ARRAY_PREVIEW_LIMIT);
    if (val.length > LARGE_ARRAY_PREVIEW_LIMIT) {
      sliced.push(`... (${val.length - LARGE_ARRAY_PREVIEW_LIMIT} more items truncated)`);
    }
    return sliced;
  }
  if (Array.isArray(val.d?.results)) {
    const total = val.d.results.length;
    return {
      ...val,
      d: {
        ...val.d,
        results: val.d.results.slice(0, LARGE_ARRAY_PREVIEW_LIMIT),
        __truncated:
          total > LARGE_ARRAY_PREVIEW_LIMIT
            ? `${total - LARGE_ARRAY_PREVIEW_LIMIT} more results omitted`
            : undefined,
      },
    };
  }
  if (Array.isArray(val.value)) {
    const total = val.value.length;
    return {
      ...val,
      value: val.value.slice(0, LARGE_ARRAY_PREVIEW_LIMIT),
      __truncated:
        total > LARGE_ARRAY_PREVIEW_LIMIT
          ? `${total - LARGE_ARRAY_PREVIEW_LIMIT} more items omitted`
          : undefined,
    };
  }
  return val;
}

const treeDataToRender = computed(() => {
  if (!isTreeRenderableJson.value) return null;
  if (isLargePayload.value && !forceFullRender.value) {
    return summarizeLargeJson(parsedJson.value);
  }
  return parsedJson.value;
});

const rawDisplayText = computed(() => {
  const text = rawText.value ?? "";
  if (isLargePayload.value && !forceFullRender.value && text.length > 12_000) {
    return `${text.slice(0, 12_000)}\n\n... [Truncated ${formattedSize.value} payload — see more]`;
  }
  return text;
});

function triggerReverseSearch() {
  const q =
    reverseSearchQuery.value.trim() ||
    props.selectedRequest?.name ||
    "";
  requestComponentSearch({
    query: q,
    mode: "all",
    source: "Network",
  });
}
</script>

<template>
  <div class="p-3 font-mono text-sm space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-800">
      <div class="flex items-center gap-1.5">
        <template v-if="contentKind === 'json'">
          <button
            type="button"
            @click="viewMode = 'tree'"
            :class="[
              'px-2.5 py-1 text-xs rounded',
              viewMode === 'tree'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-700 text-gray-300 hover:bg-gray-600',
            ]"
          >
            Árvore
          </button>
          <button
            type="button"
            @click="viewMode = 'raw'"
            :class="[
              'px-2.5 py-1 text-xs rounded',
              viewMode === 'raw'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-700 text-gray-300 hover:bg-gray-600',
            ]"
          >
            Raw
          </button>
        </template>
        <span
          v-if="mimeType"
          class="text-[11px] px-2 py-0.5 rounded bg-gray-800 text-gray-400"
        >
          {{ mimeType.split(";")[0] }}
        </span>
      </div>

      <div class="flex items-center gap-1.5">
        <input
          v-model="reverseSearchQuery"
          type="text"
          placeholder="Buscar valor em Componentes..."
          aria-label="Buscar em Componentes"
          class="px-2 py-1 text-xs bg-gray-800 text-white border border-gray-600 rounded focus:outline-none focus:border-blue-500"
        />
        <button
          type="button"
          @click="triggerReverseSearch"
          class="px-2.5 py-1 text-xs bg-indigo-600 hover:bg-indigo-500 text-white rounded"
        >
          Buscar em Componentes
        </button>
      </div>
    </div>

    <div
      v-if="isLargePayload && !forceFullRender"
      class="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-amber-900/30 border border-amber-700/60 text-amber-200 rounded"
    >
      <span>
        Resposta grande ({{ formattedSize }}) — exibição resumida/truncada (see more) para manter performance.
      </span>
      <button
        type="button"
        @click="forceFullRender = true"
        class="px-2 py-0.5 bg-amber-700 hover:bg-amber-600 text-white rounded flex-shrink-0"
      >
        Carregar tudo
      </button>
    </div>

    <div
      v-if="contentKind === 'empty'"
      class="p-4 text-xs text-gray-400 bg-gray-800/40 border border-gray-700 rounded"
    >
      Sem conteúdo (HTTP {{ status || "204" }} / corpo vazio).
    </div>

    <div v-else-if="contentKind === 'image'" class="space-y-2">
      <div class="text-xs text-gray-400">Pré-visualização de imagem ({{ mimeType }})</div>
      <img
        :src="imageSrc"
        alt="Response preview"
        class="max-w-full max-h-96 rounded border border-gray-700 bg-white/5"
      />
    </div>

    <div v-else-if="contentKind === 'json'">
      <JsonViewer
        v-if="viewMode === 'tree' && treeDataToRender"
        :data="treeDataToRender"
        :initialExpandLevel="isLargePayload && !forceFullRender ? 2 : 4"
      />
      <pre
        v-else
        class="p-3 bg-gray-900 border border-gray-800 rounded text-xs text-gray-200 whitespace-pre-wrap break-all overflow-x-auto"
      >{{ rawDisplayText }}</pre>
    </div>

    <div v-else>
      <div class="text-[11px] text-gray-400 mb-1 uppercase">
        {{ contentKind === "html" ? "HTML" : contentKind === "xml" ? "XML" : "Texto" }}
      </div>
      <pre
        class="p-3 bg-gray-900 border border-gray-800 rounded text-xs text-gray-200 whitespace-pre-wrap break-all overflow-x-auto"
      >{{ rawDisplayText }}</pre>
    </div>
  </div>
</template>
