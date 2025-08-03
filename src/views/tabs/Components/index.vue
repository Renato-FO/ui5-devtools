<script setup>
import { ref, onMounted, computed } from "vue";

const componentTree = ref([]);
const selectedComponent = ref(null);
const isLoading = ref(false);
const error = ref(null);
const flatComponentMap = new Map();
const searchQuery = ref("");

async function getComponents() {
  isLoading.value = true;
  error.value = null;
  componentTree.value = [];
  selectedComponent.value = null;

  const injectorFunc = () => {
    return new Promise((resolve) => {
      const SCRIPT_ID = "ui5-devtools-controls-util";
      if (document.getElementById(SCRIPT_ID)) {
        return resolve(true);
      }
      const script = document.createElement("script");
      script.id = SCRIPT_ID;
      script.src = chrome.runtime.getURL("utils/controls.js");
      script.onload = () => {
        script.remove();
        resolve(true);
      };
      script.onerror = () => {
        resolve(false);
      };
      (document.head || document.documentElement).appendChild(script);
    });
  };

  chrome.scripting.executeScript(
    {
      target: { tabId: chrome.devtools.inspectedWindow.tabId },
      func: injectorFunc,
    },
    (injectionResults) => {
      if (
        chrome.runtime.lastError ||
        !injectionResults ||
        !injectionResults[0].result
      ) {
        error.value = `Erro ao injetar o script de utilitários: ${
          chrome.runtime.lastError?.message || "Falha desconhecida."
        }. Verifique se o ficheiro está em 'public/utils/' e se o manifest.json está correto.`;
        isLoading.value = false;
        return;
      }

      chrome.scripting
        .executeScript({
          target: { tabId: chrome.devtools.inspectedWindow.tabId },
          world: "MAIN",
          func: () => window.ui5Devtools.createTree(),
        })
        .then((results) => {
          if (!results || !results[0] || !results[0].result) {
            error.value = "Não foi possível obter uma resposta da página.";
            isLoading.value = false;
            return;
          }
          const result = results[0].result;
          if (result.sucesso) {
            componentTree.value = result.arvore;
            error.value = null;
          } else {
            console.error("Erro:", result.erro);
            error.value = `Erro ao gerar árvore: ${result.erro}`;
          }
          isLoading.value = false;
        });
    }
  );
}

const filteredTree = computed(() => {
  const query = searchQuery.value.toLowerCase().trim();
  if (!query) {
    return componentTree.value;
  }
  function filterNodes(nodes) {
    const result = [];
    for (const node of nodes) {
      const idMatch = node.id && node.id.toLowerCase().includes(query);
      const valueMatch =
        node.value && String(node.value).toLowerCase().includes(query);
      const selfMatch = idMatch || valueMatch;
      const filteredChildren = node.content ? filterNodes(node.content) : [];
      if (selfMatch || filteredChildren.length > 0) {
        result.push({ ...node, content: filteredChildren });
      }
    }
    return result;
  }
  return filterNodes(componentTree.value);
});

function buildTreeHtml(nodes) {
  if (!nodes || nodes.length === 0) return "";
  let html = '<ul class="tree-list">';
  for (const node of nodes) {
    const hasChildren = node.content && node.content.length > 0;
    if (node.id) {
      flatComponentMap.set(node.id, node);
    }
    html += `<li data-id="${node.id || ""}" class="${
      hasChildren ? "parent" : ""
    } ${searchQuery.value ? "expanded" : ""}">`;
    html += '<div class="node-line">';
    if (hasChildren) {
      html += '<span class="arrow-toggle">▶</span>';
    } else {
      html += '<span class="arrow-placeholder"></span>';
    }
    html += `<span class="node-details"><span class="node-name">${node.name}</span>`;
    if (node.id) {
      html += `<span class="node-id"> #${node.id}</span>`;
    }
    html += "</span></div>";
    if (hasChildren) {
      html += buildTreeHtml(node.content);
    }
    html += "</li>";
  }
  html += "</ul>";
  return html;
}

const treeHtml = computed(() => {
  flatComponentMap.clear();
  return buildTreeHtml(filteredTree.value);
});

function handleTreeClick(event) {
  const arrow = event.target.closest(".arrow-toggle");
  if (arrow) {
    const parentLi = arrow.closest("li");
    parentLi.classList.toggle("expanded");
    return;
  }
  const targetLi = event.target.closest("li[data-id]");
  if (targetLi && targetLi.dataset.id) {
    const componentId = targetLi.dataset.id;
    const component = flatComponentMap.get(componentId);
    if (component) {
      selectComponent(component);
    }
  }
}

function selectComponent(component) {
  selectedComponent.value = component;
}

function highlightElement(componentId) {
  if (!componentId) return;
  chrome.scripting.executeScript({
    target: { tabId: chrome.devtools.inspectedWindow.tabId },
    world: "MAIN",
    func: (id) => {
      const OVERLAY_ID = "ui5-devtool-highlight-overlay";
      let overlay = document.getElementById(OVERLAY_ID);
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = OVERLAY_ID;
        overlay.style.position = "absolute";
        overlay.style.zIndex = "2147483647";
        overlay.style.pointerEvents = "none";
        overlay.style.backgroundColor = "rgba(66, 165, 245, 0.2)";
        overlay.style.outline = "2px solid #42a5f5";
        overlay.style.boxSizing = "border-box";
        document.body.appendChild(overlay);
      }
      const control = sap.ui.getCore().byId(id);
      if (!control) {
        overlay.style.display = "none";
        return;
      }
      let targetDomRef = control.getDomRef();
      if (!targetDomRef) {
        overlay.style.display = "none";
        return;
      }
      let rect = targetDomRef.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        let parent = targetDomRef.parentElement;
        while (parent) {
          const parentRect = parent.getBoundingClientRect();
          if (parentRect.width > 0 || parentRect.height > 0) {
            rect = parentRect;
            break;
          }
          parent = parent.parentElement;
        }
      }
      if (rect.width > 0 || rect.height > 0) {
        overlay.style.top = `${rect.top + window.scrollY}px`;
        overlay.style.left = `${rect.left + window.scrollX}px`;
        overlay.style.width = `${rect.width}px`;
        overlay.style.height = `${rect.height}px`;
        overlay.style.display = "block";
      } else {
        overlay.style.display = "none";
      }
    },
    args: [componentId],
  });
}

function removeHighlight() {
  chrome.scripting.executeScript({
    target: { tabId: chrome.devtools.inspectedWindow.tabId },
    world: "MAIN",
    func: () => {
      const OVERLAY_ID = "ui5-devtool-highlight-overlay";
      const overlay = document.getElementById(OVERLAY_ID);
      if (overlay) {
        overlay.style.display = "none";
      }
    },
  });
}

function handleMouseOver(event) {
  const targetLi = event.target.closest("li[data-id]");
  if (targetLi && targetLi.dataset.id) {
    highlightElement(targetLi.dataset.id);
  }
}

function handleMouseLeave() {
  removeHighlight();
}

onMounted(() => {
  getComponents();
});
</script>

<template>
  <div class="flex w-full h-full">
    <div class="w-2/5 flex flex-col border-r border-gray-700">
      <div
        class="p-3 border-b border-gray-700 flex items-center justify-between"
      >
        <h1 class="text-xl font-bold text-white">Árvore de Componentes</h1>
        <button
          @click="getComponents"
          title="Analisar Componentes"
          class="p-2 text-gray-400 hover:text-white hover:bg-gray-700 rounded-full"
          :disabled="isLoading"
        >
          <svg
            v-if="!isLoading"
            xmlns="http://www.w3.org/2000/svg"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M2.5 2v6h6M21.5 22v-6h-6" />
            <path d="M22 11.5A10 10 0 0 0 3.5 12.5" />
            <path d="M2 12.5a10 10 0 0 0 18.5-1" />
          </svg>
          <svg
            v-else
            class="animate-spin"
            xmlns="http://www.w3.org/2000/svg"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <line x1="12" y1="2" x2="12" y2="6"></line>
            <line x1="12" y1="18" x2="12" y2="22"></line>
            <line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line>
            <line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line>
            <line x1="2" y1="12" x2="6" y2="12"></line>
            <line x1="18" y1="12" x2="22" y2="12"></line>
            <line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line>
            <line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line>
          </svg>
        </button>
      </div>
      <div class="p-2 border-b border-gray-700">
        <input
          type="text"
          v-model="searchQuery"
          placeholder="Filtrar por ID ou valor..."
          class="w-full bg-gray-800 text-white p-2 rounded border border-gray-600 focus:outline-none focus:border-blue-500"
        />
      </div>
      <div class="flex-grow overflow-y-auto p-2 font-mono text-xs">
        <div v-if="isLoading" class="text-gray-500 text-center p-4">
          Analisando...
        </div>
        <div v-else-if="error" class="text-yellow-400 p-4 whitespace-pre-wrap">
          {{ error }}
        </div>
        <div
          v-else-if="!componentTree || componentTree.length === 0"
          class="text-gray-500 text-center p-4"
        >
          Nenhum componente encontrado.
        </div>
        <div
          v-else
          @click="handleTreeClick"
          @mouseover="handleMouseOver"
          @mouseleave="handleMouseLeave"
          v-html="treeHtml"
        ></div>
      </div>
    </div>

    <div class="w-3/5 flex flex-col p-4 overflow-y-auto">
      <div
        v-if="!selectedComponent"
        class="flex items-center justify-center h-full text-gray-500"
      >
        Selecione um componente na árvore para ver as suas propriedades.
      </div>
      <div v-else>
        <h2 class="text-lg font-bold text-white">
          {{ selectedComponent.name }}
        </h2>
        <p class="text-sm text-gray-400 mb-4">ID: {{ selectedComponent.id }}</p>

        <div class="space-y-2 text-sm">
          <h3
            class="font-bold text-gray-200 border-b border-gray-700 pb-1 mb-2"
          >
            Propriedades
          </h3>
          <div class="flex flex-col">
            <span class="text-gray-400">Valor:</span>
            <span
              class="text-green-400 font-semibold whitespace-pre-wrap break-all"
              >{{ selectedComponent.value ?? "N/A" }}</span
            >
          </div>
          <div class="flex justify-between pt-2">
            <span class="text-gray-400">Ativado:</span>
            <span
              :class="
                selectedComponent.enabled ? 'text-green-400' : 'text-red-400'
              "
              >{{ selectedComponent.enabled ?? "N/A" }}</span
            >
          </div>
          <div class="flex justify-between">
            <span class="text-gray-400">Visível:</span>
            <span
              :class="
                selectedComponent.visible ? 'text-green-400' : 'text-red-400'
              "
              >{{ selectedComponent.visible ?? "N/A" }}</span
            >
          </div>

          <h3
            class="font-bold text-gray-200 border-b border-gray-700 pb-1 mb-2 pt-4"
          >
            Bindings
          </h3>
          <div
            v-if="
              selectedComponent.bindings && selectedComponent.bindings.length
            "
          >
            <div
              v-for="(binding, index) in selectedComponent.bindings"
              :key="index"
              class="mb-3 p-2 bg-gray-800 rounded"
            >
              <div class="font-semibold text-blue-400">
                {{ binding.property }}
              </div>
              <div class="flex justify-between">
                <span class="text-gray-400">Model:</span>
                <span class="text-yellow-400">{{ binding.model }}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-gray-400">Path:</span>
                <span class="text-yellow-400">{{ binding.path }}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-gray-400">Mode:</span>
                <span class="text-yellow-400">{{ binding.mode }}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-gray-400">Value:</span>
                <span class="text-yellow-400 whitespace-pre-wrap break-all">{{
                  binding.value
                }}</span>
              </div>
            </div>
          </div>
          <div v-else class="text-gray-500">Nenhum binding encontrado.</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
.tree-list {
  list-style-type: none;
  padding-left: 0;
}
.tree-list ul {
  padding-left: 1rem;
  display: none; /* Esconde os filhos por defeito */
}
.tree-list li.expanded > ul {
  display: block; /* Mostra os filhos quando o pai está expandido */
}
.tree-list li {
  padding-top: 2px;
  padding-bottom: 2px;
}
.node-line {
  display: flex;
  align-items: center;
  padding: 2px 4px;
  border-radius: 4px;
}
.node-line:hover {
  background-color: #374151; /* gray-700 */
}
.arrow-toggle {
  cursor: pointer;
  display: inline-block;
  width: 1rem;
  text-align: center;
  transition: transform 0.1s ease-in-out;
}
li.expanded > .node-line > .arrow-toggle {
  transform: rotate(90deg);
}
.arrow-placeholder {
  display: inline-block;
  width: 1rem;
}
.node-details {
  cursor: pointer;
}
.node-name {
  color: white;
}
.node-id {
  color: #9ca3af; /* gray-400 */
}
</style>
