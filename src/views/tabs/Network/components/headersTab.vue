<script setup>
import { ref, computed } from "vue";
import { normalizeHeaders } from "@/utils/requestNormalizer.js";

const props = defineProps({
  selectedRequest: {
    type: Object,
    default: () => ({}),
  },
});

const filterText = ref("");
const copied = ref(false);

const responseHeaders = computed(() =>
  normalizeHeaders(props.selectedRequest?.responseHeaders)
);

const requestHeaders = computed(() =>
  normalizeHeaders(props.selectedRequest?.requestHeaders)
);

const filteredResponseHeaders = computed(() => {
  const q = filterText.value.trim().toLowerCase();
  if (!q) return responseHeaders.value;
  return responseHeaders.value.filter(
    (h) =>
      h.name.toLowerCase().includes(q) || h.value.toLowerCase().includes(q)
  );
});

const filteredRequestHeaders = computed(() => {
  const q = filterText.value.trim().toLowerCase();
  if (!q) return requestHeaders.value;
  return requestHeaders.value.filter(
    (h) =>
      h.name.toLowerCase().includes(q) || h.value.toLowerCase().includes(q)
  );
});

async function copyAllHeaders() {
  const lines = [];
  if (responseHeaders.value.length > 0) {
    lines.push("# Cabeçalhos da Resposta");
    for (const h of responseHeaders.value) {
      lines.push(`${h.name}: ${h.value}`);
    }
  }
  if (requestHeaders.value.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push("# Cabeçalhos da Requisição");
    for (const h of requestHeaders.value) {
      lines.push(`${h.name}: ${h.value}`);
    }
  }
  const text = lines.join("\n");
  if (!text) return;

  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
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
    // Ignore clipboard failure in headless test environments
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <input
        v-model="filterText"
        type="text"
        placeholder="Filtrar cabeçalhos..."
        aria-label="Filtrar cabeçalhos"
        class="flex-1 px-2.5 py-1 text-xs bg-gray-800 text-white border border-gray-600 rounded focus:outline-none focus:border-blue-500"
      />
      <button
        type="button"
        @click="copyAllHeaders"
        class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded"
      >
        {{ copied ? "Copiado!" : "Copiar Cabeçalhos" }}
      </button>
    </div>

    <div>
      <h3 class="font-bold text-gray-200 mb-2">
        Cabeçalhos da Resposta ({{ filteredResponseHeaders.length }})
      </h3>
      <div v-if="filteredResponseHeaders.length > 0" class="pl-2 space-y-1">
        <div
          v-for="(h, idx) in filteredResponseHeaders"
          :key="`res-${idx}`"
          class="flex items-start text-xs"
        >
          <span class="text-purple-400 flex-shrink-0 font-semibold"
            >{{ h.name }}:</span
          >
          <span class="text-green-400 ml-2 break-all">{{ h.value }}</span>
        </div>
      </div>
      <div v-else class="pl-2 text-xs text-gray-500">
        Nenhum cabeçalho de resposta.
      </div>
    </div>

    <div>
      <h3 class="font-bold text-gray-200 mt-4 mb-2">
        Cabeçalhos da Requisição ({{ filteredRequestHeaders.length }})
      </h3>
      <div v-if="filteredRequestHeaders.length > 0" class="pl-2 space-y-1">
        <div
          v-for="(h, idx) in filteredRequestHeaders"
          :key="`req-${idx}`"
          class="flex items-start text-xs"
        >
          <span class="text-purple-400 flex-shrink-0 font-semibold"
            >{{ h.name }}:</span
          >
          <span class="text-green-400 ml-2 break-all">{{ h.value }}</span>
        </div>
      </div>
      <div v-else class="pl-2 text-xs text-gray-500">
        Nenhum cabeçalho de requisição.
      </div>
    </div>
  </div>
</template>
