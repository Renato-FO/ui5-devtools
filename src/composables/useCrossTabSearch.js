import { ref } from "vue";

const VALID_TABS = new Set(["Network", "Components", "Events", "Router"]);
const VALID_MODES = new Set(["all", "value", "model"]);

const activeTab = ref("Network");
const pendingSearch = ref(null);

export function setActiveTab(tab) {
  if (VALID_TABS.has(tab)) {
    activeTab.value = tab;
  }
  return activeTab.value;
}

export function requestComponentSearch({
  query,
  mode = "all",
  source = "network",
} = {}) {
  const validMode = VALID_MODES.has(mode) ? mode : "all";
  const normalizedQuery = String(query ?? "").trim();

  pendingSearch.value = normalizedQuery
    ? {
        query: normalizedQuery,
        mode: validMode,
        source: String(source || "network"),
        timestamp: Date.now(),
      }
    : null;

  activeTab.value = "Components";
  return pendingSearch.value;
}

export function consumePendingSearch() {
  const current = pendingSearch.value;
  pendingSearch.value = null;
  return current;
}

export function clearPendingSearch() {
  pendingSearch.value = null;
}

export function resetCrossTabSearch() {
  activeTab.value = "Network";
  pendingSearch.value = null;
}

export function useCrossTabSearch() {
  return {
    activeTab,
    pendingSearch,
    setActiveTab,
    requestComponentSearch,
    consumePendingSearch,
    clearPendingSearch,
    resetCrossTabSearch,
  };
}
