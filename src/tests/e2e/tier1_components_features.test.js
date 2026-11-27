import { describe, it, expect, afterEach } from 'vitest';
import {
  setupE2eContext,
  tryImportProjectModule,
  findButton,
  findInput,
  findInputByValue,
  clickButton,
  clickComponentNode,
  findInspectorContainer,
  switchMainTab,
} from './helpers/mountHelpers.js';

describe('Tier 1 — Components & Cross-Tab Features (F_R3.1, F_R3.2, F_R4)', () => {
  let ctx = null;

  afterEach(() => {
    ctx?.teardown();
    ctx = null;
  });

  // =========================================================================
  // F_R3_1: Live Editing of Properties, Bindings & JSONModel (>=6)
  // =========================================================================
  describe('F_R3_1: Live Editing Without Reload', () => {
    it('edits a UI5 control property live via controls.js setControlProperty and updates page control', async () => {
      ctx = setupE2eContext();
      const api = ctx.ui5Mock.loadControlsScript();
      expect(typeof api.setControlProperty, 'controls.js must expose setControlProperty').toBe('function');

      const res = api.setControlProperty('__btn0', 'text', 'Submit Now');
      expect(res.sucesso).toBe(true);
      expect(ctx.ui5Mock.controlsMap.get('__btn0').getText()).toBe('Submit Now');
      expect(ctx.ui5Mock.document.getElementById('__btn0').textContent).toBe('Submit Now');
    });

    it('edits a TwoWay bound property via setBindingValue and updates both control and JSONModel', async () => {
      ctx = setupE2eContext();
      const api = ctx.ui5Mock.loadControlsScript();
      expect(typeof api.setBindingValue, 'controls.js must expose setBindingValue').toBe('function');

      const res = api.setBindingValue('__input0', 'value', 'Maria Silva');
      expect(res.sucesso).toBe(true);
      expect(ctx.ui5Mock.controlsMap.get('__input0').getValue()).toBe('Maria Silva');
      expect(ctx.ui5Mock.modelsMap.get('').getProperty('/employee/name')).toBe('Maria Silva');
    });

    it('edits a OneWay bound property safely and verifies control state update', async () => {
      ctx = setupE2eContext();
      const api = ctx.ui5Mock.loadControlsScript();
      expect(typeof api.setBindingValue).toBe('function');

      const res = api.setBindingValue('__text0', 'text', 'Updated OneWay Header');
      expect(res.sucesso).toBe(true);
      expect(ctx.ui5Mock.controlsMap.get('__text0').getText()).toBe('Updated OneWay Header');
    });

    it('edits a JSONModel property via setModelProperty and propagates live to bound controls', async () => {
      ctx = setupE2eContext();
      const api = ctx.ui5Mock.loadControlsScript();
      expect(typeof api.setModelProperty, 'controls.js must expose setModelProperty').toBe('function');

      const res = api.setModelProperty('', '', '/employee/name', 'Carlos Mendes');
      expect(res.sucesso).toBe(true);
      expect(ctx.ui5Mock.modelsMap.get('').getProperty('/employee/name')).toBe('Carlos Mendes');
      expect(ctx.ui5Mock.controlsMap.get('__input0').getValue()).toBe('Carlos Mendes');
    });

    it('coerces string inputs into boolean, number, null, and JSON objects via valueCoercion.js', async () => {
      const coercion = await tryImportProjectModule('src/utils/valueCoercion.js');
      expect(coercion, 'src/utils/valueCoercion.js must exist').toBeTruthy();

      const coerce = coercion.coerceValue || coercion.coercePropertyValue;
      expect(typeof coerce).toBe('function');

      expect(coerce('false', 'boolean')).toBe(false);
      expect(coerce('true', 'boolean')).toBe(true);
      expect(coerce('42', 'int')).toBe(42);
      expect(coerce('3.14', 'float')).toBeCloseTo(3.14);
      expect(coerce('{"a":1}', 'object')).toEqual({ a: 1 });
    });

    it('inspects registered models via getModels() and edits control property through Components UI', async () => {
      ctx = setupE2eContext();
      const api = ctx.ui5Mock.loadControlsScript();
      expect(typeof api.getModels, 'controls.js must expose getModels').toBe('function');

      const modelsRes = api.getModels();
      expect(modelsRes.sucesso).toBe(true);
      expect(modelsRes.models.some((m) => m.name === 'viewModel' || m.modelName === 'viewModel')).toBe(true);

      const wrapper = await ctx.mountComponentsTab();
      await clickComponentNode(wrapper, '__btn0');
      await ctx.flushAll();

      expect(wrapper.text()).toContain('submitEnabled');

      const inspector = findInspectorContainer(wrapper) || wrapper;
      const textInput =
        findInputByValue(inspector, 'Save') || findInput(inspector, /text|valor|value/i);
      expect(textInput, 'ControlInspector must expose editable text property input').toBeTruthy();
      await textInput.setValue('Save Edited');
      await ctx.flushAll();

      const applyBtn = findButton(inspector, /Aplicar|Salvar|Apply|Save|Update/i);
      expect(applyBtn, 'Components inspector must render live edit apply/save control').toBeTruthy();
      await applyBtn.trigger('click');
      await ctx.flushAll(30);

      expect(ctx.ui5Mock.controlsMap.get('__btn0').getText()).toBe('Save Edited');
    });
  });

  // =========================================================================
  // F_R3_2: Reverse Search & Cross-Tab Jump (>=5)
  // =========================================================================
  describe('F_R3_2: Reverse Search & Cross-Tab Jump', () => {
    it('finds UI5 controls by rendered display text via componentSearch and UI filter', async () => {
      ctx = setupE2eContext();
      const searchMod = await tryImportProjectModule('src/utils/componentSearch.js');
      expect(searchMod, 'src/utils/componentSearch.js must exist').toBeTruthy();

      const api = ctx.ui5Mock.loadControlsScript();
      const tree = api.createTree().arvore;
      const matches = searchMod.searchComponentTree(tree, { query: 'Timesheet Form', mode: 'value' });
      expect(matches.length).toBeGreaterThan(0);
      expect(matches.some((m) => m.id === '__text0')).toBe(true);
    });

    it('reverse searches by internal bound value in Components UI', async () => {
      ctx = setupE2eContext();
      const wrapper = await ctx.mountComponentsTab();

      const searchInput = findInput(wrapper, /Filtrar|Buscar|Search|Filter/i);
      expect(searchInput).toBeTruthy();
      await searchInput.setValue('Renato Ordonho');
      await ctx.flushAll();

      expect(wrapper.text()).toContain('__input0');
      expect(wrapper.text()).not.toContain('__btn0');
      expect(wrapper.text()).not.toContain('__text0');
    });

    it('reverse searches by OData / JSONModel binding path', async () => {
      ctx = setupE2eContext();
      const searchMod = await tryImportProjectModule('src/utils/componentSearch.js');
      expect(searchMod).toBeTruthy();

      const api = ctx.ui5Mock.loadControlsScript();
      const tree = api.createTree().arvore;
      const matches = searchMod.searchComponentTree(tree, { query: '/employee/name', mode: 'model' });
      expect(matches.some((m) => m.id === '__input0')).toBe(true);
    });

    it('reverse searches by model name (viewModel) across all bound controls', async () => {
      ctx = setupE2eContext();
      const searchMod = await tryImportProjectModule('src/utils/componentSearch.js');
      expect(searchMod).toBeTruthy();

      const api = ctx.ui5Mock.loadControlsScript();
      const tree = api.createTree().arvore;
      const matches = searchMod.searchComponentTree(tree, { query: 'viewModel', mode: 'model' });
      const ids = matches.map((m) => m.id);
      expect(ids).toEqual(expect.arrayContaining(['__text0', '__btn0']));
    });

    it('jumps from Network tab to Components tab via useCrossTabSearch and triggers reverse search', async () => {
      ctx = setupE2eContext();
      const crossTab = await tryImportProjectModule('src/composables/useCrossTabSearch.js');
      expect(crossTab, 'src/composables/useCrossTabSearch.js must exist').toBeTruthy();

      const wrapper = await ctx.mountApp();
      crossTab.requestComponentSearch({ query: 'Renato Ordonho', mode: 'all', source: 'Network' });
      await ctx.flushAll();

      const compBtn = findButton(wrapper, /Componentes|Components/i);
      expect(compBtn.classes().join(' ')).toMatch(/bg-gray-900|border-blue|active/);
      expect(wrapper.text()).toContain('__input0');
      expect(wrapper.text()).not.toContain('__btn0');
      expect(wrapper.text()).not.toContain('__text0');
    });
  });

  // =========================================================================
  // F_R4: Components Tree, UI5 1.x/2.x, Iframes, Highlight & Element Picker (>=4)
  // =========================================================================
  describe('F_R4: Components Tree, UI5 1.x/2.x, Highlight & Picker', () => {
    it('renders component tree for UI5 1.x (sap.ui.getCore) via CSP-safe script execution', async () => {
      ctx = setupE2eContext({ ui5: { version: '1.108.0', compat1x: true, withDefaultFixtures: true } });
      const wrapper = await ctx.mountComponentsTab();

      expect(wrapper.text()).toContain('sap.m.Input');
      expect(wrapper.text()).toContain('__input0');
      expect(wrapper.text()).toContain('sap.m.Button');
    });

    it('renders component tree for UI5 1.120+/2.x (Element.registry) even when getCore() is absent', async () => {
      ctx = setupE2eContext({ ui5: { version: '2.0.0', compat1x: false, withDefaultFixtures: true } });
      const api = ctx.ui5Mock.loadControlsScript();
      const res = api.createTree();

      expect(res.sucesso).toBe(true);
      expect(res.ui5Version).toBe('2.0.0');
      expect(JSON.stringify(res.arvore)).toContain('__input0');

      const wrapper = await ctx.mountComponentsTab();
      expect(wrapper.text()).toContain('__input0');
    });

    it('traverses same-origin iframe controls and labels cross-origin blocked iframes', async () => {
      ctx = setupE2eContext();
      ctx.ui5Mock.addSameOriginIframe('inner-frame', (f) => {
        f.createControl({ id: 'iframe-btn', type: 'sap.m.Button', props: { text: 'Frame Action' } });
      });
      ctx.ui5Mock.addCrossOriginIframe('blocked-frame');

      const wrapper = await ctx.mountComponentsTab();
      expect(wrapper.text()).toContain('iframe-btn');
      expect(wrapper.text()).toMatch(/Iframe.*Bloqueado|blocked/i);
    });

    it('highlights control in inspected page DOM at stubbed bounding rect on hover and hides on mouseleave', async () => {
      ctx = setupE2eContext();
      const wrapper = await ctx.mountComponentsTab();

      let treeNode = wrapper.find('[data-id="__input0"]');
      if (!treeNode.exists()) {
        treeNode = wrapper.findAll('li').find((li) => li.text().includes('__input0'));
      }
      expect(treeNode?.exists()).toBe(true);
      await treeNode.trigger('mouseover');
      await ctx.flushAll();

      const overlay = ctx.ui5Mock.document.getElementById('ui5-devtool-highlight-overlay');
      expect(overlay).toBeTruthy();
      expect(overlay.style.display).toBe('block');
      expect(overlay.style.width).toBe('180px');

      await treeNode.trigger('mouseleave');
      const treeContainers = wrapper.findAll('div').filter((d) => d.element.contains(treeNode.element));
      for (const container of treeContainers) {
        await container.trigger('mouseleave');
      }
      await ctx.flushAll();
      expect(overlay.style.display).toBe('none');
    });

    it('activates element picker, clicks control in page DOM, and selects it in Components tree via postMessage -> content.js', async () => {
      ctx = setupE2eContext();
      const wrapper = await ctx.mountApp();
      await switchMainTab(wrapper, 'Components');

      const pickerBtn = findButton(wrapper, /Picker|Selecionar|Inspecionar|Pick/i);
      expect(pickerBtn, 'Element picker button must exist in Components tab').toBeTruthy();
      await pickerBtn.trigger('click');
      await ctx.flushAll();

      ctx.ui5Mock.triggerDomEvent('__btn0', 'click');
      await ctx.pageRuntimeMock.flushPostMessages(20);
      await ctx.flushAll();

      expect(wrapper.text()).not.toMatch(/Selecione um componente na árvore|Select a component/i);
      expect(wrapper.text()).toContain('__btn0');
      expect(wrapper.text()).toContain('/submitEnabled');
      expect(wrapper.text()).toContain('Save');
    });
  });
});
