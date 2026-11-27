(() => {
  const MOCK_RULES_KEY = "ui5_devtools_mock_rules";
  const MOCK_ENABLED_KEY = "ui5_devtools_mock_enabled";
  const HOOK_SCRIPT_ID = "ui5-devtools-network-hook";

  async function ensureNetworkHookRegistered() {
    if (
      typeof chrome === "undefined" ||
      !chrome.scripting ||
      typeof chrome.scripting.registerContentScripts !== "function"
    ) {
      return;
    }

    const scriptDef = {
      id: HOOK_SCRIPT_ID,
      matches: ["<all_urls>"],
      js: ["utils/networkHook.js"],
      runAt: "document_start",
      world: "MAIN",
      allFrames: true,
    };

    try {
      if (typeof chrome.scripting.getRegisteredContentScripts === "function") {
        const existing = await chrome.scripting.getRegisteredContentScripts({
          ids: [HOOK_SCRIPT_ID],
        });
        if (Array.isArray(existing) && existing.length > 0) {
          if (typeof chrome.scripting.updateContentScripts === "function") {
            await chrome.scripting.updateContentScripts([scriptDef]);
          }
          return;
        }
      }
      await chrome.scripting.registerContentScripts([scriptDef]);
    } catch {
      // Ignore registration race or unsupported context in test env
    }
  }

  async function readStoredMockState() {
    if (
      typeof chrome === "undefined" ||
      !chrome.storage?.local ||
      typeof chrome.storage.local.get !== "function"
    ) {
      return { rules: [], enabled: true };
    }

    try {
      const data = await chrome.storage.local.get([
        MOCK_RULES_KEY,
        MOCK_ENABLED_KEY,
      ]);
      const rules = Array.isArray(data?.[MOCK_RULES_KEY])
        ? data[MOCK_RULES_KEY]
        : [];
      const enabled =
        typeof data?.[MOCK_ENABLED_KEY] === "boolean"
          ? data[MOCK_ENABLED_KEY]
          : true;
      return { rules, enabled };
    } catch {
      return { rules: [], enabled: true };
    }
  }

  async function syncRulesToTarget(tabId, rules, enabled, frameIds) {
    if (
      tabId == null ||
      typeof chrome === "undefined" ||
      !chrome.scripting?.executeScript
    ) {
      return false;
    }

    const target = Array.isArray(frameIds)
      ? { tabId, frameIds }
      : { tabId, allFrames: true };
    const cleanRules = JSON.parse(
      JSON.stringify(Array.isArray(rules) ? rules : [])
    );
    const cleanEnabled = enabled !== false;

    try {
      const probe = await chrome.scripting.executeScript({
        target,
        world: "MAIN",
        func: () => Boolean(window.__ui5DevtoolsMockHook?.__installed),
      });

      if (!Array.isArray(probe) || probe.length === 0) {
        await chrome.scripting.executeScript({
          target,
          world: "MAIN",
          files: ["utils/networkHook.js"],
        });
      } else {
        const missingEntries = probe.filter((entry) => !entry?.result);
        if (missingEntries.length > 0) {
          const missingFrameIds = missingEntries
            .filter((entry) => typeof entry?.frameId === "number")
            .map((entry) => entry.frameId);
          const injectTarget =
            missingFrameIds.length === missingEntries.length
              ? { tabId, frameIds: missingFrameIds }
              : target;
          await chrome.scripting.executeScript({
            target: injectTarget,
            world: "MAIN",
            files: ["utils/networkHook.js"],
          });
        }
      }

      const applyResults = await chrome.scripting.executeScript({
        target,
        world: "MAIN",
        func: (nextRules, nextEnabled) => {
          if (!window.__ui5DevtoolsMockHook) return false;
          window.__ui5DevtoolsMockHook.setRules(nextRules);
          window.__ui5DevtoolsMockHook.setEnabled(nextEnabled);
          return true;
        },
        args: [cleanRules, cleanEnabled],
      });
      return Array.isArray(applyResults)
        ? applyResults.length > 0 &&
            applyResults.every((r) => Boolean(r?.result))
        : false;
    } catch {
      return false;
    }
  }

  async function syncAllActiveTabs(explicitState) {
    if (typeof chrome === "undefined" || !chrome.tabs?.query) {
      return;
    }
    const state = explicitState || (await readStoredMockState());
    try {
      const tabs = await chrome.tabs.query({
        url: ["http://*/*", "https://*/*"],
      });
      for (const tab of tabs || []) {
        if (tab?.id != null) {
          await syncRulesToTarget(tab.id, state.rules, state.enabled);
        }
      }
    } catch {
      // Ignore tab query/injection errors on restricted pages
    }
  }

  if (typeof chrome !== "undefined") {
    chrome.runtime?.onInstalled?.addListener(() => {
      ensureNetworkHookRegistered();
      syncAllActiveTabs();
    });

    chrome.runtime?.onStartup?.addListener(() => {
      ensureNetworkHookRegistered();
      syncAllActiveTabs();
    });

    chrome.storage?.onChanged?.addListener((changes, areaName) => {
      if (areaName !== "local") return;
      if (changes?.[MOCK_RULES_KEY] || changes?.[MOCK_ENABLED_KEY]) {
        syncAllActiveTabs();
      }
    });

const SETTINGS_KEY = "ui5_devtools_settings";
const backgroundRequestBuffer = [];

async function getMonitorSettings() {
  try {
    const res = await chrome.storage?.local?.get?.(SETTINGS_KEY);
    const s = res?.[SETTINGS_KEY];
    return {
      alwaysOnMonitoring: s?.alwaysOnMonitoring !== false,
      requestBufferLimit:
        typeof s?.requestBufferLimit === "number" && s.requestBufferLimit > 0
          ? s.requestBufferLimit
          : 100,
    };
  } catch {
    return { alwaysOnMonitoring: true, requestBufferLimit: 100 };
  }
}

function pushBufferedRequest(msg, limit) {
  backgroundRequestBuffer.push(msg);
  while (backgroundRequestBuffer.length > limit) {
    backgroundRequestBuffer.shift();
  }
}

    chrome.runtime?.onMessage?.addListener((message, sender, sendResponse) => {
      if (!message || typeof message !== "object") return undefined;

      if (message.type === "network-request" || message.type === "ui5-mock-telemetry") {
        getMonitorSettings().then((cfg) => {
          if (cfg.alwaysOnMonitoring) {
            pushBufferedRequest(message, cfg.requestBufferLimit);
          }
        });
        return undefined;
      }

      if (message.type === "get-buffered-requests") {
        if (typeof sendResponse === "function") {
          sendResponse({ requests: backgroundRequestBuffer.slice() });
        }
        return false;
      }

      if (
        message.type === "content-ready" ||
        message.type === "sync-mock-rules-request"
      ) {
        const tabId = message.tabId ?? sender?.tab?.id;
        if (tabId == null) return undefined;
        const frameIds =
          sender?.frameId != null ? [sender.frameId] : undefined;
        readStoredMockState().then((state) => {
          syncRulesToTarget(tabId, state.rules, state.enabled, frameIds).then(
            (ok) => {
              if (typeof sendResponse === "function") {
                sendResponse({ ok });
              }
            }
          );
        });
        return true;
      }

      if (message.type === "sync-mock-rules") {
        const tabId = message.tabId ?? sender?.tab?.id;
        if (tabId == null) {
          if (typeof sendResponse === "function") sendResponse({ ok: false });
          return false;
        }
        const rules = Array.isArray(message.rules) ? message.rules : [];
        const enabled = message.enabled !== false;
        syncRulesToTarget(tabId, rules, enabled).then((ok) => {
          if (typeof sendResponse === "function") {
            sendResponse({ ok });
          }
        });
        return true;
      }

      return undefined;
    });

    ensureNetworkHookRegistered();
  }
})();
