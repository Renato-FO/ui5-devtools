<script setup>
import { ref, computed } from "vue";
import {
  inspectUi5Router,
  navigateUi5Hash,
  clearNavHistory,
} from "../../../utils/pageBridge.js";

const routers = ref([]);
const selectedRouterIndex = ref(0);
const currentHash = ref("");
const history = ref([]);
const targetHashInput = ref("");
const errorMessage = ref("");
const loading = ref(false);
const activeSubTab = ref("routes");

const activeRouter = computed(() => routers.value[selectedRouterIndex.value] || null);

function formatTime(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleTimeString([], { hour12: false });
}

async function refreshRouter() {
  loading.value = true;
  errorMessage.value = "";
  try {
    const res = await inspectUi5Router();
    if (!res.ok) {
      errorMessage.value = res.error || "Não foi possível inspecionar o Router.";
      return;
    }
    routers.value = res.routers || [];
    currentHash.value = res.currentHash || "";
    history.value = res.history || [];
    if (selectedRouterIndex.value >= routers.value.length) {
      selectedRouterIndex.value = 0;
    }
  } finally {
    loading.value = false;
  }
}

async function goToHash(hashValue) {
  const target = hashValue ?? targetHashInput.value;
  if (!target) return;
  await navigateUi5Hash({ hash: target });
  setTimeout(refreshRouter, 150);
}

async function handleClearHistory() {
  await clearNavHistory();
  history.value = [];
}
</script>

<template>
  <div class="flex flex-col w-full h-full bg-gray-900 text-gray-300 text-xs">
    <!-- Toolbar -->
    <div class="flex flex-wrap items-center gap-2 p-2 border-b border-gray-700 bg-gray-800">
      <button
        @click="refreshRouter"
        :disabled="loading"
        class="px-3 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white font-medium disabled:opacity-50"
      >
        {{ loading ? "Atualizando..." : "Atualizar Router" }}
      </button>

      <select
        v-if="routers.length > 1"
        v-model="selectedRouterIndex"
        class="px-2 py-1 rounded bg-gray-900 border border-gray-700 text-gray-200"
      >
        <option v-for="(r, idx) in routers" :key="r.componentId" :value="idx">
          {{ r.componentName }} ({{ r.componentId }})
        </option>
      </select>

      <div class="flex items-center gap-1 ml-2">
        <span class="text-gray-400">Hash Atual:</span>
        <code class="px-2 py-0.5 rounded bg-gray-900 border border-gray-700 text-green-400 font-mono">
          {{ currentHash || "(vazio)" }}
        </code>
      </div>

      <div class="flex items-center gap-1 ml-auto">
        <input
          v-model="targetHashInput"
          type="text"
          placeholder="Navegar para hash (ex: /detail/1)"
          class="px-2 py-1 w-56 rounded bg-gray-900 border border-gray-700 text-gray-200 focus:outline-none focus:border-blue-500"
          @keyup.enter="goToHash()"
        />
        <button
          @click="goToHash()"
          class="px-2.5 py-1 rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
        >
          Ir
        </button>
      </div>
    </div>

    <div v-if="errorMessage" class="px-3 py-1.5 bg-red-900/50 text-red-200 border-b border-red-700">
      {{ errorMessage }}
    </div>

    <!-- Active Route Banner -->
    <div
      v-if="activeRouter"
      class="flex items-center justify-between px-3 py-2 bg-gray-800/60 border-b border-gray-700"
    >
      <div>
        <span class="text-gray-400 mr-2">Rota Ativa:</span>
        <span class="font-semibold text-blue-400">
          {{ activeRouter.matchedRoute?.name || "Nenhuma rota correspondente" }}
        </span>
      </div>
      <div v-if="activeRouter.matchedRoute?.arguments" class="font-mono text-[11px] text-gray-300">
        Params: {{ JSON.stringify(activeRouter.matchedRoute.arguments) }}
      </div>
    </div>

    <!-- Sub-tabs -->
    <div class="flex border-b border-gray-700 bg-gray-800/40">
      <button
        @click="activeSubTab = 'routes'"
        :class="[
          'px-3 py-1.5 font-medium',
          activeSubTab === 'routes'
            ? 'text-white border-b-2 border-blue-500'
            : 'text-gray-400 hover:text-gray-200',
        ]"
      >
        Rotas ({{ activeRouter?.routes?.length || 0 }})
      </button>
      <button
        @click="activeSubTab = 'targets'"
        :class="[
          'px-3 py-1.5 font-medium',
          activeSubTab === 'targets'
            ? 'text-white border-b-2 border-blue-500'
            : 'text-gray-400 hover:text-gray-200',
        ]"
      >
        Targets ({{ activeRouter?.targets?.length || 0 }})
      </button>
      <button
        @click="activeSubTab = 'history'"
        :class="[
          'px-3 py-1.5 font-medium',
          activeSubTab === 'history'
            ? 'text-white border-b-2 border-blue-500'
            : 'text-gray-400 hover:text-gray-200',
        ]"
      >
        Histórico ({{ history.length }})
      </button>
      <button
        @click="activeSubTab = 'config'"
        :class="[
          'px-3 py-1.5 font-medium',
          activeSubTab === 'config'
            ? 'text-white border-b-2 border-blue-500'
            : 'text-gray-400 hover:text-gray-200',
        ]"
      >
        Configuração
      </button>
    </div>

    <!-- Content -->
    <div class="flex-grow overflow-y-auto p-3">
      <div v-if="!activeRouter" class="text-center text-gray-500 mt-8">
        Nenhum sap.ui.core.routing.Router encontrado na página.
      </div>

      <!-- Routes -->
      <table v-else-if="activeSubTab === 'routes'" class="w-full text-left border-collapse">
        <thead class="bg-gray-800 text-gray-400 border-b border-gray-700">
          <tr>
            <th class="py-1.5 px-2">Nome</th>
            <th class="py-1.5 px-2">Pattern</th>
            <th class="py-1.5 px-2">Target(s)</th>
            <th class="py-1.5 px-2">Greedy</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in activeRouter.routes"
            :key="r.name"
            :class="[
              'border-b border-gray-800',
              activeRouter.matchedRoute?.name === r.name ? 'bg-blue-900/30' : '',
            ]"
          >
            <td class="py-1.5 px-2 font-semibold text-blue-300">{{ r.name }}</td>
            <td class="py-1.5 px-2 font-mono text-gray-200">{{ r.pattern }}</td>
            <td class="py-1.5 px-2 font-mono text-gray-400">
              {{ Array.isArray(r.target) ? r.target.join(", ") : r.target || "-" }}
            </td>
            <td class="py-1.5 px-2">{{ r.greedy ? "Sim" : "Não" }}</td>
          </tr>
        </tbody>
      </table>

      <!-- Targets -->
      <table v-else-if="activeSubTab === 'targets'" class="w-full text-left border-collapse">
        <thead class="bg-gray-800 text-gray-400 border-b border-gray-700">
          <tr>
            <th class="py-1.5 px-2">Target</th>
            <th class="py-1.5 px-2">View</th>
            <th class="py-1.5 px-2">Control ID</th>
            <th class="py-1.5 px-2">Aggregation</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="t in activeRouter.targets"
            :key="t.name"
            class="border-b border-gray-800"
          >
            <td class="py-1.5 px-2 font-semibold text-blue-300">{{ t.name }}</td>
            <td class="py-1.5 px-2 font-mono text-gray-200">{{ t.viewName }}</td>
            <td class="py-1.5 px-2 font-mono text-gray-400">{{ t.controlId || "-" }}</td>
            <td class="py-1.5 px-2 font-mono text-gray-400">{{ t.controlAggregation || "-" }}</td>
          </tr>
        </tbody>
      </table>

      <!-- History -->
      <div v-else-if="activeSubTab === 'history'">
        <div class="flex justify-end mb-2">
          <button
            @click="handleClearHistory"
            class="px-2 py-1 rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
          >
            Limpar Histórico
          </button>
        </div>
        <div v-if="history.length === 0" class="text-center text-gray-500 mt-4">
          Nenhuma navegação registrada ainda.
        </div>
        <table v-else class="w-full text-left border-collapse">
          <thead class="bg-gray-800 text-gray-400 border-b border-gray-700">
            <tr>
              <th class="py-1.5 px-2">Hora</th>
              <th class="py-1.5 px-2">Rota</th>
              <th class="py-1.5 px-2">Hash</th>
              <th class="py-1.5 px-2">Parâmetros</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in history"
              :key="item.id"
              class="border-b border-gray-800"
            >
              <td class="py-1 px-2 font-mono text-gray-400">{{ formatTime(item.timestamp) }}</td>
              <td
                :class="[
                  'py-1 px-2 font-semibold',
                  item.bypassed ? 'text-yellow-400' : 'text-blue-300',
                ]"
              >
                {{ item.routeName }}
              </td>
              <td class="py-1 px-2 font-mono text-gray-200">{{ item.hash }}</td>
              <td class="py-1 px-2 font-mono text-gray-400">
                {{ JSON.stringify(item.arguments || {}) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Config -->
      <div v-else-if="activeSubTab === 'config'">
        <pre class="p-3 rounded bg-gray-800 border border-gray-700 text-gray-200 font-mono text-[11px] overflow-x-auto">{{ JSON.stringify(activeRouter.config, null, 2) }}</pre>
      </div>
    </div>
  </div>
</template>
