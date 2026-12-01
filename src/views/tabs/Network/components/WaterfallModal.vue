<script setup>
import { computed, ref } from "vue";
import { buildWaterfallData } from "@/utils/waterfall.js";

const props = defineProps({
  open: { type: Boolean, default: false },
  requests: { type: Array, default: () => [] },
});

const emit = defineEmits(["close", "select-request"]);

const slowThresholdMs = ref(1000);
const onlySlowOrDup = ref(false);
const searchQuery = ref("");
const typeFilter = ref("All");

const waterfall = computed(() =>
  buildWaterfallData(props.requests, {
    slowThresholdMs: Number(slowThresholdMs.value) || 1000,
  }),
);

const visibleRows = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return waterfall.value.rows.filter((r) => {
    if (onlySlowOrDup.value && !r.isSlow && !r.isDuplicate) return false;
    if (typeFilter.value === "$batch" && !r.isBatch) return false;
    if (typeFilter.value === "GET" && r.method !== "GET") return false;
    if (typeFilter.value === "POST" && r.method !== "POST") return false;
    if (typeFilter.value === "Erros" && r.status > 0 && r.status < 400) return false;
    if (typeFilter.value === "Mocked" && !r.isMocked) return false;
    if (
      q &&
      !r.shortName.toLowerCase().includes(q) &&
      !r.url.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });
});

function formatMs(ms) {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function barColorClass(row) {
  if (row.status >= 400 || row.status === 0) return "bg-red-500";
  if (row.isSlow) return "bg-amber-500";
  if (row.isBatch) return "bg-purple-500";
  if (row.isMocked) return "bg-emerald-500";
  return "bg-blue-500";
}

function selectRow(row) {
  emit("select-request", row.id);
  emit("close");
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    @click.self="emit('close')"
  >
    <div
      class="flex max-h-[85vh] w-full max-w-5xl flex-col rounded-lg border border-gray-700 bg-gray-900 text-gray-200 shadow-2xl"
    >
      <!-- Header -->
      <div class="flex items-center justify-between border-b border-gray-700 px-4 py-3">
        <div class="flex items-center gap-3">
          <h2 class="text-sm font-semibold text-white">OData Timeline / Waterfall</h2>
          <span class="rounded bg-gray-800 px-2 py-0.5 text-[11px] text-gray-300">
            {{ waterfall.summary.totalRequests }} reqs · Span {{ formatMs(waterfall.totalSpanMs) }}
          </span>
        </div>
        <button
          type="button"
          @click="emit('close')"
          class="rounded px-2 py-1 text-xs text-gray-400 hover:bg-gray-800 hover:text-white"
        >
          Fechar
        </button>
      </div>

      <!-- Summary & Controls -->
      <div
        class="flex flex-wrap items-center justify-between gap-3 border-b border-gray-800 bg-gray-950/60 px-4 py-2 text-xs"
      >
        <div class="flex flex-wrap items-center gap-3">
          <span class="text-gray-400">
            Mais lenta:
            <strong class="text-amber-400">{{ formatMs(waterfall.summary.maxDurationMs) }}</strong>
          </span>
          <span class="text-gray-400">
            Lentas (&ge; {{ slowThresholdMs }}ms):
            <strong class="text-amber-400">{{ waterfall.summary.slowCount }}</strong>
          </span>
          <span class="text-gray-400">
            Duplicadas:
            <strong class="text-yellow-300">{{ waterfall.summary.duplicateCount }}</strong>
          </span>
          <span class="text-gray-400">
            $batch:
            <strong class="text-purple-400">{{ waterfall.summary.batchCount }}</strong>
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-3">
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Filtrar URL ou entidade..."
            class="w-44 rounded border border-gray-700 bg-gray-800 px-2 py-0.5 text-xs text-white placeholder-gray-500"
          />
          <div class="flex items-center gap-1">
            <button
              v-for="opt in ['All', '$batch', 'GET', 'POST', 'Erros', 'Mocked']"
              :key="opt"
              type="button"
              @click="typeFilter = opt"
              :class="[
                'rounded px-2 py-0.5 text-[11px]',
                typeFilter === opt
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-800 text-gray-300 hover:bg-gray-700',
              ]"
            >
              {{ opt }}
            </button>
          </div>
          <label class="flex items-center gap-1.5 text-gray-300">
            <span>Lento &ge;</span>
            <input
              v-model.number="slowThresholdMs"
              type="number"
              min="100"
              step="100"
              class="w-20 rounded border border-gray-700 bg-gray-800 px-1.5 py-0.5 text-xs text-white"
            />
            <span>ms</span>
          </label>
          <label class="flex cursor-pointer items-center gap-1.5 text-gray-300">
            <input v-model="onlySlowOrDup" type="checkbox" class="accent-amber-500" />
            <span>Apenas lentas/duplicadas</span>
          </label>
        </div>
      </div>

      <!-- Waterfall Rows -->
      <div class="flex-1 overflow-y-auto p-3">
        <div
          v-if="visibleRows.length === 0"
          class="py-10 text-center text-xs text-gray-500"
        >
          Nenhuma requisição para exibir na timeline.
        </div>

        <div v-else class="space-y-1">
          <div
            v-for="row in visibleRows"
            :key="row.id"
            @click="selectRow(row)"
            class="grid cursor-pointer grid-cols-12 items-center gap-2 rounded px-2 py-1 text-xs hover:bg-gray-800/80"
            :title="`${row.method} ${row.url} (${formatMs(row.durationMs)})`"
          >
            <!-- Method + Name -->
            <div class="col-span-5 flex items-center gap-1.5 truncate">
              <span class="w-12 shrink-0 font-mono text-[10px] font-semibold text-blue-400">
                {{ row.method }}
              </span>
              <span class="truncate text-gray-200">{{ row.shortName }}</span>
              <span
                v-if="row.isDuplicate"
                class="shrink-0 rounded bg-yellow-900/70 px-1 text-[10px] text-yellow-300"
              >
                dup
              </span>
              <span
                v-if="row.isBatch"
                class="shrink-0 rounded bg-purple-900/70 px-1 text-[10px] text-purple-300"
              >
                $batch
              </span>
            </div>

            <!-- Timeline Bar -->
            <div class="col-span-5 relative h-4 rounded bg-gray-800/90">
              <div
                :class="['absolute top-0.5 bottom-0.5 rounded-sm', barColorClass(row)]"
                :style="{
                  left: `${row.leftPct}%`,
                  width: `${row.widthPct}%`,
                }"
              ></div>
            </div>

            <!-- Duration + Status -->
            <div class="col-span-2 flex items-center justify-end gap-2 font-mono text-[11px]">
              <span :class="row.isSlow ? 'text-amber-400 font-semibold' : 'text-gray-300'">
                {{ formatMs(row.durationMs) }}
              </span>
              <span
                :class="
                  row.status >= 400 || row.status === 0 ? 'text-red-400' : 'text-green-400'
                "
              >
                {{ row.status || "ERR" }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
