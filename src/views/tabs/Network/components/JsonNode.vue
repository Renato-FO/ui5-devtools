<script setup>
import { ref, computed } from "vue";
import { useCrossTabSearch } from "@/composables/useCrossTabSearch.js";

const props = defineProps({
  data: {
    type: null,
    required: true,
  },
  nodeKey: {
    type: String,
    default: "",
  },
  expandLevel: {
    type: Number,
    default: 0,
  },
});

const { requestComponentSearch } = useCrossTabSearch();

const isExpanded = ref(props.expandLevel > 0);
const isTruncated = ref(true);

const isObject = computed(
  () =>
    typeof props.data === "object" &&
    props.data !== null &&
    !Array.isArray(props.data)
);
const isArray = computed(() => Array.isArray(props.data));

const formattedDate = computed(() => {
  if (typeof props.data === "string") {
    const dateRegex = /\/Date\((-?\d+)([+-]\d{4})?\)\//;
    const match = props.data.match(dateRegex);

    if (match) {
      const timestamp = Number(match[1]);
      if (!Number.isFinite(timestamp)) return null;
      const date = new Date(timestamp);
      if (Number.isNaN(date.getTime())) return null;

      const day = String(date.getDate()).padStart(2, "0");
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const year = date.getFullYear();
      const hours = String(date.getHours()).padStart(2, "0");
      const minutes = String(date.getMinutes()).padStart(2, "0");
      const seconds = String(date.getSeconds()).padStart(2, "0");

      return `"${day}/${month}/${year} ${hours}:${minutes}:${seconds} - ${props.data}"`;
    }
  }
  return null;
});

const isLongString = computed(
  () =>
    typeof props.data === "string" &&
    props.data.length > 100 &&
    !formattedDate.value
);

const truncatedValue = computed(() => {
  if (
    typeof props.data === "string" &&
    isLongString.value &&
    isTruncated.value
  ) {
    return props.data.slice(0, 100) + "...";
  }
  return props.data;
});

const canSearchInComponents = computed(() => {
  if (isObject.value || isArray.value) return false;
  if (props.data === null || props.data === undefined) return false;
  return String(props.data).trim().length > 0;
});

function toggleExpansion() {
  isExpanded.value = !isExpanded.value;
}

function toggleTruncation() {
  isTruncated.value = !isTruncated.value;
}

function searchValueInComponents() {
  if (!canSearchInComponents.value) return;
  requestComponentSearch({
    query: String(props.data),
    mode: "value",
    source: "Network",
  });
}
</script>

<template>
  <div class="json-node">
    <div @click="toggleExpansion" class="flex items-center cursor-pointer group">
      <span v-if="isObject || isArray" class="w-4">
        <svg v-if="isExpanded" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
        <svg v-else class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path></svg>
      </span>
      <span v-if="nodeKey" class="font-bold text-purple-400">"{{ nodeKey }}":&nbsp;</span><span v-if="isObject">{...}</span><span v-else-if="isArray">[...]</span><span v-else-if="formattedDate" class="text-yellow-400">{{ formattedDate }}</span><span v-else-if="isLongString">
        <span class="text-green-400">"{{ truncatedValue }}"</span>
        <button @click.stop="toggleTruncation" class="text-blue-400 ml-2">{{ isTruncated ? 'see more' : 'see less' }}</button>
      </span><span v-else-if="data === null" class="text-gray-500">null</span><span v-else-if="data === undefined" class="text-gray-500">undefined</span><span v-else class="text-green-400">{{ JSON.stringify(data) }}</span>
      <button
        v-if="canSearchInComponents"
        type="button"
        @click.stop="searchValueInComponents"
        title="Buscar este valor"
        aria-label="Buscar este valor"
        class="ml-2 px-1 py-0.5 text-[10px] rounded bg-gray-800 text-blue-300 hover:bg-blue-700 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
      >
        Buscar
      </button>
    </div>
    <div v-if="isExpanded && (isObject || isArray)" class="pl-4">
      <JsonNode v-for="(value, key) in data" :key="key" :data="value" :nodeKey="String(key)" :expand-level="expandLevel - 1" />
    </div>
  </div>
</template>
