// public/utils/controls.js
// Classic IIFE injected into page MAIN world via chrome.scripting.executeScript

(() => {
  const VERSION = "2.0.0";
  if (
    window.ui5Devtools &&
    window.ui5Devtools.__installed &&
    window.ui5Devtools.version === VERSION
  ) {
    return;
  }

  const OVERLAY_ID = "ui5-devtool-highlight-overlay";
  const PICKER_OVERLAY_ID = "ui5-devtools-picker-overlay";
  const MAX_DOM_DEPTH = 150;
  const MAX_SERIALIZE_KEYS = 200;
  const MAX_STRING_LENGTH = 20000;

  let _pickerCleanups = [];
  let _pickerActive = false;

  // --- UI5 1.x & 1.120+/2.x RUNTIME ADAPTERS ---

  const _requireSync = (ownerWindow, moduleName) => {
    try {
      const req = ownerWindow && ownerWindow.sap && ownerWindow.sap.ui && ownerWindow.sap.ui.require;
      if (typeof req === "function") {
        return req(moduleName) || null;
      }
    } catch (e) {
      // Ignore missing AMD module errors
    }
    return null;
  };

  const _getUi5Api = (ownerWindow) => {
    const win = ownerWindow || window;
    const sapUi = win && win.sap && win.sap.ui ? win.sap.ui : null;
    if (!sapUi) {
      return {
        sapUi: null,
        core: null,
        Element: null,
        ComponentRegistry: null,
        Component: null,
      };
    }

    let core = null;
    try {
      if (typeof sapUi.getCore === "function") {
        core = sapUi.getCore();
      }
    } catch (e) {
      core = null;
    }
    if (!core) {
      core = _requireSync(win, "sap/ui/core/Core") || (sapUi.core && sapUi.core.Core) || null;
    }

    const Element =
      _requireSync(win, "sap/ui/core/Element") ||
      (sapUi.core && sapUi.core.Element) ||
      null;

    const ComponentRegistry =
      _requireSync(win, "sap/ui/core/ComponentRegistry") ||
      (sapUi.core && sapUi.core.ComponentRegistry) ||
      null;

    const Component =
      _requireSync(win, "sap/ui/core/Component") ||
      (sapUi.core && sapUi.core.Component) ||
      null;

    return { sapUi, core, Element, ComponentRegistry, Component };
  };

  const _hasUi5InWindow = (ownerWindow) => {
    try {
      const api = _getUi5Api(ownerWindow);
      return Boolean(api.sapUi && (api.core || api.Element || api.ComponentRegistry || api.Component));
    } catch (e) {
      return false;
    }
  };

  const _getUi5Version = (ownerWindow) => {
    try {
      const win = ownerWindow || window;
      const sapUi = win && win.sap && win.sap.ui ? win.sap.ui : null;
      if (!sapUi) return null;

      if (typeof sapUi.version === "string" && sapUi.version) {
        return sapUi.version;
      }
      if (sapUi.versioninfo && typeof sapUi.versioninfo.version === "string" && sapUi.versioninfo.version) {
        return sapUi.versioninfo.version;
      }
      if (typeof sapUi.getVersionInfo === "function") {
        try {
          const info = sapUi.getVersionInfo();
          if (info && typeof info.version === "string" && info.version) {
            return info.version;
          }
        } catch (e) {
          // ignore
        }
      }
      const api = _getUi5Api(win);
      if (api.core && typeof api.core.getConfiguration === "function") {
        const cfg = api.core.getConfiguration();
        if (cfg && typeof cfg.getVersion === "function") {
          const v = cfg.getVersion();
          if (v && typeof v.toString === "function") {
            const s = v.toString();
            if (s) return s;
          }
        }
      }
      const VersionInfo = _requireSync(win, "sap/ui/VersionInfo");
      if (VersionInfo && typeof VersionInfo.get === "function") {
        const vInfo = VersionInfo.get();
        if (vInfo && typeof vInfo.version === "string") return vInfo.version;
      }
    } catch (e) {
      // ignore
    }
    return null;
  };

  const _getElementById = (id, ownerWindow) => {
    if (!id) return null;
    try {
      const { core, Element } = _getUi5Api(ownerWindow);
      if (Element) {
        if (typeof Element.getElementById === "function") {
          const found = Element.getElementById(id);
          if (found) return found;
        }
        if (Element.registry && typeof Element.registry.get === "function") {
          const found = Element.registry.get(id);
          if (found) return found;
        }
      }
      if (core && typeof core.byId === "function") {
        const found = core.byId(id);
        if (found) return found;
      }
    } catch (e) {
      // ignore
    }
    return null;
  };

  const _getAllElements = (ownerWindow) => {
    const result = [];
    const seen = new Set();
    const pushEl = (el) => {
      if (el && !seen.has(el)) {
        seen.add(el);
        result.push(el);
      }
    };

    try {
      const { core, Element } = _getUi5Api(ownerWindow);
      if (Element && Element.registry && typeof Element.registry.all === "function") {
        const allMap = Element.registry.all();
        if (allMap && typeof allMap === "object") {
          Object.values(allMap).forEach(pushEl);
        }
      }
      if (core && core.mElements && typeof core.mElements === "object") {
        Object.values(core.mElements).forEach(pushEl);
      }
    } catch (e) {
      // ignore
    }
    return result;
  };

  const _getAllComponents = (ownerWindow) => {
    const result = [];
    const seen = new Set();
    const pushComp = (comp) => {
      if (comp && !seen.has(comp)) {
        seen.add(comp);
        result.push(comp);
      }
    };

    try {
      const { core, ComponentRegistry, Component } = _getUi5Api(ownerWindow);
      if (ComponentRegistry && typeof ComponentRegistry.all === "function") {
        const all = ComponentRegistry.all();
        if (all && typeof all === "object") Object.values(all).forEach(pushComp);
      }
      if (Component && Component.registry && typeof Component.registry.all === "function") {
        const all = Component.registry.all();
        if (all && typeof all === "object") Object.values(all).forEach(pushComp);
      }
      if (core && core.mObjects && core.mObjects.component && typeof core.mObjects.component === "object") {
        Object.values(core.mObjects.component).forEach(pushComp);
      }
      const allEls = _getAllElements(ownerWindow);
      for (const el of allEls) {
        if (typeof el.getComponentInstance === "function") {
          try {
            pushComp(el.getComponentInstance());
          } catch (e) {
            // ignore
          }
        }
      }
    } catch (e) {
      // ignore
    }
    return result;
  };

  // --- IFRAME & FRAMEPATH HELPERS ---

  const _resolveWindowByFramePath = (framePath) => {
    if (!Array.isArray(framePath) || framePath.length === 0) {
      return window;
    }
    let currentWin = window;
    for (let i = 0; i < framePath.length; i++) {
      const idx = Number(framePath[i]);
      if (!Number.isInteger(idx) || idx < 0) return null;
      try {
        const iframes = currentWin.document && currentWin.document.querySelectorAll("iframe");
        const iframeEl = iframes && iframes[idx];
        if (!iframeEl) return null;
        const nextWin = iframeEl.contentWindow;
        const nextDoc = iframeEl.contentDocument;
        if (!nextWin || !nextDoc) return null;
        currentWin = nextWin;
      } catch (e) {
        return null;
      }
    }
    return currentWin;
  };

  const _getFrameViewportOffset = (framePath) => {
    let left = 0;
    let top = 0;
    if (!Array.isArray(framePath) || framePath.length === 0) {
      return { left, top };
    }
    let currentWin = window;
    for (let i = 0; i < framePath.length; i++) {
      const idx = Number(framePath[i]);
      if (!Number.isInteger(idx) || idx < 0) break;
      try {
        const iframes = currentWin.document && currentWin.document.querySelectorAll("iframe");
        const iframeEl = iframes && iframes[idx];
        if (!iframeEl) break;
        const rect = iframeEl.getBoundingClientRect();
        const cs = currentWin.getComputedStyle ? currentWin.getComputedStyle(iframeEl) : null;
        left +=
          (rect ? rect.left : 0) +
          (iframeEl.clientLeft || 0) +
          (parseFloat(cs && cs.paddingLeft) || 0);
        top +=
          (rect ? rect.top : 0) +
          (iframeEl.clientTop || 0) +
          (parseFloat(cs && cs.paddingTop) || 0);
        if (!iframeEl.contentWindow) break;
        currentWin = iframeEl.contentWindow;
      } catch (e) {
        break;
      }
    }
    return { left, top };
  };

  const _getIframeIndex = (iframeEl, ownerDoc) => {
    try {
      if (!ownerDoc || typeof ownerDoc.querySelectorAll !== "function") return 0;
      const list = ownerDoc.querySelectorAll("iframe");
      const idx = Array.prototype.indexOf.call(list, iframeEl);
      return idx >= 0 ? idx : 0;
    } catch (e) {
      return 0;
    }
  };

  const _collectReachableFrames = (win = window, framePath = [], acc = []) => {
    try {
      if (!win || !win.document) return acc;
      acc.push({ win, doc: win.document, framePath: [...framePath] });
      const iframes = win.document.querySelectorAll("iframe");
      for (let i = 0; i < iframes.length; i++) {
        const iframe = iframes[i];
        try {
          if (iframe.contentWindow && iframe.contentDocument) {
            _collectReachableFrames(
              iframe.contentWindow,
              framePath.concat([i]),
              acc
            );
          }
        } catch (e) {
          // Cross-origin iframe - skip
        }
      }
    } catch (e) {
      // ignore
    }
    return acc;
  };

  // --- SAFE SERIALIZATION ---

  const _safeSerialize = (val, depth = 0, maxDepth = 6, seen = new Set()) => {
    if (val === null || val === undefined) return val;
    const t = typeof val;
    if (t === "boolean") return val;
    if (t === "number") return Number.isFinite(val) ? val : String(val);
    if (t === "string") {
      return val.length > MAX_STRING_LENGTH
        ? val.slice(0, MAX_STRING_LENGTH) + "...[Truncated]"
        : val;
    }
    if (t === "bigint") return val.toString();
    if (t === "function") return "[Function]";
    if (t === "symbol") return String(val);

    if (val instanceof Date) {
      return Number.isNaN(val.getTime()) ? "Invalid Date" : val.toISOString();
    }
    if (val instanceof RegExp) {
      return val.toString();
    }
    if (typeof Node !== "undefined" && val instanceof Node) {
      return "[DOMNode:" + (val.nodeName || "Node") + "]";
    }
    try {
      if (val && val === val.window) {
        return "[Window]";
      }
    } catch (e) {
      return "[Window]";
    }
    try {
      if (typeof val.getMetadata === "function" && typeof val.getId === "function") {
        return "[UI5Object:" + val.getId() + "]";
      }
    } catch (e) {
      return "[UI5Object]";
    }

    if (seen.has(val)) {
      return "[Circular]";
    }
    if (depth >= maxDepth) {
      return Array.isArray(val) ? "[Array(" + val.length + ")]" : "[Object]";
    }

    seen.add(val);
    try {
      if (Array.isArray(val)) {
        const len = Math.min(val.length, MAX_SERIALIZE_KEYS);
        const out = [];
        for (let i = 0; i < len; i++) {
          try {
            out.push(_safeSerialize(val[i], depth + 1, maxDepth, seen));
          } catch (e) {
            out.push("[Unreadable]");
          }
        }
        if (val.length > len) {
          out.push("...[+" + (val.length - len) + " more]");
        }
        return out;
      }

      const out = {};
      let keys;
      try {
        keys = Object.keys(val);
      } catch (e) {
        return "[UnreadableObject]";
      }
      const limit = Math.min(keys.length, MAX_SERIALIZE_KEYS);
      for (let i = 0; i < limit; i++) {
        const k = keys[i];
        try {
          out[k] = _safeSerialize(val[k], depth + 1, maxDepth, seen);
        } catch (e) {
          out[k] = "[Unreadable]";
        }
      }
      if (keys.length > limit) {
        out.__truncatedKeys = keys.length - limit;
      }
      return out;
    } finally {
      seen.delete(val);
    }
  };

  // --- CONTROL EXTRACTION HELPERS ---

  const _capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

  const _parseDateInput = (value) => {
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value;
    }
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    const odataMatch = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(trimmed);
    if (odataMatch) {
      const d = new Date(Number(odataMatch[1]));
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      const d = new Date(trimmed);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    return null;
  };

  const _getValueSafely = (ctrl) => {
    try {
      const parts = [];
      if (typeof ctrl.getTitle === "function") {
        const title = ctrl.getTitle();
        if (title) parts.push(`Title: "${title}"`);
      }
      if (typeof ctrl.getText === "function") {
        const text = ctrl.getText();
        if (text) parts.push(`Text: "${text}"`);
      }
      if (typeof ctrl.getNumber === "function") {
        const number = ctrl.getNumber();
        if (number || number === 0) {
          const unit = typeof ctrl.getUnit === "function" ? ctrl.getUnit() : "";
          parts.push(`Number: "${`${number} ${unit}`.trim()}"`);
        }
      }
      if (typeof ctrl.getValue === "function") {
        const value = ctrl.getValue();
        if (value !== undefined && value !== null && value !== "") {
          parts.push(`Value: "${value}"`);
        }
      }
      if (typeof ctrl.getDisplayValue === "function") {
        const displayValue = ctrl.getDisplayValue();
        if (displayValue) parts.push(`DisplayValue: "${displayValue}"`);
      }
      if (typeof ctrl.getDateValue === "function") {
        const oDate = ctrl.getDateValue();
        if (oDate) {
          parts.push(
            `Date: "${typeof oDate.toLocaleString === "function" ? oDate.toLocaleString() : String(oDate)}"`
          );
        }
      }
      if (typeof ctrl.getHtmlText === "function") {
        const htmlText = ctrl.getHtmlText();
        if (htmlText) parts.push(`HtmlText: "${htmlText}"`);
      }
      if (typeof ctrl.getSrc === "function") {
        const src = ctrl.getSrc();
        if (src) parts.push(`Src: "${src}"`);
      }
      if (typeof ctrl.getSelectedKey === "function") {
        const key = ctrl.getSelectedKey();
        if (key) parts.push(`SelectedKey: "${key}"`);
      }
      if (typeof ctrl.getSelected === "function") {
        const selected = ctrl.getSelected();
        if (typeof selected === "boolean") {
          parts.push(`Selected: ${selected}`);
        }
      }
      if (typeof ctrl.getState === "function") {
        const state = ctrl.getState();
        if (typeof state === "boolean") {
          parts.push(`State: ${state}`);
        }
      }
      return parts.length > 0 ? parts.join(" / ") : null;
    } catch (e) {
      return null;
    }
  };

  const _getBooleanSafely = (ctrl, method) => {
    try {
      if (typeof ctrl[method] === "function") return ctrl[method]();
    } catch (e) {
      // ignore
    }
    return null;
  };

  const _normalizeModelNameFromMap = (ctrl, targetModel, fallbackName) => {
    if (fallbackName !== undefined && fallbackName !== null && fallbackName !== "") {
      return fallbackName === "undefined" ? "(Default)" : String(fallbackName);
    }
    if (targetModel && ctrl) {
      const checkMap = (map) => {
        if (!map || typeof map !== "object") return null;
        for (const k of Object.keys(map)) {
          if (map[k] === targetModel) {
            return !k || k === "undefined" ? "(Default)" : k;
          }
        }
        return null;
      };
      const ownMatch = checkMap(ctrl.oModels);
      if (ownMatch) return ownMatch;
      const propMatch = checkMap(ctrl.oPropagatedProperties && ctrl.oPropagatedProperties.oModels);
      if (propMatch) return propMatch;
    }
    if (targetModel && targetModel.sName) {
      return targetModel.sName === "undefined" ? "(Default)" : String(targetModel.sName);
    }
    return "(Default)";
  };

  const _resolveBindingPath = (binding, rawPath) => {
    try {
      if (binding && typeof binding.getResolvedPath === "function") {
        const rp = binding.getResolvedPath();
        if (rp) return rp;
      }
    } catch (e) {
      // ignore
    }
    if (rawPath && typeof rawPath === "string" && rawPath.startsWith("/")) {
      return rawPath;
    }
    let ctxPath = null;
    try {
      ctxPath =
        binding && typeof binding.getContext === "function"
          ? binding.getContext() && binding.getContext().getPath && binding.getContext().getPath()
          : null;
    } catch (e) {
      ctxPath = null;
    }
    if (ctxPath && typeof ctxPath === "string") {
      if (!rawPath || rawPath === "N/A") return ctxPath;
      return `${ctxPath.replace(/\/$/, "")}/${rawPath}`;
    }
    return rawPath || "N/A";
  };

  const _isListBinding = (binding) => {
    return (
      binding &&
      typeof binding.getLength === "function" &&
      typeof binding.getValue !== "function" &&
      typeof binding.getExternalValue !== "function"
    );
  };

  const _readBindingValue = (binding) => {
    if (!binding) return undefined;
    if (_isListBinding(binding)) {
      try {
        return "[ListBinding len=" + binding.getLength() + "]";
      } catch (e) {
        return "[ListBinding]";
      }
    }
    try {
      if (typeof binding.getExternalValue === "function") {
        return binding.getExternalValue();
      }
    } catch (e) {
      // fallback below
    }
    try {
      if (typeof binding.getValue === "function") {
        return binding.getValue();
      }
    } catch (e) {
      // fallback below
    }
    return binding.oValue;
  };

  const _getBindingInfosSafely = (ctrl) => {
    const bindings = [];
    if (!ctrl || !ctrl.mBindingInfos || typeof ctrl.mBindingInfos !== "object") {
      return bindings;
    }

    for (const propertyName of Object.keys(ctrl.mBindingInfos)) {
      try {
        const bindingInfo = ctrl.mBindingInfos[propertyName];
        if (!bindingInfo) continue;
        const binding =
          bindingInfo.binding ||
          (typeof ctrl.getBinding === "function" ? ctrl.getBinding(propertyName) : null);
        if (!binding) continue;

        let parts = null;
        let isComposite = false;
        let path = "N/A";
        let contextPath = null;
        let resolvedPath = "N/A";
        let model = "(Default)";
        let modelType = "";

        if (Array.isArray(bindingInfo.parts) && bindingInfo.parts.length > 0) {
          const innerBindings =
            typeof binding.getBindings === "function" ? binding.getBindings() || [] : [];
          parts = bindingInfo.parts.map((partSpec, idx) => {
            const inner = innerBindings[idx] || null;
            const partRawPath =
              (inner && (typeof inner.getPath === "function" ? inner.getPath() : inner.sPath)) ||
              (partSpec && partSpec.path) ||
              "N/A";
            let partCtxPath = null;
            try {
              partCtxPath =
                inner && typeof inner.getContext === "function"
                  ? inner.getContext() && inner.getContext().getPath && inner.getContext().getPath()
                  : null;
            } catch (e) {
              partCtxPath = null;
            }
            const partResolved = inner
              ? _resolveBindingPath(inner, partRawPath)
              : partRawPath;
            const partModelObj =
              (inner && (typeof inner.getModel === "function" ? inner.getModel() : inner.oModel)) ||
              null;
            const partModelName = _normalizeModelNameFromMap(
              ctrl,
              partModelObj,
              partSpec && partSpec.model
            );
            const partModelType =
              (partModelObj &&
                typeof partModelObj.getMetadata === "function" &&
                partModelObj.getMetadata() &&
                partModelObj.getMetadata().getName &&
                partModelObj.getMetadata().getName()) ||
              "";
            const partMode =
              (inner &&
                (typeof inner.getBindingMode === "function"
                  ? inner.getBindingMode()
                  : inner.sMode)) ||
              (partSpec && partSpec.mode) ||
              "N/A";
            const partVal = inner ? _safeSerialize(_readBindingValue(inner), 0, 3) : undefined;
            return {
              model: partModelName,
              modelType: partModelType,
              path: partRawPath,
              contextPath: partCtxPath,
              resolvedPath: partResolved,
              mode: partMode,
              value: partVal,
            };
          });

          isComposite = parts.length > 1;
          path = parts.map((p) => p.path).join(", ");
          model = parts.map((p) => p.model).join(", ");
          resolvedPath = parts.map((p) => p.resolvedPath).join(", ");
          if (parts.length === 1) {
            contextPath = parts[0].contextPath;
            modelType = parts[0].modelType;
          }
        } else {
          const rawPath =
            (typeof binding.getPath === "function" ? binding.getPath() : undefined) ??
            binding.sPath ??
            bindingInfo.path ??
            "N/A";
          path = rawPath;
          try {
            contextPath =
              typeof binding.getContext === "function"
                ? binding.getContext() && binding.getContext().getPath && binding.getContext().getPath()
                : null;
          } catch (e) {
            contextPath = null;
          }
          resolvedPath = _resolveBindingPath(binding, rawPath);
          const modelObj =
            (typeof binding.getModel === "function" ? binding.getModel() : undefined) ??
            binding.oModel ??
            null;
          model = _normalizeModelNameFromMap(ctrl, modelObj, bindingInfo.model);
          modelType =
            (modelObj &&
              typeof modelObj.getMetadata === "function" &&
              modelObj.getMetadata() &&
              modelObj.getMetadata().getName &&
              modelObj.getMetadata().getName()) ||
            "";
        }

        const rawValue = _readBindingValue(binding);
        const serializedVal = _safeSerialize(rawValue, 0, 3);
        const mode =
          (typeof binding.getBindingMode === "function"
            ? binding.getBindingMode()
            : undefined) ??
          binding.sMode ??
          bindingInfo.mode ??
          "N/A";
        const listFlag = _isListBinding(binding);
        const editable =
          !isComposite &&
          mode !== "OneTime" &&
          !modelType.includes("ResourceModel") &&
          !listFlag;

        let valueType = "string";
        try {
          const bType = typeof binding.getType === "function" ? binding.getType() : null;
          const bTypeName =
            bType &&
            typeof bType.getMetadata === "function" &&
            bType.getMetadata() &&
            bType.getMetadata().getName &&
            bType.getMetadata().getName();
          if (bTypeName) {
            valueType = bTypeName;
          } else if (typeof rawValue === "boolean") {
            valueType = "boolean";
          } else if (typeof rawValue === "number") {
            valueType = Number.isInteger(rawValue) ? "int" : "float";
          } else if (rawValue instanceof Date) {
            valueType = "date";
          } else if (rawValue && typeof rawValue === "object") {
            valueType = Array.isArray(rawValue) ? "array" : "object";
          }
        } catch (e) {
          // keep default
        }

        bindings.push({
          property: propertyName,
          model,
          modelType,
          path,
          contextPath,
          resolvedPath,
          mode,
          value: serializedVal,
          valueType,
          parts,
          isComposite,
          editable,
        });
      } catch (e) {
        // Skip broken binding info cleanly
      }
    }

    return bindings;
  };

  const _getControlPropertiesSafely = (ctrl) => {
    const props = [];
    if (!ctrl) return props;
    const seen = new Set();

    try {
      const meta = typeof ctrl.getMetadata === "function" ? ctrl.getMetadata() : null;
      const allProps = meta && typeof meta.getAllProperties === "function" ? meta.getAllProperties() : null;
      if (allProps && typeof allProps === "object") {
        for (const propName of Object.keys(allProps)) {
          seen.add(propName);
          const propMeta = allProps[propName] || {};
          const propType =
            propMeta.type ||
            (typeof propMeta.getType === "function" ? propMeta.getType() : null) ||
            "string";
          const defaultVal =
            propMeta.defaultValue !== undefined
              ? propMeta.defaultValue
              : typeof propMeta.getDefaultValue === "function"
              ? propMeta.getDefaultValue()
              : undefined;

          let val;
          try {
            if (typeof ctrl.getProperty === "function") {
              val = ctrl.getProperty(propName);
            } else {
              const getter = ctrl["get" + _capitalize(propName)];
              if (typeof getter === "function") val = getter.call(ctrl);
            }
          } catch (e) {
            val = undefined;
          }

          const bound = Boolean(ctrl.mBindingInfos && ctrl.mBindingInfos[propName]);
          props.push({
            name: propName,
            type: String(propType || "string"),
            value: _safeSerialize(val, 0, 3),
            defaultValue: _safeSerialize(defaultVal, 0, 2),
            bound,
            editable: !bound,
          });
        }
      }
    } catch (e) {
      // Fallback below
    }

    if (props.length === 0) {
      const fallbackProps = [
        ["title", "string"],
        ["text", "string"],
        ["value", "string"],
        ["placeholder", "string"],
        ["tooltip", "string"],
        ["number", "string"],
        ["unit", "string"],
        ["displayValue", "string"],
        ["selectedKey", "string"],
        ["selected", "boolean"],
        ["state", "boolean"],
        ["enabled", "boolean"],
        ["visible", "boolean"],
        ["editable", "boolean"],
      ];
      for (const [propName, fallbackType] of fallbackProps) {
        if (seen.has(propName)) continue;
        let val;
        let hasProp = false;
        try {
          const getter = ctrl["get" + _capitalize(propName)];
          if (typeof getter === "function") {
            val = getter.call(ctrl);
            hasProp = true;
          } else if (typeof ctrl.getProperty === "function") {
            val = ctrl.getProperty(propName);
            if (val !== undefined) hasProp = true;
          }
        } catch (e) {
          hasProp = false;
        }
        if (hasProp) {
          const bound = Boolean(ctrl.mBindingInfos && ctrl.mBindingInfos[propName]);
          const inferredType =
            typeof val === "boolean"
              ? "boolean"
              : typeof val === "number"
              ? Number.isInteger(val)
                ? "int"
                : "float"
              : val instanceof Date
              ? "date"
              : fallbackType;
          props.push({
            name: propName,
            type: inferredType,
            value: _safeSerialize(val, 0, 3),
            defaultValue: undefined,
            bound,
            editable: !bound,
          });
        }
      }
    }

    return props;
  };

  // --- TREE CONSTRUCTION ---

  const _createRenderedTreeModel = (
    nodeElement,
    resultArray,
    ownerWindow,
    framePath,
    depth,
    visitedControlIds,
    counterState
  ) => {
    if (!nodeElement || typeof nodeElement.getAttribute !== "function") return;
    if (depth > MAX_DOM_DEPTH) return;
    if (nodeElement.id === OVERLAY_ID || nodeElement.id === PICKER_OVERLAY_ID) return;

    let controlId = nodeElement.getAttribute("data-sap-ui");
    let control = controlId ? _getElementById(controlId, ownerWindow) : null;

    if (!control && nodeElement.id) {
      const candidate = _getElementById(nodeElement.id, ownerWindow);
      try {
        if (candidate && typeof candidate.getDomRef === "function" && candidate.getDomRef() === nodeElement) {
          control = candidate;
        }
      } catch (e) {
        // ignore
      }
    }

    let subResult = resultArray;

    if (control) {
      const resolvedId = typeof control.getId === "function" ? control.getId() : controlId || nodeElement.id;
      if (!visitedControlIds.has(resolvedId)) {
        visitedControlIds.add(resolvedId);
        let controlName = "Unknown";
        try {
          controlName =
            (control.getMetadata && control.getMetadata() && control.getMetadata().getName && control.getMetadata().getName()) ||
            "Unknown";
        } catch (e) {
          controlName = "Unknown";
        }

        const info = {
          id: resolvedId,
          name: controlName,
          type: "sap-ui-control",
          framePath: [...framePath],
          value: _getValueSafely(control),
          enabled: _getBooleanSafely(control, "getEnabled"),
          visible: _getBooleanSafely(control, "getVisible"),
          properties: _getControlPropertiesSafely(control),
          bindings: _getBindingInfosSafely(control),
          content: [],
        };
        resultArray.push(info);
        subResult = info.content;
      }
    } else if (nodeElement.hasAttribute("data-sap-ui-area")) {
      counterState.uiAreaCounter += 1;
      const info = {
        id: nodeElement.id || `ui-area-${counterState.uiAreaCounter}`,
        name: "sap-ui-area",
        type: "data-sap-ui",
        framePath: [...framePath],
        content: [],
      };
      resultArray.push(info);
      subResult = info.content;
    }

    const children = nodeElement.children || [];
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (!child) continue;
      if (child.tagName === "IFRAME") {
        const iframeIdx = _getIframeIndex(child, ownerWindow.document);
        const childFramePath = framePath.concat([iframeIdx]);
        try {
          const childDoc = child.contentDocument;
          const childWin = child.contentWindow || (childDoc && childDoc.defaultView);
          if (childDoc && childWin && childDoc.body) {
            _createRenderedTreeModel(
              childDoc.body,
              subResult,
              childWin,
              childFramePath,
              depth + 1,
              new Set(),
              counterState
            );
          }
        } catch (e) {
          subResult.push({
            id: child.id || `iframe-cross-origin-${iframeIdx}`,
            name: "Iframe (Acesso Bloqueado)",
            type: "iframe-blocked",
            framePath: childFramePath,
            content: [],
          });
        }
      } else {
        _createRenderedTreeModel(
          child,
          subResult,
          ownerWindow,
          framePath,
          depth + 1,
          visitedControlIds,
          counterState
        );
      }
    }
  };

  const createTree = () => {
    try {
      const arvoreFinal = [];
      const counterState = { uiAreaCounter: 0 };
      if (document && document.body) {
        _createRenderedTreeModel(
          document.body,
          arvoreFinal,
          window,
          [],
          0,
          new Set(),
          counterState
        );
      }
      const frames = _collectReachableFrames(window, [], []);
      const topVersion = _getUi5Version(window);
      let ui5Detected = _hasUi5InWindow(window);
      const iframeVersions = [];
      for (const f of frames) {
        const fVer = _getUi5Version(f.win);
        if (fVer && fVer !== topVersion && !iframeVersions.includes(fVer)) {
          iframeVersions.push(fVer);
        }
        if (!ui5Detected) ui5Detected = _hasUi5InWindow(f.win);
      }
      const ui5Version = topVersion
        ? iframeVersions.length > 0
          ? `${topVersion} | iframe: ${iframeVersions.join(", ")}`
          : topVersion
        : iframeVersions[0] || null;
      return {
        sucesso: true,
        ui5Detected,
        ui5Version,
        arvore: arvoreFinal,
      };
    } catch (e) {
      return {
        sucesso: false,
        ui5Detected: _hasUi5InWindow(window),
        ui5Version: _getUi5Version(window),
        arvore: [],
        erro: e && e.message ? e.message : String(e),
      };
    }
  };

  // --- MODELS SNAPSHOT ---

  const _snapshotSingleModel = (model, modelName, ownerInfo, framePath) => {
    let className = "Model";
    try {
      className =
        (model.getMetadata && model.getMetadata() && model.getMetadata().getName && model.getMetadata().getName()) ||
        "Model";
    } catch (e) {
      className = "Model";
    }

    let data = null;
    let isEditable = false;
    let readOnlyReason = null;
    let pendingChanges = false;

    if (className.includes("ResourceModel")) {
      const bundleMap = {};
      try {
        const bundle =
          (typeof model.getResourceBundle === "function" ? model.getResourceBundle() : null) ||
          model._oResourceBundle ||
          null;
        if (bundle && Array.isArray(bundle.aPropertyFiles)) {
          for (const pf of bundle.aPropertyFiles) {
            if (pf && pf.mProperties && typeof pf.mProperties === "object") {
              Object.assign(bundleMap, pf.mProperties);
            }
          }
        } else if (bundle && bundle.mProperties && typeof bundle.mProperties === "object") {
          Object.assign(bundleMap, bundle.mProperties);
        }
      } catch (e) {
        // ignore async or unreadable bundles
      }
      data = _safeSerialize(bundleMap, 0, 3);
      isEditable = false;
      readOnlyReason = "ResourceModel (i18n) é somente leitura.";
    } else if (className.includes("odata.v4.ODataModel")) {
      let bindingsCount = 0;
      try {
        if (typeof model.getBindings === "function") {
          const list = model.getBindings();
          if (Array.isArray(list)) bindingsCount = list.length;
        }
      } catch (e) {
        bindingsCount = 0;
      }
      try {
        pendingChanges =
          typeof model.hasPendingChanges === "function" ? Boolean(model.hasPendingChanges()) : false;
      } catch (e) {
        pendingChanges = false;
      }
      data = _safeSerialize(
        {
          serviceUrl:
            model.sServiceUrl ||
            (typeof model.getServiceUrl === "function" ? model.getServiceUrl() : "") ||
            "",
          bindingsCount,
        },
        0,
        4
      );
      isEditable = false;
      readOnlyReason = "Modelos OData v4 devem ser editados via controles ou contextos vinculados.";
    } else if (className.includes("odata.")) {
      let raw = null;
      try {
        raw = model.oData !== undefined ? model.oData : typeof model.getData === "function" ? model.getData("/") : null;
      } catch (e) {
        raw = null;
      }
      try {
        pendingChanges =
          typeof model.hasPendingChanges === "function" ? Boolean(model.hasPendingChanges()) : false;
      } catch (e) {
        pendingChanges = false;
      }
      data = _safeSerialize(raw, 0, 5);
      isEditable = typeof model.setProperty === "function";
      if (!isEditable) {
        readOnlyReason = "Este modelo OData não expõe setProperty().";
      }
    } else {
      let raw = null;
      try {
        raw = typeof model.getData === "function" ? model.getData() : model.oData;
        if (raw === undefined && model.oData !== undefined) raw = model.oData;
      } catch (e) {
        raw = model.oData !== undefined ? model.oData : null;
      }
      data = _safeSerialize(raw, 0, 6);
      isEditable = typeof model.setProperty === "function";
      if (!isEditable) {
        readOnlyReason = "Modelo não suporta edição via setProperty().";
      }
    }

    const displayName = !modelName || modelName === "undefined" ? "(Default)" : String(modelName);
    const frameKey = framePath.length > 0 ? framePath.join(".") : "top";
    return {
      id: `${frameKey}::${ownerInfo.ownerId}::${displayName}`,
      name: displayName,
      type: className,
      ownerId: ownerInfo.ownerId,
      ownerType: ownerInfo.ownerType,
      ownerName: ownerInfo.ownerName,
      framePath: [...framePath],
      data,
      isEditable,
      readOnlyReason,
      pendingChanges,
    };
  };

  const getModels = () => {
    try {
      const models = [];
      const frames = _collectReachableFrames(window, [], []);

      for (const frame of frames) {
        const { win, framePath } = frame;
        const { core } = _getUi5Api(win);
        const seenModelInstances = new Set();
        const owners = [];

        if (core) {
          owners.push({
            ownerId: "__core__",
            ownerType: "core",
            ownerName: "sap.ui.core.Core",
            owner: core,
          });
        }

        const components = _getAllComponents(win);
        for (const comp of components) {
          try {
            const compId = typeof comp.getId === "function" ? comp.getId() : null;
            if (!compId) continue;
            const compName =
              (comp.getMetadata && comp.getMetadata() && comp.getMetadata().getName && comp.getMetadata().getName()) ||
              "Component";
            owners.push({
              ownerId: compId,
              ownerType: "component",
              ownerName: compName,
              owner: comp,
            });
          } catch (e) {
            // ignore
          }
        }

        const elements = _getAllElements(win);
        for (const el of elements) {
          try {
            const hasOwnModels =
              (el.oModels && typeof el.oModels === "object" && Object.keys(el.oModels).length > 0) ||
              (typeof el.getModel === "function" &&
                el.getMetadata &&
                el.getMetadata().getName &&
                el.getMetadata().getName().includes("View"));
            if (!hasOwnModels) continue;
            const elId = typeof el.getId === "function" ? el.getId() : null;
            if (!elId) continue;
            const elName =
              (el.getMetadata && el.getMetadata() && el.getMetadata().getName && el.getMetadata().getName()) ||
              "Control";
            owners.push({
              ownerId: elId,
              ownerType: "control",
              ownerName: elName,
              owner: el,
            });
          } catch (e) {
            // ignore
          }
        }

        for (const ownerInfo of owners) {
          const owner = ownerInfo.owner;
          if (!owner) continue;
          if (owner.oModels && typeof owner.oModels === "object") {
            for (const key of Object.keys(owner.oModels)) {
              const model = owner.oModels[key];
              if (!model || seenModelInstances.has(model)) continue;
              seenModelInstances.add(model);
              models.push(_snapshotSingleModel(model, key, ownerInfo, framePath));
            }
          } else if (typeof owner.getModel === "function") {
            try {
              const defModel = owner.getModel();
              if (defModel && !seenModelInstances.has(defModel)) {
                seenModelInstances.add(defModel);
                models.push(_snapshotSingleModel(defModel, "", ownerInfo, framePath));
              }
            } catch (e) {
              // ignore
            }
          }
        }

        // Discover unseen models (default or named) attached via element bindings or el.getModel()
        for (const el of elements) {
          try {
            const elId = (typeof el.getId === "function" ? el.getId() : null) || "__element__";
            const elName =
              (el.getMetadata && el.getMetadata() && el.getMetadata().getName && el.getMetadata().getName()) ||
              "Control";
            const elOwnerInfo = {
              ownerId: elId,
              ownerType: "control",
              ownerName: elName,
              owner: el,
            };

            const registerDiscoveredModel = (model, hintName) => {
              if (!model || seenModelInstances.has(model)) return;
              seenModelInstances.add(model);
              const resolvedName = _normalizeModelNameFromMap(el, model, hintName);
              models.push(_snapshotSingleModel(model, resolvedName, elOwnerInfo, framePath));
            };

            if (el.mBindingInfos && typeof el.mBindingInfos === "object") {
              for (const propName of Object.keys(el.mBindingInfos)) {
                const bInfo = el.mBindingInfos[propName];
                if (!bInfo) continue;
                const binding =
                  bInfo.binding ||
                  (typeof el.getBinding === "function" ? el.getBinding(propName) : null);

                if (binding) {
                  const directModel =
                    (typeof binding.getModel === "function" ? binding.getModel() : undefined) ??
                    binding.oModel ??
                    null;
                  registerDiscoveredModel(directModel, bInfo.model);

                  const innerBindings =
                    typeof binding.getBindings === "function"
                      ? binding.getBindings()
                      : Array.isArray(binding.aBindings)
                      ? binding.aBindings
                      : null;
                  if (Array.isArray(innerBindings)) {
                    for (let i = 0; i < innerBindings.length; i++) {
                      const inner = innerBindings[i];
                      if (!inner) continue;
                      const partSpec = Array.isArray(bInfo.parts) ? bInfo.parts[i] : null;
                      const partModel =
                        (typeof inner.getModel === "function" ? inner.getModel() : undefined) ??
                        inner.oModel ??
                        null;
                      registerDiscoveredModel(partModel, partSpec && partSpec.model);
                    }
                  }
                }

                if (typeof el.getModel === "function") {
                  if (bInfo.model !== undefined) {
                    const mName =
                      !bInfo.model || bInfo.model === "(Default)" || bInfo.model === "undefined"
                        ? undefined
                        : bInfo.model;
                    registerDiscoveredModel(el.getModel(mName), bInfo.model);
                  }
                  if (Array.isArray(bInfo.parts)) {
                    for (const partSpec of bInfo.parts) {
                      if (!partSpec || partSpec.model === undefined) continue;
                      const mName =
                        !partSpec.model || partSpec.model === "(Default)" || partSpec.model === "undefined"
                          ? undefined
                          : partSpec.model;
                      registerDiscoveredModel(el.getModel(mName), partSpec.model);
                    }
                  }
                }
              }
            }

            if (typeof el.getModel === "function") {
              const defModel = el.getModel();
              registerDiscoveredModel(defModel, "");
            }
          } catch (e) {
            // ignore element inspection errors
          }
        }
      }

      return { sucesso: true, models };
    } catch (e) {
      return {
        sucesso: false,
        models: [],
        erro: e && e.message ? e.message : String(e),
      };
    }
  };

  // --- LIVE MUTATIONS ---

  const setControlProperty = (controlId, propertyName, value, framePath = []) => {
    try {
      if (!controlId || !propertyName) {
        return { sucesso: false, erro: "controlId e propertyName são obrigatórios." };
      }
      const ownerWindow = _resolveWindowByFramePath(framePath);
      if (!ownerWindow) {
        return { sucesso: false, erro: "Frame de destino não acessível." };
      }
      const ctrl = _getElementById(controlId, ownerWindow);
      if (!ctrl) {
        return { sucesso: false, erro: `Controle "${controlId}" não encontrado.` };
      }

      const { core } = _getUi5Api(ownerWindow);
      let nextVal = value;
      try {
        const meta = typeof ctrl.getMetadata === "function" ? ctrl.getMetadata() : null;
        const propMeta =
          meta && typeof meta.getAllProperties === "function"
            ? (meta.getAllProperties() || {})[propertyName]
            : null;
        const propType = String(
          (propMeta && (propMeta.type || (typeof propMeta.getType === "function" ? propMeta.getType() : ""))) ||
            ""
        ).toLowerCase();
        const currentVal =
          typeof ctrl.getProperty === "function" ? ctrl.getProperty(propertyName) : undefined;
        if ((propType.includes("date") || currentVal instanceof Date) && typeof value === "string") {
          const parsedDate = _parseDateInput(value);
          if (parsedDate) nextVal = parsedDate;
        }
      } catch (e) {
        // ignore type probing errors
      }

      const setterName = "set" + _capitalize(propertyName);
      if (typeof ctrl.setProperty === "function") {
        ctrl.setProperty(propertyName, nextVal);
      } else if (typeof ctrl[setterName] === "function") {
        ctrl[setterName](nextVal);
      } else {
        return {
          sucesso: false,
          erro: `Controle "${controlId}" não possui setter para "${propertyName}".`,
        };
      }

      try {
        if (typeof ctrl.rerender === "function") ctrl.rerender();
      } catch (e) {
        // ignore
      }
      try {
        if (core && typeof core.applyChanges === "function") core.applyChanges();
      } catch (e) {
        // ignore
      }

      let appliedValue;
      try {
        if (typeof ctrl.getProperty === "function") {
          appliedValue = ctrl.getProperty(propertyName);
        } else if (typeof ctrl["get" + _capitalize(propertyName)] === "function") {
          appliedValue = ctrl["get" + _capitalize(propertyName)]();
        }
      } catch (e) {
        appliedValue = nextVal;
      }

      return { sucesso: true, appliedValue: _safeSerialize(appliedValue, 0, 3) };
    } catch (e) {
      return {
        sucesso: false,
        erro: e && e.message ? e.message : String(e),
      };
    }
  };

  const setBindingValue = (controlId, propertyName, value, framePath = []) => {
    try {
      if (!controlId || !propertyName) {
        return { sucesso: false, erro: "controlId e propertyName são obrigatórios." };
      }
      const ownerWindow = _resolveWindowByFramePath(framePath);
      if (!ownerWindow) {
        return { sucesso: false, erro: "Frame de destino não acessível." };
      }
      const ctrl = _getElementById(controlId, ownerWindow);
      if (!ctrl) {
        return { sucesso: false, erro: `Controle "${controlId}" não encontrado.` };
      }

      const { core } = _getUi5Api(ownerWindow);
      const bindingInfo = ctrl.mBindingInfos && ctrl.mBindingInfos[propertyName];
      const binding =
        (bindingInfo && bindingInfo.binding) ||
        (typeof ctrl.getBinding === "function" ? ctrl.getBinding(propertyName) : null);

      if (!binding) {
        return {
          sucesso: false,
          erro: `Binding para propriedade "${propertyName}" não encontrado.`,
        };
      }

      if (bindingInfo && Array.isArray(bindingInfo.parts) && bindingInfo.parts.length > 1) {
        return {
          sucesso: false,
          erro: "Bindings compostos (múltiplas partes) devem ser editados diretamente no modelo.",
        };
      }

      if (_isListBinding(binding)) {
        return {
          sucesso: false,
          erro: "ListBinding não suporta edição escalar direta.",
        };
      }

      const mode =
        (typeof binding.getBindingMode === "function" ? binding.getBindingMode() : undefined) ??
        binding.sMode ??
        "";
      if (mode === "OneTime") {
        return {
          sucesso: false,
          erro: "Bindings com modo OneTime não podem ser atualizados.",
        };
      }

      const model =
        (typeof binding.getModel === "function" ? binding.getModel() : undefined) ??
        binding.oModel ??
        null;
      const modelType =
        (model &&
          typeof model.getMetadata === "function" &&
          model.getMetadata() &&
          model.getMetadata().getName &&
          model.getMetadata().getName()) ||
        "";
      if (modelType.includes("ResourceModel")) {
        return {
          sucesso: false,
          erro: "ResourceModel (i18n) é somente leitura.",
        };
      }

      let nextVal = value;
      const currentRaw = _readBindingValue(binding);
      if (currentRaw instanceof Date && typeof value === "string") {
        const parsedDate = _parseDateInput(value);
        if (parsedDate) nextVal = parsedDate;
      }

      let setterError = null;
      let usedBindingSetter = false;
      if (typeof binding.setExternalValue === "function") {
        usedBindingSetter = true;
        try {
          binding.setExternalValue(nextVal);
        } catch (e) {
          setterError = e;
        }
      } else if (typeof binding.setValue === "function") {
        usedBindingSetter = true;
        try {
          binding.setValue(nextVal);
        } catch (e) {
          setterError = e;
        }
      }

      let updatedViaModel = false;
      if (
        (mode === "OneWay" || !usedBindingSetter) &&
        model &&
        typeof model.setProperty === "function" &&
        !modelType.includes("odata.v4")
      ) {
        let modelVal = nextVal;
        try {
          const bType = typeof binding.getType === "function" ? binding.getType() : null;
          if (bType && typeof bType.parseValue === "function") {
            modelVal = bType.parseValue(nextVal, typeof nextVal);
          }
        } catch (e) {
          modelVal = nextVal;
        }
        const rawPath =
          (typeof binding.getPath === "function" ? binding.getPath() : undefined) ??
          binding.sPath ??
          "";
        const ctx = typeof binding.getContext === "function" ? binding.getContext() : null;
        const setRes = model.setProperty(rawPath, modelVal, ctx);
        if (setRes !== false) {
          updatedViaModel = true;
        }
      }

      if (setterError && !updatedViaModel) {
        return {
          sucesso: false,
          erro: setterError && setterError.message ? setterError.message : String(setterError),
        };
      }
      if (!usedBindingSetter && !updatedViaModel) {
        return {
          sucesso: false,
          erro: "Este binding não suporta atualização de valor.",
        };
      }

      try {
        if (typeof binding.refresh === "function") binding.refresh(true);
      } catch (e) {
        // ignore
      }
      try {
        if (model && typeof model.refresh === "function") model.refresh(true);
      } catch (e) {
        // ignore
      }
      try {
        if (typeof ctrl.rerender === "function") ctrl.rerender();
      } catch (e) {
        // ignore
      }
      try {
        if (core && typeof core.applyChanges === "function") core.applyChanges();
      } catch (e) {
        // ignore
      }

      const applied = _readBindingValue(binding);
      return { sucesso: true, appliedValue: _safeSerialize(applied, 0, 3) };
    } catch (e) {
      return {
        sucesso: false,
        erro: e && e.message ? e.message : String(e),
      };
    }
  };

  const _findOwnerById = (ownerId, ownerWindow) => {
    const { core } = _getUi5Api(ownerWindow);
    if (ownerId === "__core__" || !ownerId) return core;
    const components = _getAllComponents(ownerWindow);
    for (const c of components) {
      try {
        if (typeof c.getId === "function" && c.getId() === ownerId) return c;
      } catch (e) {
        // ignore
      }
    }
    return _getElementById(ownerId, ownerWindow);
  };

  const _resolveOwnerModel = (owner, modelName) => {
    if (!owner) return null;
    const isDefault =
      modelName === "" ||
      modelName === null ||
      modelName === undefined ||
      modelName === "(Default)" ||
      modelName === "undefined";

    if (isDefault) {
      if (typeof owner.getModel === "function") {
        const m = owner.getModel();
        if (m) return m;
      }
      if (owner.oModels && typeof owner.oModels === "object") {
        return owner.oModels["undefined"] || owner.oModels[""] || null;
      }
      return null;
    }

    if (typeof owner.getModel === "function") {
      const m = owner.getModel(modelName);
      if (m) return m;
    }
    if (owner.oModels && typeof owner.oModels === "object") {
      return owner.oModels[modelName] || null;
    }
    return null;
  };

  const setModelProperty = (ownerId, modelName, path, value, framePath = []) => {
    try {
      if (!path) {
        return { sucesso: false, erro: "Caminho do modelo é obrigatório." };
      }
      const ownerWindow = _resolveWindowByFramePath(framePath);
      if (!ownerWindow) {
        return { sucesso: false, erro: "Frame de destino não acessível." };
      }
      const { core } = _getUi5Api(ownerWindow);
      const owner = _findOwnerById(ownerId, ownerWindow);
      if (!owner) {
        return { sucesso: false, erro: `Proprietário do modelo "${ownerId}" não encontrado.` };
      }

      const model = _resolveOwnerModel(owner, modelName);
      if (!model) {
        return {
          sucesso: false,
          erro: `Modelo "${modelName || "(Default)"}" não encontrado em "${ownerId}".`,
        };
      }

      const className =
        (model.getMetadata && model.getMetadata() && model.getMetadata().getName && model.getMetadata().getName()) ||
        "";
      if (className.includes("ResourceModel")) {
        return {
          sucesso: false,
          erro: "ResourceModel (i18n) é somente leitura.",
        };
      }
      if (typeof model.setProperty !== "function") {
        return {
          sucesso: false,
          erro: `Modelo "${className || modelName}" não suporta setProperty().`,
        };
      }

      const targetPath = String(path).startsWith("/") ? String(path) : "/" + String(path);
      const existingVal =
        typeof model.getProperty === "function" ? model.getProperty(targetPath) : undefined;
      let nextVal = value;
      if (existingVal instanceof Date && typeof value === "string") {
        const parsedDate = _parseDateInput(value);
        if (parsedDate) nextVal = parsedDate;
      }

      const setResult = model.setProperty(targetPath, nextVal);
      if (setResult === false) {
        return {
          sucesso: false,
          erro: `Falha ao aplicar valor em "${targetPath}".`,
        };
      }

      try {
        if (typeof model.refresh === "function") model.refresh(true);
      } catch (e) {
        // ignore
      }
      try {
        if (core && typeof core.applyChanges === "function") core.applyChanges();
      } catch (e) {
        // ignore
      }

      const readBack =
        typeof model.getProperty === "function" ? model.getProperty(targetPath) : nextVal;
      return { sucesso: true, appliedValue: _safeSerialize(readBack, 0, 4) };
    } catch (e) {
      return {
        sucesso: false,
        erro: e && e.message ? e.message : String(e),
      };
    }
  };

  // --- HIGHLIGHT & ELEMENT PICKER ---

  const _getOrCreateOverlay = () => {
    if (!document || !document.body) return null;
    let overlay = document.getElementById(OVERLAY_ID);
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = OVERLAY_ID;
      overlay.style.position = "fixed";
      overlay.style.zIndex = "2147483647";
      overlay.style.pointerEvents = "none";
      overlay.style.backgroundColor = "rgba(66, 165, 245, 0.22)";
      overlay.style.outline = "2px solid #42a5f5";
      overlay.style.boxSizing = "border-box";
      overlay.style.display = "none";
      document.body.appendChild(overlay);
    }
    return overlay;
  };

  const removeHighlight = () => {
    try {
      const overlay = document && document.getElementById(OVERLAY_ID);
      if (overlay) {
        overlay.style.display = "none";
      }
      return { sucesso: true };
    } catch (e) {
      return { sucesso: false };
    }
  };

  const highlightElement = (controlId, framePath = []) => {
    try {
      if (!controlId) {
        removeHighlight();
        return { sucesso: false };
      }
      const overlay = _getOrCreateOverlay();
      if (!overlay) return { sucesso: false };

      const ownerWindow = _resolveWindowByFramePath(framePath);
      if (!ownerWindow) {
        overlay.style.display = "none";
        return { sucesso: false };
      }

      const control = _getElementById(controlId, ownerWindow);
      const domRef = control && typeof control.getDomRef === "function" ? control.getDomRef() : null;
      if (!domRef || typeof domRef.getBoundingClientRect !== "function") {
        overlay.style.display = "none";
        return { sucesso: false };
      }

      let rect = domRef.getBoundingClientRect();
      if (rect && rect.width === 0 && rect.height === 0) {
        let parent = domRef.parentElement;
        while (parent) {
          const parentRect = parent.getBoundingClientRect();
          if (parentRect && (parentRect.width > 0 || parentRect.height > 0)) {
            rect = parentRect;
            break;
          }
          parent = parent.parentElement;
        }
      }

      if (!rect || (rect.width === 0 && rect.height === 0)) {
        overlay.style.display = "none";
        return { sucesso: false };
      }

      const offset = _getFrameViewportOffset(framePath);
      overlay.style.position = "fixed";
      overlay.style.top = `${rect.top + offset.top}px`;
      overlay.style.left = `${rect.left + offset.left}px`;
      overlay.style.width = `${rect.width}px`;
      overlay.style.height = `${rect.height}px`;
      overlay.style.display = "block";
      return { sucesso: true };
    } catch (e) {
      removeHighlight();
      return { sucesso: false };
    }
  };

  const _findControlIdFromTarget = (target, ownerWindow) => {
    if (!target || !ownerWindow) return null;
    try {
      if (typeof target.closest === "function") {
        const sapEl = target.closest("[data-sap-ui]");
        if (sapEl) {
          const attrId = sapEl.getAttribute("data-sap-ui");
          if (attrId && _getElementById(attrId, ownerWindow)) {
            return attrId;
          }
        }
      }
      const { Element } = _getUi5Api(ownerWindow);
      if (Element && typeof Element.closestTo === "function") {
        const closestCtrl = Element.closestTo(target);
        if (closestCtrl && typeof closestCtrl.getId === "function") {
          return closestCtrl.getId();
        }
      }
      let cur = target;
      while (cur) {
        if (cur.id) {
          const candidate = _getElementById(cur.id, ownerWindow);
          if (candidate && typeof candidate.getDomRef === "function" && candidate.getDomRef() === cur) {
            return candidate.getId();
          }
        }
        cur = cur.parentElement;
      }
    } catch (e) {
      // ignore
    }
    return null;
  };

  const stopElementPicker = () => {
    _pickerActive = false;
    const cleanups = _pickerCleanups.slice();
    _pickerCleanups = [];
    for (const fn of cleanups) {
      try {
        fn();
      } catch (e) {
        // ignore detached iframe errors
      }
    }
    removeHighlight();
    return { sucesso: true };
  };

  const startElementPicker = () => {
    stopElementPicker();
    _pickerActive = true;
    const frames = _collectReachableFrames(window, [], []);

    for (const { win, doc, framePath } of frames) {
      if (!doc || typeof doc.addEventListener !== "function") continue;

      const onMouseMove = (event) => {
        if (!_pickerActive) return;
        const controlId = _findControlIdFromTarget(event.target, win);
        if (controlId) {
          highlightElement(controlId, framePath);
        } else {
          removeHighlight();
        }
      };

      const blockEvent = (event) => {
        if (!_pickerActive) return;
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === "function") {
          event.stopImmediatePropagation();
        }
      };

      const onClick = (event) => {
        if (!_pickerActive) return;
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === "function") {
          event.stopImmediatePropagation();
        }
        const controlId = _findControlIdFromTarget(event.target, win);
        stopElementPicker();
        window.postMessage(
          {
            source: "ui5-devtools-picker",
            type: "ui5-element-picked",
            controlId: controlId || null,
            framePath: [...framePath],
          },
          "*"
        );
      };

      const onKeyDown = (event) => {
        if (!_pickerActive) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          stopElementPicker();
          window.postMessage(
            {
              source: "ui5-devtools-picker",
              type: "ui5-element-picked",
              controlId: null,
              framePath: [],
              cancelled: true,
            },
            "*"
          );
        }
      };

      doc.addEventListener("mousemove", onMouseMove, true);
      doc.addEventListener("mousedown", blockEvent, true);
      doc.addEventListener("mouseup", blockEvent, true);
      doc.addEventListener("click", onClick, true);
      doc.addEventListener("keydown", onKeyDown, true);

      _pickerCleanups.push(() => {
        doc.removeEventListener("mousemove", onMouseMove, true);
        doc.removeEventListener("mousedown", blockEvent, true);
        doc.removeEventListener("mouseup", blockEvent, true);
        doc.removeEventListener("click", onClick, true);
        doc.removeEventListener("keydown", onKeyDown, true);
      });
    }

    return { sucesso: true };
  };

  window.ui5Devtools = {
    __installed: true,
    version: VERSION,
    createTree,
    getModels,
    setControlProperty,
    setBindingValue,
    setModelProperty,
    highlightElement,
    removeHighlight,
    startElementPicker,
    stopElementPicker,
  };
})();
