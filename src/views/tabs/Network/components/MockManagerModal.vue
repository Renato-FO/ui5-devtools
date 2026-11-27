<script setup>
import { ref, watch, onMounted } from "vue";
import {
  createDefaultRule,
  validateMockRule,
  getRules,
  saveRule,
  deleteRule,
  toggleRule,
  getGlobalEnabled,
  setGlobalEnabled,
} from "@/utils/mockStorage.js";
import { syncMockRulesToTab } from "@/utils/pageBridge.js";

const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  prefillRequest: {
    type: Object,
    default: null,
  },
  tabId: {
    type: Number,
    default: null,
  },
});

const emit = defineEmits(["close", "rules-updated"]);

const rules = ref([]);
const globalEnabled = ref(true);
const draft = ref(createDefaultRule());
const editingId = ref(null);
const validationErrors = ref([]);
const syncStatus = ref("");

async function loadState() {
  rules.value = await getRules();
  globalEnabled.value = await getGlobalEnabled();
}

onMounted(() => {
  loadState();
});

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      loadState();
      validationErrors.value = [];
      syncStatus.value = "";
    }
  }
);

async function syncToPage(nextRules, enabled) {
  try {
    await syncMockRulesToTab(props.tabId, nextRules, { enabled });
  } catch {
    // ignore in tests without scripting mock
  }
  emit("rules-updated", { rules: nextRules, enabled });
}

function fillFromSelected() {
  const req = props.prefillRequest;
  if (!req) return;
  editingId.value = null;
  draft.value = createDefaultRule({
    name: req.name || req.url || "Mock Rule",
    urlPattern: req.url || req.resolvedUrl || "",
    matchType: "substring",
    method: req.method || "ALL",
    status: req.status >= 100 && req.status <= 599 ? req.status : 200,
    headers:
      Array.isArray(req.responseHeaders) && req.responseHeaders.length > 0
        ? req.responseHeaders.map((h) => ({ name: h.name, value: h.value }))
        : [{ name: "content-type", value: "application/json" }],
    body:
      typeof req.responseBodyRaw === "string"
        ? req.responseBodyRaw
        : req.responseBodyJson != null
          ? JSON.stringify(req.responseBodyJson, null, 2)
          : "{}",
  });
  validationErrors.value = [];
}

function resetDraft() {
  editingId.value = null;
  draft.value = createDefaultRule();
  validationErrors.value = [];
}

async function handleSave() {
  const check = validateMockRule(draft.value);
  if (!check.valid) {
    validationErrors.value = check.errors;
    return;
  }
  validationErrors.value = [];

  await saveRule(draft.value);
  const updated = await getRules();
  rules.value = updated;
  await syncToPage(updated, globalEnabled.value);
  syncStatus.value = "Regra salva e sincronizada.";
  resetDraft();
}

function handleEdit(rule) {
  editingId.value = rule.id;
  draft.value = createDefaultRule({
    ...rule,
    headers: (rule.headers || []).map((h) => ({ name: h.name, value: h.value })),
  });
  validationErrors.value = [];
}

async function handleToggle(rule) {
  await toggleRule(rule.id);
  const updated = await getRules();
  rules.value = updated;
  await syncToPage(updated, globalEnabled.value);
}

async function handleDelete(id) {
  const updated = await deleteRule(id);
  rules.value = updated;
  if (editingId.value === id) {
    resetDraft();
  }
  await syncToPage(updated, globalEnabled.value);
}

async function handleGlobalToggle() {
  const next = await setGlobalEnabled(!globalEnabled.value);
  globalEnabled.value = next;
  await syncToPage(rules.value, next);
}
</script>

<template>
  <div
    v-if="open"
    @keydown.esc="emit('close')"
    class="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
  >
    <div
      class="bg-gray-900 border border-gray-700 rounded-lg shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col text-gray-200"
    >
      <div
        class="flex items-center justify-between px-4 py-3 border-b border-gray-700 bg-gray-800 rounded-t-lg"
      >
        <div class="flex items-center gap-3">
          <h2 class="text-sm font-bold text-white">Gerenciador de Mocks Locais</h2>
          <button
            type="button"
            @click="handleGlobalToggle"
            :class="[
              'px-2.5 py-0.5 text-xs rounded-full font-semibold',
              globalEnabled
                ? 'bg-green-700 text-white'
                : 'bg-gray-700 text-gray-300',
            ]"
          >
            {{ globalEnabled ? "Global: Ativo" : "Global: Pausado" }}
          </button>
        </div>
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

      <div class="flex-1 overflow-y-auto p-4 space-y-4 font-mono text-xs">
        <div class="p-3 bg-gray-800/50 border border-gray-700 rounded space-y-3">
          <div class="flex items-center justify-between">
            <span class="font-bold text-white">
              {{ editingId ? "Editar Regra de Mock" : "Nova Regra de Mock" }}
            </span>
            <button
              type="button"
              @click="fillFromSelected"
              :disabled="!prefillRequest"
              class="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded"
            >
              Usar Selecionada
            </button>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
            <input
              v-model="draft.urlPattern"
              type="text"
              placeholder="Padrão de URL (ex: EmployeeSet)"
              aria-label="Padrão de URL"
              class="px-2.5 py-1.5 bg-gray-900 text-white border border-gray-600 rounded"
            />
            <input
              v-model="draft.name"
              type="text"
              placeholder="Nome da regra (opcional)"
              aria-label="Nome da regra"
              class="px-2.5 py-1.5 bg-gray-900 text-white border border-gray-600 rounded"
            />
          </div>

          <div class="grid grid-cols-2 md:grid-cols-4 gap-2">
            <select
              v-model="draft.matchType"
              aria-label="Tipo de correspondência"
              class="px-2 py-1.5 bg-gray-900 text-white border border-gray-600 rounded"
            >
              <option value="substring">substring</option>
              <option value="exact">exact</option>
              <option value="regex">regex</option>
            </select>

            <select
              v-model="draft.method"
              aria-label="Método"
              class="px-2 py-1.5 bg-gray-900 text-white border border-gray-600 rounded"
            >
              <option value="ALL">ALL</option>
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="PUT">PUT</option>
              <option value="PATCH">PATCH</option>
              <option value="MERGE">MERGE</option>
              <option value="DELETE">DELETE</option>
            </select>

            <input
              v-model.number="draft.status"
              type="number"
              min="100"
              max="599"
              placeholder="Status (200)"
              aria-label="Status HTTP"
              class="px-2 py-1.5 bg-gray-900 text-white border border-gray-600 rounded"
            />

            <input
              v-model.number="draft.delayMs"
              type="number"
              min="0"
              placeholder="Delay ms (0)"
              aria-label="Delay ms"
              class="px-2 py-1.5 bg-gray-900 text-white border border-gray-600 rounded"
            />
          </div>

          <label class="flex items-center gap-1.5 cursor-pointer">
            <input v-model="draft.matchBatchSubRequests" type="checkbox" />
            <span>Aplicar também em sub-requisições $batch</span>
          </label>

          <textarea
            v-model="draft.body"
            rows="4"
            placeholder="Corpo da resposta mockada (JSON / texto)..."
            aria-label="Corpo da resposta mockada"
            class="w-full p-2 bg-gray-900 text-green-300 border border-gray-600 rounded"
          />

          <div
            v-if="validationErrors.length > 0"
            class="p-2 bg-red-900/40 border border-red-700 text-red-200 rounded space-y-0.5"
          >
            <div v-for="(err, idx) in validationErrors" :key="idx">
              • {{ err }}
            </div>
          </div>

          <div class="flex items-center justify-between">
            <span class="text-green-400">{{ syncStatus }}</span>
            <div class="flex items-center gap-2">
              <button
                v-if="editingId"
                type="button"
                @click="resetDraft"
                class="px-3 py-1 bg-gray-700 hover:bg-gray-600 text-white rounded"
              >
                Cancelar
              </button>
              <button
                type="button"
                @click="handleSave"
                class="px-4 py-1.5 bg-green-600 hover:bg-green-500 text-white font-semibold rounded"
              >
                Salvar
              </button>
            </div>
          </div>
        </div>

        <div class="space-y-2">
          <h3 class="font-bold text-gray-300">
            Regras Configuradas ({{ rules.length }})
          </h3>
          <div v-if="rules.length === 0" class="text-gray-500 p-2">
            Nenhuma regra de mock configurada.
          </div>
          <div
            v-for="rule in rules"
            :key="rule.id"
            class="flex items-center justify-between gap-2 p-2.5 bg-gray-800/40 border border-gray-700 rounded"
          >
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <span class="px-1.5 py-0.5 bg-blue-900 text-blue-200 rounded font-bold">
                  {{ rule.method }}
                </span>
                <span class="px-1.5 py-0.5 bg-gray-700 text-gray-200 rounded">
                  {{ rule.status }}
                </span>
                <span class="font-bold text-white truncate">{{ rule.name }}</span>
                <span
                  :class="[
                    'text-[10px] px-1.5 py-0.5 rounded',
                    rule.enabled
                      ? 'bg-green-900 text-green-300'
                      : 'bg-gray-700 text-gray-400',
                  ]"
                >
                  {{ rule.enabled ? "Ativa" : "Inativa" }}
                </span>
              </div>
              <div class="text-gray-400 truncate mt-1">
                [{{ rule.matchType }}] {{ rule.urlPattern }}
              </div>
            </div>

            <div class="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                @click="handleToggle(rule)"
                class="px-2 py-1 bg-gray-700 hover:bg-gray-600 text-white rounded"
              >
                {{ rule.enabled ? "Desativar" : "Ativar" }}
              </button>
              <button
                type="button"
                @click="handleEdit(rule)"
                class="px-2 py-1 bg-blue-700 hover:bg-blue-600 text-white rounded"
              >
                Editar
              </button>
              <button
                type="button"
                @click="handleDelete(rule.id)"
                class="px-2 py-1 bg-red-700 hover:bg-red-600 text-white rounded"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
