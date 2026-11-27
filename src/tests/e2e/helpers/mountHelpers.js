import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { mount, flushPromises } from '@vue/test-utils';
import { vi } from 'vitest';
import { createChromeMock } from './chromeMock.js';
import { createUi5PageMock } from './ui5Mock.js';
import { createPageRuntimeMock } from './pageRuntimeMock.js';
import { createHarEntry } from './fixtures.js';

const PROJECT_ROOT = path.resolve(__dirname, '../../../..');
let cachedCrossTabMod = null;
tryImportProjectModule('src/composables/useCrossTabSearch.js').then((mod) => {
  if (mod) cachedCrossTabMod = mod;
});

/**
 * Dynamically imports a project module only if it exists on disk, preventing
 * Vite static resolution failures while M1-M4 land concurrently.
 * Returns null if missing, or the loaded module namespace.
 */
export async function tryImportProjectModule(relPath) {
  const fullPath = path.join(PROJECT_ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    return null;
  }
  const normalized = fullPath.replace(/\\/g, '/');
  return import(/* @vite-ignore */ normalized);
}

/**
 * Evaluates a classic/IIFE or simple script (e.g. src/devTools.js, background.js, src/scripts/content.js)
 * against the active globalThis.chrome mock.
 */
export function runExtensionScript(relPath) {
  const fullPath = path.join(PROJECT_ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Extension script missing: ${relPath}`);
  }
  const code = fs.readFileSync(fullPath, 'utf8');
  const fn = new Function('chrome', 'console', 'window', 'document', code);
  fn(globalThis.chrome, console, globalThis.window, globalThis.document);
  return true;
}

/**
 * Sets up the complete Dual-Realm E2E context (Panel JSDOM + Inspected SAPUI5 Page JSDOM + Chrome Mock).
 */
export function setupE2eContext(options = {}) {
  const {
    inspectedTabId = 1,
    ui5 = { withDefaultFixtures: true },
    runtime = {},
    storageInitial = {},
    loadContentRelay = true,
    loadDevTools = false,
  } = options;

  const ui5Mock = createUi5PageMock(ui5);
  const pageRuntimeMock = createPageRuntimeMock(ui5Mock.pageDom, runtime);
  const chromeCtrl = createChromeMock({
    inspectedTabId,
    pageDom: ui5Mock.pageDom,
    storageInitial,
  });

  if (loadContentRelay) {
    ui5Mock.loadContentScript(chromeCtrl.chromeMock);
  }
  let devToolsInitialized = false;
  async function ensureDevToolsLoaded() {
    if (!loadDevTools || devToolsInitialized) return;
    devToolsInitialized = true;
    const mod = await tryImportProjectModule('src/devTools.js');
    if (mod && typeof mod.createCaptureController === 'function') {
      const ctrl = mod.createCaptureController(chromeCtrl.chromeMock, {
        initialPanelReady: true,
      });
      ctrl.attach();
    }
  }

  // Ensure clipboard & execCommand work in Vitest JSDOM panel environment
  const prevExecCommand = document.execCommand;
  document.execCommand = vi.fn(() => true);

  const prevClipboard = navigator.clipboard;
  const clipboardWrites = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: vi.fn(async (txt) => {
        clipboardWrites.push(txt);
      }),
    },
  });

  const mountedWrappers = [];

  async function flushAll(ms = 10) {
    await flushPromises();
    await new Promise((r) => setTimeout(r, ms));
    await flushPromises();
  }

  async function mountComponent(Component, mountOpts = {}) {
    await ensureDevToolsLoaded();
    const wrapper = mount(Component, {
      attachTo: document.body,
      ...mountOpts,
    });
    mountedWrappers.push(wrapper);
    await flushAll();
    return wrapper;
  }

  async function mountApp(mountOpts = {}) {
    const crossTab = await tryImportProjectModule('src/composables/useCrossTabSearch.js');
    if (crossTab) cachedCrossTabMod = crossTab;
    crossTab?.resetCrossTabSearch?.();
    const mod = await import('@/App.vue');
    return mountComponent(mod.default, mountOpts);
  }

  async function mountNetworkTab(mountOpts = {}) {
    const mod = await import('@/views/tabs/Network/index.vue');
    return mountComponent(mod.default, mountOpts);
  }

  async function mountComponentsTab(mountOpts = {}) {
    const mod = await import('@/views/tabs/Components/index.vue');
    return mountComponent(mod.default, mountOpts);
  }

  /**
   * Emits a network request either through devtools.network.onRequestFinished (if devTools.js is listening)
   * or directly as a chrome.runtime network-request message when testing the panel standalone.
   */
  async function emitCapturedRequest(harOverrides = {}, bodyString = '{}', encoding = '') {
    await ensureDevToolsLoaded();
    const entry = createHarEntry(harOverrides);
    if (chromeCtrl.chromeMock.devtools.network.onRequestFinished.hasListeners()) {
      chromeCtrl.chromeMock.__test.emitRequestFinished(entry, bodyString, encoding);
    } else {
      await chromeCtrl.chromeMock.runtime.sendMessage({
        type: 'network-request',
        tabId: chromeCtrl.chromeMock.devtools.inspectedWindow.tabId,
        data: {
          tabId: chromeCtrl.chromeMock.devtools.inspectedWindow.tabId,
          url: entry.url,
          method: entry.method,
          status: entry.status,
          statusText: entry.statusText,
          mimeType: entry.mimeType,
          durationMs: entry.time,
          requestHeaders: entry.requestHeaders,
          responseHeaders: entry.responseHeaders,
          payload: entry.postData,
          responseBody: bodyString,
        },
      });
    }
    await flushAll();
  }

  function teardown() {
    while (mountedWrappers.length > 0) {
      const w = mountedWrappers.pop();
      try {
        w.unmount();
      } catch {
        // ignore already unmounted
      }
    }
    pageRuntimeMock.teardown();
    ui5Mock.teardown();
    chromeCtrl.teardown();
    document.body.innerHTML = '';
    cachedCrossTabMod?.resetCrossTabSearch?.();
    document.execCommand = prevExecCommand;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: prevClipboard,
    });
  }

  return {
    ui5Mock,
    pageRuntimeMock,
    chromeMock: chromeCtrl.chromeMock,
    clipboardWrites,
    flushAll,
    mountComponent,
    mountApp,
    mountNetworkTab,
    mountComponentsTab,
    emitCapturedRequest,
    teardown,
  };
}

/**
 * Resilient opaque-box DOM query helpers supporting PT-BR and EN UI labels.
 */
export function findButton(wrapper, regex) {
  const buttons = wrapper.findAll('button');
  return (
    buttons.find((b) => {
      const txt = b.text().trim();
      const title = b.attributes('title') || '';
      const aria = b.attributes('aria-label') || '';
      return regex.test(txt) || regex.test(title) || regex.test(aria);
    }) || null
  );
}

export async function clickButton(wrapper, regex) {
  const btn = findButton(wrapper, regex);
  if (!btn) {
    throw new Error(
      `Button matching ${regex} not found. Available buttons: ${wrapper
        .findAll('button')
        .map((b) => `[text="${b.text().trim()}" title="${b.attributes('title') || ''}"]`)
        .join(', ')}`
    );
  }
  await btn.trigger('click');
  await flushPromises();
  return btn;
}

export function findInput(wrapper, regex) {
  const inputs = wrapper.findAll('input, textarea');
  return (
    inputs.find((el) => {
      const ph = el.attributes('placeholder') || '';
      const aria = el.attributes('aria-label') || '';
      const name = el.attributes('name') || '';
      return regex.test(ph) || regex.test(aria) || regex.test(name);
    }) || null
  );
}

export async function switchMainTab(wrapper, tab) {
  const regex = tab === 'Components' ? /Componentes|Components/i : /Rede|Network/i;
  return clickButton(wrapper, regex);
}

export async function switchNetworkSubTab(wrapper, subTab) {
  const map = {
    headers: /Cabeçalhos|Headers/i,
    payload: /^Payload$/i,
    response: /Resposta|Response/i,
    decode: /Decodificar|Decode/i,
  };
  return clickButton(wrapper, map[subTab]);
}

export async function selectRequestByText(wrapper, textMatch) {
  const items = wrapper.findAll('li');
  const target = items.find((li) =>
    textMatch instanceof RegExp ? textMatch.test(li.text()) : li.text().includes(textMatch)
  );
  if (!target) {
    throw new Error(`Request list item matching ${textMatch} not found`);
  }
  await target.trigger('click');
  await flushPromises();
  return target;
}

/**
 * Finds a button matching regex while excluding specific element(s) (e.g. a toolbar trigger)
 * and preferring later DOM nodes (modals/drawers rendered after toolbar/header).
 */
export function findButtonExcluding(wrapper, regex, excludeEls = []) {
  const excluded = new Set(excludeEls.filter(Boolean));
  const matches = wrapper.findAll('button').filter((b) => {
    if (excluded.has(b.element)) return false;
    const txt = b.text().trim();
    const title = b.attributes('title') || '';
    const aria = b.attributes('aria-label') || '';
    return regex.test(txt) || regex.test(title) || regex.test(aria);
  });
  return matches.at(-1) || null;
}

/**
 * Finds an input/textarea whose live DOM .value matches regex (works with Vue v-model).
 */
export function findInputByValue(wrapper, valueOrRegex) {
  return (
    wrapper.findAll('input, textarea').find((el) => {
      const val = String(el.element.value || '');
      return valueOrRegex instanceof RegExp
        ? valueOrRegex.test(val)
        : val.includes(String(valueOrRegex));
    }) || null
  );
}

/**
 * Finds the deepest component tree node matching controlId (avoiding root sap-ui-area ancestor match).
 */
export function findComponentNode(wrapper, controlId) {
  const byDataId = wrapper.find(`[data-id="${controlId}"]`);
  if (byDataId.exists()) return byDataId;
  const matches = wrapper
    .findAll('li, [role="treeitem"]')
    .filter((el) => el.text().includes(controlId));
  return matches.at(-1) || null;
}

/**
 * Clicks a component tree node matching controlId and flushes Vue updates.
 */
export async function clickComponentNode(wrapper, controlId) {
  const node = findComponentNode(wrapper, controlId);
  if (!node) {
    throw new Error(`Component tree node for "${controlId}" not found`);
  }
  const details = node.find('.node-details');
  await (details.exists() ? details : node).trigger('click');
  await flushPromises();
  return node;
}

/**
 * Finds the right-hand inspector pane container (excluding header and left-hand tree/filter pane).
 */
export function findInspectorContainer(wrapper) {
  const explicit = wrapper.find('[data-testid="control-inspector"], [data-testid="inspector-pane"]');
  if (explicit.exists()) return explicit;
  const pane = wrapper
    .findAll('div, section, aside')
    .find(
      (el) =>
        /Propriedades|Properties|Bindings|Modelos|Models/i.test(el.text()) &&
        !el.find('header').exists() &&
        !el.find('ul, [role="tree"]').exists() &&
        !el.find('input[placeholder*="Filtrar"], input[placeholder*="Filter"]').exists()
    );
  return pane || null;
}
