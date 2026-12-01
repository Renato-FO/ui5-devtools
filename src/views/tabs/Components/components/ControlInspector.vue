<script setup>
import { ref, computed, watch } from "vue";
import { coercePropertyValue, normalizeUi5Type, inferUi5Type } from "@/utils/valueCoercion.js";

const props = defineProps({
  control: {
    type: Object,
    default: null,
  },
});

const emit = defineEmits([
  "update-property",
  "update-binding",
  "inspect-in-model",
  "find-sharing-controls",
  "highlight",
]);

const propDrafts = ref({});
const propStatus = ref({});
const bindingDrafts = ref({});
const bindingStatus = ref({});
const undoStack = ref([]);

function formatDraftValue(val) {
  if (val === undefined || val === null) return "";
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "object") {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

const normalizedProperties = computed(() => {
  const ctrl = props.control;
  if (!ctrl) return [];
  if (Array.isArray(ctrl.properties) && ctrl.properties.length > 0) {
    return ctrl.properties.map((p) => ({
      name: p.name,
      type: p.type || inferUi5Type(p.value),
      value: p.value,
      bound: Boolean(p.bound),
      editable: p.editable !== false,
    }));
  }
  if (ctrl.properties && typeof ctrl.properties === "object" && !Array.isArray(ctrl.properties)) {
    return Object.entries(ctrl.properties).map(([name, val]) => {
      const isObjMeta =
        val && typeof val === "object" && Object.prototype.hasOwnProperty.call(val, "value");
      const rawVal = isObjMeta ? val.value : val;
      return {
        name,
        type: (isObjMeta && val.type) || inferUi5Type(rawVal),
        value: rawVal,
        bound: isObjMeta ? Boolean(val.bound) : false,
        editable: isObjMeta ? val.editable !== false : true,
      };
    });
  }
  const fallback = [];
  if (ctrl.enabled !== null && ctrl.enabled !== undefined) {
    fallback.push({
      name: "enabled",
      type: "boolean",
      value: ctrl.enabled,
      bound: false,
      editable: true,
    });
  }
  if (ctrl.visible !== null && ctrl.visible !== undefined) {
    fallback.push({
      name: "visible",
      type: "boolean",
      value: ctrl.visible,
      bound: false,
      editable: true,
    });
  }
  return fallback;
});

const bindingsList = computed(() => {
  return Array.isArray(props.control?.bindings) ? props.control.bindings : [];
});

function resetDrafts(ctrl) {
  const nextPropDrafts = {};
  const nextBindingDrafts = {};
  if (ctrl) {
    for (const p of normalizedProperties.value) {
      nextPropDrafts[p.name] = formatDraftValue(p.value);
    }
    for (const b of bindingsList.value) {
      nextBindingDrafts[b.property] = formatDraftValue(b.value);
    }
  }
  propDrafts.value = nextPropDrafts;
  bindingDrafts.value = nextBindingDrafts;
  propStatus.value = {};
  bindingStatus.value = {};
}

watch(
  () => props.control,
  (next, prev) => {
    if (next?.id !== prev?.id) {
      undoStack.value = [];
    }
    resetDrafts(next);
  },
  { immediate: true }
);

function isBooleanProp(prop) {
  return normalizeUi5Type(prop.type) === "boolean";
}

function submitPropertyEdit(prop) {
  if (!props.control) return;
  const raw = propDrafts.value[prop.name] ?? "";
  const coerced = coercePropertyValue(raw, prop.type || "string");
  if (!coerced.ok) {
    propStatus.value = {
      ...propStatus.value,
      [prop.name]: { state: "error", message: coerced.error || "Valor inválido." },
    };
    return;
  }

  propStatus.value = {
    ...propStatus.value,
    [prop.name]: { state: "saving", message: "Salvando..." },
  };

  const previousValue = prop.value;
  const targetControlId = props.control.id;
  const targetFramePath = Array.isArray(props.control.framePath) ? props.control.framePath : [];
  emit("update-property", {
    controlId: targetControlId,
    propertyName: prop.name,
    value: coerced.value,
    framePath: targetFramePath,
    done: (res) => {
      if (res && res.ok) {
        undoStack.value.push({
          kind: "property",
          controlId: targetControlId,
          propertyName: prop.name,
          previousValue,
          framePath: targetFramePath,
        });
        if (res.appliedValue !== undefined) {
          propDrafts.value = {
            ...propDrafts.value,
            [prop.name]: formatDraftValue(res.appliedValue),
          };
        }
        propStatus.value = {
          ...propStatus.value,
          [prop.name]: { state: "saved", message: "✓ Atualizado" },
        };
      } else {
        propStatus.value = {
          ...propStatus.value,
          [prop.name]: {
            state: "error",
            message: res?.error || "Falha ao atualizar propriedade.",
          },
        };
      }
    },
  });
}

function isBindingEditable(binding) {
  if (!binding) return false;
  if (binding.editable === false) return false;
  if (binding.isComposite) return false;
  if (binding.mode === "OneTime") return false;
  if ((binding.modelType || "").includes("ResourceModel")) return false;
  if (typeof binding.value === "string" && binding.value.startsWith("[ListBinding")) {
    return false;
  }
  return true;
}

function submitBindingEdit(binding) {
  if (!props.control || !isBindingEditable(binding)) return;
  const raw = bindingDrafts.value[binding.property] ?? "";
  const hasExplicitType =
    binding.valueType !== undefined &&
    binding.valueType !== null &&
    String(binding.valueType).trim() !== "";
  const targetType = hasExplicitType
    ? binding.valueType
    : binding.value == null
    ? "any"
    : inferUi5Type(binding.value);
  const coerced = coercePropertyValue(raw, targetType);
  if (!coerced.ok) {
    bindingStatus.value = {
      ...bindingStatus.value,
      [binding.property]: { state: "error", message: coerced.error || "Valor inválido." },
    };
    return;
  }

  bindingStatus.value = {
    ...bindingStatus.value,
    [binding.property]: { state: "saving", message: "Salvando..." },
  };

  const previousValue = binding.value;
  const targetControlId = props.control.id;
  const targetFramePath = Array.isArray(props.control.framePath) ? props.control.framePath : [];
  emit("update-binding", {
    controlId: targetControlId,
    propertyName: binding.property,
    value: coerced.value,
    framePath: targetFramePath,
    done: (res) => {
      if (res && res.ok) {
        undoStack.value.push({
          kind: "binding",
          controlId: targetControlId,
          propertyName: binding.property,
          previousValue,
          framePath: targetFramePath,
        });
        if (res.appliedValue !== undefined) {
          bindingDrafts.value = {
            ...bindingDrafts.value,
            [binding.property]: formatDraftValue(res.appliedValue),
          };
        }
        bindingStatus.value = {
          ...bindingStatus.value,
          [binding.property]: { state: "saved", message: "✓ Atualizado" },
        };
      } else {
        bindingStatus.value = {
          ...bindingStatus.value,
          [binding.property]: {
            state: "error",
            message: res?.error || "Falha ao atualizar binding.",
          },
        };
      }
    },
  });
}

function findEditableBinding(propertyName) {
  return bindingsList.value.find(
    (b) => b.property === propertyName && isBindingEditable(b)
  );
}

const hasPendingChanges = computed(() => {
  const propChanged = normalizedProperties.value.some(
    (p) => (propDrafts.value[p.name] ?? "") !== formatDraftValue(p.value)
  );
  const bindingChanged = bindingsList.value.some(
    (b) => (bindingDrafts.value[b.property] ?? "") !== formatDraftValue(b.value)
  );
  return propChanged || bindingChanged;
});

function applyAllChanges() {
  const handledBindings = new Set();
  for (const b of bindingsList.value) {
    if ((bindingDrafts.value[b.property] ?? "") !== formatDraftValue(b.value)) {
      handledBindings.add(b.property);
      submitBindingEdit(b);
    }
  }
  for (const p of normalizedProperties.value) {
    const draft = propDrafts.value[p.name] ?? "";
    if (draft === formatDraftValue(p.value) || handledBindings.has(p.name)) continue;
    const binding = p.bound ? findEditableBinding(p.name) : null;
    if (binding) {
      bindingDrafts.value = { ...bindingDrafts.value, [binding.property]: draft };
      submitBindingEdit(binding);
    } else {
      submitPropertyEdit(p);
    }
  }
}

const canUndo = computed(
  () => hasPendingChanges.value || undoStack.value.length > 0
);

function discardAllChanges() {
  if (hasPendingChanges.value) {
    resetDrafts(props.control);
    return;
  }
  const last = undoStack.value.pop();
  if (!last) return;
  const eventName = last.kind === "binding" ? "update-binding" : "update-property";
  emit(eventName, {
    controlId: last.controlId,
    propertyName: last.propertyName,
    value: last.previousValue,
    framePath: last.framePath,
    done: () => {},
  });
}

function getBindingTargetModel(binding, part) {
  const raw = part ? part.model : binding.model;
  if (!raw || raw === "(Default)" || raw === "undefined") return "";
  return raw;
}

function getBindingTargetPath(binding, part) {
  if (part) {
    return part.resolvedPath && part.resolvedPath !== "N/A" ? part.resolvedPath : part.path;
  }
  if (binding.resolvedPath && binding.resolvedPath !== "N/A") {
    return binding.resolvedPath;
  }
  return binding.path;
}
</script>

<template>
  <div v-if="!control" class="flex items-center justify-center h-full text-gray-500 text-sm p-6 text-center">
    Selecione um componente na árvore para inspecionar e editar suas propriedades e bindings.
  </div>

  <div v-else class="space-y-5 text-sm">
    <div class="flex items-start justify-between gap-3 border-b border-gray-700 pb-3">
      <div class="min-w-0">
        <h2 class="text-base font-bold text-white break-all">{{ control.name }}</h2>
        <div class="flex items-center flex-wrap gap-2 mt-1">
          <span class="text-xs font-mono text-gray-400 break-all">ID: {{ control.id }}</span>
          <span
            v-if="Array.isArray(control.framePath) && control.framePath.length > 0"
            class="px-1.5 py-0.5 text-[10px] rounded bg-gray-700 text-cyan-300 font-mono"
          >
            iframe[{{ control.framePath.join(".") }}]
          </span>
        </div>
      </div>

      <div class="flex items-center gap-2 shrink-0">
        <button
          type="button"
          data-action="apply-all"
          class="px-2.5 py-1 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
          :disabled="!hasPendingChanges"
          @click="applyAllChanges"
        >
          Aplicar alterações
        </button>
        <button
          type="button"
          data-action="discard-all"
          class="px-2.5 py-1 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-200 disabled:opacity-50"
          :disabled="!canUndo"
          @click="discardAllChanges"
        >
          Desfazer alterações
        </button>
        <button
          type="button"
          class="px-2.5 py-1 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
          @click="emit('highlight', control)"
        >
          Destacar
        </button>
      </div>
    </div>

    <div class="grid grid-cols-3 gap-2 p-2.5 rounded bg-gray-800/70 border border-gray-700/80 text-xs">
      <div class="col-span-3 sm:col-span-1">
        <span class="text-gray-400 block">Valor resumido</span>
        <span class="text-green-400 font-mono break-all">{{ control.value ?? "N/A" }}</span>
      </div>
      <div>
        <span class="text-gray-400 block">Ativado</span>
        <span :class="control.enabled ? 'text-green-400' : 'text-red-400'">
          {{ control.enabled ?? "N/A" }}
        </span>
      </div>
      <div>
        <span class="text-gray-400 block">Visível</span>
        <span :class="control.visible ? 'text-green-400' : 'text-red-400'">
          {{ control.visible ?? "N/A" }}
        </span>
      </div>
    </div>

    <section>
      <h3 class="font-bold text-gray-200 border-b border-gray-700 pb-1 mb-2.5">
        Propriedades ({{ normalizedProperties.length }})
      </h3>

      <div v-if="normalizedProperties.length === 0" class="text-gray-500 text-xs">
        Nenhuma propriedade disponível.
      </div>

      <div v-else class="space-y-2">
        <div
          v-for="prop in normalizedProperties"
          :key="prop.name"
          :data-prop-row="prop.name"
          class="p-2 rounded bg-gray-800/80 border border-gray-700/70"
        >
          <div class="flex items-center justify-between gap-2 mb-1.5">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="font-mono text-xs font-semibold text-purple-300">{{ prop.name }}</span>
              <span class="text-[10px] px-1.5 py-0 rounded bg-gray-700 text-gray-300 font-mono">
                {{ prop.type }}
              </span>
              <span
                v-if="prop.bound"
                class="text-[10px] px-1.5 py-0 rounded bg-blue-900/60 text-blue-300 border border-blue-700/50"
              >
                bound
              </span>
            </div>

            <span
              v-if="propStatus[prop.name]"
              :class="[
                'text-xs',
                propStatus[prop.name].state === 'saved'
                  ? 'text-green-400'
                  : propStatus[prop.name].state === 'error'
                  ? 'text-red-400'
                  : 'text-yellow-400',
              ]"
            >
              {{ propStatus[prop.name].message }}
            </span>
          </div>

          <div class="flex items-center gap-2">
            <select
              v-if="isBooleanProp(prop)"
              v-model="propDrafts[prop.name]"
              :aria-label="`Editar propriedade ${prop.name}`"
              class="flex-1 bg-gray-900 text-gray-100 text-xs font-mono px-2 py-1 rounded border border-gray-600 focus:outline-none focus:border-blue-500"
            >
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
            <input
              v-else
              v-model="propDrafts[prop.name]"
              type="text"
              :aria-label="`Editar propriedade ${prop.name}`"
              class="flex-1 bg-gray-900 text-gray-100 text-xs font-mono px-2 py-1 rounded border border-gray-600 focus:outline-none focus:border-blue-500"
              @keydown.enter="submitPropertyEdit(prop)"
            />
            <button
              type="button"
              class="px-2.5 py-1 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 shrink-0"
              :disabled="propStatus[prop.name]?.state === 'saving'"
              @click="submitPropertyEdit(prop)"
            >
              Aplicar
            </button>
          </div>
        </div>
      </div>
    </section>

    <section>
      <h3 class="font-bold text-gray-200 border-b border-gray-700 pb-1 mb-2.5">
        Bindings ({{ bindingsList.length }})
      </h3>

      <div v-if="bindingsList.length === 0" class="text-gray-500 text-xs">
        Nenhum binding encontrado.
      </div>

      <div v-else class="space-y-3">
        <div
          v-for="binding in bindingsList"
          :key="binding.property"
          :data-binding-row="binding.property"
          class="p-2.5 rounded bg-gray-800 border border-gray-700 space-y-2"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="font-semibold text-blue-400 font-mono">{{ binding.property }}</span>
              <span
                v-if="binding.isComposite"
                class="text-[10px] px-1.5 py-0 rounded bg-purple-900/60 text-purple-200"
              >
                Composto
              </span>
            </div>
            <span class="text-xs font-mono text-gray-400">{{ binding.mode }}</span>
          </div>

          <div class="grid grid-cols-1 gap-1 text-xs font-mono">
            <div class="flex justify-between gap-2">
              <span class="text-gray-400">Model:</span>
              <span class="text-yellow-400 break-all">{{ binding.model }}</span>
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-gray-400">Path:</span>
              <span class="text-yellow-400 break-all">{{ binding.path }}</span>
            </div>
            <div v-if="binding.contextPath" class="flex justify-between gap-2">
              <span class="text-gray-400">Context:</span>
              <span class="text-cyan-300 break-all">{{ binding.contextPath }}</span>
            </div>
            <div v-if="binding.resolvedPath" class="flex justify-between gap-2">
              <span class="text-gray-400">Resolved Path:</span>
              <span class="text-green-300 break-all">{{ binding.resolvedPath }}</span>
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-gray-400">Value:</span>
              <span class="text-green-400 whitespace-pre-wrap break-all">
                {{ formatDraftValue(binding.value) || "—" }}
              </span>
            </div>
          </div>

          <div
            v-if="Array.isArray(binding.parts) && binding.parts.length > 1"
            class="pl-2 border-l-2 border-gray-600 space-y-1.5 text-xs font-mono"
          >
            <div class="text-gray-400 text-[11px]">Partes do binding:</div>
            <div
              v-for="(part, pIdx) in binding.parts"
              :key="pIdx"
              class="p-1.5 rounded bg-gray-900/60 flex items-center justify-between gap-2"
            >
              <div class="min-w-0">
                <span class="text-yellow-300">{{ part.model }}</span>
                <span class="text-gray-500"> &gt; </span>
                <span class="text-green-300 break-all">{{ part.resolvedPath || part.path }}</span>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  class="px-1.5 py-0.5 text-[11px] rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
                  @click="
                    emit('inspect-in-model', {
                      modelName: getBindingTargetModel(binding, part),
                      path: getBindingTargetPath(binding, part),
                    })
                  "
                >
                  Modelo
                </button>
                <button
                  type="button"
                  class="px-1.5 py-0.5 text-[11px] rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
                  @click="
                    emit('find-sharing-controls', {
                      modelName: getBindingTargetModel(binding, part),
                      path: getBindingTargetPath(binding, part),
                    })
                  "
                >
                  Controles
                </button>
              </div>
            </div>
          </div>

          <div v-if="isBindingEditable(binding)" class="pt-1 space-y-1">
            <div class="flex items-center gap-2">
              <input
                v-model="bindingDrafts[binding.property]"
                type="text"
                :aria-label="`Editar binding ${binding.property}`"
                class="flex-1 bg-gray-900 text-gray-100 text-xs font-mono px-2 py-1 rounded border border-gray-600 focus:outline-none focus:border-blue-500"
                @keydown.enter="submitBindingEdit(binding)"
              />
              <button
                type="button"
                class="px-2.5 py-1 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 shrink-0"
                :disabled="bindingStatus[binding.property]?.state === 'saving'"
                @click="submitBindingEdit(binding)"
              >
                Atualizar Binding
              </button>
            </div>
            <div
              v-if="bindingStatus[binding.property]"
              :class="[
                'text-xs',
                bindingStatus[binding.property].state === 'saved'
                  ? 'text-green-400'
                  : bindingStatus[binding.property].state === 'error'
                  ? 'text-red-400'
                  : 'text-yellow-400',
              ]"
            >
              {{ bindingStatus[binding.property].message }}
            </div>
          </div>
          <div v-else class="text-[11px] text-gray-400 italic">
            Edição direta indisponível para este tipo/modo de binding.
          </div>

          <div
            v-if="!binding.isComposite"
            class="flex flex-wrap items-center gap-2 pt-1 border-t border-gray-700/60"
          >
            <button
              type="button"
              class="px-2 py-1 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
              @click="
                emit('inspect-in-model', {
                  modelName: getBindingTargetModel(binding),
                  path: getBindingTargetPath(binding),
                })
              "
            >
              Inspecionar no Modelo
            </button>
            <button
              type="button"
              class="px-2 py-1 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
              @click="
                emit('find-sharing-controls', {
                  modelName: getBindingTargetModel(binding),
                  path: getBindingTargetPath(binding),
                })
              "
            >
              Controles com mesmo path
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
