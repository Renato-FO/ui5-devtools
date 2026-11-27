import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { readFileSync } from "fs";
import { resolve } from "path";

import {
  coercePropertyValue,
  coerceValue,
  inferUi5Type,
  normalizeUi5Type,
} from "../utils/valueCoercion.js";
import {
  normalizeModelName,
  normalizeModelPath,
  stripODataKeys,
  resolveBindingPaths,
  searchControls,
  searchComponentTree,
  findControlsByModelPath,
  searchModelData,
} from "../utils/componentSearch.js";
import {
  useCrossTabSearch,
  resetCrossTabSearch,
} from "../composables/useCrossTabSearch.js";
import ComponentsTab from "../views/tabs/Components/index.vue";

const ROOT_DIR = resolve(__dirname, "../..");
const CONTROLS_PATH = resolve(ROOT_DIR, "public/utils/controls.js");

function readControlsSource() {
  return readFileSync(CONTROLS_PATH, "utf8");
}

function evalControlsScript() {
  const code = readControlsSource();
  const fn = new Function(code);
  fn();
}

describe("F17: src/utils/valueCoercion.js", () => {
  it("normalizes UI5 and OData type strings", () => {
    expect(normalizeUi5Type("boolean")).toBe("boolean");
    expect(normalizeUi5Type("sap.ui.model.type.Boolean")).toBe("boolean");
    expect(normalizeUi5Type("sap.ui.model.odata.type.Int32")).toBe("int");
    expect(normalizeUi5Type("sap.ui.model.odata.type.Decimal")).toBe("float");
    expect(normalizeUi5Type("sap.ui.model.odata.type.DateTimeOffset")).toBe("date");
    expect(normalizeUi5Type("sap.ui.model.type.Object")).toBe("object");
    expect(normalizeUi5Type("array")).toBe("array");
    expect(normalizeUi5Type("any")).toBe("any");
    expect(normalizeUi5Type("sap.ui.core.CSSSize")).toBe("string");
  });

  it("infers types from runtime values and explicit types", () => {
    expect(inferUi5Type(true)).toBe("boolean");
    expect(inferUi5Type(42)).toBe("int");
    expect(inferUi5Type(3.14)).toBe("float");
    expect(inferUi5Type(new Date("2026-11-26T00:00:00Z"))).toBe("date");
    expect(inferUi5Type([1, 2])).toBe("array");
    expect(inferUi5Type({ a: 1 })).toBe("object");
    expect(inferUi5Type("/Date(1700000000000)/")).toBe("date");
    expect(inferUi5Type("hello")).toBe("string");
    expect(inferUi5Type("12", "sap.ui.model.type.Integer")).toBe("int");
  });

  it("coerces booleans strictly", () => {
    expect(coercePropertyValue("true", "boolean")).toEqual({ ok: true, value: true });
    expect(coercePropertyValue(" FALSE ", "boolean")).toEqual({ ok: true, value: false });
    expect(coercePropertyValue(true, "boolean")).toEqual({ ok: true, value: true });
    expect(coercePropertyValue("", "boolean").ok).toBe(false);
    expect(coercePropertyValue("1", "boolean").ok).toBe(false);
    expect(coercePropertyValue("yes", "boolean").ok).toBe(false);
  });

  it("coerces integers and floats with strict validation", () => {
    expect(coercePropertyValue("42", "int")).toEqual({ ok: true, value: 42 });
    expect(coercePropertyValue("-7", "int")).toEqual({ ok: true, value: -7 });
    expect(coercePropertyValue("3.14", "int").ok).toBe(false);
    expect(coercePropertyValue("12abc", "int").ok).toBe(false);
    expect(coercePropertyValue("", "int").ok).toBe(false);
    expect(coercePropertyValue("9007199254740993", "int").ok).toBe(false);

    expect(coercePropertyValue("3.14", "float")).toEqual({ ok: true, value: 3.14 });
    expect(coercePropertyValue("1e-3", "float")).toEqual({ ok: true, value: 0.001 });
    expect(coercePropertyValue("NaN", "float").ok).toBe(false);
    expect(coercePropertyValue("Infinity", "float").ok).toBe(false);
    expect(coercePropertyValue("12px", "float").ok).toBe(false);
    expect(coercePropertyValue("", "float").ok).toBe(false);
  });

  it("coerces ISO and OData /Date(...)/ strings", () => {
    const odata = coercePropertyValue("/Date(1700000000000)/", "date");
    expect(odata.ok).toBe(true);
    expect(odata.value).toBeInstanceOf(Date);
    expect(odata.value.getTime()).toBe(1700000000000);

    const odataOffset = coercePropertyValue("/Date(1700000000000+0200)/", "date");
    expect(odataOffset.ok).toBe(true);
    expect(odataOffset.value.getTime()).toBe(1700000000000);

    const iso = coercePropertyValue("2026-11-26T10:30:00Z", "date");
    expect(iso.ok).toBe(true);
    expect(iso.value.toISOString()).toBe("2026-11-26T10:30:00.000Z");

    expect(coercePropertyValue("2026-99-99", "date").ok).toBe(false);
    expect(coercePropertyValue("not-a-date", "date").ok).toBe(false);
  });

  it("coerces objects, arrays, strings, and any values", () => {
    expect(coercePropertyValue('{"a":1}', "object")).toEqual({ ok: true, value: { a: 1 } });
    expect(coercePropertyValue("null", "object")).toEqual({ ok: true, value: null });
    expect(coercePropertyValue("", "object").ok).toBe(false);
    expect(coercePropertyValue("{bad", "object").ok).toBe(false);
    expect(coercePropertyValue("[1,2]", "array")).toEqual({ ok: true, value: [1, 2] });
    expect(coercePropertyValue('{"a":1}', "array").ok).toBe(false);
    expect(coercePropertyValue("null", "array").ok).toBe(false);

    expect(coercePropertyValue("  hi  ", "string")).toEqual({ ok: true, value: "  hi  " });
    expect(coercePropertyValue("null", "string")).toEqual({ ok: true, value: "null" });
    expect(coercePropertyValue("", "string")).toEqual({ ok: true, value: "" });

    expect(coercePropertyValue("null", "any")).toEqual({ ok: true, value: null });
    expect(coercePropertyValue("true", "any")).toEqual({ ok: true, value: true });
    expect(coercePropertyValue("123", "any")).toEqual({ ok: true, value: 123 });
    expect(coercePropertyValue("9007199254740993", "any")).toEqual({
      ok: true,
      value: "9007199254740993",
    });
    expect(coercePropertyValue("   ", "any")).toEqual({ ok: true, value: "   " });
    expect(coercePropertyValue('{"x":2}', "any")).toEqual({ ok: true, value: { x: 2 } });
    expect(coercePropertyValue("{broken}", "any").ok).toBe(false);
    expect(coercePropertyValue("{broken", "any")).toEqual({ ok: true, value: "{broken" });
  });

  it("exposes coerceValue returning raw coerced values, null for type null, and rawInput on invalid JSON", () => {
    expect(coerceValue("false", "boolean")).toBe(false);
    expect(coerceValue("42", "int")).toBe(42);
    expect(coerceValue("-42.5", "float")).toBeCloseTo(-42.5);
    expect(coerceValue('{"a":1}', "object")).toEqual({ a: 1 });
    expect(coerceValue("null", "null")).toBeNull();
    expect(coerceValue("{bad json", "object")).toBe("{bad json");
    expect(coerceValue("[bad", "array")).toBe("[bad");
    expect(coerceValue("00123", "string")).toBe("00123");
  });
});

describe("F17: src/utils/componentSearch.js", () => {
  const sampleTree = [
    {
      id: "__view0",
      name: "sap.ui.core.mvc.XMLView",
      value: null,
      properties: [{ name: "viewName", value: "app.Main" }],
      bindings: [],
      content: [
        {
          id: "empNameInput",
          name: "sap.m.Input",
          value: 'Value: "Alice Silva"',
          properties: [
            { name: "value", value: "Alice Silva" },
            { name: "placeholder", value: "Nome completo" },
          ],
          bindings: [
            {
              property: "value",
              model: "(Default)",
              path: "Ename",
              contextPath: "/EmployeeSet('100')",
              resolvedPath: "/EmployeeSet('100')/Ename",
              mode: "TwoWay",
              value: "Alice Silva",
            },
          ],
          content: [],
        },
        {
          id: "headerLabel",
          name: "sap.m.Label",
          value: 'Text: "Funcionários"',
          properties: { text: { value: "Funcionários" } },
          bindings: [
            {
              property: "text",
              model: "i18n",
              path: "employeeTitle",
              resolvedPath: "/employeeTitle",
              mode: "OneTime",
              value: "Funcionários",
            },
          ],
          content: [],
        },
        {
          id: "compositeText",
          name: "sap.m.Text",
          value: 'Text: "Alice - Eng"',
          bindings: [
            {
              property: "text",
              model: "(Default), dept",
              path: "Ename, /departmentName",
              resolvedPath: "/EmployeeSet('200')/Ename, /departmentName",
              mode: "OneWay",
              isComposite: true,
              value: "Alice - Eng",
              parts: [
                {
                  model: "(Default)",
                  path: "Ename",
                  contextPath: "/EmployeeSet('200')",
                  resolvedPath: "/EmployeeSet('200')/Ename",
                  value: "Alice",
                },
                {
                  model: "dept",
                  path: "/departmentName",
                  contextPath: null,
                  resolvedPath: "/departmentName",
                  value: "Eng",
                },
              ],
            },
          ],
          content: [],
        },
      ],
    },
  ];

  it("normalizes model names, paths, and strips OData keys", () => {
    expect(normalizeModelName(null)).toBe("");
    expect(normalizeModelName("(Default)")).toBe("");
    expect(normalizeModelName("default")).toBe("");
    expect(normalizeModelName("undefined")).toBe("");
    expect(normalizeModelName("i18n")).toBe("i18n");

    expect(normalizeModelPath("employees/0/name/")).toBe("/employees/0/name");
    expect(normalizeModelPath("//a///b")).toBe("/a/b");
    expect(normalizeModelPath("/")).toBe("/");
    expect(stripODataKeys("/EmployeeSet('100')/Ename")).toBe("/EmployeeSet/Ename");

    expect(
      resolveBindingPaths({
        path: "Ename",
        contextPath: "/EmployeeSet('100')",
        resolvedPath: "/EmployeeSet('100')/Ename",
      })
    ).toEqual(["/EmployeeSet('100')/Ename"]);
  });

  it("searches controls across all, value, and model modes and expands ancestors", () => {
    const empty = searchControls(sampleTree, "   ", "all");
    expect(empty.filteredTree).toHaveLength(1);
    expect(empty.matchingIds.size).toBe(0);

    const byVal = searchControls(sampleTree, "Nome completo", "value");
    expect(byVal.matchingIds.has("empNameInput")).toBe(true);
    expect(byVal.expandedIds.has("__view0")).toBe(true);
    expect(byVal.filteredTree[0].content.map((c) => c.id)).toEqual(["empNameInput"]);

    const valIgnoresId = searchControls(sampleTree, "empNameInput", "value");
    expect(valIgnoresId.matchingIds.size).toBe(0);

    const byField = searchControls(sampleTree, "Ename", "model");
    expect(byField.matchingIds.has("empNameInput")).toBe(true);
    expect(byField.matchingIds.has("compositeText")).toBe(true);
    expect(byField.matchingIds.has("headerLabel")).toBe(false);

    const byStripped = searchControls(sampleTree, "EmployeeSet/Ename", "model");
    expect(byStripped.matchingIds.has("empNameInput")).toBe(true);

    const bySyntax = searchControls(sampleTree, "i18n>employeeTitle", "model");
    expect(bySyntax.matchingIds.has("headerLabel")).toBe(true);
    expect(bySyntax.matchingIds.size).toBe(1);

    const byDefaultSyntax = searchControls(sampleTree, "default>/departmentName", "model");
    expect(byDefaultSyntax.matchingIds.size).toBe(0);

    const byNamedSyntax = searchControls(sampleTree, "dept>/departmentName", "model");
    expect(byNamedSyntax.matchingIds.has("compositeText")).toBe(true);
  });

  it("finds controls bound to a model path without cross-key collisions", () => {
    const exactKey = findControlsByModelPath(
      sampleTree,
      "(Default)",
      "/EmployeeSet('100')/Ename"
    );
    expect(exactKey.map((h) => h.control.id)).toEqual(["empNameInput"]);

    const keyless = findControlsByModelPath(sampleTree, "", "/EmployeeSet/Ename");
    expect(keyless.map((h) => h.control.id)).toEqual(["empNameInput", "compositeText"]);

    const container = findControlsByModelPath(sampleTree, "", "/EmployeeSet('100')");
    expect(container.map((h) => h.control.id)).toEqual(["empNameInput"]);

    const named = findControlsByModelPath(sampleTree, "dept", "/departmentName");
    expect(named.map((h) => h.control.id)).toEqual(["compositeText"]);

    // Regression: relative context-bound field "status" under /orders/0 must NOT match root /status
    const statusTree = [
      {
        id: "orderStatusText",
        name: "sap.m.Text",
        bindings: [
          {
            model: "(Default)",
            path: "status",
            contextPath: "/orders/0",
            resolvedPath: "/orders/0/status",
          },
        ],
        content: [],
      },
      {
        id: "globalStatusText",
        name: "sap.m.Text",
        bindings: [
          {
            model: "(Default)",
            path: "/status",
            contextPath: null,
            resolvedPath: "/status",
          },
        ],
        content: [],
      },
    ];
    expect(findControlsByModelPath(statusTree, "", "/status").map((h) => h.control.id)).toEqual([
      "globalStatusText",
    ]);
    expect(findControlsByModelPath(statusTree, "", "/orders/0/status").map((h) => h.control.id)).toEqual([
      "orderStatusText",
    ]);
  });

  it("exposes searchComponentTree returning flat matching control nodes or full flat list on empty query", () => {
    const all = searchComponentTree(sampleTree, { query: "   ", mode: "all" });
    expect(all.map((n) => n.id)).toEqual(["__view0", "empNameInput", "headerLabel", "compositeText"]);

    const byValue = searchComponentTree(sampleTree, { query: "Nome completo", mode: "value" });
    expect(byValue.map((n) => n.id)).toEqual(["empNameInput"]);

    const byModel = searchComponentTree(sampleTree, { query: "dept>/departmentName", mode: "model" });
    expect(byModel.map((n) => n.id)).toEqual(["compositeText"]);
  });

  it("searches model data safely including circular references", () => {
    const circular = { user: { name: "Carlos" } };
    circular.self = circular;

    const models = [
      {
        ownerId: "__core__",
        ownerName: "Core",
        name: "(Default)",
        type: "sap.ui.model.json.JSONModel",
        data: circular,
      },
      {
        ownerId: "__view0",
        ownerName: "View",
        name: "i18n",
        type: "sap.ui.model.resource.ResourceModel",
        data: { employeeTitle: "Funcionários" },
      },
    ];

    const hits = searchModelData(models, "Carlos");
    expect(hits).toHaveLength(1);
    expect(hits[0].path).toBe("/user/name");
    expect(hits[0].value).toBe("Carlos");

    const modelHits = searchModelData(models, "i18n>employeeTitle");
    expect(modelHits).toHaveLength(1);
    expect(modelHits[0].modelName).toBe("i18n");
    expect(modelHits[0].path).toBe("/employeeTitle");
  });
});

describe("F16: public/utils/controls.js", () => {
  let savedSap;
  let savedDevtools;

  beforeEach(() => {
    savedSap = window.sap;
    savedDevtools = window.ui5Devtools;
    delete window.ui5Devtools;
    delete window.sap;
    document.body.innerHTML = "";
  });

  afterEach(() => {
    if (window.ui5Devtools?.stopElementPicker) {
      window.ui5Devtools.stopElementPicker();
    }
    window.sap = savedSap;
    window.ui5Devtools = savedDevtools;
    document.body.innerHTML = "";
  });

  it("contains zero ES import/export syntax and is idempotent", () => {
    const src = readControlsSource();
    expect(src).not.toMatch(/^\s*(import|export)\s/m);

    evalControlsScript();
    expect(window.ui5Devtools.__installed).toBe(true);
    expect(window.ui5Devtools.version).toBe("2.0.0");
    const firstRef = window.ui5Devtools;

    evalControlsScript();
    expect(window.ui5Devtools).toBe(firstRef);
  });

  it("supports UI5 1.x sap.ui.getCore() tree, models, and live mutations", () => {
    const jsonData = { user: { name: "Ana", active: true } };
    const jsonModel = {
      getMetadata: () => ({ getName: () => "sap.ui.model.json.JSONModel" }),
      getData: () => jsonData,
      getProperty: (path) => (path === "/user/name" ? jsonData.user.name : undefined),
      setProperty: vi.fn((path, val) => {
        if (path === "/user/name") jsonData.user.name = val;
        return true;
      }),
      refresh: vi.fn(),
    };

    const resModel = {
      getMetadata: () => ({ getName: () => "sap.ui.model.resource.ResourceModel" }),
      getResourceBundle: () => ({
        aPropertyFiles: [{ mProperties: { appTitle: "Minha App" } }],
      }),
    };

    const bindingState = { value: "Ana" };
    const bindingObj = {
      getPath: () => "/user/name",
      getModel: () => jsonModel,
      getBindingMode: () => "TwoWay",
      getExternalValue: () => bindingState.value,
      setExternalValue: vi.fn((v) => {
        bindingState.value = v;
        jsonData.user.name = v;
      }),
      refresh: vi.fn(),
    };

    const propState = { text: "Ana", enabled: true, visible: true };
    const inputEl = document.createElement("input");
    inputEl.id = "input1";
    inputEl.setAttribute("data-sap-ui", "input1");
    document.body.appendChild(inputEl);

    const ctrl = {
      getId: () => "input1",
      getDomRef: () => inputEl,
      getMetadata: () => ({
        getName: () => "sap.m.Input",
        getAllProperties: () => ({
          value: { type: "string", defaultValue: "" },
          enabled: { type: "boolean", defaultValue: true },
        }),
      }),
      getValue: () => bindingState.value,
      getEnabled: () => propState.enabled,
      getVisible: () => propState.visible,
      getProperty: (p) => (p === "value" ? bindingState.value : propState[p]),
      setProperty: vi.fn((p, v) => {
        if (p === "value") bindingState.value = v;
        else propState[p] = v;
      }),
      rerender: vi.fn(),
      oModels: { undefined: jsonModel, i18n: resModel },
      mBindingInfos: {
        value: { binding: bindingObj, model: undefined },
      },
    };

    const core = {
      byId: (id) => (id === "input1" ? ctrl : null),
      mElements: { input1: ctrl },
      oModels: {},
      applyChanges: vi.fn(),
    };

    window.sap = {
      ui: {
        version: "1.108.0",
        getCore: () => core,
      },
    };

    evalControlsScript();

    const treeRes = window.ui5Devtools.createTree();
    expect(treeRes.sucesso).toBe(true);
    expect(treeRes.ui5Version).toBe("1.108.0");
    expect(treeRes.arvore).toHaveLength(1);
    expect(treeRes.arvore[0].id).toBe("input1");
    expect(treeRes.arvore[0].bindings[0].resolvedPath).toBe("/user/name");

    const modelsRes = window.ui5Devtools.getModels();
    expect(modelsRes.sucesso).toBe(true);
    expect(modelsRes.models).toHaveLength(2);
    const defaultM = modelsRes.models.find((m) => m.name === "(Default)");
    const i18nM = modelsRes.models.find((m) => m.name === "i18n");
    expect(defaultM.isEditable).toBe(true);
    expect(i18nM.isEditable).toBe(false);

    const setPropRes = window.ui5Devtools.setControlProperty("input1", "enabled", false);
    expect(setPropRes).toEqual({ sucesso: true, appliedValue: false });
    expect(ctrl.rerender).toHaveBeenCalled();

    const setBindRes = window.ui5Devtools.setBindingValue("input1", "value", "Bia");
    expect(setBindRes).toEqual({ sucesso: true, appliedValue: "Bia" });
    expect(bindingObj.setExternalValue).toHaveBeenCalledWith("Bia");

    const setModRes = window.ui5Devtools.setModelProperty("input1", "", "/user/name", "Caio");
    expect(setModRes).toEqual({ sucesso: true, appliedValue: "Caio" });
    expect(jsonModel.refresh).toHaveBeenCalledWith(true);

    const roRes = window.ui5Devtools.setModelProperty("input1", "i18n", "/appTitle", "X");
    expect(roRes.sucesso).toBe(false);
  });

  it("supports UI5 1.120+/2.x Element.registry without sap.ui.getCore() and same-origin iframes", () => {
    const iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    const frameDoc = iframe.contentDocument;
    const frameWin = iframe.contentWindow;
    const btnEl = frameDoc.createElement("button");
    btnEl.id = "btn2";
    btnEl.setAttribute("data-sap-ui", "btn2");
    frameDoc.body.appendChild(btnEl);

    const btnCtrl = {
      getId: () => "btn2",
      getDomRef: () => btnEl,
      getMetadata: () => ({ getName: () => "sap.m.Button" }),
      getText: () => "Salvar",
      getEnabled: () => true,
      getVisible: () => true,
      setProperty: vi.fn(),
      getProperty: () => "Salvo",
    };

    frameWin.sap = {
      ui: {
        version: "2.0.1",
        require: (mod) => {
          if (mod === "sap/ui/core/Element") {
            return {
              getElementById: (id) => (id === "btn2" ? btnCtrl : null),
              registry: { all: () => ({ btn2: btnCtrl }) },
            };
          }
          return null;
        },
      },
    };

    window.sap = {
      ui: {
        version: "2.0.1",
        require: () => null,
      },
    };

    evalControlsScript();

    const treeRes = window.ui5Devtools.createTree();
    expect(treeRes.sucesso).toBe(true);
    expect(treeRes.ui5Version).toBe("2.0.1");
    expect(treeRes.arvore).toHaveLength(1);
    expect(treeRes.arvore[0].id).toBe("btn2");
    expect(treeRes.arvore[0].framePath).toEqual([0]);

    const mutRes = window.ui5Devtools.setControlProperty("btn2", "text", "Salvo", [0]);
    expect(mutRes).toEqual({ sucesso: true, appliedValue: "Salvo" });
    expect(btnCtrl.setProperty).toHaveBeenCalledWith("text", "Salvo");
  });

  it("highlights controls with iframe offset and picks elements via click", () => {
    const divEl = document.createElement("div");
    divEl.id = "box1";
    divEl.setAttribute("data-sap-ui", "box1");
    divEl.getBoundingClientRect = () => ({ left: 20, top: 30, width: 100, height: 40 });
    document.body.appendChild(divEl);

    const boxCtrl = {
      getId: () => "box1",
      getDomRef: () => divEl,
      getMetadata: () => ({ getName: () => "sap.m.VBox" }),
    };

    window.sap = {
      ui: {
        version: "1.120.0",
        getCore: () => ({ byId: (id) => (id === "box1" ? boxCtrl : null) }),
      },
    };

    evalControlsScript();

    const hl = window.ui5Devtools.highlightElement("box1", []);
    expect(hl.sucesso).toBe(true);
    const overlay = document.getElementById("ui5-devtool-highlight-overlay");
    expect(overlay).not.toBeNull();
    expect(overlay.style.display).toBe("block");
    expect(overlay.style.left).toBe("20px");
    expect(overlay.style.top).toBe("30px");

    window.ui5Devtools.removeHighlight();
    expect(overlay.style.display).toBe("none");

    const postSpy = vi.spyOn(window, "postMessage");
    window.ui5Devtools.startElementPicker();
    divEl.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));

    expect(postSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "ui5-element-picked",
        controlId: "box1",
        framePath: [],
      }),
      "*"
    );

    // Escape cancels picker cleanly
    window.ui5Devtools.startElementPicker();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(postSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "ui5-element-picked",
        controlId: null,
        cancelled: true,
      }),
      "*"
    );
    postSpy.mockRestore();
  });

  it("handles OneWay fallback, rejects OneTime/Composite/ListBinding, and handles blocked cross-origin iframes", () => {
    const model = {
      getMetadata: () => ({ getName: () => "sap.ui.model.json.JSONModel" }),
      setProperty: vi.fn(() => true),
      refresh: vi.fn(),
    };
    let oneWayVal = "Old";
    const oneWayBinding = {
      getPath: () => "/title",
      getModel: () => model,
      getBindingMode: () => "OneWay",
      getValue: () => oneWayVal,
      setExternalValue: vi.fn((v) => {
        oneWayVal = v;
      }),
      refresh: vi.fn(),
    };
    const oneTimeBinding = {
      getPath: () => "/fixed",
      getModel: () => model,
      getBindingMode: () => "OneTime",
      getValue: () => "Fixed",
    };
    const listBinding = {
      getPath: () => "/items",
      getModel: () => model,
      getBindingMode: () => "OneWay",
      getLength: () => 3,
    };

    const ctrl = {
      getId: () => "ctrlAdv",
      getMetadata: () => ({ getName: () => "sap.m.Text" }),
      rerender: vi.fn(),
      mBindingInfos: {
        text: { binding: oneWayBinding },
        fixedText: { binding: oneTimeBinding },
        compositeText: {
          binding: { getBindings: () => [oneWayBinding, oneTimeBinding] },
          parts: [{ path: "/a" }, { path: "/b" }],
        },
        items: { binding: listBinding },
      },
    };

    const blockedIframe = document.createElement("iframe");
    blockedIframe.id = "xOriginFrame";
    Object.defineProperty(blockedIframe, "contentDocument", {
      get() {
        throw new DOMException("Blocked a frame with origin", "SecurityError");
      },
    });
    document.body.appendChild(blockedIframe);

    window.sap = {
      ui: {
        version: "1.120.0",
        getCore: () => ({ byId: (id) => (id === "ctrlAdv" ? ctrl : null) }),
      },
    };

    evalControlsScript();

    const treeRes = window.ui5Devtools.createTree();
    expect(treeRes.sucesso).toBe(true);
    expect(treeRes.arvore.some((n) => n.type === "iframe-blocked" && n.id === "xOriginFrame")).toBe(true);

    const owRes = window.ui5Devtools.setBindingValue("ctrlAdv", "text", "New");
    expect(owRes).toEqual({ sucesso: true, appliedValue: "New" });
    expect(model.setProperty).toHaveBeenCalledWith("/title", "New", null);

    expect(window.ui5Devtools.setBindingValue("ctrlAdv", "fixedText", "X").sucesso).toBe(false);
    expect(window.ui5Devtools.setBindingValue("ctrlAdv", "compositeText", "X").sucesso).toBe(false);
    expect(window.ui5Devtools.setBindingValue("ctrlAdv", "items", "X").sucesso).toBe(false);
  });

  it("falls back to model.setProperty when a OneWay binding throws in setExternalValue", () => {
    const data = { status: "Before" };
    const model = {
      getMetadata: () => ({ getName: () => "sap.ui.model.json.JSONModel" }),
      getProperty: (p) => (p === "/status" ? data.status : undefined),
      setProperty: vi.fn((p, val) => {
        if (p === "/status") data.status = val;
        return true;
      }),
      refresh: vi.fn(),
    };
    const throwingOneWay = {
      getPath: () => "/status",
      getModel: () => model,
      getBindingMode: () => "OneWay",
      getExternalValue: () => data.status,
      setExternalValue: vi.fn(() => {
        throw new Error("Binding is OneWay and cannot be updated directly");
      }),
      refresh: vi.fn(),
    };
    const ctrl = {
      getId: () => "c1",
      getMetadata: () => ({ getName: () => "sap.m.Text" }),
      mBindingInfos: {
        text: { binding: throwingOneWay },
      },
    };
    window.sap = {
      ui: {
        version: "1.120.0",
        getCore: () => ({ byId: (id) => (id === "c1" ? ctrl : null) }),
      },
    };

    evalControlsScript();
    const res = window.ui5Devtools.setBindingValue("c1", "text", "After");
    expect(res).toEqual({ sucesso: true, appliedValue: "After" });
    expect(model.setProperty).toHaveBeenCalledWith("/status", "After", null);
  });

  it("discovers binding-attached default and named models in UI5 2.x without getCore() or View", () => {
    const defModel = {
      sName: "",
      getMetadata: () => ({ getName: () => "sap.ui.model.json.JSONModel" }),
      getData: () => ({ user: "Renato" }),
      setProperty: vi.fn(),
    };
    const namedModel = {
      sName: "viewModel",
      getMetadata: () => ({ getName: () => "sap.ui.model.json.JSONModel" }),
      getData: () => ({ title: "Dashboard" }),
      setProperty: vi.fn(),
    };

    const inputCtrl = {
      getId: () => "in2",
      getMetadata: () => ({ getName: () => "sap.m.Input" }),
      getModel: (name = "") => (name === "viewModel" ? namedModel : defModel),
      mBindingInfos: {
        value: {
          binding: {
            getModel: () => defModel,
            getPath: () => "/user",
          },
        },
      },
    };
    const textCtrl = {
      getId: () => "txt2",
      getMetadata: () => ({ getName: () => "sap.m.Text" }),
      getModel: (name = "") => (name === "viewModel" ? namedModel : defModel),
      mBindingInfos: {
        text: {
          binding: {
            getModel: () => namedModel,
            getPath: () => "/title",
          },
        },
      },
    };

    window.sap = {
      ui: {
        version: "2.0.0",
        core: {
          Element: {
            registry: {
              all: () => ({ in2: inputCtrl, txt2: textCtrl }),
            },
          },
        },
      },
    };

    evalControlsScript();
    const res = window.ui5Devtools.getModels();
    expect(res.sucesso).toBe(true);
    expect(res.models.map((m) => m.name)).toEqual(["(Default)", "viewModel"]);
  });
});

describe("F18: src/views/tabs/Components/index.vue", () => {
  let runtimeListeners;
  let executeScriptMock;
  let mockTree;
  let mockModels;

  beforeEach(() => {
    resetCrossTabSearch();
    runtimeListeners = [];

    mockTree = [
      {
        id: "view1",
        name: "sap.ui.core.mvc.XMLView",
        type: "sap-ui-control",
        framePath: [],
        value: null,
        enabled: null,
        visible: true,
        properties: [],
        bindings: [],
        content: [
          {
            id: "nameInput",
            name: "sap.m.Input",
            type: "sap-ui-control",
            framePath: [],
            value: 'Value: "Maria"',
            enabled: true,
            visible: true,
            properties: [
              { name: "value", type: "string", value: "Maria", bound: true, editable: false },
              { name: "enabled", type: "boolean", value: true, bound: false, editable: true },
            ],
            bindings: [
              {
                property: "value",
                model: "(Default)",
                modelType: "sap.ui.model.json.JSONModel",
                path: "Ename",
                contextPath: "/EmployeeSet('100')",
                resolvedPath: "/EmployeeSet('100')/Ename",
                mode: "TwoWay",
                value: "Maria",
                valueType: "string",
                editable: true,
              },
            ],
            content: [],
          },
          {
            id: "xssNode",
            name: '<img src=x onerror="window.__xss=1">',
            type: "sap-ui-control",
            framePath: [],
            value: '<img src=x onerror="window.__xss=2">',
            enabled: true,
            visible: true,
            properties: [],
            bindings: [],
            content: [],
          },
        ],
      },
    ];

    mockModels = [
      {
        id: "top::__core__::(Default)",
        name: "(Default)",
        type: "sap.ui.model.json.JSONModel",
        ownerId: "__core__",
        ownerType: "core",
        ownerName: "sap.ui.core.Core",
        framePath: [],
        isEditable: true,
        data: {
          EmployeeSet: {
            "('100')": { Ename: "Maria" },
          },
          title: "Painel",
        },
      },
    ];

    let injected = false;
    executeScriptMock = vi.fn(async (opts) => {
      if (opts.files && opts.files.includes("utils/controls.js")) {
        injected = true;
        return [{ result: true }];
      }
      const fnStr = opts.func ? opts.func.toString() : "";
      if (fnStr.includes("__installed")) {
        return [{ result: injected }];
      }
      if (opts.args && opts.args[0] === "createTree") {
        return [{ result: { sucesso: true, ui5Detected: true, ui5Version: "1.120.0", arvore: mockTree } }];
      }
      if (opts.args && opts.args[0] === "getModels") {
        return [{ result: { sucesso: true, models: mockModels } }];
      }
      if (opts.args && opts.args[0] === "setControlProperty") {
        const [ctrlId, prop, val] = opts.args[1];
        const target = mockTree[0].content.find((c) => c.id === ctrlId);
        if (target) {
          const p = target.properties.find((x) => x.name === prop);
          if (p) p.value = val;
          if (prop === "enabled") target.enabled = val;
        }
        return [{ result: { sucesso: true, appliedValue: val } }];
      }
      if (opts.args && opts.args[0] === "setBindingValue") {
        const [ctrlId, prop, val] = opts.args[1];
        const target = mockTree[0].content.find((c) => c.id === ctrlId);
        if (target) {
          const b = target.bindings.find((x) => x.property === prop);
          if (b) b.value = val;
        }
        return [{ result: { sucesso: true, appliedValue: val } }];
      }
      if (opts.args && opts.args[0] === "setModelProperty") {
        const [, , path, val] = opts.args[1];
        if (path === "/title") mockModels[0].data.title = val;
        return [{ result: { sucesso: true, appliedValue: val } }];
      }
      if (
        opts.args &&
        ["highlightElement", "removeHighlight", "startElementPicker", "stopElementPicker"].includes(
          opts.args[0]
        )
      ) {
        return [{ result: { sucesso: true } }];
      }
      return [{ result: null }];
    });

    globalThis.chrome = {
      devtools: {
        inspectedWindow: { tabId: 42 },
      },
      scripting: {
        executeScript: executeScriptMock,
      },
      runtime: {
        onMessage: {
          addListener: vi.fn((fn) => runtimeListeners.push(fn)),
          removeListener: vi.fn((fn) => {
            runtimeListeners = runtimeListeners.filter((l) => l !== fn);
          }),
        },
      },
    };
  });

  afterEach(() => {
    delete globalThis.chrome;
  });

  it("injects controls.js via executeScript MAIN world without DOM script tags and renders XSS-safely", async () => {
    const wrapper = mount(ComponentsTab);
    await flushPromises();

    const fileInjections = executeScriptMock.mock.calls.filter(
      ([c]) => Array.isArray(c.files) && c.files.includes("utils/controls.js")
    );
    expect(fileInjections).toHaveLength(1);
    expect(fileInjections[0][0].world).toBe("MAIN");
    expect(document.querySelectorAll("script[src*='controls.js']")).toHaveLength(0);

    // Tree starts auto-expanded on initial load so xssNode is immediately rendered safely
    expect(wrapper.findAll("img")).toHaveLength(0);
    expect(wrapper.text()).toContain('<img src=x onerror="window.__xss=1">');

    // Interactive row exposes data-id, .node-details, and mouseover hover highlight
    const xssRow = wrapper.find('[data-id="xssNode"]');
    expect(xssRow.exists()).toBe(true);
    expect(xssRow.classes()).toContain("node-details");
    await xssRow.trigger("mouseover");
    await flushPromises();
    expect(
      executeScriptMock.mock.calls.some(
        ([c]) => c.args?.[0] === "highlightElement" && c.args[1][0] === "xssNode"
      )
    ).toBe(true);

    // Collapse and re-expand view1 via toggle button
    await wrapper.find("button[aria-label='Recolher nó']").trigger("click");
    expect(wrapper.text()).not.toContain("xssNode");
    await wrapper.find("button[aria-label='Expandir nó']").trigger("click");
    expect(wrapper.text()).toContain("xssNode");

    wrapper.unmount();
  });

  it("shows UI5-not-detected empty state and error state with working retry", async () => {
    executeScriptMock.mockImplementationOnce(async () => [{ result: true }]); // probe
    executeScriptMock.mockImplementationOnce(async () => [
      { result: { sucesso: true, ui5Detected: false, ui5Version: null, arvore: [] } },
    ]);
    executeScriptMock.mockImplementationOnce(async () => [{ result: { sucesso: true, models: [] } }]);

    const wrapper = mount(ComponentsTab);
    await flushPromises();

    expect(wrapper.find('[data-state="ui5-not-detected"]').exists()).toBe(true);
    await wrapper.find('[data-action="retry"]').trigger("click");
    await flushPromises();

    expect(wrapper.find('[data-state="ui5-not-detected"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("view1");

    wrapper.unmount();
  });

  it("supports reverse search modes, useCrossTabSearch, and live editing", async () => {
    const wrapper = mount(ComponentsTab);
    await flushPromises();

    // Cross-tab search from Network tab
    const { requestComponentSearch } = useCrossTabSearch();
    requestComponentSearch({ query: "Ename", mode: "model", source: "network" });
    await flushPromises();

    expect(wrapper.find("[data-search-input]").element.value).toBe("Ename");
    expect(wrapper.text()).toContain("nameInput");

    // Select nameInput
    await wrapper.find('[data-control-id="nameInput"] > div').trigger("click");
    await flushPromises();

    // Edit boolean property enabled -> false
    const enabledRow = wrapper.find('[data-prop-row="enabled"]');
    await enabledRow.find("select").setValue("false");
    await enabledRow.find("button").trigger("click");
    await flushPromises();

    expect(
      executeScriptMock.mock.calls.some(
        ([c]) => c.args?.[0] === "setControlProperty" && c.args[1][1] === "enabled" && c.args[1][2] === false
      )
    ).toBe(true);
    expect(enabledRow.text()).toContain("✓ Atualizado");

    // Edit binding value -> "João"
    const bindingRow = wrapper.find('[data-binding-row="value"]');
    await bindingRow.find("input").setValue("João");
    await bindingRow.find("button").trigger("click");
    await flushPromises();

    expect(
      executeScriptMock.mock.calls.some(
        ([c]) => c.args?.[0] === "setBindingValue" && c.args[1][2] === "João"
      )
    ).toBe(true);

    // Regression: string-typed binding preserves leading-zero string "00123" instead of coercing to 123
    await bindingRow.find("input").setValue("00123");
    await bindingRow.find("button").trigger("click");
    await flushPromises();

    expect(
      executeScriptMock.mock.calls.some(
        ([c]) => c.args?.[0] === "setBindingValue" && c.args[1][2] === "00123"
      )
    ).toBe(true);

    // Bidirectional jump: Inspect in Model
    await bindingRow.findAll("button").find((b) => b.text().includes("Inspecionar no Modelo")).trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("sap.ui.model.json.JSONModel");

    // Edit model leaf /title -> "Novo Painel"
    const titleRow = wrapper.find('[data-model-path="/title"]');
    await titleRow.findAll("button").find((b) => b.text() === "Editar").trigger("click");
    await titleRow.find("input").setValue("Novo Painel");
    await titleRow.findAll("button").find((b) => b.text() === "Salvar").trigger("click");
    await flushPromises();

    expect(
      executeScriptMock.mock.calls.some(
        ([c]) => c.args?.[0] === "setModelProperty" && c.args[1][2] === "/title" && c.args[1][3] === "Novo Painel"
      )
    ).toBe(true);

    // Clear search button in controls view
    await wrapper.find('[data-subview="controls"]').trigger("click");
    await wrapper.find('[data-action="clear-search"]').trigger("click");
    expect(wrapper.find("[data-search-input]").element.value).toBe("");

    // Bidirectional jump from ModelInspector -> Controls ("Buscar controles")
    await wrapper.find('[data-subview="models"]').trigger("click");
    await flushPromises();
    const empRow = wrapper.find('[data-model-path="/EmployeeSet"]');
    await empRow.find("button").trigger("click"); // expand /EmployeeSet
    const keyRow = wrapper.find('[data-model-path="/EmployeeSet/(\'100\')"]');
    await keyRow.findAll("button").find((b) => b.text().includes("Buscar controles")).trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-search-mode='model']").classes().join(" ")).toContain("bg-blue-600");

    wrapper.unmount();
  });

  it("filters ui5-element-picked messages by tabId and cleans up on unmount", async () => {
    const wrapper = mount(ComponentsTab);
    await flushPromises();

    expect(runtimeListeners).toHaveLength(1);

    // Mismatched tabId should be ignored
    runtimeListeners[0](
      { type: "ui5-element-picked", controlId: "nameInput", framePath: [] },
      { tab: { id: 999 } }
    );
    await flushPromises();
    expect(wrapper.text()).not.toContain("ID: nameInput");

    // Matching tabId selects control and expands ancestors
    runtimeListeners[0](
      { type: "ui5-element-picked", controlId: "nameInput", framePath: [] },
      { tab: { id: 42 } }
    );
    await flushPromises();
    expect(wrapper.text()).toContain("ID: nameInput");

    wrapper.unmount();
    expect(runtimeListeners).toHaveLength(0);
  });
});
