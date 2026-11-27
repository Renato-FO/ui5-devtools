<script setup>
import { ref, onMounted } from "vue";

const STORAGE_KEY = "ui5_devtools_settings";
const BUFFER_OPTIONS = [10, 20, 30, 50, 100, 200, 500];

const alwaysOnMonitoring = ref(true);
const autoOpenPanel = ref(false);
const requestBufferLimit = ref(100);
const savedNotice = ref("");

async function loadSettings() {
  if (typeof chrome === "undefined" || !chrome?.storage?.local) return;
  try {
    const res = await chrome.storage.local.get(STORAGE_KEY);
    const data = res?.[STORAGE_KEY];
    if (data && typeof data === "object") {
      if (typeof data.alwaysOnMonitoring === "boolean") {
        alwaysOnMonitoring.value = data.alwaysOnMonitoring;
      }
      if (typeof data.autoOpenPanel === "boolean") {
        autoOpenPanel.value = data.autoOpenPanel;
      }
      if (typeof data.requestBufferLimit === "number" && data.requestBufferLimit > 0) {
        requestBufferLimit.value = data.requestBufferLimit;
      }
    }
  } catch {
    // ignore storage read errors in popup
  }
}

async function saveSettings() {
  if (typeof chrome === "undefined" || !chrome?.storage?.local) return;
  try {
    await chrome.storage.local.set({
      [STORAGE_KEY]: {
        alwaysOnMonitoring: alwaysOnMonitoring.value,
        autoOpenPanel: autoOpenPanel.value,
        requestBufferLimit: Number(requestBufferLimit.value) || 100,
      },
    });
    savedNotice.value = "Salvo";
    setTimeout(() => {
      savedNotice.value = "";
    }, 1500);
  } catch {
    savedNotice.value = "Erro ao salvar";
  }
}

function openStandalonePanel() {
  if (typeof chrome === "undefined" || !chrome?.runtime?.getURL) return;
  const url = chrome.runtime.getURL("index.html");
  if (chrome.windows?.create) {
    chrome.windows.create({ url, type: "normal", width: 1100, height: 750 });
  } else if (chrome.tabs?.create) {
    chrome.tabs.create({ url });
  }
}

onMounted(loadSettings);
</script>

<template>
  <div class="w-80 bg-gray-900 text-gray-200 p-4 font-sans text-xs space-y-4">
    <div class="flex items-center justify-between border-b border-gray-700 pb-2.5">
      <div>
        <h1 class="text-sm font-bold text-white">UI5 Debugger</h1>
        <p class="text-[11px] text-gray-400">Monitoramento e DevTools SAPUI5</p>
      </div>
      <span
        :class="[
          'px-2 py-0.5 rounded-full text-[10px] font-semibold',
          alwaysOnMonitoring
            ? 'bg-green-900/60 text-green-300 border border-green-700/60'
            : 'bg-gray-800 text-gray-400 border border-gray-700',
        ]"
      >
        {{ alwaysOnMonitoring ? "Ligado" : "Pausado" }}
      </span>
    </div>

    <div class="space-y-3">
      <label class="flex items-center justify-between gap-3 p-2.5 rounded bg-gray-800/80 border border-gray-700 cursor-pointer">
        <div>
          <div class="font-semibold text-gray-100">Monitoramento contínuo</div>
          <div class="text-[11px] text-gray-400">
            Manter captura ativa em segundo plano
          </div>
        </div>
        <input
          v-model="alwaysOnMonitoring"
          type="checkbox"
          class="accent-blue-500 w-4 h-4"
          @change="saveSettings"
        />
      </label>

      <label class="flex items-center justify-between gap-3 p-2.5 rounded bg-gray-800/80 border border-gray-700 cursor-pointer">
        <div>
          <div class="font-semibold text-gray-100">Abrir automaticamente</div>
          <div class="text-[11px] text-gray-400">
            Abrir janela do painel sem usar F12
          </div>
        </div>
        <input
          v-model="autoOpenPanel"
          type="checkbox"
          class="accent-blue-500 w-4 h-4"
          @change="saveSettings"
        />
      </label>

      <div class="p-2.5 rounded bg-gray-800/80 border border-gray-700 space-y-1.5">
        <div class="flex items-center justify-between">
          <label for="buffer-limit" class="font-semibold text-gray-100">
            Últimas requisições monitoradas
          </label>
          <span v-if="savedNotice" class="text-[11px] text-green-400">
            {{ savedNotice }}
          </span>
        </div>
        <select
          id="buffer-limit"
          v-model.number="requestBufferLimit"
          class="w-full bg-gray-900 text-gray-100 px-2.5 py-1.5 rounded border border-gray-600 focus:outline-none focus:border-blue-500"
          @change="saveSettings"
        >
          <option v-for="opt in BUFFER_OPTIONS" :key="opt" :value="opt">
            Últimas {{ opt }} requisições
          </option>
        </select>
      </div>
    </div>

    <button
      type="button"
      class="w-full py-2 px-3 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold transition-colors"
      @click="openStandalonePanel"
    >
      Abrir UI5 Debugger agora
    </button>

    <div class="text-[11px] text-gray-400 border-t border-gray-800 pt-2.5">
      Ou abra o DevTools (<kbd class="px-1 py-0.5 bg-gray-800 rounded text-gray-300">F12</kbd>) e acesse a aba <strong class="text-gray-200">UI5 Debugger</strong>.
    </div>
  </div>
</template>
