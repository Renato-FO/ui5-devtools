<script setup>
import { ref, computed, watch } from "vue";
import { computeJsonDiff, computeLineDiff } from "@/utils/jsonDiff.js";
import { tryParseJson, normalizeHeaders } from "@/utils/requestNormalizer.js";

const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  requests: {
    type: Array,
    default: () => [],
  },
  initialLeftId: {
    type: String,
    default: null,
  },
  initialRightId: {
    type: String,
    default: null,
  },
});

const emit = defineEmits(["close"]);

const leftId = ref("");
const rightId = ref("");
const leftSearch = ref("");
const rightSearch = ref("");
const section = ref("response"); // 'response' | 'payload' | 'headers'
const diffMode = ref("structural"); // 'structural' | 'line'
const ignoreMetadata = ref(false);

const flatOptions = computed(() => {
  const out = [];
  for (const req of props.requests || []) {
    if (!req) continue;
    const prefix = req.isReplayed ? "[REPLAY] " : req.isMocked ? "[MOCKED] " : "";
    out.push({
      id: req.id,
      label: `${prefix}${req.method} ${req.name} (${req.status})`,
      req,
    });
    if (Array.isArray(req.children)) {
      req.children.forEach((child, idx) => {
        out.push({
          id: child.id,
          label: `  ↳ [Sub #${idx + 1}] ${child.method} ${child.name} (${child.status})`,
          req: child,
        });
      });
    }
  }
  return out;
});

watch(
  () => [props.open, props.initialLeftId, props.initialRightId, flatOptions.value.length],
  ([isOpen]) => {
    if (!isOpen) return;
    const opts = flatOptions.value;
    if (opts.length === 0) {
      leftId.value = "";
      rightId.value = "";
      return;
    }
    if (props.initialLeftId && opts.some((o) => o.id === props.initialLeftId)) {
      leftId.value = props.initialLeftId;
    } else if (!opts.some((o) => o.id === leftId.value)) {
      leftId.value = opts[0].id;
    }

    if (props.initialRightId && opts.some((o) => o.id === props.initialRightId)) {
      rightId.value = props.initialRightId;
    } else if (!opts.some((o) => o.id === rightId.value)) {
      rightId.value = (opts[1] || opts[0]).id;
    }
  },
  { immediate: true }
);

const leftReq = computed(
  () => flatOptions.value.find((o) => o.id === leftId.value)?.req || null
);
const rightReq = computed(
  () => flatOptions.value.find((o) => o.id === rightId.value)?.req || null
);

function extractSectionData(req, sec) {
  if (!req) return { json: null, text: "" };
  if (sec === "headers") {
    const obj = {
      requestHeaders: normalizeHeaders(req.requestHeaders),
      responseHeaders: normalizeHeaders(req.responseHeaders),
    };
    return { json: obj, text: JSON.stringify(obj, null, 2) };
  }
  if (sec === "payload") {
    const raw =
      typeof req.requestBodyRaw === "string"
        ? req.requestBodyRaw
        : req.requestBodyJson != null
          ? JSON.stringify(req.requestBodyJson, null, 2)
          : "";
    const json =
      req.requestBodyJson ?? (raw ? tryParseJson(raw) : null);
    const text =
      json && typeof json === "object" ? JSON.stringify(json, null, 2) : raw;
    return { json, text };
  }
  const raw =
    typeof req.responseBodyRaw === "string"
      ? req.responseBodyRaw
      : req.responseBodyJson != null
        ? JSON.stringify(req.responseBodyJson, null, 2)
        : "";
  const json =
    req.responseBodyJson ?? (raw ? tryParseJson(raw) : null);
  const text =
    json && typeof json === "object" ? JSON.stringify(json, null, 2) : raw;
  return { json, text };
}

const diffResult = computed(() => {
  if (!leftReq.value || !rightReq.value) {
    return { kind: "empty", entries: [], hunks: [], stats: { added: 0, removed: 0, changed: 0, unchanged: 0 } };
  }
  const dataA = extractSectionData(leftReq.value, section.value);
  const dataB = extractSectionData(rightReq.value, section.value);

  if (
    diffMode.value === "structural" &&
    dataA.json &&
    dataB.json &&
    typeof dataA.json === "object" &&
    typeof dataB.json === "object"
  ) {
    const res = computeJsonDiff(dataA.json, dataB.json, {
      ignoreMetadata: ignoreMetadata.value,
    });
    return { kind: "structural", entries: res.entries, hunks: [], stats: res.stats };
  }

  const lineRes = computeLineDiff(dataA.text, dataB.text);
  return {
    kind: "line",
    entries: [],
    hunks: lineRes.hunks,
    stats: lineRes.stats,
  };
});

function formatVal(val) {
  if (val === undefined) return "—";
  if (typeof val === "string") return JSON.stringify(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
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
      class="bg-gray-900 border border-gray-700 rounded-lg shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col text-gray-200"
    >
      <div
        class="flex items-center justify-between px-4 py-3 border-b border-gray-700 bg-gray-800 rounded-t-lg"
      >
        <h2 class="text-sm font-bold text-white">
          Comparar Requisições (Diff)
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

      <div class="p-4 border-b border-gray-800 space-y-3 text-xs font-mono">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label class="block text-gray-400 mb-1">Requisição A (Base)</label>
            <input
              v-model="leftSearch"
              type="text"
              placeholder="Pesquisar requisição A..."
              aria-label="Pesquisar requisição A"
              class="w-full mb-1 px-2.5 py-1 bg-gray-800 text-white border border-gray-600 rounded focus:outline-none focus:border-blue-500"
            />
            <select
              v-model="leftId"
              aria-label="Requisição A"
              class="w-full px-2.5 py-1.5 bg-gray-800 text-white border border-gray-600 rounded"
            >
              <option
                v-for="opt in flatOptions.filter((o) => !leftSearch.trim() || o.label.toLowerCase().includes(leftSearch.trim().toLowerCase()))"
                :key="`left-${opt.id}`"
                :value="opt.id"
              >
                {{ opt.label }}
              </option>
            </select>
          </div>
          <div>
            <label class="block text-gray-400 mb-1">Requisição B (Comparada)</label>
            <input
              v-model="rightSearch"
              type="text"
              placeholder="Pesquisar requisição B..."
              aria-label="Pesquisar requisição B"
              class="w-full mb-1 px-2.5 py-1 bg-gray-800 text-white border border-gray-600 rounded focus:outline-none focus:border-blue-500"
            />
            <select
              v-model="rightId"
              aria-label="Requisição B"
              class="w-full px-2.5 py-1.5 bg-gray-800 text-white border border-gray-600 rounded"
            >
              <option
                v-for="opt in flatOptions.filter((o) => !rightSearch.trim() || o.label.toLowerCase().includes(rightSearch.trim().toLowerCase()))"
                :key="`right-${opt.id}`"
                :value="opt.id"
              >
                {{ opt.label }}
              </option>
            </select>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              @click="section = 'response'"
              :class="[
                'px-2.5 py-1 rounded',
                section === 'response' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300',
              ]"
            >
              Resposta
            </button>
            <button
              type="button"
              @click="section = 'payload'"
              :class="[
                'px-2.5 py-1 rounded',
                section === 'payload' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300',
              ]"
            >
              Payload
            </button>
            <button
              type="button"
              @click="section = 'headers'"
              :class="[
                'px-2.5 py-1 rounded',
                section === 'headers' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300',
              ]"
            >
              Cabeçalhos
            </button>
          </div>

          <div class="flex items-center gap-3">
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input v-model="ignoreMetadata" type="checkbox" />
              <span>Ignorar __metadata / @odata.*</span>
            </label>
            <div class="flex items-center gap-1">
              <button
                type="button"
                @click="diffMode = 'structural'"
                :class="[
                  'px-2.5 py-1 rounded',
                  diffMode === 'structural' ? 'bg-indigo-600 text-white' : 'bg-gray-700 text-gray-300',
                ]"
              >
                Estrutural
              </button>
              <button
                type="button"
                @click="diffMode = 'line'"
                :class="[
                  'px-2.5 py-1 rounded',
                  diffMode === 'line' ? 'bg-indigo-600 text-white' : 'bg-gray-700 text-gray-300',
                ]"
              >
                Linha a Linha
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto p-4 font-mono text-xs space-y-2">
        <div
          v-if="flatOptions.length === 0"
          class="text-gray-400 p-4 text-center"
        >
          Capture ao menos duas requisições para comparar.
        </div>

        <template v-else-if="diffResult.kind === 'structural'">
          <div class="flex items-center gap-3 text-[11px] text-gray-400 pb-1">
            <span class="text-green-400">+{{ diffResult.stats.added }} adicionado(s)</span>
            <span class="text-red-400">-{{ diffResult.stats.removed }} removido(s)</span>
            <span class="text-yellow-400">~{{ diffResult.stats.changed }} alterado(s)</span>
          </div>

          <div
            v-if="diffResult.entries.length === 0"
            class="p-3 bg-gray-800/40 rounded text-gray-400"
          >
            Nenhuma diferença encontrada.
          </div>

          <div
            v-for="(entry, idx) in diffResult.entries"
            :key="`diff-${idx}`"
            :class="[
              'p-2 rounded border border-gray-800 space-y-1',
              entry.type === 'added'
                ? 'bg-green-900/30'
                : entry.type === 'removed'
                  ? 'bg-red-900/30'
                  : 'bg-yellow-900/30',
            ]"
          >
            <div class="flex items-center justify-between">
              <span class="font-bold text-white">{{ entry.path }}</span>
              <span class="uppercase text-[10px] px-1.5 py-0.5 rounded bg-gray-900/70">
                {{ entry.type }}
              </span>
            </div>
            <div v-if="entry.type !== 'added'" class="text-red-300 break-all">
              - {{ formatVal(entry.before) }}
            </div>
            <div v-if="entry.type !== 'removed'" class="text-green-300 break-all">
              + {{ formatVal(entry.after) }}
            </div>
          </div>
        </template>

        <template v-else>
          <div class="flex items-center gap-3 text-[11px] text-gray-400 pb-1">
            <span class="text-green-400">+{{ diffResult.stats.added }} linha(s)</span>
            <span class="text-red-400">-{{ diffResult.stats.removed }} linha(s)</span>
          </div>

          <div class="bg-gray-950 border border-gray-800 rounded overflow-x-auto">
            <div
              v-for="(hunk, idx) in diffResult.hunks"
              :key="`hunk-${idx}`"
              :class="[
                'px-2 py-0.5 whitespace-pre-wrap break-all',
                hunk.type === 'added'
                  ? 'bg-green-900/30 text-green-300'
                  : hunk.type === 'removed'
                    ? 'bg-red-900/30 text-red-300'
                    : 'text-gray-400',
              ]"
            >
              <span class="inline-block w-4 select-none">{{
                hunk.type === "added" ? "+" : hunk.type === "removed" ? "-" : " "
              }}</span>{{ hunk.text }}
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>
