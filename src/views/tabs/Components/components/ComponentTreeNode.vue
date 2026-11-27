<script setup>
import { computed } from "vue";

const props = defineProps({
  node: {
    type: Object,
    required: true,
  },
  depth: {
    type: Number,
    default: 0,
  },
  selectedId: {
    type: String,
    default: null,
  },
  selectedFramePathKey: {
    type: String,
    default: "",
  },
  expandedIds: {
    type: Object,
    default: () => new Set(),
  },
  matchingIds: {
    type: Object,
    default: () => new Set(),
  },
  matchReasons: {
    type: Object,
    default: () => new Map(),
  },
});

const emit = defineEmits(["select", "toggle", "hover"]);

const hasChildren = computed(
  () => Array.isArray(props.node.content) && props.node.content.length > 0
);

const isExpanded = computed(
  () => hasChildren.value && Boolean(props.expandedIds?.has?.(props.node.id))
);

const isSelected = computed(() => {
  if (!props.selectedId || props.node.id !== props.selectedId) return false;
  if (props.selectedFramePathKey) {
    const fp = Array.isArray(props.node.framePath)
      ? props.node.framePath.join(".")
      : "";
    return fp === props.selectedFramePathKey;
  }
  return true;
});

const isMatched = computed(() =>
  Boolean(props.node.id && props.matchingIds?.has?.(props.node.id))
);

const reasons = computed(() => {
  if (!props.node.id || !props.matchReasons?.get) return [];
  return props.matchReasons.get(props.node.id) || [];
});

const frameLabel = computed(() => {
  if (!Array.isArray(props.node.framePath) || props.node.framePath.length === 0) {
    return "";
  }
  return `iframe[${props.node.framePath.join(".")}]`;
});

const valuePreview = computed(() => {
  if (props.node.value === null || props.node.value === undefined) return "";
  return String(props.node.value);
});

function handleKeydown(event) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    emit("select", props.node);
  } else if (event.key === "ArrowRight") {
    if (hasChildren.value && !isExpanded.value) {
      event.preventDefault();
      emit("toggle", props.node.id);
    }
  } else if (event.key === "ArrowLeft") {
    if (hasChildren.value && isExpanded.value) {
      event.preventDefault();
      emit("toggle", props.node.id);
    }
  }
}
</script>

<template>
  <li
    class="select-none"
    role="treeitem"
    :aria-expanded="hasChildren ? isExpanded : undefined"
    :aria-selected="isSelected"
    :data-control-id="node.id"
  >
    <div
      tabindex="0"
      :data-id="node.id"
      :style="{ paddingLeft: `${depth * 14 + 4}px` }"
      :class="[
        'node-details flex items-center gap-1 py-0.5 pr-2 rounded cursor-pointer outline-none transition-colors',
        isSelected
          ? 'bg-blue-700/60 text-white ring-1 ring-blue-500'
          : isMatched
          ? 'bg-amber-900/30 hover:bg-gray-700/80'
          : 'hover:bg-gray-700/70',
      ]"
      @click="emit('select', node)"
      @mouseenter.stop="emit('hover', node)"
      @mouseover.stop="emit('hover', node)"
      @keydown="handleKeydown"
    >
      <button
        v-if="hasChildren"
        type="button"
        class="w-4 h-4 flex items-center justify-center text-[10px] text-gray-400 hover:text-white shrink-0 transition-transform"
        :class="{ 'rotate-90': isExpanded }"
        :aria-label="isExpanded ? 'Recolher nó' : 'Expandir nó'"
        @click.stop="emit('toggle', node.id)"
      >
        ▶
      </button>
      <span v-else class="w-4 h-4 shrink-0 inline-block"></span>

      <span class="min-w-0 flex-1 flex items-center flex-wrap gap-x-1.5 gap-y-0.5">
        <span
          :class="[
            'font-medium',
            node.type === 'iframe-blocked'
              ? 'text-yellow-400'
              : node.type === 'data-sap-ui'
              ? 'text-purple-300'
              : 'text-gray-100',
          ]"
        >
          {{ node.name }}
        </span>

        <span v-if="node.id" class="text-gray-400">#{{ node.id }}</span>

        <span
          v-if="frameLabel"
          class="px-1 py-0 text-[10px] rounded bg-gray-700 text-cyan-300"
        >
          {{ frameLabel }}
        </span>

        <span
          v-if="valuePreview"
          class="text-green-400/90 truncate max-w-[200px]"
          :title="String(node.value)"
        >
          {{ valuePreview }}
        </span>

        <span
          v-for="reason in reasons"
          :key="reason"
          class="px-1 py-0 text-[10px] rounded bg-amber-600/30 text-amber-200 border border-amber-500/40"
        >
          {{ reason }}
        </span>
      </span>
    </div>

    <ul v-if="hasChildren && isExpanded" role="group" class="list-none m-0 p-0">
      <ComponentTreeNode
        v-for="(child, idx) in node.content"
        :key="`${child.id || 'node'}-${idx}`"
        :node="child"
        :depth="depth + 1"
        :selected-id="selectedId"
        :selected-frame-path-key="selectedFramePathKey"
        :expanded-ids="expandedIds"
        :matching-ids="matchingIds"
        :match-reasons="matchReasons"
        @select="emit('select', $event)"
        @toggle="emit('toggle', $event)"
        @hover="emit('hover', $event)"
      />
    </ul>
  </li>
</template>
