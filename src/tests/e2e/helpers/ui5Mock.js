import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const PROJECT_ROOT = path.resolve(__dirname, '../../../..');

function resolvePathSegments(obj, rawPath) {
  if (!rawPath || rawPath === '/') return obj;
  const parts = String(rawPath).replace(/^\/+/, '').split('/').filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (cur == null) return undefined;
    cur = cur[part];
  }
  return cur;
}

function setPathSegments(obj, rawPath, value) {
  const parts = String(rawPath).replace(/^\/+/, '').split('/').filter(Boolean);
  if (parts.length === 0) return false;
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (cur[part] == null || typeof cur[part] !== 'object') {
      cur[part] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    }
    cur = cur[part];
  }
  cur[parts[parts.length - 1]] = value;
  return true;
}

const CONTROL_PROPERTY_DEFS = {
  'sap.m.Input': {
    value: { name: 'value', type: 'string', defaultValue: '' },
    placeholder: { name: 'placeholder', type: 'string', defaultValue: '' },
    enabled: { name: 'enabled', type: 'boolean', defaultValue: true },
    visible: { name: 'visible', type: 'boolean', defaultValue: true },
    editable: { name: 'editable', type: 'boolean', defaultValue: true },
    maxLength: { name: 'maxLength', type: 'int', defaultValue: 0 },
  },
  'sap.m.Text': {
    text: { name: 'text', type: 'string', defaultValue: '' },
    visible: { name: 'visible', type: 'boolean', defaultValue: true },
    wrapping: { name: 'wrapping', type: 'boolean', defaultValue: true },
  },
  'sap.m.Label': {
    text: { name: 'text', type: 'string', defaultValue: '' },
    visible: { name: 'visible', type: 'boolean', defaultValue: true },
    required: { name: 'required', type: 'boolean', defaultValue: false },
  },
  'sap.m.Button': {
    text: { name: 'text', type: 'string', defaultValue: '' },
    enabled: { name: 'enabled', type: 'boolean', defaultValue: true },
    visible: { name: 'visible', type: 'boolean', defaultValue: true },
    type: { name: 'type', type: 'string', defaultValue: 'Default' },
  },
  'sap.m.CheckBox': {
    text: { name: 'text', type: 'string', defaultValue: '' },
    selected: { name: 'selected', type: 'boolean', defaultValue: false },
    enabled: { name: 'enabled', type: 'boolean', defaultValue: true },
    visible: { name: 'visible', type: 'boolean', defaultValue: true },
  },
  'sap.m.Select': {
    selectedKey: { name: 'selectedKey', type: 'string', defaultValue: '' },
    enabled: { name: 'enabled', type: 'boolean', defaultValue: true },
    visible: { name: 'visible', type: 'boolean', defaultValue: true },
  },
  'sap.m.Switch': {
    state: { name: 'state', type: 'boolean', defaultValue: false },
    enabled: { name: 'enabled', type: 'boolean', defaultValue: true },
    visible: { name: 'visible', type: 'boolean', defaultValue: true },
  },
  'sap.m.ObjectNumber': {
    number: { name: 'number', type: 'string', defaultValue: '' },
    unit: { name: 'unit', type: 'string', defaultValue: '' },
    state: { name: 'state', type: 'string', defaultValue: 'None' },
    visible: { name: 'visible', type: 'boolean', defaultValue: true },
  },
  'sap.m.ObjectIdentifier': {
    title: { name: 'title', type: 'string', defaultValue: '' },
    text: { name: 'text', type: 'string', defaultValue: '' },
    visible: { name: 'visible', type: 'boolean', defaultValue: true },
  },
  'sap.m.Table': {
    headerText: { name: 'headerText', type: 'string', defaultValue: '' },
    growingThreshold: { name: 'growingThreshold', type: 'int', defaultValue: 20 },
    visible: { name: 'visible', type: 'boolean', defaultValue: true },
  },
};

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Creates an isolated JSDOM SAPUI5 inspected page realm supporting UI5 1.x & 1.120+/2.x,
 * reactive JSONModel/ODataModel, composite/simple bindings, DOM rects, iframes, and content.js relay.
 */
export function createUi5PageMock(options = {}) {
  const {
    url = 'https://sap.example.test/app',
    version = '1.128.0',
    compat1x = true,
    withDefaultFixtures = false,
  } = options;

  const pageDom = new JSDOM(
    '<!doctype html><html><head><title>SAPUI5 App</title></head><body><div id="content" data-sap-ui-area="content"></div></body></html>',
    { url, runScripts: 'outside-only' }
  );
  const win = pageDom.window;
  const doc = win.document;
  let tornDown = false;

  function patchWindowPostMessage(targetWin) {
    targetWin.postMessage = (data, targetOrigin = '*') => {
      if (
        targetOrigin &&
        targetOrigin !== '*' &&
        targetOrigin !== targetWin.location.origin
      ) {
        return;
      }
      const clonedData = data === undefined ? undefined : structuredClone(data);
      queueMicrotask(() => {
        if (tornDown) return;
        try {
          const ev = new targetWin.MessageEvent('message', {
            data: clonedData,
            origin: targetWin.location.origin,
            source: targetWin,
          });
          targetWin.dispatchEvent(ev);
        } catch {
          // Ignore if window closed
        }
      });
    };
  }

  patchWindowPostMessage(win);

  const controlsMap = new Map();
  const modelsMap = new Map();
  const componentsMap = new Map();
  const rectMap = new Map();
  const bindingListeners = new Set();

  function createModelInstance(type, initialDataOrUrl, name = '') {
    const isOData = type === 'ODataModel';
    let data =
      typeof initialDataOrUrl === 'object' && initialDataOrUrl !== null
        ? structuredClone(initialDataOrUrl)
        : {};
    const serviceUrl = typeof initialDataOrUrl === 'string' ? initialDataOrUrl : '';

    const model = {
      sName: name,
      sServiceUrl: serviceUrl,
      oData: data,
      getMetadata() {
        return {
          getName: () =>
            isOData ? 'sap.ui.model.odata.v2.ODataModel' : 'sap.ui.model.json.JSONModel',
        };
      },
      getData() {
        return data;
      },
      setData(nextData) {
        data = structuredClone(nextData || {});
        model.oData = data;
        model.refresh(true);
      },
      getProperty(propPath) {
        return resolvePathSegments(data, propPath);
      },
      setProperty(propPath, val) {
        setPathSegments(data, propPath, val);
        model.oData = data;
        for (const notify of bindingListeners) {
          notify(model, propPath);
        }
        return true;
      },
      refresh() {
        for (const notify of bindingListeners) {
          notify(model, null);
        }
      },
    };
    return model;
  }

  function registerModel(name, dataOrUrl, type = 'JSONModel') {
    const modelName = name === '(Default)' ? '' : name || '';
    const model = createModelInstance(type, dataOrUrl, modelName);
    modelsMap.set(modelName, model);
    return model;
  }

  function setupSapNamespace(targetWin, localControls, localModels, localComponents) {
    const coreObj = {
      byId: (id) => localControls.get(id) || null,
      getModel: (name = '') => localModels.get(name || '') || null,
      setModel: (model, name = '') => {
        const norm = name === '(Default)' ? '' : name || '';
        if (model) model.sName = norm;
        localModels.set(norm, model);
      },
      getConfiguration: () => ({
        getLanguage: () => 'en-US',
        getTheme: () => 'sap_horizon',
      }),
      mUIAreas: {
        content: {
          getId: () => 'content',
          getContent: () => [...localControls.values()],
        },
      },
      get oModels() {
        return Object.fromEntries(localModels.entries());
      },
    };

    const elementRegistry = {
      get: (id) => localControls.get(id) || undefined,
      all: () => Object.fromEntries(localControls.entries()),
      forEach: (cb) => {
        for (const ctrl of localControls.values()) cb(ctrl);
      },
      size: () => localControls.size,
    };

    const componentRegistry = {
      get: (id) => localComponents.get(id) || undefined,
      all: () => Object.fromEntries(localComponents.entries()),
    };

    targetWin.sap = {
      ui: {
        version,
        getCore: compat1x ? () => coreObj : undefined,
        core: {
          Element: {
            registry: elementRegistry,
            getElementById: (id) => localControls.get(id) || null,
          },
          ComponentRegistry: componentRegistry,
        },
      },
    };
  }

  setupSapNamespace(win, controlsMap, modelsMap, componentsMap);

  function createControlInContext(targetDoc, localControls, localModels, config = {}) {
    const {
      id,
      type = 'sap.m.Text',
      parentId = 'content',
      props = {},
      bindings = [],
      rect = { top: 20, left: 30, width: 180, height: 32 },
    } = config;

    if (!id) throw new Error('Control id is required');

    const propDefs = {
      ...(CONTROL_PROPERTY_DEFS[type] || {
        text: { name: 'text', type: 'string', defaultValue: '' },
        value: { name: 'value', type: 'string', defaultValue: '' },
        enabled: { name: 'enabled', type: 'boolean', defaultValue: true },
        visible: { name: 'visible', type: 'boolean', defaultValue: true },
      }),
    };

    const state = {};
    for (const [k, def] of Object.entries(propDefs)) {
      state[k] = props[k] !== undefined ? props[k] : def.defaultValue;
    }
    for (const [k, v] of Object.entries(props)) {
      state[k] = v;
      if (!propDefs[k]) {
        propDefs[k] = { name: k, type: typeof v, defaultValue: v };
      }
    }

    const domEl = targetDoc.createElement('div');
    domEl.id = id;
    domEl.setAttribute('data-sap-ui', id);

    const computedRect = {
      top: rect.top ?? 20,
      left: rect.left ?? 30,
      width: rect.width ?? 180,
      height: rect.height ?? 32,
      right: (rect.left ?? 30) + (rect.width ?? 180),
      bottom: (rect.top ?? 20) + (rect.height ?? 32),
      x: rect.left ?? 30,
      y: rect.top ?? 20,
    };
    domEl.getBoundingClientRect = () => ({ ...computedRect });
    rectMap.set(domEl, computedRect);

    const parentEl = targetDoc.getElementById(parentId) || targetDoc.body;
    parentEl.appendChild(domEl);

    const mBindingInfos = {};
    const ctrl = {
      getId: () => id,
      getDomRef: () => domEl,
      getMetadata: () => ({
        getName: () => type,
        getAllProperties: () => ({ ...propDefs }),
      }),
      getProperty: (propName) => state[propName],
      setProperty: (propName, val) => {
        state[propName] = val;
        if (propName === 'text' || propName === 'value') {
          domEl.textContent = val == null ? '' : String(val);
        }
        return ctrl;
      },
      getModel: (modelName = '') => localModels.get(modelName || '') || null,
      mBindingInfos,
      getBindingInfo: (propName) => mBindingInfos[propName] || null,
      getBinding: (propName) => mBindingInfos[propName]?.binding || null,
    };

    // Attach property getters/setters dynamically
    for (const propName of Object.keys(propDefs)) {
      const cap = capitalize(propName);
      ctrl[`get${cap}`] = () => state[propName];
      ctrl[`set${cap}`] = (val) => {
        ctrl.setProperty(propName, val);
        return ctrl;
      };
    }

    // Initialize textContent for text/value
    if (state.text !== undefined) domEl.textContent = String(state.text ?? '');
    else if (state.value !== undefined) domEl.textContent = String(state.value ?? '');

    // Wire simple and composite bindings reactively
    for (const b of bindings) {
      const propName = b.property || 'value';
      const mode = b.mode || 'TwoWay';

      if (Array.isArray(b.parts) && b.parts.length > 0) {
        const partBindings = b.parts.map((p) => {
          const mName = p.model === '(Default)' ? '' : p.model || '';
          const m = localModels.get(mName) || null;
          return {
            sPath: p.path,
            sMode: mode,
            oModel: m,
            getPath: () => p.path,
            getModel: () => m,
            getBindingMode: () => mode,
            getExternalValue: () => (m ? m.getProperty(p.path) : undefined),
            setExternalValue: (val) => {
              if (m && mode === 'TwoWay') {
                m.setProperty(p.path, val);
              }
            },
          };
        });
        const evalComposite = () =>
          partBindings.map((pb) => pb.getExternalValue() ?? '').join(' ');
        if (props[propName] === undefined) {
          state[propName] = evalComposite();
          domEl.textContent = String(state[propName] ?? '');
        }
        mBindingInfos[propName] = {
          parts: b.parts.map((p) => ({ path: p.path, model: p.model || '' })),
          binding: {
            sPath: b.parts.map((p) => p.path).join(', '),
            sMode: mode,
            aBindings: partBindings,
            getBindings: () => partBindings,
            getBindingMode: () => mode,
            getExternalValue: evalComposite,
          },
        };
        bindingListeners.add(() => {
          state[propName] = evalComposite();
          domEl.textContent = String(state[propName] ?? '');
        });
      } else {
        const mName = b.model === '(Default)' ? '' : b.model || '';
        const model = localModels.get(mName) || null;
        const bindingObj = {
          sPath: b.path,
          sMode: mode,
          oModel: model,
          oValue: model ? model.getProperty(b.path) : b.value,
          getPath: () => b.path,
          getModel: () => model,
          getBindingMode: () => mode,
          getExternalValue: () => (model ? model.getProperty(b.path) : bindingObj.oValue),
          setExternalValue: (val) => {
            bindingObj.oValue = val;
            state[propName] = val;
            domEl.textContent = val == null ? '' : String(val);
            if (model && mode === 'TwoWay') {
              model.setProperty(b.path, val);
            }
          },
        };
        if (model && props[propName] === undefined) {
          const initial = model.getProperty(b.path);
          if (initial !== undefined) {
            state[propName] = initial;
            domEl.textContent = String(initial);
          }
        }
        mBindingInfos[propName] = { binding: bindingObj };
        bindingListeners.add((changedModel, changedPath) => {
          if (!model || changedModel !== model) return;
          if (!changedPath || changedPath === b.path) {
            const nextVal = model.getProperty(b.path);
            bindingObj.oValue = nextVal;
            state[propName] = nextVal;
            if (propName === 'text' || propName === 'value') {
              domEl.textContent = nextVal == null ? '' : String(nextVal);
            }
          }
        });
      }
    }

    localControls.set(id, ctrl);
    return ctrl;
  }

  // Stub document.elementFromPoint so element picker works authentically
  function installElementFromPoint(targetDoc) {
    targetDoc.elementFromPoint = (x, y) => {
      const entries = [...rectMap.entries()].reverse();
      for (const [el, r] of entries) {
        if (targetDoc.contains(el) && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          return el;
        }
      }
      return targetDoc.body;
    };
  }
  installElementFromPoint(doc);

  function createControl(config) {
    return createControlInContext(doc, controlsMap, modelsMap, config);
  }

  function registerComponent(id, rootControlId, modelName = '') {
    const comp = {
      getId: () => id,
      getMetadata: () => ({ getName: () => 'sap.ui.core.UIComponent' }),
      getModel: (name = modelName) => modelsMap.get(name || '') || null,
      getRootControl: () => controlsMap.get(rootControlId) || null,
    };
    componentsMap.set(id, comp);
    return comp;
  }

  function addSameOriginIframe(iframeId = 'same-origin-frame', setupFn) {
    const iframe = doc.createElement('iframe');
    iframe.id = iframeId;
    doc.getElementById('content').appendChild(iframe);
    const frameDoc = iframe.contentDocument;
    const frameWin = frameDoc.defaultView;
    patchWindowPostMessage(frameWin);
    installElementFromPoint(frameDoc);
    frameDoc.body.innerHTML = `<div id="${iframeId}-area" data-sap-ui-area="${iframeId}-area"></div>`;

    const frameControls = new Map();
    const frameModels = new Map();
    const frameComponents = new Map();
    setupSapNamespace(frameWin, frameControls, frameModels, frameComponents);

    const helper = {
      window: frameWin,
      document: frameDoc,
      registerModel: (name, data, type = 'JSONModel') => {
        const m = createModelInstance(type, data, name || '');
        frameModels.set(name || '', m);
        return m;
      },
      createControl: (cfg) =>
        createControlInContext(frameDoc, frameControls, frameModels, {
          parentId: `${iframeId}-area`,
          ...cfg,
        }),
    };
    if (typeof setupFn === 'function') setupFn(helper);
    return helper;
  }

  function addCrossOriginIframe(iframeId = 'cross-origin-frame') {
    const iframe = doc.createElement('iframe');
    iframe.id = iframeId;
    iframe.src = 'https://thirdparty.other-domain.test/widget';
    Object.defineProperty(iframe, 'contentDocument', {
      configurable: true,
      get() {
        throw new win.DOMException(
          "Blocked a frame with origin 'https://sap.example.test' from accessing a cross-origin frame.",
          'SecurityError'
        );
      },
    });
    doc.getElementById('content').appendChild(iframe);
    return iframe;
  }

  function loadControlsScript() {
    const filePath = path.join(PROJECT_ROOT, 'public/utils/controls.js');
    const code = fs.readFileSync(filePath, 'utf8');
    win.eval(code);
    return win.ui5Devtools;
  }

  function loadContentScript(chromeMock) {
    const filePath = path.join(PROJECT_ROOT, 'src/scripts/content.js');
    if (!fs.existsSync(filePath)) return false;
    const code = fs.readFileSync(filePath, 'utf8');
    // Execute content.js with page window & extension chrome context
    const runner = new Function('window', 'document', 'chrome', code);
    runner(win, doc, chromeMock);
    return true;
  }

  function triggerDomEvent(controlId, eventType = 'click') {
    const el = doc.getElementById(controlId);
    if (!el) throw new Error(`DOM element not found for control ${controlId}`);
    const r = el.getBoundingClientRect();
    const ev = new win.MouseEvent(eventType, {
      bubbles: true,
      cancelable: true,
      clientX: r.left + Math.max(1, r.width / 2),
      clientY: r.top + Math.max(1, r.height / 2),
    });
    el.dispatchEvent(ev);
    return ev;
  }

  if (withDefaultFixtures) {
    registerModel('', {
      employee: { pernr: '00012345', name: 'Renato Ordonho', active: true, hours: '8.00' },
    });
    registerModel('viewModel', {
      title: 'Timesheet Form',
      submitEnabled: true,
      status: 'APPROVED',
    });
    createControl({
      id: '__input0',
      type: 'sap.m.Input',
      props: { enabled: true, visible: true },
      bindings: [{ property: 'value', model: '', path: '/employee/name', mode: 'TwoWay' }],
      rect: { top: 20, left: 30, width: 180, height: 32 },
    });
    createControl({
      id: '__text0',
      type: 'sap.m.Text',
      props: { visible: true },
      bindings: [{ property: 'text', model: 'viewModel', path: '/title', mode: 'OneWay' }],
      rect: { top: 70, left: 30, width: 180, height: 32 },
    });
    createControl({
      id: '__btn0',
      type: 'sap.m.Button',
      props: { text: 'Save', enabled: true, visible: true },
      bindings: [{ property: 'enabled', model: 'viewModel', path: '/submitEnabled', mode: 'TwoWay' }],
      rect: { top: 120, left: 30, width: 180, height: 32 },
    });
  }

  return {
    pageDom,
    window: win,
    document: doc,
    controlsMap,
    modelsMap,
    componentsMap,
    registerModel,
    createControl,
    registerComponent,
    addSameOriginIframe,
    addCrossOriginIframe,
    loadControlsScript,
    loadContentScript,
    triggerDomEvent,
    teardown() {
      tornDown = true;
      bindingListeners.clear();
      controlsMap.clear();
      modelsMap.clear();
      componentsMap.clear();
      rectMap.clear();
      win.close();
    },
  };
}
