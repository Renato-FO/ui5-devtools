<script setup>
import { ref } from "vue";
import JsonNode from "./JsonNode.vue";

defineProps({
  data: {
    type: [Object, Array],
    required: true,
  },
  initialExpandLevel: {
    type: Number,
    default: 0,
  },
});
</script>

<template>
  <div>
    <JsonNode :data="data" :expand-level="initialExpandLevel" />
  </div>
</template>
