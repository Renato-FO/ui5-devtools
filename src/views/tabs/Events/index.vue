<script setup>
import { ref, computed, onMounted, onUnmounted } from "vue";
import {
  startEventCapture,
  stopEventCapture,
  getCapturedEvents,
  clearCapturedEvents,
} from "../../../utils/pageBridge.js";

const DEFAULT_FILTERS = ["press", "change", "selectionChange", "dataReceived"];

const isCapturing = ref(false);
const events = ref([]);
const selectedEvent = ref(null);
const searchQuery = ref("");
const activeEventFilters = ref([...DEFAULT_FILTERS]);
const captureAll = ref(false);
const errorMessage = ref("");
const lastEventId = ref(0);
let pollTimer = null;

const filteredEvents = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return events.value.filter((ev) => {
    if (!captureAll.value && activeEventFilters.value.length > 0) {
      if (!activeEventFilters.value.includes(ev.eventName)) return false;
    }
    if (!q) return true;
    return (
      ev.eventName.toLowerCase().includes(q) ||
      (ev.controlId && ev.controlId.toLowerCase().includes(q)) ||
      (ev.controlType && ev.controlType.toLowerCase().includes(q))
    );
  });
});

function formatTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour12: false }) + "." + String(d.getMilliseconds()).padStart(3, "0");
}

function toggleEventFilter(name) {
  const idx = activeEventFilters.value.indexOf(name);
  if (idx >= 0) {
    activeEventFilters.value.splice(idx, 1);
  } else {
    activeEventFilters.value.push(name);
  }
}

async function pollEvents() {
  const res = await getCapturedEvents({ sinceId: lastEventId.value });
  if (!res.ok) {
    errorMessage.value = res.error || "Erro ao buscar eventos.";
    return;
  }
  if (Array.isArray(res.events) && res.events.length > 0) {
    events.value.push(...res.events);
    if (events.value.length > 500) {
      events.value.splice(0, events.value.length - 500);
    }
    lastEventId.value = res.events[res.events.length - 1].id;
  }
}

async function toggleCapture() {
  errorMessage.value = "";
  if (isCapturing.value) {
    await stopEventCapture();
    isCapturing.value = false;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  } else {
    const res = await startEventCapture({
      eventNames: captureAll.value ? [] : activeEventFilters.value,
    });
    if (!res.ok) {
      errorMessage.value = res.error || "Não foi possível iniciar a captura.";
      return;
    }
    isCapturing.value = true;
    await pollEvents();
    pollTimer = setInterval(pollEvents, 500);
  }
}

async function clearAll() {
  await clearCapturedEvents();
  events.value = [];
  selectedEvent.value = null;
  lastEventId.value = 0;
}

onMounted(() => {
  // Ready for user to start capture
});

onUnmounted(() => {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
});
</script>

<template>
  <div class="flex flex-col w-full h-full bg-gray-900 text-gray-300 text-xs">
    <!-- Toolbar -->
    <div class="flex flex-wrap items-center gap-2 p-2 border-b border-gray-700 bg-gray-800">
      <button
        @click="toggleCapture"
        :class="[
          'px-3 py-1 rounded font-medium',
          isCapturing
            ? 'bg-red-600 hover:bg-red-700 text-white'
            : 'bg-blue-600 hover:bg-blue-700 text-white',
        ]"
      >
        {{ isCapturing ? "Pausar Captura" : "Iniciar Captura" }}
      </button>

      <button
        @click="clearAll"
        class="px-2.5 py-1 rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
      >
        Limpar
      </button>

      <div class="flex items-center gap-1 ml-2">
        <button
          v-for="name in DEFAULT_FILTERS"
          :key="name"
          @click="toggleEventFilter(name)"
          :class="[
            'px-2 py-0.5 rounded border text-[11px]',
            activeEventFilters.includes(name) && !captureAll
              ? 'bg-blue-900/60 border-blue-500 text-blue-200'
              : 'bg-gray-800 border-gray-600 text-gray-400',
          ]"
        >
          {{ name }}
        </button>
        <label class="flex items-center gap-1 ml-2 text-gray-300 cursor-pointer">
          <input type="checkbox" v-model="captureAll" class="rounded bg-gray-700" />
          <span>Todos os eventos</span>
        </label>
      </div>

      <input
        v-model="searchQuery"
        type="text"
        placeholder="Filtrar por evento, controlId ou tipo..."
        class="ml-auto px-2 py-1 w-64 rounded bg-gray-900 border border-gray-700 text-gray-200 focus:outline-none focus:border-blue-500"
      />
    </div>

    <div v-if="errorMessage" class="px-3 py-1.5 bg-red-900/50 text-red-200 border-b border-red-700">
      {{ errorMessage }}
    </div>

    <!-- Main Split View -->
    <div class="flex flex-grow min-h-0">
      <!-- Event List -->
      <div class="w-1/2 border-r border-gray-700 overflow-y-auto">
        <div
          v-if="filteredEvents.length === 0"
          class="p-6 text-center text-gray-500"
        >
          {{
            isCapturing
              ? "Aguardando eventos dos controles UI5..."
              : 'Clique em "Iniciar Captura" para monitorar eventos em tempo real.'
          }}
        </div>

        <table v-else class="w-full text-left border-collapse">
          <thead class="sticky top-0 bg-gray-800 text-gray-400 border-b border-gray-700">
            <tr>
              <th class="py-1.5 px-2">Hora</th>
              <th class="py-1.5 px-2">Evento</th>
              <th class="py-1.5 px-2">Controle</th>
              <th class="py-1.5 px-2">Tipo</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="ev in filteredEvents"
              :key="ev.id"
              @click="selectedEvent = ev"
              :class="[
                'cursor-pointer border-b border-gray-800 hover:bg-gray-800/70',
                selectedEvent?.id === ev.id ? 'bg-blue-900/40' : '',
              ]"
            >
              <td class="py-1 px-2 font-mono text-gray-400 whitespace-nowrap">
                {{ formatTime(ev.timestamp) }}
              </td>
              <td class="py-1 px-2 font-semibold text-blue-400">
                {{ ev.eventName }}
              </td>
              <td class="py-1 px-2 font-mono text-gray-200 truncate max-w-[160px]">
                {{ ev.controlId || "-" }}
              </td>
              <td class="py-1 px-2 text-gray-400 truncate max-w-[160px]">
                {{ ev.controlType }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Event Details -->
      <div class="w-1/2 p-3 overflow-y-auto bg-gray-900">
        <div v-if="!selectedEvent" class="text-gray-500 text-center mt-8">
          Selecione um evento para inspecionar os parâmetros.
        </div>
        <div v-else class="space-y-3">
          <div>
            <h3 class="text-sm font-semibold text-white">
              {{ selectedEvent.eventName }}
            </h3>
            <p class="text-gray-400 font-mono text-[11px]">
              {{ selectedEvent.controlType }} ({{ selectedEvent.controlId || "sem ID" }})
            </p>
          </div>
          <div v-if="selectedEvent.listeners && selectedEvent.listeners.length > 0">
            <h4 class="text-gray-400 font-semibold mb-1">Controller & Função (Listeners)</h4>
            <div class="space-y-1">
              <div
                v-for="(l, idx) in selectedEvent.listeners"
                :key="idx"
                class="p-2 rounded bg-gray-800 border border-gray-700 font-mono text-[11px]"
              >
                <span class="text-purple-300">{{ l.controller || "Global/Desconhecido" }}</span>
                <span class="text-gray-500"> → </span>
                <span class="text-green-300">{{ l.handler }}</span>
              </div>
            </div>
          </div>
          <div v-if="selectedEvent.controlState && Object.keys(selectedEvent.controlState).length > 0">
            <h4 class="text-gray-400 font-semibold mb-1">Estado do Controle</h4>
            <pre class="p-2 rounded bg-gray-800 border border-gray-700 text-gray-200 overflow-x-auto font-mono text-[11px]">{{ JSON.stringify(selectedEvent.controlState, null, 2) }}</pre>
          </div>
          <div>
            <h4 class="text-gray-400 font-semibold mb-1">Parâmetros do Evento</h4>
            <pre class="p-2 rounded bg-gray-800 border border-gray-700 text-gray-200 overflow-x-auto font-mono text-[11px]">{{ JSON.stringify(selectedEvent.parameters, null, 2) }}</pre>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
