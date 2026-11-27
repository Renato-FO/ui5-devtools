<script setup>
import { ref, computed, watch } from "vue";
import { executePageFetch } from "@/utils/pageBridge.js";
import { parseEdmxMetadata, buildSampleQuery } from "@/utils/metadataParser.js";

const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  serviceRoots: {
    type: Array,
    default: () => [],
  },
  initialServiceRoot: {
    type: String,
    default: "",
  },
  cachedMetadata: {
    type: Object,
    default: null,
  },
  tabId: {
    type: Number,
    default: null,
  },
});

const emit = defineEmits(["close", "metadata-loaded", "insert-query"]);

const serviceRootInput = ref("");
const xmlInput = ref("");
const searchFilter = ref("");
const parsedMeta = ref(null);
const selectedEntitySetName = ref("");
const generatedQuery = ref("");
const isLoading = ref(false);
const errorMessage = ref("");

watch(
  () => [props.open, props.initialServiceRoot, props.cachedMetadata],
  ([isOpen]) => {
    if (!isOpen) return;
    errorMessage.value = "";
    if (!serviceRootInput.value) {
      serviceRootInput.value =
        props.initialServiceRoot || props.serviceRoots[0] || "";
    } else if (props.initialServiceRoot) {
      serviceRootInput.value = props.initialServiceRoot;
    }
    if (props.cachedMetadata?.ok) {
      parsedMeta.value = props.cachedMetadata;
      if (
        !selectedEntitySetName.value &&
        props.cachedMetadata.entitySets?.length > 0
      ) {
        selectEntitySet(props.cachedMetadata.entitySets[0].name);
      }
    }
  },
  { immediate: true }
);

function selectEntitySet(name) {
  selectedEntitySetName.value = name;
  if (!parsedMeta.value?.ok) return;
  generatedQuery.value = buildSampleQuery(name, parsedMeta.value, {
    serviceRoot: serviceRootInput.value.trim(),
    top: 20,
    count: true,
  });
}

function applyParsedMetadata(meta) {
  if (!meta?.ok) {
    errorMessage.value = meta?.error || "Falha ao analisar XML do $metadata.";
    return;
  }
  errorMessage.value = "";
  parsedMeta.value = meta;
  emit("metadata-loaded", {
    serviceRoot: serviceRootInput.value.trim(),
    metadata: meta,
  });
  if (meta.entitySets?.length > 0) {
    selectEntitySet(meta.entitySets[0].name);
  }
}

async function fetchMetadataFromService() {
  const root = serviceRootInput.value.trim().replace(/\/+$/, "");
  if (!root) {
    errorMessage.value = "Informe a URL base (Service Root) do serviço OData.";
    return;
  }
  const metadataUrl = /\/\$metadata$/i.test(root) ? root : `${root}/$metadata`;
  isLoading.value = true;
  errorMessage.value = "";
  try {
    const res = await executePageFetch({
      tabId: props.tabId,
      url: metadataUrl,
      method: "GET",
      headers: [{ name: "Accept", value: "application/xml" }],
    });
    if (!res.ok && res.status >= 400) {
      errorMessage.value = `Erro HTTP ${res.status} ao carregar $metadata.`;
      return;
    }
    if (res.error && !res.body) {
      errorMessage.value = res.error;
      return;
    }
    xmlInput.value = res.body || "";
    applyParsedMetadata(parseEdmxMetadata(res.body));
  } catch (err) {
    errorMessage.value = err?.message || String(err);
  } finally {
    isLoading.value = false;
  }
}

function parseXmlInput() {
  applyParsedMetadata(parseEdmxMetadata(xmlInput.value));
}

function onFileUpload(event) {
  const file = event?.target?.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    xmlInput.value = String(reader.result || "");
    parseXmlInput();
  };
  reader.readAsText(file);
}

const filteredEntitySets = computed(() => {
  const list = parsedMeta.value?.entitySets || [];
  const q = searchFilter.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter(
    (es) =>
      es.name.toLowerCase().includes(q) ||
      (es.entityTypeName || "").toLowerCase().includes(q)
  );
});

const filteredFunctionImports = computed(() => {
  const list = parsedMeta.value?.functionImports || [];
  const q = searchFilter.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((fi) => fi.name.toLowerCase().includes(q));
});

const selectedEntitySet = computed(
  () =>
    parsedMeta.value?.entitySets?.find(
      (es) => es.name === selectedEntitySetName.value
    ) || null
);

const selectedEntityType = computed(() => {
  if (!selectedEntitySet.value || !parsedMeta.value?.entityTypes) return null;
  return (
    parsedMeta.value.entityTypes.find(
      (et) =>
        et.fullName === selectedEntitySet.value.entityType ||
        et.name === selectedEntitySet.value.entityTypeName
    ) || null
  );
});
</script>

<template>
  <div
    v-if="open"
    @keydown.esc="emit('close')"
    class="fixed inset-0 z-50 bg-black/70 flex items-center justify-end"
  >
    <div
      class="bg-gray-900 border-l border-gray-700 shadow-2xl w-full max-w-3xl h-full flex flex-col text-gray-200"
    >
      <div
        class="flex items-center justify-between px-4 py-3 border-b border-gray-700 bg-gray-800"
      >
        <h2 class="text-sm font-bold text-white">Inspetor de $metadata OData</h2>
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
        <div class="space-y-2 p-3 bg-gray-800/50 border border-gray-700 rounded">
          <div class="flex items-center gap-2">
            <input
              v-model="serviceRootInput"
              type="text"
              list="ui5-service-roots"
              placeholder="Service Root (ex: https://host/sap/opu/odata/sap/SVC)"
              class="flex-1 px-2.5 py-1.5 bg-gray-900 text-white border border-gray-600 rounded"
            />
            <datalist id="ui5-service-roots">
              <option v-for="root in serviceRoots" :key="root" :value="root" />
            </datalist>
            <button
              type="button"
              @click="fetchMetadataFromService"
              :disabled="isLoading"
              class="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded font-semibold"
            >
              {{ isLoading ? "Carregando..." : "Carregar" }}
            </button>
          </div>

          <div class="space-y-1.5">
            <textarea
              v-model="xmlInput"
              rows="3"
              placeholder="Ou cole o XML do $metadata (EDMX v2/v4)..."
              class="w-full p-2 bg-gray-900 text-white border border-gray-600 rounded"
            />
            <div class="flex items-center justify-between gap-2">
              <input
                type="file"
                accept=".xml,.edmx"
                @change="onFileUpload"
                class="text-[11px] text-gray-400"
              />
              <button
                type="button"
                @click="parseXmlInput"
                class="px-3 py-1 bg-teal-600 hover:bg-teal-500 text-white rounded"
              >
                Analisar
              </button>
            </div>
          </div>
        </div>

        <div
          v-if="errorMessage"
          class="p-2.5 bg-red-900/40 border border-red-700 text-red-200 rounded"
        >
          {{ errorMessage }}
        </div>

        <div v-if="parsedMeta?.ok" class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 bg-purple-900/60 text-purple-200 rounded">
                OData {{ parsedMeta.version }}
              </span>
              <span class="text-gray-400">{{ parsedMeta.namespace }}</span>
            </div>
            <input
              v-model="searchFilter"
              type="text"
              placeholder="Filtrar entidades / funções..."
              class="px-2.5 py-1 bg-gray-800 text-white border border-gray-600 rounded"
            />
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div class="space-y-2 border border-gray-800 rounded p-2 bg-gray-950/50">
              <div class="font-bold text-gray-300">
                EntitySets ({{ filteredEntitySets.length }})
              </div>
              <div class="space-y-1 max-h-60 overflow-y-auto">
                <button
                  v-for="es in filteredEntitySets"
                  :key="es.name"
                  type="button"
                  @click="selectEntitySet(es.name)"
                  :class="[
                    'w-full text-left px-2 py-1 rounded truncate',
                    selectedEntitySetName === es.name
                      ? 'bg-blue-600 text-white'
                      : 'hover:bg-gray-800 text-gray-300',
                  ]"
                >
                  {{ es.name }}
                </button>
              </div>

              <div v-if="filteredFunctionImports.length > 0" class="pt-2 border-t border-gray-800">
                <div class="font-bold text-gray-300 mb-1">
                  FunctionImports ({{ filteredFunctionImports.length }})
                </div>
                <div
                  v-for="fi in filteredFunctionImports"
                  :key="fi.name"
                  class="px-2 py-1 text-amber-300 truncate"
                >
                  {{ fi.httpMethod || "GET" }} {{ fi.name }}
                </div>
              </div>
            </div>

            <div class="md:col-span-2 space-y-3 border border-gray-800 rounded p-3 bg-gray-950/50">
              <template v-if="selectedEntitySet && selectedEntityType">
                <div class="flex items-center justify-between">
                  <div>
                    <div class="text-sm font-bold text-white">
                      {{ selectedEntitySet.name }}
                    </div>
                    <div class="text-[11px] text-gray-400">
                      Tipo: {{ selectedEntityType.fullName }}
                    </div>
                  </div>
                </div>

                <div v-if="selectedEntityType.keys?.length" class="flex flex-wrap gap-1">
                  <span class="text-gray-400 mr-1">Chaves:</span>
                  <span
                    v-for="k in selectedEntityType.keys"
                    :key="k"
                    class="px-1.5 py-0.5 bg-yellow-900/50 text-yellow-200 rounded"
                  >
                    KEY {{ k }}
                  </span>
                </div>

                <div>
                  <div class="font-bold text-gray-300 mb-1">
                    Propriedades ({{ selectedEntityType.properties?.length || 0 }})
                  </div>
                  <div class="max-h-40 overflow-y-auto space-y-1">
                    <div
                      v-for="prop in selectedEntityType.properties"
                      :key="prop.name"
                      class="flex items-center justify-between px-2 py-1 bg-gray-900 rounded"
                    >
                      <span class="text-green-300">{{ prop.name }}</span>
                      <span class="text-gray-400">
                        {{ prop.type }}
                        <template v-if="prop.label"> · {{ prop.label }}</template>
                      </span>
                    </div>
                  </div>
                </div>

                <div v-if="selectedEntityType.navigationProperties?.length">
                  <div class="font-bold text-gray-300 mb-1">Navegação</div>
                  <div class="flex flex-wrap gap-1">
                    <span
                      v-for="nav in selectedEntityType.navigationProperties"
                      :key="nav.name"
                      class="px-2 py-0.5 bg-purple-900/40 text-purple-200 rounded"
                    >
                      {{ nav.name }}
                    </span>
                  </div>
                </div>

                <div class="pt-2 border-t border-gray-800 space-y-2">
                  <div class="font-bold text-gray-300">Query de Exemplo</div>
                  <input
                    v-model="generatedQuery"
                    type="text"
                    aria-label="Query gerada"
                    class="w-full px-2 py-1.5 bg-gray-900 text-green-300 border border-gray-600 rounded"
                  />
                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      @click="emit('insert-query', { url: generatedQuery, target: 'decode' })"
                      class="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded"
                    >
                      Inserir no Decode
                    </button>
                    <button
                      type="button"
                      @click="emit('insert-query', { url: generatedQuery, target: 'replay' })"
                      class="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded"
                    >
                      Inserir no Replay
                    </button>
                  </div>
                </div>
              </template>
              <div v-else class="text-gray-500">
                Selecione um EntitySet à esquerda para inspecionar propriedades e chaves.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
