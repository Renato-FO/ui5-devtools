<script setup>
import { ref, computed, watch } from "vue";
import {
  normalizeModelName,
  normalizeModelPath,
  searchModelData,
  findControlsByModelPath,
} from "@/utils/componentSearch.js";
import { coercePropertyValue, inferUi5Type } from "@/utils/valueCoercion.js";

const MAX_TREE_DEPTH = 40;
const ARRAY_PAGE_SIZE = 100;

const props = defineProps({
  models: {
    type: Array,
    default: () => [],
  },
  tree: {
    type: Array,
    default: () => [],
  },
  targetModelPath: {
    type: Object,
    default: null,
  },
  isLoading: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(["refresh", "update-model", "find-bound-controls"]);

const selectedModelId = ref(null);
const expandedPaths = ref(new Set(["/"]));
const arrayPageLimits = ref({});
const highlightedPath = ref(null);
const modelSearchQuery = ref("");

const editingPath = ref(null);
const editDraft = ref("");
const rowStatus = ref({});

const selectedModel = computed(() => {
  if (!Array.isArray(props.models) || props.models.length === 0) return null;
  const found = props.models.find((m) => m.id === selectedModelId.value);
  return found || props.models[0];
});

watch(
  () => props.models,
  (list) => {
    if (!Array.isArray(list) || list.length === 0) {
      selectedModelId.value = null;
      return;
    }
    if (!selectedModelId.value || !list.some((m) => m.id === selectedModelId.value)) {
      selectedModelId.value = list[0].id;
    }
  },
  { immediate: true }
);

function expandAncestors(targetPath) {
  const norm = normalizeModelPath(targetPath);
  if (!norm) return;
  const next = new Set(expandedPaths.value);
  next.add("/");
  const segments = norm.split("/").filter(Boolean);
  let acc = "";
  for (let i = 0; i < segments.length; i++) {
    acc += "/" + segments[i];
    if (i < segments.length - 1) {
      next.add(acc);
    }
  }
  expandedPaths.value = next;
  highlightedPath.value = norm;
}

watch(
  () => props.targetModelPath,
  (target) => {
    if (!target || !Array.isArray(props.models) || props.models.length === 0) return;
    const targetModelNorm = normalizeModelName(target.modelName).toLowerCase();
    const match = props.models.find(
      (m) => normalizeModelName(m.name).toLowerCase() === targetModelNorm
    );
    if (match) {
      selectedModelId.value = match.id;
    }
    if (target.path) {
      expandAncestors(target.path);
    }
  },
  { immediate: true, deep: true }
);

const searchHits = computed(() => {
  if (!modelSearchQuery.value.trim()) return [];
  return searchModelData(props.models, modelSearchQuery.value, { limit: 100 });
});

function jumpToSearchHit(hit) {
  if (!hit) return;
  const targetNorm = normalizeModelName(hit.modelName).toLowerCase();
  const match = props.models.find(
    (m) =>
      normalizeModelName(m.name).toLowerCase() === targetNorm &&
      (!hit.ownerId || m.ownerId === hit.ownerId)
  ) || props.models.find((m) => normalizeModelName(m.name).toLowerCase() === targetNorm);

  if (match) {
    selectedModelId.value = match.id;
  }
  expandAncestors(hit.path || "/");
}

function togglePath(path) {
  const next = new Set(expandedPaths.value);
  if (next.has(path)) {
    next.delete(path);
  } else {
    next.add(path);
  }
  expandedPaths.value = next;
}

function showMoreArrayItems(parentPath) {
  const current = arrayPageLimits.value[parentPath] || ARRAY_PAGE_SIZE;
  arrayPageLimits.value = {
    ...arrayPageLimits.value,
    [parentPath]: current + ARRAY_PAGE_SIZE,
  };
}

const visibleRows = computed(() => {
  const model = selectedModel.value;
  if (!model || model.data === undefined || model.data === null) return [];

  const rows = [];
  const seen = new WeakSet();

  function walk(val, currentPath, depth) {
    if (depth > MAX_TREE_DEPTH) return;
    if (val === null || val === undefined || typeof val !== "object") return;
    if (seen.has(val)) return;
    seen.add(val);

    const isArr = Array.isArray(val);
    const entries = isArr
      ? val.map((item, idx) => [String(idx), item])
      : Object.entries(val);

    const limit = isArr ? arrayPageLimits.value[currentPath] || ARRAY_PAGE_SIZE : entries.length;
    const slice = entries.slice(0, limit);

    for (const [key, childVal] of slice) {
      const childPath = currentPath === "/" ? `/${key}` : `${currentPath}/${key}`;
      const isContainer =
        childVal !== null &&
        typeof childVal === "object" &&
        !(childVal instanceof Date);
      const isChildArr = Array.isArray(childVal);
      const childCount = isContainer
        ? isChildArr
          ? childVal.length
          : Object.keys(childVal).length
        : 0;
      const isExpanded = isContainer && expandedPaths.value.has(childPath);

      rows.push({
        kind: "entry",
        key,
        path: childPath,
        depth,
        isContainer,
        isArray: isChildArr,
        childCount,
        value: childVal,
        valueType: inferUi5Type(childVal),
        isExpanded,
      });

      if (isExpanded && childCount > 0) {
        walk(childVal, childPath, depth + 1);
      }
    }

    if (isArr && entries.length > slice.length) {
      rows.push({
        kind: "more",
        path: `${currentPath}::__more__`,
        parentPath: currentPath,
        depth,
        remaining: entries.length - slice.length,
      });
    }
  }

  if (typeof model.data === "object") {
    walk(model.data, "/", 0);
  } else {
    rows.push({
      kind: "entry",
      key: "(root)",
      path: "/",
      depth: 0,
      isContainer: false,
      isArray: false,
      childCount: 0,
      value: model.data,
      valueType: inferUi5Type(model.data),
      isExpanded: false,
    });
  }

  return rows;
});

const boundCountByPath = computed(() => {
  const map = new Map();
  const model = selectedModel.value;
  if (!model || !Array.isArray(props.tree) || props.tree.length === 0) return map;
  const targetModelName = normalizeModelName(model.name);
  for (const row of visibleRows.value) {
    if (row.kind !== "entry") continue;
    const hits = findControlsByModelPath(props.tree, targetModelName, row.path);
    if (hits.length > 0) {
      map.set(row.path, hits.length);
    }
  }
  return map;
});

function formatLeafValue(val) {
  if (val === null) return "null";
  if (val === undefined) return "undefined";
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "string") return `"${val}"`;
  return String(val);
}

function startEditing(row) {
  if (!selectedModel.value?.isEditable || row.isContainer) return;
  editingPath.value = row.path;
  if (row.value === null || row.value === undefined) {
    editDraft.value = String(row.value ?? "");
  } else if (row.value instanceof Date) {
    editDraft.value = row.value.toISOString();
  } else {
    editDraft.value = String(row.value);
  }
}

function cancelEditing() {
  editingPath.value = null;
  editDraft.value = "";
}

function submitModelEdit(row) {
  const model = selectedModel.value;
  if (!model || !model.isEditable) return;

  const targetType = row.value === null || row.value === undefined ? "any" : inferUi5Type(row.value);
  const coerced = coercePropertyValue(editDraft.value, targetType === "string" ? "string" : targetType);
  if (!coerced.ok) {
    rowStatus.value = {
      ...rowStatus.value,
      [row.path]: { state: "error", message: coerced.error || "Valor inválido." },
    };
    return;
  }

  rowStatus.value = {
    ...rowStatus.value,
    [row.path]: { state: "saving", message: "Salvando..." },
  };

  emit("update-model", {
    ownerId: model.ownerId,
    modelName: model.name === "(Default)" ? "" : model.name,
    path: row.path,
    value: coerced.value,
    framePath: Array.isArray(model.framePath) ? model.framePath : [],
    done: (res) => {
      if (res && res.ok) {
        rowStatus.value = {
          ...rowStatus.value,
          [row.path]: { state: "saved", message: "✓ Atualizado" },
        };
        editingPath.value = null;
      } else {
        rowStatus.value = {
          ...rowStatus.value,
          [row.path]: {
            state: "error",
            message: res?.error || "Falha ao atualizar modelo.",
          },
        };
      }
    },
  });
}

const quickPath = ref("");
const quickValue = ref("");
const quickStatus = ref(null);

function readModelValue(model, path) {
  const segments = normalizeModelPath(path).split("/").filter(Boolean);
  let cur = model?.data;
  for (const seg of segments) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = cur[seg];
  }
  return cur;
}

function syncQuickValue() {
  const val = readModelValue(selectedModel.value, quickPath.value);
  quickValue.value =
    val === undefined || val === null || typeof val === "object" ? "" : String(val);
}

watch([quickPath, selectedModel], syncQuickValue);

watch(highlightedPath, (path) => {
  if (path) quickPath.value = path;
});

function submitQuickEdit() {
  const model = selectedModel.value;
  const path = normalizeModelPath(quickPath.value);
  if (!model || !model.isEditable || !path) return;
  const current = readModelValue(model, path);
  const targetType = current === null || current === undefined ? "any" : inferUi5Type(current);
  const coerced = coercePropertyValue(quickValue.value, targetType);
  if (!coerced.ok) {
    quickStatus.value = { state: "error", message: coerced.error || "Valor inválido." };
    return;
  }
  quickStatus.value = { state: "saving", message: "Salvando..." };
  emit("update-model", {
    ownerId: model.ownerId,
    modelName: model.name === "(Default)" ? "" : model.name,
    path,
    value: coerced.value,
    framePath: Array.isArray(model.framePath) ? model.framePath : [],
    done: (res) => {
      quickStatus.value = res && res.ok
        ? { state: "saved", message: "✓ Atualizado" }
        : { state: "error", message: res?.error || "Falha ao atualizar modelo." };
    },
  });
}

function triggerFindControls(path) {
  const model = selectedModel.value;
  if (!model) return;
  emit("find-bound-controls", {
    modelName: model.name === "(Default)" ? "" : model.name,
    path,
  });
}
</script>

<template>
  <div class="flex flex-col h-full min-h-0">
    <div class="p-3 border-b border-gray-700 flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2 min-w-0 flex-1">
        <input
          v-model="modelSearchQuery"
          type="text"
          placeholder="Buscar em modelos (valor ou chave)..."
          class="flex-1 min-w-[200px] bg-gray-800 text-gray-100 text-xs px-2.5 py-1.5 rounded border border-gray-600 focus:outline-none focus:border-blue-500"
        />
        <button
          v-if="modelSearchQuery"
          type="button"
          class="px-2 py-1 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
          @click="modelSearchQuery = ''"
        >
          Limpar
        </button>
      </div>

      <button
        type="button"
        class="px-2.5 py-1 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-200 disabled:opacity-50"
        :disabled="isLoading"
        @click="emit('refresh')"
      >
        Atualizar Modelos
      </button>
    </div>

    <div
      v-if="modelSearchQuery.trim()"
      class="max-h-44 overflow-y-auto border-b border-gray-700 bg-gray-800/60 p-2 space-y-1 text-xs font-mono"
    >
      <div v-if="searchHits.length === 0" class="text-gray-400 px-2 py-1">
        Nenhum resultado encontrado nos modelos.
      </div>
      <button
        v-for="(hit, idx) in searchHits"
        :key="`${hit.modelName}-${hit.path}-${idx}`"
        type="button"
        class="w-full text-left px-2 py-1 rounded hover:bg-gray-700 flex items-center justify-between gap-2"
        @click="jumpToSearchHit(hit)"
      >
        <span class="truncate">
          <span class="text-yellow-300">{{ hit.modelName }}</span>
          <span class="text-gray-500"> &gt; </span>
          <span class="text-purple-300">{{ hit.path }}</span>
        </span>
        <span class="text-green-400 truncate max-w-[180px]">{{ String(hit.value ?? "") }}</span>
      </button>
    </div>

    <div v-if="!models || models.length === 0" class="flex-1 flex items-center justify-center text-gray-500 text-sm p-6">
      Nenhum modelo UI5 encontrado nesta página.
    </div>

    <div v-else class="flex-1 flex min-h-0">
      <aside class="w-1/3 border-r border-gray-700 overflow-y-auto p-2 space-y-1.5">
        <button
          v-for="model in models"
          :key="model.id"
          type="button"
          :data-model-id="model.id"
          :class="[
            'w-full text-left p-2 rounded border transition-colors text-xs',
            selectedModel?.id === model.id
              ? 'bg-blue-900/40 border-blue-500 text-white'
              : 'bg-gray-800/60 border-gray-700 hover:bg-gray-800 text-gray-300',
          ]"
          @click="selectedModelId = model.id"
        >
          <div class="flex items-center justify-between gap-1">
            <span class="font-semibold font-mono text-yellow-300 truncate">{{ model.name }}</span>
            <span
              :class="[
                'text-[10px] px-1.5 py-0 rounded shrink-0',
                model.isEditable
                  ? 'bg-green-900/60 text-green-300'
                  : 'bg-gray-700 text-gray-400',
              ]"
            >
              {{ model.isEditable ? "Editável" : "Leitura" }}
            </span>
          </div>
          <div class="text-[11px] text-gray-400 font-mono truncate mt-0.5">{{ model.type }}</div>
          <div class="flex items-center justify-between gap-1 text-[10px] text-gray-500 mt-1">
            <span class="truncate">{{ model.ownerName || model.ownerId }}</span>
            <span
              v-if="Array.isArray(model.framePath) && model.framePath.length > 0"
              class="text-cyan-300 font-mono"
            >
              iframe[{{ model.framePath.join(".") }}]
            </span>
          </div>
        </button>
      </aside>

      <section v-if="selectedModel" class="w-2/3 flex flex-col min-h-0">
        <div class="p-2.5 border-b border-gray-700 bg-gray-800/40 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span class="font-mono font-bold text-yellow-300">{{ selectedModel.name }}</span>
            <span class="text-gray-400 ml-2 font-mono">{{ selectedModel.type }}</span>
          </div>
          <span
            v-if="!selectedModel.isEditable && selectedModel.readOnlyReason"
            class="text-yellow-400/90 text-[11px]"
          >
            {{ selectedModel.readOnlyReason }}
          </span>
        </div>

        <div
          v-if="selectedModel.isEditable"
          class="p-2.5 border-b border-gray-700 flex flex-wrap items-center gap-2 text-xs"
        >
          <select
            v-model="selectedModelId"
            aria-label="Modelo"
            class="bg-gray-800 text-gray-100 px-2 py-1 rounded border border-gray-600 font-mono"
          >
            <option v-for="model in models" :key="model.id" :value="model.id">
              {{ model.name }}
            </option>
          </select>
          <input
            v-model="quickPath"
            type="text"
            placeholder="Caminho (ex: /employee/name)"
            class="flex-1 min-w-[140px] bg-gray-900 text-gray-100 font-mono px-2 py-1 rounded border border-gray-600 focus:outline-none focus:border-blue-500"
          />
          <input
            v-model="quickValue"
            type="text"
            placeholder="Valor"
            class="flex-1 min-w-[140px] bg-gray-900 text-gray-100 font-mono px-2 py-1 rounded border border-gray-600 focus:outline-none focus:border-blue-500"
            @keydown.enter="submitQuickEdit"
          />
          <button
            type="button"
            class="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
            :disabled="!quickPath.trim() || quickStatus?.state === 'saving'"
            @click="submitQuickEdit"
          >
            Aplicar
          </button>
          <span
            v-if="quickStatus"
            :class="quickStatus.state === 'error' ? 'text-red-400' : quickStatus.state === 'saved' ? 'text-green-400' : 'text-yellow-400'"
          >
            {{ quickStatus.message }}
          </span>
        </div>

        <div class="flex-1 overflow-y-auto p-2 font-mono text-xs space-y-0.5">
          <div v-if="visibleRows.length === 0" class="text-gray-500 p-4 text-center">
            Modelo sem dados serializáveis.
          </div>

          <template v-for="row in visibleRows" :key="row.path">
            <div
              v-if="row.kind === 'more'"
              :style="{ paddingLeft: `${row.depth * 14 + 20}px` }"
              class="py-1"
            >
              <button
                type="button"
                class="px-2 py-0.5 text-[11px] rounded bg-gray-700 hover:bg-gray-600 text-blue-300"
                @click="showMoreArrayItems(row.parentPath)"
              >
                Carregar mais ({{ row.remaining }} restantes)...
              </button>
            </div>

            <div
              v-else
              :data-model-path="row.path"
              :style="{ paddingLeft: `${row.depth * 14 + 4}px` }"
              :class="[
                'flex items-center justify-between gap-2 py-1 pr-2 rounded group',
                highlightedPath === row.path
                  ? 'bg-blue-800/50 ring-1 ring-blue-500'
                  : 'hover:bg-gray-800/80',
              ]"
            >
              <div class="flex items-center gap-1.5 min-w-0 flex-1">
                <button
                  v-if="row.isContainer && row.childCount > 0"
                  type="button"
                  class="w-4 h-4 flex items-center justify-center text-[10px] text-gray-400 hover:text-white shrink-0 transition-transform"
                  :class="{ 'rotate-90': row.isExpanded }"
                  @click="togglePath(row.path)"
                >
                  ▶
                </button>
                <span v-else class="w-4 h-4 shrink-0 inline-block"></span>

                <span class="text-purple-300 shrink-0">{{ row.key }}:</span>

                <span v-if="row.isContainer" class="text-gray-400 truncate">
                  {{ row.isArray ? `Array(${row.childCount})` : `Object(${row.childCount})` }}
                </span>

                <template v-else-if="editingPath === row.path">
                  <input
                    v-model="editDraft"
                    type="text"
                    :aria-label="`Editar ${row.path}`"
                    class="flex-1 min-w-[100px] bg-gray-900 text-gray-100 px-1.5 py-0.5 rounded border border-blue-500 focus:outline-none"
                    @keydown.enter="submitModelEdit(row)"
                    @keydown.escape="cancelEditing"
                  />
                  <button
                    type="button"
                    class="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white"
                    @click="submitModelEdit(row)"
                  >
                    Salvar
                  </button>
                  <button
                    type="button"
                    class="px-1.5 py-0.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-300"
                    @click="cancelEditing"
                  >
                    Cancelar
                  </button>
                </template>

                <span
                  v-else
                  class="text-green-400 truncate"
                  :title="formatLeafValue(row.value)"
                >
                  {{ formatLeafValue(row.value) }}
                </span>

                <span
                  v-if="rowStatus[row.path]"
                  :class="[
                    'text-[11px] shrink-0',
                    rowStatus[row.path].state === 'saved'
                      ? 'text-green-400'
                      : rowStatus[row.path].state === 'error'
                      ? 'text-red-400'
                      : 'text-yellow-400',
                  ]"
                >
                  {{ rowStatus[row.path].message }}
                </span>
              </div>

              <div class="flex items-center gap-1 shrink-0">
                <button
                  v-if="selectedModel.isEditable && !row.isContainer && editingPath !== row.path"
                  type="button"
                  class="px-1.5 py-0.5 text-[11px] rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
                  @click="startEditing(row)"
                >
                  Editar
                </button>
                <button
                  type="button"
                  class="px-1.5 py-0.5 text-[11px] rounded bg-gray-700 hover:bg-gray-600 text-cyan-300"
                  title="Buscar controles vinculados a este caminho"
                  @click="triggerFindControls(row.path)"
                >
                  Buscar controles
                  <span v-if="boundCountByPath.get(row.path)" class="ml-0.5 text-amber-300">
                    ({{ boundCountByPath.get(row.path) }})
                  </span>
                </button>
              </div>
            </div>
          </template>
        </div>
      </section>
    </div>
  </div>
</template>
