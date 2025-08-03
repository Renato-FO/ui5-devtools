<template>
  <div>
    <h3 class="font-bold text-gray-200 mb-2">
      Cabeçalhos da Resposta
    </h3>
    <div class="pl-2">
      <div
        v-for="h in props.selectedRequest.responseHeaders"
        :key="h.name"
        class="flex"
      >
        <span class="text-purple-400 flex-shrink-0">{{ h.name }}:</span
        ><span class="text-green-400 ml-2 truncate">{{ h.value }}</span>
      </div>
    </div>
  </div>
  <div>
    <h3 class="font-bold text-gray-200 mt-4 mb-2">
      Cabeçalhos da Requisição
    </h3>
    <div class="pl-2">
      <div
        v-for="h in props.selectedRequest.requestHeaders"
        :key="h.name"
        class="flex"
      >
        <span class="text-purple-400 flex-shrink-0">{{ h.name }}:</span
        ><span class="text-green-400 ml-2 break-all">{{ h.value }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from "vue";

const props = defineProps({
  selectedRequest: { type: Array, default: [] },
});
</script>
