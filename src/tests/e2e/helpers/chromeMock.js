import fs from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';

const PROJECT_ROOT = path.resolve(__dirname, '../../../..');

/**
 * Resolves an extension-relative script path (e.g. 'utils/controls.js')
 * to the real project file under public/ or project root.
 */
export function resolveExtensionScriptPath(relPath) {
  const clean = String(relPath || '').replace(/^\/+/, '');
  const candidates = [
    path.join(PROJECT_ROOT, 'public', clean),
    path.join(PROJECT_ROOT, clean),
    path.join(PROJECT_ROOT, 'dist', clean),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

/**
 * Creates a full stateful globalThis.chrome mock bridged to an isolated JSDOM page realm.
 */
export function createChromeMock(options = {}) {
  const {
    inspectedTabId = 1,
    pageDom = null,
    pageRealms = new Map(),
    storageInitial = {},
    extensionId = 'test-extension-id',
  } = options;

  let currentTabId = inspectedTabId;
  if (pageDom && !pageRealms.has(inspectedTabId)) {
    pageRealms.set(inspectedTabId, pageDom);
  }

  const prevChrome = globalThis.chrome;
  const networkListeners = new Set();
  const runtimeMessageListeners = new Set();
  const installedListeners = new Set();
  const storageChangedListeners = new Set();
  const registeredContentScripts = new Map();
  const frameRealms = new Map();
  const activeTimers = new Set();
  const executionHistory = [];
  const store = new Map(Object.entries(structuredClone(storageInitial)));

  let sendMessageRejection = null;

  function getTargetPageDom(tabId) {
    if (pageRealms.has(tabId)) return pageRealms.get(tabId);
    if (tabId === currentTabId && pageDom) return pageDom;
    return null;
  }

  function resolveTargetFrames(targetTabId, targetDom, frameIds) {
    if (!Array.isArray(frameIds) || frameIds.length === 0) {
      return [{ frameId: 0, dom: targetDom, includeFrameId: false }];
    }
    const resolved = [];
    for (const fid of frameIds) {
      if (fid === 0) {
        resolved.push({ frameId: 0, dom: targetDom, includeFrameId: true });
        continue;
      }
      const key = `${targetTabId}:${fid}`;
      if (frameRealms.has(key)) {
        resolved.push({ frameId: fid, dom: frameRealms.get(key), includeFrameId: true });
        continue;
      }
      try {
        const iframes = targetDom.window.document.querySelectorAll('iframe');
        const iframe = iframes[fid - 1];
        const frameWin = iframe?.contentDocument?.defaultView;
        if (frameWin) {
          resolved.push({ frameId: fid, dom: { window: frameWin }, includeFrameId: true });
        }
      } catch {
        // Cross-origin iframe or inaccessible frame
      }
    }
    return resolved;
  }

  function makeListenerGroup(set) {
    return {
      addListener: vi.fn((fn) => {
        if (typeof fn === 'function') set.add(fn);
      }),
      removeListener: vi.fn((fn) => {
        set.delete(fn);
      }),
      hasListener: vi.fn((fn) => set.has(fn)),
      hasListeners: vi.fn(() => set.size > 0),
    };
  }

  function cloneArgs(args) {
    if (!Array.isArray(args)) return [];
    return args.map((item) => {
      if (item === undefined) return undefined;
      return JSON.parse(JSON.stringify(item));
    });
  }

  function executeFuncInPage(targetDom, injection) {
    const win = targetDom.window;
    const fnStr = injection.func.toString();
    const safeArgs = cloneArgs(injection.args || []);
    const isMainWorld = injection.world === 'MAIN';

    // Provide isolated-world chrome stub ONLY when world !== 'MAIN'
    const hadWinChrome = Object.prototype.hasOwnProperty.call(win, 'chrome');
    const prevWinChrome = win.chrome;
    if (!isMainWorld) {
      win.chrome = {
        runtime: {
          getURL: chromeMock.runtime.getURL,
          sendMessage: chromeMock.runtime.sendMessage,
          get lastError() {
            return chromeMock.runtime.lastError;
          },
        },
      };
    }

    // Intercept <script src="chrome-extension://..."> injections in JSDOM
    const origAppend = win.HTMLHeadElement.prototype.appendChild;
    const origDocElAppend = win.HTMLHtmlElement.prototype.appendChild;
    const interceptScriptAppend = function (origFn) {
      return function (node) {
        if (
          node &&
          node.tagName === 'SCRIPT' &&
          typeof node.src === 'string' &&
          node.src.startsWith(`chrome-extension://${extensionId}/`)
        ) {
          const rel = node.src.replace(`chrome-extension://${extensionId}/`, '');
          const filePath = resolveExtensionScriptPath(rel);
          const res = origFn.call(this, node);
          queueMicrotask(() => {
            if (filePath) {
              try {
                const code = fs.readFileSync(filePath, 'utf8');
                win.eval(code);
                node.onload?.();
              } catch (err) {
                node.onerror?.(err);
              }
            } else {
              node.onerror?.(new Error(`Script not found: ${rel}`));
            }
          });
          return res;
        }
        return origFn.call(this, node);
      };
    };
    win.HTMLHeadElement.prototype.appendChild = interceptScriptAppend(origAppend);
    win.HTMLHtmlElement.prototype.appendChild = interceptScriptAppend(origDocElAppend);

    const cleanup = () => {
      win.HTMLHeadElement.prototype.appendChild = origAppend;
      win.HTMLHtmlElement.prototype.appendChild = origDocElAppend;
      if (!isMainWorld) {
        if (hadWinChrome) {
          win.chrome = prevWinChrome;
        } else {
          delete win.chrome;
        }
      }
    };

    try {
      let evalSource = fnStr.trim();
      if (/^async\s+[A-Za-z_$][\w$]*\s*\(/.test(evalSource) && !/^async\s+function\b/.test(evalSource)) {
        evalSource = evalSource.replace(/^async\s+/, 'async function ');
      } else if (/^[A-Za-z_$][\w$]*\s*\(/.test(evalSource) && !/^function\b/.test(evalSource)) {
        evalSource = `function ${evalSource}`;
      }

      win.__ui5ExecArgs = safeArgs;
      let rawResult;
      const injectedCovKeys = [];
      try {
        try {
          rawResult = win.eval(`(${evalSource})(...(window.__ui5ExecArgs || []))`);
        } catch (evalErr) {
          const refMatch =
            evalErr instanceof win.ReferenceError &&
            String(evalErr.message || '').match(/^([A-Za-z_$][\w$]*)\s+is not defined/);
          const covName = refMatch ? refMatch[1] : null;
          if (
            covName &&
            /^(__cov_|cov_[a-z0-9]+)/i.test(covName) &&
            Object.prototype.hasOwnProperty.call(globalThis, covName) &&
            typeof globalThis[covName] === 'object' &&
            globalThis[covName] !== null
          ) {
            win[covName] = globalThis[covName];
            injectedCovKeys.push(covName);
            rawResult = win.eval(`(${evalSource})(...(window.__ui5ExecArgs || []))`);
          } else {
            throw evalErr;
          }
        }
      } finally {
        for (const k of injectedCovKeys) delete win[k];
        delete win.__ui5ExecArgs;
      }

      if (rawResult && typeof rawResult.then === 'function') {
        return rawResult.then(
          (resolved) => {
            cleanup();
            return resolved;
          },
          (err) => {
            cleanup();
            throw err;
          }
        );
      }
      cleanup();
      return Promise.resolve(rawResult);
    } catch (err) {
      cleanup();
      return Promise.reject(err);
    }
  }

  const chromeMock = {
    devtools: {
      inspectedWindow: {
        get tabId() {
          return currentTabId;
        },
        eval: vi.fn((expr, cb) => {
          const targetDom = getTargetPageDom(currentTabId);
          if (!targetDom) {
            const err = { isException: true, value: 'No inspected page realm' };
            cb?.(undefined, err);
            return;
          }
          try {
            const val = targetDom.window.eval(expr);
            cb?.(val, undefined);
          } catch (e) {
            cb?.(undefined, { isException: true, value: e.message });
          }
        }),
      },
      panels: {
        create: vi.fn((title, iconPath, pagePath, cb) => {
          const panel = {
            title,
            iconPath,
            pagePath,
            onShown: makeListenerGroup(new Set()),
            onHidden: makeListenerGroup(new Set()),
          };
          cb?.(panel);
          return panel;
        }),
      },
      network: {
        onRequestFinished: makeListenerGroup(networkListeners),
      },
    },

    runtime: {
      id: extensionId,
      lastError: null,
      getURL: vi.fn(
        (assetPath) =>
          `chrome-extension://${extensionId}/${String(assetPath || '').replace(/^\/+/, '')}`
      ),
      onMessage: makeListenerGroup(runtimeMessageListeners),
      onInstalled: makeListenerGroup(installedListeners),
      sendMessage: vi.fn((message, callback) => {
        if (sendMessageRejection) {
          const err =
            typeof sendMessageRejection === 'string'
              ? new Error(sendMessageRejection)
              : sendMessageRejection;
          return Promise.reject(err);
        }
        let resolvedSync = undefined;
        let hasSyncResponse = false;
        const asyncPromises = [];

        for (const listener of [...runtimeMessageListeners]) {
          let responded = false;
          let resolveAsync = null;
          let fallbackTimer = null;

          const sendResponse = (resp) => {
            if (responded) return;
            responded = true;
            resolvedSync = resp;
            if (fallbackTimer !== null) {
              clearTimeout(fallbackTimer);
              activeTimers.delete(fallbackTimer);
              fallbackTimer = null;
            }
            if (resolveAsync) {
              resolveAsync(resp);
            } else {
              hasSyncResponse = true;
            }
          };

          const ret = listener(
            message,
            { id: extensionId, tab: { id: currentTabId } },
            sendResponse
          );
          if (ret === true && !responded) {
            asyncPromises.push(
              new Promise((resolve) => {
                resolveAsync = resolve;
                fallbackTimer = setTimeout(() => {
                  activeTimers.delete(fallbackTimer);
                  fallbackTimer = null;
                  resolve(undefined);
                }, 250);
                activeTimers.add(fallbackTimer);
              })
            );
          } else if (ret && typeof ret.then === 'function') {
            asyncPromises.push(ret);
          }
        }

        const promise =
          asyncPromises.length > 0 && !hasSyncResponse
            ? Promise.race(asyncPromises)
            : Promise.resolve(resolvedSync);
        if (typeof callback === 'function') {
          promise.then((res) => callback(res));
        }
        return promise;
      }),
    },

    storage: {
      onChanged: makeListenerGroup(storageChangedListeners),
      local: {
        onChanged: makeListenerGroup(storageChangedListeners),
        get: vi.fn((keys, cb) => {
          const result = {};
          if (keys === null || keys === undefined) {
            for (const [k, v] of store.entries()) {
              result[k] = structuredClone(v);
            }
          } else if (typeof keys === 'string') {
            if (store.has(keys)) result[keys] = structuredClone(store.get(keys));
          } else if (Array.isArray(keys)) {
            for (const k of keys) {
              if (store.has(k)) result[k] = structuredClone(store.get(k));
            }
          } else if (typeof keys === 'object') {
            for (const [k, defVal] of Object.entries(keys)) {
              result[k] = store.has(k) ? structuredClone(store.get(k)) : structuredClone(defVal);
            }
          }
          cb?.(result);
          return Promise.resolve(result);
        }),
        set: vi.fn((items, cb) => {
          const changes = {};
          for (const [k, v] of Object.entries(items || {})) {
            const oldValue = store.has(k) ? structuredClone(store.get(k)) : undefined;
            const newValue = structuredClone(v);
            store.set(k, newValue);
            changes[k] = { oldValue, newValue };
          }
          for (const fn of storageChangedListeners) {
            fn(changes, 'local');
          }
          cb?.();
          return Promise.resolve();
        }),
        remove: vi.fn((keys, cb) => {
          const arr = Array.isArray(keys) ? keys : [keys];
          const changes = {};
          for (const k of arr) {
            if (store.has(k)) {
              changes[k] = { oldValue: structuredClone(store.get(k)), newValue: undefined };
              store.delete(k);
            }
          }
          if (Object.keys(changes).length > 0) {
            for (const fn of storageChangedListeners) {
              fn(changes, 'local');
            }
          }
          cb?.();
          return Promise.resolve();
        }),
        clear: vi.fn((cb) => {
          const changes = {};
          for (const [k, v] of store.entries()) {
            changes[k] = { oldValue: structuredClone(v), newValue: undefined };
          }
          store.clear();
          if (Object.keys(changes).length > 0) {
            for (const fn of storageChangedListeners) {
              fn(changes, 'local');
            }
          }
          cb?.();
          return Promise.resolve();
        }),
      },
    },

    scripting: {
      executeScript: vi.fn((injection, callback) => {
        chromeMock.runtime.lastError = null;
        executionHistory.push({
          tabId: injection?.target?.tabId,
          frameIds: injection?.target?.frameIds || null,
          world: injection?.world || 'ISOLATED',
          files: injection?.files || null,
          hasFunc: typeof injection?.func === 'function',
          args: injection?.args || [],
        });

        const targetTabId = injection?.target?.tabId ?? currentTabId;
        const targetDom = getTargetPageDom(targetTabId);
        if (!targetDom) {
          const err = new Error(`No page realm for tabId ${targetTabId}`);
          chromeMock.runtime.lastError = { message: err.message };
          if (typeof callback === 'function') {
            callback(undefined);
            return undefined;
          }
          return Promise.reject(err);
        }

        const targetFrames = resolveTargetFrames(
          targetTabId,
          targetDom,
          injection?.target?.frameIds
        );
        if (targetFrames.length === 0) {
          const err = new Error(
            `No accessible frame realm for tabId ${targetTabId} frameIds ${JSON.stringify(
              injection?.target?.frameIds
            )}`
          );
          chromeMock.runtime.lastError = { message: err.message };
          if (typeof callback === 'function') {
            callback(undefined);
            return undefined;
          }
          return Promise.reject(err);
        }

        let promise;
        if (Array.isArray(injection.files) && injection.files.length > 0) {
          try {
            const results = [];
            for (const { frameId, dom, includeFrameId } of targetFrames) {
              for (const file of injection.files) {
                const resolved = resolveExtensionScriptPath(file);
                if (!resolved) {
                  throw new Error(`Extension script file not found: ${file}`);
                }
                const code = fs.readFileSync(resolved, 'utf8');
                const val = dom.window.eval(code);
                results.push(includeFrameId ? { frameId, result: val } : { result: val });
              }
            }
            promise = Promise.resolve(results);
          } catch (err) {
            chromeMock.runtime.lastError = { message: err.message };
            promise = Promise.reject(err);
          }
        } else if (typeof injection.func === 'function') {
          promise = Promise.all(
            targetFrames.map(({ frameId, dom, includeFrameId }) =>
              executeFuncInPage(dom, injection).then((val) =>
                includeFrameId ? { frameId, result: val } : { result: val }
              )
            )
          );
        } else {
          promise = Promise.resolve(
            targetFrames.map(({ frameId, includeFrameId }) =>
              includeFrameId ? { frameId, result: undefined } : { result: undefined }
            )
          );
        }

        if (typeof callback === 'function') {
          promise.then(
            (res) => callback(res),
            (err) => {
              chromeMock.runtime.lastError = { message: err.message };
              callback(undefined);
            }
          );
          return undefined;
        }
        return promise;
      }),

      registerContentScripts: vi.fn((scripts, cb) => {
        for (const s of scripts || []) {
          registeredContentScripts.set(s.id, structuredClone(s));
        }
        cb?.();
        return Promise.resolve();
      }),

      unregisterContentScripts: vi.fn((filter, cb) => {
        if (!filter || !filter.ids) {
          registeredContentScripts.clear();
        } else {
          for (const id of filter.ids) {
            registeredContentScripts.delete(id);
          }
        }
        cb?.();
        return Promise.resolve();
      }),

      updateContentScripts: vi.fn((scripts, cb) => {
        for (const s of scripts || []) {
          const existing = registeredContentScripts.get(s.id) || {};
          registeredContentScripts.set(s.id, { ...existing, ...structuredClone(s) });
        }
        cb?.();
        return Promise.resolve();
      }),

      getRegisteredContentScripts: vi.fn((filter, cb) => {
        let list = [...registeredContentScripts.values()];
        if (filter?.ids) {
          list = list.filter((s) => filter.ids.includes(s.id));
        }
        const cloned = structuredClone(list);
        cb?.(cloned);
        return Promise.resolve(cloned);
      }),
    },

    tabs: {
      query: vi.fn(async () => [
        { id: currentTabId, url: 'https://sap.example.test/app', active: true },
      ]),
      onRemoved: makeListenerGroup(new Set()),
      onUpdated: makeListenerGroup(new Set()),
    },

    // Test-control helpers (never read by production code)
    __test: {
      setInspectedTabId(id) {
        currentTabId = id;
      },
      registerPageRealm(tabId, dom) {
        pageRealms.set(tabId, dom);
      },
      registerFrameRealm(tabId, frameId, dom) {
        frameRealms.set(`${tabId}:${frameId}`, dom);
      },
      setSendMessageRejection(err) {
        sendMessageRejection = err;
      },
      emitRequestFinished(harEntry, bodyString = '', encoding = '') {
        const reqObj = {
          request: {
            url: harEntry.url,
            method: harEntry.method || 'GET',
            headers: harEntry.requestHeaders || [],
            postData: harEntry.postData ?? (harEntry.requestBody ? { text: harEntry.requestBody } : undefined),
          },
          response: {
            status: harEntry.status ?? 200,
            statusText: harEntry.statusText ?? 'OK',
            headers: harEntry.responseHeaders || [],
            content: {
              mimeType: harEntry.mimeType || 'application/json',
            },
          },
          time: harEntry.time ?? 42,
          startedDateTime: harEntry.startedDateTime || new Date().toISOString(),
          getContent(cb) {
            cb(bodyString, encoding);
          },
        };
        for (const listener of [...networkListeners]) {
          listener(reqObj);
        }
      },
      triggerInstalled(details = { reason: 'install' }) {
        for (const listener of [...installedListeners]) {
          listener(details);
        }
      },
      getExecutionHistory() {
        return [...executionHistory];
      },
      getStorageSnapshot() {
        const obj = {};
        for (const [k, v] of store.entries()) obj[k] = structuredClone(v);
        return obj;
      },
    },
  };

  globalThis.chrome = chromeMock;

  return {
    chromeMock,
    teardown() {
      for (const t of activeTimers) {
        clearTimeout(t);
      }
      activeTimers.clear();
      frameRealms.clear();
      networkListeners.clear();
      runtimeMessageListeners.clear();
      installedListeners.clear();
      storageChangedListeners.clear();
      registeredContentScripts.clear();
      executionHistory.length = 0;
      store.clear();
      if (prevChrome === undefined) {
        delete globalThis.chrome;
      } else {
        globalThis.chrome = prevChrome;
      }
    },
  };
}
