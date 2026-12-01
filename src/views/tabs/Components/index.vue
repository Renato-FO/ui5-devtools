<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, toRaw } from "vue";
import { useCrossTabSearch } from "@/composables/useCrossTabSearch.js";
import { searchControls } from "@/utils/componentSearch.js";
import ComponentTreeNode from "./components/ComponentTreeNode.vue";
import ControlInspector from "./components/ControlInspector.vue";
import ModelInspector from "./components/ModelInspector.vue";

const { activeTab, pendingSearch, consumePendingSearch } = useCrossTabSearch();

const componentTree = ref([]);
const models = ref([]);
const ui5Version = ref(null);

const selectedControlId = ref(null);
const selectedFramePathKey = ref("");
const lastSelectedControl = ref(null);
const activeSubView = ref("controls");

const searchQuery = ref("");
const searchMode = ref("all");
const manualExpandedIds = ref(new Set());

const isLoading = ref(false);
const error = ref(null);
const ui5NotDetected = ref(false);
const pickerActive = ref(false);
const selectedModelTarget = ref(null);

let hoverThrottleTimer = null;
let lastHoverTimestamp = 0;
let hasInitialTreeExpand = false;

function toPlainClone(val, seen = new WeakSet()) {
  const raw = toRaw(val);
  if (raw === null || raw === undefined) return raw;
  const t = typeof raw;
  if (t === "boolean" || t === "number" || t === "string") return raw;
  if (raw instanceof Date) return raw.toISOString();
  if (t !== "object") return undefined;
  if (seen.has(raw)) return null;
  seen.add(raw);
  if (Array.isArray(raw)) {
    return raw.map((item) => toPlainClone(item, seen));
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const cloned = toPlainClone(v, seen);
    if (cloned !== undefined) {
      out[k] = cloned;
    }
  }
  return out;
}

function getInspectedTabId() {
  if (typeof chrome === "undefined") return null;
  return chrome?.devtools?.inspectedWindow?.tabId ?? null;
}

async function ensureControlsInjected(tabId) {
  if (
    tabId == null ||
    typeof chrome === "undefined" ||
    !chrome?.scripting?.executeScript
  ) {
    throw new Error(
      "API chrome.scripting.executeScript indisponível ou tabId ausente."
    );
  }

  const probe = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: () =>
      Boolean(
        window.ui5Devtools &&
          window.ui5Devtools.__installed &&
          typeof window.ui5Devtools.createTree === "function" &&
          typeof window.ui5Devtools.getModels === "function"
      ),
  });

  const alreadyInstalled = Boolean(probe?.[0]?.result);
  if (!alreadyInstalled) {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      files: ["utils/controls.js"],
    });
  }
}

async function execMainTool(fnName, ...args) {
  const tabId = getInspectedTabId();
  if (
    tabId == null ||
    typeof chrome === "undefined" ||
    !chrome?.scripting?.executeScript
  ) {
    return {
      sucesso: false,
      erro: "chrome.scripting.executeScript indisponível ou tabId ausente.",
    };
  }

  const cleanArgs = toPlainClone(args);
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: (method, callArgs) => {
      if (
        !window.ui5Devtools ||
        typeof window.ui5Devtools[method] !== "function"
      ) {
        return {
          sucesso: false,
          erro: `Método ui5Devtools.${method} não está disponível na página.`,
        };
      }
      return window.ui5Devtools[method](...(Array.isArray(callArgs) ? callArgs : []));
    },
    args: [fnName, cleanArgs],
  });

  if (!results || !results[0] || results[0].result === undefined) {
    return {
      sucesso: false,
      erro:
        chrome.runtime?.lastError?.message ||
        "Não foi possível obter uma resposta da página.",
    };
  }
  return results[0].result;
}

async function callPageTool(fnName, ...args) {
  const tabId = getInspectedTabId();
  try {
    await ensureControlsInjected(tabId);
    return await execMainTool(fnName, ...args);
  } catch (err) {
    return {
      sucesso: false,
      erro: err?.message || String(err),
    };
  }
}

function findNodeWithAncestors(nodes, targetId, targetFpKey = "", ancestors = []) {
  if (!Array.isArray(nodes)) return null;
  for (const node of nodes) {
    if (!node) continue;
    const nodeFpKey = Array.isArray(node.framePath) ? node.framePath.join(".") : "";
    const idMatches = node.id === targetId;
    const fpMatches = !targetFpKey || nodeFpKey === targetFpKey;
    if (idMatches && fpMatches) {
      return { node, ancestors };
    }
    if (Array.isArray(node.content) && node.content.length > 0) {
      const nextAncestors = node.id ? [...ancestors, node.id] : ancestors;
      const found = findNodeWithAncestors(
        node.content,
        targetId,
        targetFpKey,
        nextAncestors
      );
      if (found) return found;
    }
  }
  return null;
}

function collectAllParentIds(nodes, out = new Set()) {
  if (!Array.isArray(nodes)) return out;
  for (const node of nodes) {
    if (node && Array.isArray(node.content) && node.content.length > 0) {
      if (node.id) out.add(node.id);
      collectAllParentIds(node.content, out);
    }
  }
  return out;
}

const selectedControl = computed(() => {
  if (!selectedControlId.value) return null;
  const match =
    findNodeWithAncestors(
      componentTree.value,
      selectedControlId.value,
      selectedFramePathKey.value
    ) || findNodeWithAncestors(componentTree.value, selectedControlId.value, "");
  if (match) return match.node;
  if (lastSelectedControl.value?.id === selectedControlId.value) {
    return lastSelectedControl.value;
  }
  return null;
});

const searchResult = computed(() =>
  searchControls(componentTree.value, searchQuery.value, searchMode.value)
);

const displayTree = computed(() =>
  searchQuery.value.trim() ? searchResult.value.filteredTree : componentTree.value
);

const effectiveExpandedIds = computed(() =>
  searchQuery.value.trim() ? searchResult.value.expandedIds : manualExpandedIds.value
);

async function getComponents({ preserveSelection = false } = {}) {
  const tabId = getInspectedTabId();
  isLoading.value = true;
  error.value = null;
  ui5NotDetected.value = false;

  if (!preserveSelection) {
    selectedControlId.value = null;
    selectedFramePathKey.value = "";
    lastSelectedControl.value = null;
  } else if (selectedControl.value) {
    lastSelectedControl.value = selectedControl.value;
  }

  try {
    await ensureControlsInjected(tabId);
    const [treeRes, modelsRes] = await Promise.all([
      execMainTool("createTree"),
      execMainTool("getModels"),
    ]);

    if (!treeRes || typeof treeRes !== "object") {
      error.value = "Não foi possível obter uma resposta da página.";
      componentTree.value = [];
    } else if (treeRes.sucesso) {
      ui5Version.value = treeRes.ui5Version || null;
      componentTree.value = Array.isArray(treeRes.arvore) ? treeRes.arvore : [];
      if (componentTree.value.length > 0 && (!preserveSelection || !hasInitialTreeExpand)) {
        manualExpandedIds.value = collectAllParentIds(componentTree.value);
        hasInitialTreeExpand = true;
      } else if (!preserveSelection) {
        manualExpandedIds.value = new Set();
      }
      if (
        componentTree.value.length === 0 &&
        (treeRes.ui5Detected === false || !treeRes.ui5Version)
      ) {
        ui5NotDetected.value = true;
      }
      if (
        preserveSelection &&
        selectedControlId.value &&
        !selectedControl.value &&
        lastSelectedControl.value?.id !== selectedControlId.value
      ) {
        selectedControlId.value = null;
        selectedFramePathKey.value = "";
      }
    } else {
      componentTree.value = [];
      if (treeRes.ui5Detected === false) {
        ui5NotDetected.value = true;
      } else {
        error.value = `Erro ao gerar árvore: ${treeRes.erro || "Falha desconhecida."}`;
      }
    }

    if (modelsRes && modelsRes.sucesso) {
      models.value = Array.isArray(modelsRes.models) ? modelsRes.models : [];
    } else if (!preserveSelection) {
      models.value = [];
    }
  } catch (err) {
    componentTree.value = [];
    if (!preserveSelection) {
      models.value = [];
    }
    error.value = `Erro ao injetar script de utilitários: ${
      err?.message || "Falha desconhecida."
    }`;
  } finally {
    isLoading.value = false;
  }
}

async function refreshModelsOnly() {
  const res = await callPageTool("getModels");
  if (res && res.sucesso) {
    models.value = Array.isArray(res.models) ? res.models : [];
  }
}

function handleSelectNode(node) {
  if (!node) return;
  selectedControlId.value = node.id || null;
  selectedFramePathKey.value = Array.isArray(node.framePath)
    ? node.framePath.join(".")
    : "";
}

function handleToggleNode(nodeId) {
  if (!nodeId) return;
  const next = new Set(manualExpandedIds.value);
  if (next.has(nodeId)) {
    next.delete(nodeId);
  } else {
    next.add(nodeId);
  }
  manualExpandedIds.value = next;
}

function expandAllNodes() {
  manualExpandedIds.value = collectAllParentIds(componentTree.value);
}

function collapseAllNodes() {
  manualExpandedIds.value = new Set();
}

function handleNodeHover(node) {
  if (!node || !node.id) return;
  const now = Date.now();
  const runHighlight = () => {
    lastHoverTimestamp = Date.now();
    callPageTool("highlightElement", node.id, node.framePath || []);
  };
  if (now - lastHoverTimestamp >= 80) {
    if (hoverThrottleTimer) {
      clearTimeout(hoverThrottleTimer);
      hoverThrottleTimer = null;
    }
    runHighlight();
  } else {
    if (hoverThrottleTimer) clearTimeout(hoverThrottleTimer);
    hoverThrottleTimer = setTimeout(runHighlight, 80);
  }
}

function handleTreeMouseLeave() {
  if (hoverThrottleTimer) {
    clearTimeout(hoverThrottleTimer);
    hoverThrottleTimer = null;
  }
  callPageTool("removeHighlight");
}

async function togglePicker() {
  if (pickerActive.value) {
    pickerActive.value = false;
    await callPageTool("stopElementPicker");
    return;
  }
  const res = await callPageTool("startElementPicker");
  if (res && res.sucesso) {
    pickerActive.value = true;
  } else if (res?.erro) {
    error.value = res.erro;
  }
}

async function selectControlById(controlId, framePath = []) {
  if (!controlId) return;
  activeSubView.value = "controls";
  const fpKey = Array.isArray(framePath) ? framePath.join(".") : "";

  let found =
    findNodeWithAncestors(componentTree.value, controlId, fpKey) ||
    findNodeWithAncestors(componentTree.value, controlId, "");

  if (!found) {
    await getComponents({ preserveSelection: true });
    found =
      findNodeWithAncestors(componentTree.value, controlId, fpKey) ||
      findNodeWithAncestors(componentTree.value, controlId, "");
  }

  if (found) {
    if (
      searchQuery.value.trim() &&
      !searchResult.value.matchingIds.has(found.node.id)
    ) {
      searchQuery.value = "";
    }
    const nextExpanded = new Set(manualExpandedIds.value);
    for (const ancId of found.ancestors) {
      nextExpanded.add(ancId);
    }
    manualExpandedIds.value = nextExpanded;
    selectedControlId.value = found.node.id;
    selectedFramePathKey.value = Array.isArray(found.node.framePath)
      ? found.node.framePath.join(".")
      : "";
  }
}

function onRuntimeMessage(message, sender) {
  if (!message || message.type !== "ui5-element-picked") return;
  const inspectedTabId = getInspectedTabId();
  const msgTabId = message.tabId ?? sender?.tab?.id ?? null;
  if (inspectedTabId != null && msgTabId != null && msgTabId !== inspectedTabId) {
    return;
  }
  pickerActive.value = false;
  if (message.controlId) {
    selectControlById(message.controlId, message.framePath || []);
  }
}

async function handleUpdateProperty({ controlId, propertyName, value, framePath, done }) {
  const res = await callPageTool("setControlProperty", controlId, propertyName, value, framePath);
  if (res && res.sucesso) {
    await getComponents({ preserveSelection: true });
    done?.({ ok: true, appliedValue: res.appliedValue });
  } else {
    done?.({ ok: false, error: res?.erro || "Erro ao atualizar propriedade." });
  }
}

async function handleUpdateBinding({ controlId, propertyName, value, framePath, done }) {
  const res = await callPageTool("setBindingValue", controlId, propertyName, value, framePath);
  if (res && res.sucesso) {
    await getComponents({ preserveSelection: true });
    done?.({ ok: true, appliedValue: res.appliedValue });
  } else {
    done?.({ ok: false, error: res?.erro || "Erro ao atualizar binding." });
  }
}

async function handleUpdateModel({ ownerId, modelName, path, value, framePath, done }) {
  const res = await callPageTool("setModelProperty", ownerId, modelName, path, value, framePath);
  if (res && res.sucesso) {
    await getComponents({ preserveSelection: true });
    done?.({ ok: true, appliedValue: res.appliedValue });
  } else {
    done?.({ ok: false, error: res?.erro || "Erro ao atualizar modelo." });
  }
}

function handleInspectInModel({ modelName, path }) {
  selectedModelTarget.value = {
    modelName: modelName || "",
    path: path || "/",
    ts: Date.now(),
  };
  activeSubView.value = "models";
}

function handleFindSharingControls({ modelName, path }) {
  activeSubView.value = "controls";
  searchMode.value = "model";
  const normModel = modelName && modelName !== "(Default)" ? modelName : "";
  searchQuery.value = normModel ? `${normModel}>${path || ""}` : path || "";
}

watch(
  pendingSearch,
  (next) => {
    if (!next) return;
    const req = consumePendingSearch();
    if (!req) return;
    activeSubView.value = "controls";
    searchMode.value = req.mode || "all";
    searchQuery.value = req.query || "";
    if (componentTree.value.length === 0 && !isLoading.value) {
      getComponents({ preserveSelection: true });
    }
  },
  { immediate: true }
);

watch(activeTab, (tab) => {
  if (tab !== "Components") {
    if (pickerActive.value) {
      pickerActive.value = false;
      callPageTool("stopElementPicker");
    }
    callPageTool("removeHighlight");
  }
});

onMounted(() => {
  if (typeof chrome !== "undefined" && chrome?.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener(onRuntimeMessage);
  }
  if (!isLoading.value) {
    getComponents();
  }
});

onBeforeUnmount(() => {
  if (hoverThrottleTimer) {
    clearTimeout(hoverThrottleTimer);
    hoverThrottleTimer = null;
  }
  if (typeof chrome !== "undefined" && chrome?.runtime?.onMessage?.removeListener) {
    chrome.runtime.onMessage.removeListener(onRuntimeMessage);
  }
  if (pickerActive.value) {
    pickerActive.value = false;
    callPageTool("stopElementPicker");
  }
  callPageTool("removeHighlight");
});
</script>

<template>
  <div class="flex flex-col w-full h-full min-h-0 bg-gray-900 text-gray-300">
    <!-- Top Sub-toolbar -->
    <div class="px-3 py-2 border-b border-gray-700 bg-gray-800/70 flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <button
          type="button"
          data-subview="controls"
          :class="[
            'px-3 py-1 text-xs rounded-full font-medium transition-colors',
            activeSubView === 'controls'
              ? 'bg-blue-600 text-white'
              : 'bg-gray-700 hover:bg-gray-600 text-gray-300',
          ]"
          @click="activeSubView = 'controls'"
        >
          Controles
        </button>
        <button
          type="button"
          data-subview="models"
          :class="[
            'px-3 py-1 text-xs rounded-full font-medium transition-colors',
            activeSubView === 'models'
              ? 'bg-blue-600 text-white'
              : 'bg-gray-700 hover:bg-gray-600 text-gray-300',
          ]"
          @click="activeSubView = 'models'"
        >
          Modelos ({{ models.length }})
        </button>

        <span
          v-if="ui5Version"
          class="px-2 py-0.5 text-[11px] rounded bg-gray-700/80 text-cyan-300 font-mono"
        >
          UI5 {{ ui5Version }}
        </span>
      </div>

      <div class="flex items-center gap-2">
        <button
          type="button"
          data-action="picker"
          :class="[
            'px-2.5 py-1 text-xs rounded font-medium transition-colors',
            pickerActive
              ? 'bg-amber-600 text-white hover:bg-amber-500'
              : 'bg-gray-700 hover:bg-gray-600 text-gray-200',
          ]"
          @click="togglePicker"
        >
          {{ pickerActive ? "Cancelar Seleção (Esc)" : "Selecionar na Página" }}
        </button>

        <button
          type="button"
          data-action="refresh"
          title="Recarregar árvore da página"
          class="px-2.5 py-1 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-200 disabled:opacity-50"
          :disabled="isLoading"
          @click="getComponents({ preserveSelection: true })"
        >
          {{ isLoading ? "Analisando..." : "Atualizar" }}
        </button>
      </div>
    </div>

    <!-- Sub-view: Controls Tree + Inspector -->
    <div v-if="activeSubView === 'controls'" class="flex-1 flex min-h-0">
      <!-- Left Pane: Tree -->
      <div class="w-2/5 flex flex-col border-r border-gray-700 min-h-0">
        <div class="p-2 border-b border-gray-700 space-y-2">
          <div class="flex items-center gap-1.5">
            <input
              v-model="searchQuery"
              type="text"
              data-search-input
              placeholder="Buscar por ID, valor, texto, modelo ou model>path..."
              class="flex-1 bg-gray-800 text-white text-xs px-2.5 py-1.5 rounded border border-gray-600 focus:outline-none focus:border-blue-500"
            />
            <button
              v-if="searchQuery"
              type="button"
              data-action="clear-search"
              class="px-2 py-1.5 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
              @click="searchQuery = ''"
            >
              Limpar
            </button>
          </div>

          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1">
              <button
                v-for="m in [
                  { id: 'all', label: 'Tudo' },
                  { id: 'value', label: 'Valor/Texto' },
                  { id: 'model', label: 'Modelo/Path' },
                ]"
                :key="m.id"
                type="button"
                :data-search-mode="m.id"
                :class="[
                  'px-2 py-0.5 text-[11px] rounded-full transition-colors',
                  searchMode === m.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-700 hover:bg-gray-600 text-gray-300',
                ]"
                @click="searchMode = m.id"
              >
                {{ m.label }}
              </button>
            </div>

            <div class="flex items-center gap-1 text-[11px]">
              <button
                type="button"
                class="px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-gray-200"
                @click="expandAllNodes"
              >
                Expandir
              </button>
              <button
                type="button"
                class="px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-gray-200"
                @click="collapseAllNodes"
              >
                Recolher
              </button>
            </div>
          </div>
        </div>

        <div
          class="flex-1 overflow-y-auto p-2 font-mono text-xs"
          @mouseleave="handleTreeMouseLeave"
        >
          <div v-if="isLoading && componentTree.length === 0" class="text-gray-400 text-center p-6">
            Analisando árvore UI5...
          </div>

          <div
            v-else-if="error"
            data-state="error"
            class="p-4 m-2 rounded bg-red-950/40 border border-red-700/60 text-yellow-300 space-y-2"
          >
            <div class="whitespace-pre-wrap">{{ error }}</div>
            <button
              type="button"
              data-action="retry"
              class="px-3 py-1 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white"
              @click="getComponents()"
            >
              Tentar novamente
            </button>
          </div>

          <div
            v-else-if="ui5NotDetected"
            data-state="ui5-not-detected"
            class="p-6 text-center text-gray-400 space-y-3"
          >
            <div class="text-sm font-semibold text-gray-200">
              SAPUI5 não detectado nesta página.
            </div>
            <p class="text-xs text-gray-500">
              Verifique se a aplicação UI5 terminou de carregar ou tente analisar novamente.
            </p>
            <button
              type="button"
              data-action="retry"
              class="px-3 py-1.5 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white"
              @click="getComponents()"
            >
              Tentar novamente
            </button>
          </div>

          <div
            v-else-if="!displayTree || displayTree.length === 0"
            data-state="empty"
            class="text-gray-500 text-center p-6 space-y-2"
          >
            <div>
              {{
                searchQuery.trim()
                  ? "Nenhum componente encontrado para a busca."
                  : "Nenhum componente encontrado."
              }}
            </div>
            <button
              v-if="searchQuery.trim()"
              type="button"
              class="px-2.5 py-1 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
              @click="searchQuery = ''"
            >
              Limpar busca
            </button>
          </div>

          <ul v-else role="tree" class="list-none m-0 p-0 space-y-0.5">
            <ComponentTreeNode
              v-for="(node, idx) in displayTree"
              :key="`${node.id || 'root'}-${idx}`"
              :node="node"
              :depth="0"
              :selected-id="selectedControlId"
              :selected-frame-path-key="selectedFramePathKey"
              :expanded-ids="effectiveExpandedIds"
              :matching-ids="searchResult.matchingIds"
              :match-reasons="searchResult.matchReasons"
              @select="handleSelectNode"
              @toggle="handleToggleNode"
              @hover="handleNodeHover"
            />
          </ul>
        </div>
      </div>

      <!-- Right Pane: Control Inspector -->
      <div data-testid="control-inspector" class="w-3/5 overflow-y-auto p-4 min-h-0">
        <ControlInspector
          :control="selectedControl"
          @update-property="handleUpdateProperty"
          @update-binding="handleUpdateBinding"
          @inspect-in-model="handleInspectInModel"
          @find-sharing-controls="handleFindSharingControls"
          @highlight="(ctrl) => callPageTool('highlightElement', ctrl.id, ctrl.framePath || [])"
        />
      </div>
    </div>

    <!-- Sub-view: Models Inspector -->
    <div
      v-else
      data-testid="inspector-pane"
      class="flex-1 min-h-0"
    >
      <ModelInspector
        :models="models"
        :tree="componentTree"
        :target-model-path="selectedModelTarget"
        :is-loading="isLoading"
        @refresh="refreshModelsOnly"
        @update-model="handleUpdateModel"
        @find-bound-controls="handleFindSharingControls"
      />
    </div>
  </div>
</template>
