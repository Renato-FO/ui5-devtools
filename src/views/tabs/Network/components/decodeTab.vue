<script setup>
import { ref, computed, watch } from "vue";
import {
  parseODataUrl,
  buildODataUrl,
  parseFilterExpression,
  serializeFilterAst,
  safeDecodeURIComponent,
} from "@/utils/odataUrl.js";
import { inferServiceRoot } from "@/utils/requestNormalizer.js";

const SYSTEM_KEYS = [
  "$select",
  "$expand",
  "$orderby",
  "$top",
  "$skip",
  "$count",
  "$inlinecount",
  "$format",
];

const props = defineProps({
  selectedRequest: {
    type: Object,
    default: null,
  },
  metadata: {
    type: Object,
    default: null,
  },
});

const emit = defineEmits(["send-to-replay", "open-metadata"]);

const basePath = ref("");
const hashPart = ref("");
const queryParams = ref([]);
const systemOptions = ref({
  $select: "",
  $expand: "",
  $orderby: "",
  $top: "",
  $skip: "",
  $count: "",
  $inlinecount: "",
  $format: "",
  $search: "",
});
const filterRaw = ref("");
const filterAst = ref(null);
const filterParseError = ref(null);

const newFilter = ref({ key: "", op: "eq", value: "" });
const newParam = ref({ key: "", value: "" });
const copied = ref(false);

function syncSystemOptionsFromParams() {
  const next = {
    $select: "",
    $expand: "",
    $orderby: "",
    $top: "",
    $skip: "",
    $count: "",
    $inlinecount: "",
    $format: "",
    $search: "",
  };
  let foundFilter = "";
  for (const p of queryParams.value) {
    if (p.key === "$filter") {
      foundFilter = p.value ?? "";
    } else if (Object.hasOwn(next, p.key)) {
      next[p.key] = p.value ?? "";
    }
  }
  systemOptions.value = next;
  filterRaw.value = foundFilter;
  reparseFilter(foundFilter);
}

function reparseFilter(expr) {
  const trimmed = String(expr ?? "").trim();
  if (!trimmed) {
    filterAst.value = null;
    filterParseError.value = null;
    return;
  }
  try {
    filterAst.value = parseFilterExpression(trimmed);
    filterParseError.value = null;
  } catch (err) {
    filterAst.value = null;
    filterParseError.value = err?.message || String(err);
  }
}

function loadFromRequest(req) {
  if (!req || !req.url) {
    basePath.value = "";
    hashPart.value = "";
    queryParams.value = [];
    syncSystemOptionsFromParams();
    return;
  }
  const baseUrl =
    req.serviceRoot || inferServiceRoot(req.resolvedUrl || req.url) || "";
  const parsed = parseODataUrl(req.url, baseUrl);
  basePath.value = parsed.basePath || req.url.split("?")[0] || "";
  hashPart.value = parsed.hash || "";
  queryParams.value = (parsed.queryParams || []).map((p, idx) => ({
    id: p.id || `qp_${idx}_${Date.now()}`,
    key: p.key,
    value: p.value,
  }));
  syncSystemOptionsFromParams();
}

watch(
  () => [props.selectedRequest?.id, props.selectedRequest?.url],
  () => {
    loadFromRequest(props.selectedRequest);
  },
  { immediate: true }
);

const builtUrl = computed(() => {
  if (!basePath.value && queryParams.value.length === 0) return "";
  return buildODataUrl({
    basePath: basePath.value,
    hash: hashPart.value,
    queryParams: queryParams.value.filter((p) => p.key && p.key.trim() !== ""),
  });
});

const safeDecodedUrl = computed(() => safeDecodeURIComponent(builtUrl.value));

function flattenFilterClauses(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (node.type === "LogicalExpression") {
    flattenFilterClauses(node.left, out);
    flattenFilterClauses(node.right, out);
    return out;
  }
  if (node.type === "Group") {
    return flattenFilterClauses(node.expression, out);
  }
  try {
    out.push(serializeFilterAst(node));
  } catch {
    // ignore unserializable partial node
  }
  return out;
}

const filterClauses = computed(() =>
  filterAst.value ? flattenFilterClauses(filterAst.value, []) : []
);

function removeQueryParam(id) {
  const target = queryParams.value.find((p) => p.id === id);
  queryParams.value = queryParams.value.filter((p) => p.id !== id);
  if (target) {
    if (target.key === "$filter") {
      filterRaw.value = "";
      filterAst.value = null;
      filterParseError.value = null;
    } else if (Object.hasOwn(systemOptions.value, target.key)) {
      systemOptions.value[target.key] = "";
    }
  }
}

function addQueryParam() {
  const k = newParam.value.key.trim();
  if (!k) return;
  const v = newParam.value.value;
  queryParams.value.push({
    id: `qp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    key: k,
    value: v,
  });
  if (Object.hasOwn(systemOptions.value, k)) {
    systemOptions.value[k] = v;
  } else if (k === "$filter") {
    filterRaw.value = v;
    reparseFilter(v);
  }
  newParam.value = { key: "", value: "" };
}

function updateSystemOption(key, val) {
  systemOptions.value[key] = val;
  const existing = queryParams.value.find((p) => p.key === key);
  const strVal = String(val ?? "");
  if (strVal.trim() === "") {
    if (existing) {
      queryParams.value = queryParams.value.filter((p) => p.id !== existing.id);
    }
  } else if (existing) {
    existing.value = strVal;
  } else {
    queryParams.value.push({
      id: `qp_${Date.now()}_${key}`,
      key,
      value: strVal,
    });
  }
}

function onFilterRawInput(val) {
  filterRaw.value = val;
  reparseFilter(val);
  const existing = queryParams.value.find((p) => p.key === "$filter");
  if (val.trim() === "") {
    if (existing) {
      queryParams.value = queryParams.value.filter((p) => p.id !== existing.id);
    }
  } else if (existing) {
    existing.value = val;
  } else {
    queryParams.value.unshift({
      id: `qp_${Date.now()}_filter`,
      key: "$filter",
      value: val,
    });
  }
}

function formatFilterLiteral(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "''";
  if (
    /^'.*'$/.test(trimmed) ||
    /^-?\d+(\.\d+)?$/.test(trimmed) ||
    /^(true|false|null)$/i.test(trimmed) ||
    /^(guid|datetime|datetimeoffset)'/i.test(trimmed)
  ) {
    return trimmed;
  }
  return `'${trimmed.replace(/'/g, "''")}'`;
}

function addFilter() {
  const key = newFilter.value.key.trim();
  const val = newFilter.value.value.trim();
  if (!key || !val) return;
  const op = newFilter.value.op || "eq";
  let clause = "";
  if (op === "contains" || op === "startswith" || op === "endswith") {
    clause = `${op}(${key},${formatFilterLiteral(val)})`;
  } else {
    clause = `${key} ${op} ${formatFilterLiteral(val)}`;
  }

  const nextExpr = filterRaw.value.trim()
    ? `${filterRaw.value.trim()} and ${clause}`
    : clause;
  onFilterRawInput(nextExpr);
  newFilter.value = { key: "", op: "eq", value: "" };
}

const matchedEntityType = computed(() => {
  const meta = props.metadata;
  if (!meta?.ok || !Array.isArray(meta.entitySets)) return null;
  const path = (basePath.value || props.selectedRequest?.url || "").split("?")[0];
  const segments = path.split("/").filter(Boolean);
  const lastSeg = (segments[segments.length - 1] || "").split("(")[0];
  const entitySet =
    meta.entitySets.find((es) => es.name === lastSeg) || meta.entitySets[0];
  if (!entitySet) return null;
  const entityType =
    meta.entityTypes?.find(
      (et) =>
        et.fullName === entitySet.entityType ||
        et.name === entitySet.entityTypeName
    ) || null;
  return entityType ? { entitySet, entityType } : null;
});

function appendSelectField(propName) {
  const current = systemOptions.value.$select
    ? systemOptions.value.$select.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  if (!current.includes(propName)) {
    current.push(propName);
    updateSystemOption("$select", current.join(","));
  }
}

function appendExpandField(navName) {
  const current = systemOptions.value.$expand
    ? systemOptions.value.$expand.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  if (!current.includes(navName)) {
    current.push(navName);
    updateSystemOption("$expand", current.join(","));
  }
}

async function copyDecodedUrl() {
  const text = safeDecodedUrl.value || builtUrl.value;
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
    // ignore
  }
}
</script>

<template>
  <div class="space-y-4 font-mono text-sm">
    <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-800">
      <h2 class="text-sm font-bold text-white">Decodificar URL OData</h2>
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          @click="copyDecodedUrl"
          class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded"
        >
          {{ copied ? "Copiado!" : "Copiar URL" }}
        </button>
        <button
          type="button"
          @click="emit('open-metadata')"
          class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded"
        >
          Consultar $metadata
        </button>
        <button
          type="button"
          @click="emit('send-to-replay', builtUrl)"
          class="px-2.5 py-1 text-xs bg-blue-600 hover:bg-blue-500 text-white rounded"
        >
          Enviar para Replay
        </button>
      </div>
    </div>

    <div>
      <h3 class="text-xs font-bold text-gray-300 mb-1">URL Decodificada</h3>
      <div class="p-2.5 bg-gray-900 border border-gray-800 rounded break-all text-green-400 text-xs">
        {{ safeDecodedUrl || "Nenhuma URL selecionada." }}
      </div>
    </div>

    <div>
      <h3 class="text-xs font-bold text-gray-300 mb-2">
        Parâmetros da Consulta ({{ queryParams.length }})
      </h3>
      <div v-if="queryParams.length > 0" class="space-y-2">
        <div
          v-for="param in queryParams"
          :key="param.id"
          class="flex items-center gap-2 bg-gray-800/50 p-1.5 rounded border border-gray-700/60"
        >
          <input
            type="text"
            v-model="param.key"
            @input="syncSystemOptionsFromParams"
            aria-label="Chave do parâmetro"
            class="w-1/3 p-1 text-xs bg-gray-900 text-blue-300 border border-gray-600 rounded focus:outline-none focus:border-blue-500"
          />
          <input
            type="text"
            v-model="param.value"
            @input="syncSystemOptionsFromParams"
            aria-label="Valor do parâmetro"
            class="w-2/3 p-1 text-xs bg-gray-900 text-white border border-gray-600 rounded focus:outline-none focus:border-blue-500"
          />
          <button
            type="button"
            @click="removeQueryParam(param.id)"
            title="Remover parâmetro"
            aria-label="Remover parâmetro"
            class="px-2 py-1 text-xs text-red-400 hover:text-red-200 hover:bg-red-900/40 rounded flex-shrink-0"
          >
            Remover
          </button>
        </div>
      </div>
      <div v-else class="text-xs text-gray-500">
        Nenhum parâmetro de consulta.
      </div>

      <div class="flex items-center gap-2 mt-2">
        <input
          v-model="newParam.key"
          type="text"
          placeholder="Novo parâmetro (ex: $top)"
          class="w-1/3 p-1 text-xs bg-gray-800 text-white border border-gray-600 rounded"
        />
        <input
          v-model="newParam.value"
          type="text"
          placeholder="Valor"
          class="w-2/3 p-1 text-xs bg-gray-800 text-white border border-gray-600 rounded"
        />
        <button
          type="button"
          @click="addQueryParam"
          class="px-2.5 py-1 text-xs bg-gray-700 hover:bg-gray-600 text-white rounded flex-shrink-0"
        >
          Adicionar
        </button>
      </div>
    </div>

    <div class="space-y-2 p-2.5 bg-gray-800/40 border border-gray-700 rounded">
      <div class="flex items-center justify-between">
        <h3 class="text-xs font-bold text-blue-300">Editor de $filter</h3>
        <span
          v-if="filterClauses.length > 0"
          class="text-[11px] text-gray-400"
        >
          {{ filterClauses.length }} cláusula(s)
        </span>
      </div>

      <textarea
        :value="filterRaw"
        @input="onFilterRawInput($event.target.value)"
        rows="2"
        placeholder="Expressão $filter (ex: Status eq 'Approved' and Days gt 2)"
        aria-label="Expressão $filter"
        class="w-full p-2 text-xs bg-gray-900 text-white border border-gray-600 rounded focus:outline-none focus:border-blue-500"
      />

      <div
        v-if="filterParseError"
        class="p-2 text-xs bg-red-900/40 border border-red-700 text-red-200 rounded"
      >
        Aviso de sintaxe $filter: {{ filterParseError }}
      </div>

      <div v-if="filterClauses.length > 0" class="flex flex-wrap gap-1.5">
        <span
          v-for="(clause, idx) in filterClauses"
          :key="`clause-${idx}`"
          class="px-2 py-0.5 text-[11px] bg-gray-900 border border-gray-700 text-green-300 rounded"
        >
          {{ clause }}
        </span>
      </div>

      <div class="flex items-center gap-2 pt-1">
        <input
          v-model="newFilter.key"
          type="text"
          placeholder="campo"
          class="w-1/3 p-1 text-xs bg-gray-900 text-white border border-gray-600 rounded"
        />
        <select
          v-model="newFilter.op"
          class="p-1 text-xs bg-gray-900 text-white border border-gray-600 rounded"
        >
          <option value="eq">eq</option>
          <option value="ne">ne</option>
          <option value="gt">gt</option>
          <option value="lt">lt</option>
          <option value="ge">ge</option>
          <option value="le">le</option>
          <option value="contains">contains</option>
          <option value="startswith">startswith</option>
          <option value="endswith">endswith</option>
        </select>
        <input
          v-model="newFilter.value"
          type="text"
          placeholder="valor"
          class="w-1/2 p-1 text-xs bg-gray-900 text-white border border-gray-600 rounded"
        />
        <button
          type="button"
          @click="addFilter"
          class="px-2.5 py-1 text-xs bg-green-700 hover:bg-green-600 text-white rounded flex-shrink-0"
        >
          + Filtro
        </button>
      </div>
    </div>

    <div class="space-y-2">
      <h3 class="text-xs font-bold text-gray-300">Opções de Sistema OData</h3>
      <div class="grid grid-cols-2 gap-2">
        <div
          v-for="sysKey in SYSTEM_KEYS"
          :key="sysKey"
          class="flex items-center gap-1.5"
        >
          <label class="text-[11px] text-purple-300 w-24 flex-shrink-0">
            {{ sysKey }}
          </label>
          <input
            :value="systemOptions[sysKey]"
            @input="updateSystemOption(sysKey, $event.target.value)"
            type="text"
            :placeholder="sysKey"
            class="flex-1 p-1 text-xs bg-gray-800 text-white border border-gray-600 rounded"
          />
        </div>
      </div>
    </div>

    <div
      v-if="matchedEntityType"
      class="p-2.5 bg-gray-800/40 border border-gray-700 rounded space-y-2"
    >
      <div class="text-xs font-bold text-teal-300">
        Assistente $metadata: {{ matchedEntityType.entitySet.name }}
      </div>
      <div v-if="matchedEntityType.entityType.properties?.length" class="space-y-1">
        <div class="text-[11px] text-gray-400">Propriedades (clique para adicionar ao $select / filtro):</div>
        <div class="flex flex-wrap gap-1">
          <button
            v-for="prop in matchedEntityType.entityType.properties"
            :key="prop.name"
            type="button"
            @click="appendSelectField(prop.name); newFilter.key = prop.name"
            class="px-2 py-0.5 text-[11px] bg-gray-900 hover:bg-teal-800 text-teal-200 border border-gray-700 rounded"
          >
            {{ prop.name }}
          </button>
        </div>
      </div>
      <div v-if="matchedEntityType.entityType.navigationProperties?.length" class="space-y-1">
        <div class="text-[11px] text-gray-400">Navegação (clique para adicionar ao $expand):</div>
        <div class="flex flex-wrap gap-1">
          <button
            v-for="nav in matchedEntityType.entityType.navigationProperties"
            :key="nav.name"
            type="button"
            @click="appendExpandField(nav.name)"
            class="px-2 py-0.5 text-[11px] bg-gray-900 hover:bg-purple-800 text-purple-200 border border-gray-700 rounded"
          >
            {{ nav.name }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
