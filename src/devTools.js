export const MAX_BUFFER_SIZE = 500;

export function buildCapturedRequestData(request, body, encoding, tabId) {
  const startedDateTime = request?.startedDateTime;
  const parsedTime = startedDateTime ? Date.parse(startedDateTime) : NaN;

  return {
    tabId: tabId ?? null,
    timestamp: Number.isFinite(parsedTime) ? parsedTime : Date.now(),
    durationMs:
      typeof request?.time === "number" && Number.isFinite(request.time)
        ? request.time
        : null,
    mimeType: request?.response?.content?.mimeType || "",
    encoding: encoding || "",
    url: request?.request?.url || "",
    method: request?.request?.method || "GET",
    status: request?.response?.status ?? 0,
    statusText: request?.response?.statusText || "",
    requestHeaders: Array.isArray(request?.request?.headers)
      ? request.request.headers
      : [],
    responseHeaders: Array.isArray(request?.response?.headers)
      ? request.response.headers
      : [],
    payload: request?.request?.postData ?? null,
    responseBody: body ?? "",
  };
}

export function createCaptureController(chromeApi, options = {}) {
  const maxBufferSize =
    typeof options.maxBufferSize === "number" && options.maxBufferSize > 0
      ? options.maxBufferSize
      : MAX_BUFFER_SIZE;

  const inspectedTabId =
    options.tabId !== undefined
      ? options.tabId
      : chromeApi?.devtools?.inspectedWindow?.tabId ?? null;

  let panelReady = Boolean(options.initialPanelReady);
  const buffer = [];

  function enqueue(message) {
    if (buffer.length >= maxBufferSize) {
      buffer.shift();
    }
    buffer.push(message);
  }

  function sendMessageSafe(message) {
    if (!chromeApi?.runtime?.sendMessage) {
      enqueue(message);
      return Promise.resolve(false);
    }

    try {
      const result = chromeApi.runtime.sendMessage(message);
      if (result && typeof result.then === "function") {
        return result.then(
          () => true,
          (error) => {
            if (error?.message?.includes("Receiving end does not exist")) {
              panelReady = false;
              enqueue(message);
              return false;
            }
            console.error(
              "Erro inesperado ao enviar mensagem do devtools:",
              error
            );
            return false;
          }
        );
      }
      return Promise.resolve(true);
    } catch (error) {
      if (error?.message?.includes("Receiving end does not exist")) {
        panelReady = false;
        enqueue(message);
        return Promise.resolve(false);
      }
      console.error("Erro inesperado ao enviar mensagem do devtools:", error);
      return Promise.resolve(false);
    }
  }

  function dispatchOrBuffer(data) {
    const message = {
      type: "network-request",
      data,
    };

    if (!panelReady) {
      enqueue(message);
      return Promise.resolve(false);
    }

    return sendMessageSafe(message);
  }

  function flushBuffer() {
    if (buffer.length === 0) return [];
    return buffer.splice(0, buffer.length);
  }

  function handleMessage(message, _sender, sendResponse) {
    if (
      message?.type === "get-buffered-requests" &&
      (message.tabId == null || message.tabId === inspectedTabId)
    ) {
      panelReady = true;
      const flushed = flushBuffer();
      if (typeof sendResponse === "function") {
        sendResponse({ requests: flushed });
      }
      return false;
    }
    return undefined;
  }

  function handlePanelShown() {
    panelReady = true;
    if (buffer.length === 0) return;
    const pending = flushBuffer();
    for (const msg of pending) {
      sendMessageSafe(msg);
    }
  }

  function handleRequestFinished(request) {
    if (!request) return;

    const finalize = (body, encoding) => {
      const currentTabId =
        options.tabId !== undefined
          ? options.tabId
          : chromeApi?.devtools?.inspectedWindow?.tabId ?? inspectedTabId;
      const data = buildCapturedRequestData(
        request,
        body,
        encoding,
        currentTabId
      );
      dispatchOrBuffer(data);
    };

    if (typeof request.getContent === "function") {
      request.getContent(finalize);
    } else {
      finalize("", "");
    }
  }

  function attach() {
    if (chromeApi?.devtools?.panels?.create) {
      chromeApi.devtools.panels.create(
        "UI5 Debugger",
        "icons/icon48.png",
        "index.html",
        (panel) => {
          panel?.onShown?.addListener?.(() => {
            handlePanelShown();
          });
        }
      );
    }

    if (chromeApi?.devtools?.network?.onRequestFinished?.addListener) {
      chromeApi.devtools.network.onRequestFinished.addListener(
        handleRequestFinished
      );
    }

    if (chromeApi?.runtime?.onMessage?.addListener) {
      chromeApi.runtime.onMessage.addListener(handleMessage);
    }
  }

  return {
    attach,
    dispatchOrBuffer,
    flushBuffer,
    handleMessage,
    handlePanelShown,
    handleRequestFinished,
    getBuffer: () => [...buffer],
    isPanelReady: () => panelReady,
    setPanelReady: (ready) => {
      panelReady = Boolean(ready);
    },
  };
}

if (
  typeof chrome !== "undefined" &&
  chrome.devtools?.panels &&
  chrome.devtools?.network
) {
  const controller = createCaptureController(chrome);
  controller.attach();
}
