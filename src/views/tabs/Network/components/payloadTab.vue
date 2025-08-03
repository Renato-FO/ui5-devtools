<template>
  <div>
    <h2 class="text-lg font-bold text-white mb-4">Payload</h2>
    <div v-if="props.selectedRequest && props.selectedRequest.requestBody">
      <JsonViewer :data="props.selectedRequest.requestBody" :initialExpandLevel="4" />
    </div>
    <div v-else class="text-gray-400">No payload to display.</div>
  </div>
</template>

<script setup>
import JsonViewer from "./JsonViewer.vue";

const props = defineProps({
  selectedRequest: { type: Object, default: () => ({}) },
});
</script>
