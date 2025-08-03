<script setup>
import { ref } from "vue";

import NetworkTab from "./views/tabs/Network/index.vue";
import ComponentsTab from "./views/tabs/Components/index.vue";

const mainView = ref("Network");
</script>

<template>
  <div class="flex flex-col h-screen font-sans bg-gray-900 text-gray-300">
    <header
      class="flex-shrink-0 flex items-center border-b border-gray-700 bg-gray-800"
    >
      <button
        @click="mainView = 'Network'"
        :class="[
          'px-4 py-2 text-sm font-medium',
          mainView === 'Network'
            ? 'bg-gray-900 text-white border-b-2 border-blue-500'
            : 'text-gray-400 hover:bg-gray-700',
        ]"
      >
        Rede
      </button>
      <button
        @click="mainView = 'Components'"
        :class="[
          'px-4 py-2 text-sm font-medium',
          mainView === 'Components'
            ? 'bg-gray-900 text-white border-b-2 border-blue-500'
            : 'text-gray-400 hover:bg-gray-700',
        ]"
      >
        Componentes
      </button>
    </header>

    <main class="flex-grow flex min-h-0">
      <!-- 
        AQUI ESTÁ A CORREÇÃO:
        Usamos v-show em vez de v-if. O v-show apenas esconde o componente
        com CSS, mantendo o seu estado (como a lista de requisições) em memória.
      -->
      <NetworkTab v-show="mainView === 'Network'" />
      <ComponentsTab v-show="mainView === 'Components'" />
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
