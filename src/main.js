import { createApp } from "vue";
import App from "./App.vue";
import "./style.css";

export function installRuntimeMessageBridge(
  chromeApi = typeof chrome !== "undefined" ? chrome : undefined,
  targetWindow = typeof window !== "undefined" ? window : undefined
) {
  if (!chromeApi?.runtime?.onMessage || !targetWindow) return null;
  const listener = (message, sender) => {
    if (message?.type === "network-request") {
      const detail =
        message.data && typeof message.data === "object"
          ? {
              ...message.data,
              tabId: message.data.tabId ?? sender?.tab?.id ?? null,
            }
          : message.data;
      targetWindow.dispatchEvent(new CustomEvent("network-request", { detail }));
    }
  };
  chromeApi.runtime.onMessage.addListener(listener);
  return listener;
}

installRuntimeMessageBridge();

if (typeof document !== "undefined" && document.querySelector("#app")) {
  createApp(App).mount("#app");
}
