(() => {
  if (window.__ui5DevtoolsContentLoaded) {
    return;
  }
  window.__ui5DevtoolsContentLoaded = true;

  function safeSendMessage(message) {
    if (
      typeof chrome === "undefined" ||
      !chrome.runtime ||
      typeof chrome.runtime.sendMessage !== "function"
    ) {
      return;
    }
    try {
      const maybePromise = chrome.runtime.sendMessage(message);
      if (maybePromise && typeof maybePromise.catch === "function") {
        maybePromise.catch(() => {});
      }
    } catch {
      // Ignore invalidated extension context errors
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || typeof event.data !== "object") {
      return;
    }

    if (event.data.source === "ui5-devtools-mock" && event.data.payload) {
      safeSendMessage({
        type: "network-request",
        data: {
          ...event.data.payload,
          isMocked: true,
        },
      });
      return;
    }

    if (event.data.type === "ui5-element-picked") {
      safeSendMessage({
        type: "ui5-element-picked",
        controlId: event.data.controlId || null,
        framePath: Array.isArray(event.data.framePath)
          ? event.data.framePath
          : [],
      });
    }
  });

  safeSendMessage({ type: "content-ready" });
})();
