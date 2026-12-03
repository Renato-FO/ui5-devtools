<script setup>
import NetworkTab from "./views/tabs/Network/index.vue";
import ComponentsTab from "./views/tabs/Components/index.vue";
import EventsTab from "./views/tabs/Events/index.vue";
import RouterTab from "./views/tabs/Router/index.vue";
import { useCrossTabSearch } from "./composables/useCrossTabSearch.js";

const { activeTab, setActiveTab } = useCrossTabSearch();
</script>

<template>
  <div class="flex flex-col h-screen font-sans bg-gray-900 text-gray-300">
    <header
      class="flex-shrink-0 flex items-center border-b border-gray-700 bg-gray-800"
    >
      <button
        @click="setActiveTab('Network')"
        :class="[
          'px-4 py-2 text-sm font-medium',
          activeTab === 'Network'
            ? 'bg-gray-900 text-white border-b-2 border-blue-500'
            : 'text-gray-400 hover:bg-gray-700',
        ]"
      >
        Rede
      </button>
      <button
        @click="setActiveTab('Components')"
        :class="[
          'px-4 py-2 text-sm font-medium',
          activeTab === 'Components'
            ? 'bg-gray-900 text-white border-b-2 border-blue-500'
            : 'text-gray-400 hover:bg-gray-700',
        ]"
      >
        Componentes
      </button>
      <button
        @click="setActiveTab('Events')"
        :class="[
          'px-4 py-2 text-sm font-medium',
          activeTab === 'Events'
            ? 'bg-gray-900 text-white border-b-2 border-blue-500'
            : 'text-gray-400 hover:bg-gray-700',
        ]"
      >
        Eventos
      </button>
      <button
        @click="setActiveTab('Router')"
        :class="[
          'px-4 py-2 text-sm font-medium',
          activeTab === 'Router'
            ? 'bg-gray-900 text-white border-b-2 border-blue-500'
            : 'text-gray-400 hover:bg-gray-700',
        ]"
      >
        Router
      </button>
    </header>

    <main class="flex-grow flex min-h-0">
      <!-- 
        AQUI ESTÁ A CORREÇÃO:
        Usamos v-show em vez de v-if. O v-show apenas esconde o componente
        com CSS, mantendo o seu estado (como a lista de requisições) em memória.
      -->
      <NetworkTab v-show="activeTab === 'Network'" />
      <ComponentsTab v-show="activeTab === 'Components'" />
      <EventsTab v-show="activeTab === 'Events'" />
      <RouterTab v-show="activeTab === 'Router'" />
    </main>
  </div>
</template>

<style>
.json-key {
  color: #9cdcfe;
}
.json-colon {
  color: #d4d4d4;
}
.json-string {
  color: #ce9178;
}
.json-number {
  color: #b5cea8;
}
.json-boolean,
.json-null {
  color: #569cd6;
}
.json-comma {
  color: #d4d4d4;
}

.header-key {
  color: #9cdcfe;
  font-weight: bold;
}
.header-value {
  color: #ce9178;
}
</style>
