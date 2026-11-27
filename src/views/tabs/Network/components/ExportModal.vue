<script setup>
import { ref, computed, watch } from "vue";
import { toCurl, toFetch } from "@/utils/codeExporter.js";

const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  targetRequest: {
    type: Object,
    default: null,
  },
});

const emit = defineEmits(["close"]);

const format = ref("curl-bash"); // 'curl-bash' | 'curl-powershell' | 'fetch'
const redactAuth = ref(true);
const baseUrl = ref("");
const copied = ref(false);

watch(
  () => [props.open, props.targetRequest?.id],
  ([isOpen]) => {
    if (!isOpen) return;
    copied.value = false;
    baseUrl.value = props.targetRequest?.serviceRoot || "";
  },
  { immediate: true }
);

const exportedCode = computed(() => {
  if (!props.targetRequest) return "";
  const opts = {
    redactAuth: redactAuth.value,
    baseUrl: baseUrl.value.trim() || undefined,
  };
  if (format.value === "curl-powershell") {
    return toCurl(props.targetRequest, { ...opts, shell: "powershell" });
  }
  if (format.value === "fetch") {
    return toFetch(props.targetRequest, opts);
  }
  return toCurl(props.targetRequest, { ...opts, shell: "bash" });
});

async function copyCode() {
  if (!exportedCode.value) return;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(exportedCode.value);
    } else {
      const ta = document.createElement("textarea");
      ta.value = exportedCode.value;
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
  <div
    v-if="open"
    @keydown.esc="emit('close')"
    class="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
  >
    <div
      class="bg-gray-900 border border-gray-700 rounded-lg shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col text-gray-200"
    >
      <div
        class="flex items-center justify-between px-4 py-3 border-b border-gray-700 bg-gray-800 rounded-t-lg"
      >
        <h2 class="text-sm font-bold text-white">Exportar Requisição</h2>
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

      <div class="p-4 space-y-3 font-mono text-xs overflow-y-auto">
        <div v-if="!targetRequest" class="text-gray-400 p-4 text-center">
          Selecione uma requisição para exportar.
        </div>

        <template v-else>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                @click="format = 'curl-bash'"
                :class="[
                  'px-2.5 py-1 rounded',
                  format === 'curl-bash'
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-700 text-gray-300',
                ]"
              >
                cURL (Bash)
              </button>
              <button
                type="button"
                @click="format = 'curl-powershell'"
                :class="[
                  'px-2.5 py-1 rounded',
                  format === 'curl-powershell'
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-700 text-gray-300',
                ]"
              >
                cURL (PowerShell)
              </button>
              <button
                type="button"
                @click="format = 'fetch'"
                :class="[
                  'px-2.5 py-1 rounded',
                  format === 'fetch'
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-700 text-gray-300',
                ]"
              >
                fetch()
              </button>
            </div>

            <button
              type="button"
              @click="copyCode"
              aria-label="Copiar"
              class="px-3 py-1 bg-green-600 hover:bg-green-500 text-white rounded font-semibold"
            >
              {{ copied ? "Copiado!" : "Copiar" }}
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input v-model="redactAuth" type="checkbox" />
              <span>Ocultar tokens / cookies sensíveis</span>
            </label>
            <input
              v-model="baseUrl"
              type="text"
              placeholder="Base URL (Service Root opcional)"
              class="flex-1 min-w-[220px] px-2 py-1 bg-gray-800 text-white border border-gray-600 rounded"
            />
          </div>

          <pre
            class="p-3 bg-gray-950 border border-gray-800 rounded text-green-300 whitespace-pre-wrap break-all overflow-x-auto"
          ><code>{{ exportedCode }}</code></pre>
        </template>
      </div>
    </div>
  </div>
</template>
