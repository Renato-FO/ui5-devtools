<script setup>
import { ref, watch } from "vue";
import JsonViewer from "./JsonViewer.vue";

const props = defineProps({
  data: {
    type: Object,
    required: true,
  },
});

const jsonData = ref(null);

watch(
  () => props.data,
  (newData) => {
    try {
      jsonData.value = JSON.parse(JSON.stringify(newData));
    } catch (e) {
      jsonData.value = { error: "Invalid JSON" };
    }
  },
  { immediate: true, deep: true }
);
</script>

<template>
  <div class="p-4 font-mono text-sm">
    <div v-if="jsonData">
      <JsonViewer :data="jsonData" :initialExpandLevel="4" />
    </div>
    <div v-else class="text-gray-500">No data to display.</div>
  </div>
</template>