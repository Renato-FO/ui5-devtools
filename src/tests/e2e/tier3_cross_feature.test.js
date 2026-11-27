import { describe, it, expect, afterEach } from 'vitest';
import {
  setupE2eContext,
  tryImportProjectModule,
  runExtensionScript,
  findButton,
  findButtonExcluding,
  findInput,
  findInputByValue,
  clickButton,
  clickComponentNode,
  findInspectorContainer,
  switchMainTab,
  switchNetworkSubTab,
  selectRequestByText,
} from './helpers/mountHelpers.js';
import {
  SERVICE_ROOT,
  V4_SERVICE_ROOT,
  BATCH_BOUNDARY,
  BATCH_REQUEST_V2,
  BATCH_RESPONSE_V2,
  EDMX_V2_XML,
  EDMX_V4_XML,
  createMockRules,
} from './helpers/fixtures.js';

describe('Tier 3 — Cross-Feature Pairwise Combinatorial Integration', () => {
  let ctx = null;

  afterEach(() => {
    ctx?.teardown();
    ctx = null;
  });

  it('Pair 1: Capture GET -> Decode & edit $filter -> Replay -> Diff original vs replayed response', async () => {
    ctx = setupE2eContext({ loadDevTools: true });
    const odataUrl = await tryImportProjectModule('src/utils/odataUrl.js');
    const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
    const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
    expect(odataUrl && pageBridge && jsonDiff).toBeTruthy();

    const wrapper = await ctx.mountNetworkTab();
    const originalBody = JSON.stringify({ d: { results: [{ Pernr: '00012345', Status: 'OPEN' }] } });
    await ctx.emitCapturedRequest(
      { url: `${SERVICE_ROOT}/TimeEventSet?$filter=Status%20eq%20'OPEN'`, method: 'GET', status: 200 },
      originalBody
    );

    await selectRequestByText(wrapper, 'TimeEventSet');
    await switchNetworkSubTab(wrapper, 'decode');
    const parsed = odataUrl.parseODataUrl(`${SERVICE_ROOT}/TimeEventSet?$filter=Status%20eq%20'OPEN'`);
    const editedUrl = odataUrl.buildODataUrl({ ...parsed, systemOptions: { ...parsed.systemOptions, $top: '5' } });

    const replayRes = await pageBridge.executePageFetch({ tabId: 1, url: editedUrl, method: 'GET', headers: [] });
    const diff = jsonDiff.computeJsonDiff(JSON.parse(originalBody), JSON.parse(replayRes.body));
    expect(diff.entries.length).toBeGreaterThan(0);
  });

  it('Pair 2: Replay POST with CSRF -> Save MockRule -> Page fetch intercepted [MOCKED] -> Diff', async () => {
    ctx = setupE2eContext({ runtime: { requireCsrf: true }, loadDevTools: true });
    const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
    const mockStorage = await tryImportProjectModule('src/utils/mockStorage.js');
    const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
    expect(pageBridge && mockStorage && jsonDiff).toBeTruthy();

    const realRes = await pageBridge.executePageFetch({
      tabId: 1,
      url: `${SERVICE_ROOT}/TimeEventSet`,
      method: 'POST',
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      body: '{"Hours":"8.00"}',
      fetchCsrfToken: true,
      csrfUrl: `${SERVICE_ROOT}/`,
    });
    expect(realRes.status).toBe(201);

    const mockRule = {
      ...createMockRules().regexTimeEvent,
      body: JSON.stringify({ d: { results: [{ SeqNo: 'M01', Hours: '12.00', Source: 'mock' }] } }),
    };
    await mockStorage.setRules([mockRule]);
    await pageBridge.syncMockRulesToTab(1, [mockRule]);

    ctx.pageRuntimeMock.clearNetworkHits();
    const mockedResp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/TimeEventSet`, { method: 'POST', body: '{}' });
    const mockedJson = await mockedResp.json();
    expect(ctx.pageRuntimeMock.getNetworkHits()).toHaveLength(0);

    const diff = jsonDiff.computeJsonDiff(JSON.parse(realRes.body), mockedJson);
    expect(diff.entries.length).toBeGreaterThan(0);
  });

  it('Pair 3: $metadata v2 load -> Build sample query -> Decode params -> Export bash cURL', async () => {
    const meta = await tryImportProjectModule('src/utils/metadataParser.js');
    const odataUrl = await tryImportProjectModule('src/utils/odataUrl.js');
    const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
    expect(meta && odataUrl && exporter).toBeTruthy();

    const parsedMeta = meta.parseEdmxMetadata(EDMX_V2_XML);
    const sample = meta.buildSampleQuery('EmployeeSet', parsedMeta, { top: 10 });
    const fullUrl = sample.startsWith('http') ? sample : `${SERVICE_ROOT}/${sample.replace(/^\/+/, '')}`;
    const parsedUrl = odataUrl.parseODataUrl(fullUrl);
    expect(parsedUrl.valid).toBe(true);

    const curl = exporter.toCurl({
      method: 'GET',
      resolvedUrl: fullUrl,
      url: fullUrl,
      requestHeaders: [{ name: 'Accept', value: 'application/json' }],
      requestBodyRaw: null,
    });
    expect(curl).toContain('curl');
    expect(curl).toContain('EmployeeSet');
  });

  it('Pair 4: $metadata v4 load -> Build sample query -> Execute Replay via pageBridge -> Export fetch', async () => {
    ctx = setupE2eContext();
    const meta = await tryImportProjectModule('src/utils/metadataParser.js');
    const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
    const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
    expect(meta && pageBridge && exporter).toBeTruthy();

    const parsedMeta = meta.parseEdmxMetadata(EDMX_V4_XML);
    const sample = meta.buildSampleQuery('SalesOrder', parsedMeta, { top: 3 });
    const fullUrl = sample.startsWith('http') ? sample : `${V4_SERVICE_ROOT}/${sample.replace(/^\/+/, '')}`;

    const res = await pageBridge.executePageFetch({ tabId: 1, url: fullUrl, method: 'GET', headers: [] });
    expect(res.ok).toBe(true);

    const fetchCode = exporter.toFetch({
      method: 'GET',
      resolvedUrl: fullUrl,
      url: fullUrl,
      requestHeaders: [],
      requestBodyRaw: null,
    });
    expect(fetchCode).toContain('SalesOrder');
  });

  it('Pair 5: $batch capture -> Extract MERGE sub-request -> Decode URL -> Replay standalone -> Diff', async () => {
    ctx = setupE2eContext();
    const batchParser = await tryImportProjectModule('src/utils/batchParser.js');
    const odataUrl = await tryImportProjectModule('src/utils/odataUrl.js');
    const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
    const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
    expect(batchParser && odataUrl && pageBridge && jsonDiff).toBeTruthy();

    const parsedReq = batchParser.parseBatchRequest(
      BATCH_REQUEST_V2,
      `multipart/mixed; boundary=${BATCH_BOUNDARY}`
    );
    const parsedRes = batchParser.parseBatchResponse(
      BATCH_RESPONSE_V2,
      `multipart/mixed; boundary=${BATCH_BOUNDARY}`
    );
    const mergeIdx = parsedReq.parts.findIndex((p) => p.method === 'MERGE');
    const mergeReq = parsedReq.parts[mergeIdx];
    const mergeOrigRes = parsedRes.parts[mergeIdx];
    expect(mergeOrigRes.status).toBe(204);

    const parsedSubUrl = odataUrl.parseODataUrl(`${SERVICE_ROOT}/${mergeReq.url}`);
    expect(parsedSubUrl.valid).toBe(true);

    const replayRes = await pageBridge.executePageFetch({
      tabId: 1,
      url: `${SERVICE_ROOT}/${mergeReq.url}`,
      method: 'MERGE',
      headers: mergeReq.headers,
      body: mergeReq.bodyRaw,
    });
    expect(replayRes.ok).toBe(true);

    const diff = jsonDiff.computeLineDiff(mergeOrigRes.bodyRaw || '', replayRes.body || '');
    expect(diff.hunks.length).toBeGreaterThan(0);
    expect(diff.stats.added).toBeGreaterThan(0);
  });

  it('Pair 6: $batch capture -> MockRule with matchBatchSubRequests -> Page $batch returns mocked sub-response', async () => {
    ctx = setupE2eContext({ loadDevTools: true });
    const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
    const batchParser = await tryImportProjectModule('src/utils/batchParser.js');
    expect(pageBridge && batchParser).toBeTruthy();

    const wrapper = await ctx.mountNetworkTab();
    await pageBridge.syncMockRulesToTab(1, [createMockRules().substringEmployee]);

    const resp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/$batch`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/mixed; boundary=${BATCH_BOUNDARY}` },
      body: BATCH_REQUEST_V2,
    });
    const text = await resp.text();
    await ctx.pageRuntimeMock.flushPostMessages(20);
    await ctx.flushAll();

    expect(text).toContain('Mocked Employee');
    expect(wrapper.text()).toMatch(/MOCKED/i);
  });

  it('Pair 7: Captured OData field -> Cross-tab Reverse Search -> App switches to Components & matches control', async () => {
    ctx = setupE2eContext({ loadDevTools: true });
    const wrapper = await ctx.mountApp();
    await ctx.emitCapturedRequest(
      { url: `${SERVICE_ROOT}/EmployeeSet`, method: 'GET', status: 200 },
      JSON.stringify({ d: { results: [{ Pernr: '00012345', Ename: 'Renato Ordonho' }] } })
    );

    await selectRequestByText(wrapper, 'EmployeeSet');
    await switchNetworkSubTab(wrapper, 'response');
    await ctx.flushAll();

    const mainPane = wrapper.find('main');
    const networkScope = mainPane.exists()
      ? mainPane
          .findAll('div')
          .find(
            (d) =>
              d.element.parentElement === mainPane.element &&
              !/Árvore de Componentes|Component Tree/i.test(d.text())
          ) || mainPane
      : wrapper;
    const headerButtons = wrapper.find('header').exists()
      ? wrapper.find('header').findAll('button').map((b) => b.element)
      : [];
    const crossTabInput = findInput(networkScope, /Component|Reverse|Cross/i);
    if (crossTabInput) {
      await crossTabInput.setValue('Renato Ordonho');
      await ctx.flushAll();
    }
    const crossTabRegex = /Buscar.*Component|Find.*Component|Localizar.*Component|Reverse.*Search/i;
    const nodeRow = networkScope
      .findAll('.json-node, div, span')
      .find(
        (el) =>
          el.text().includes('Renato Ordonho') &&
          findButtonExcluding(el, crossTabRegex, headerButtons)
      );
    const crossTabBtn =
      (nodeRow && findButtonExcluding(nodeRow, crossTabRegex, headerButtons)) ||
      findButtonExcluding(networkScope, crossTabRegex, headerButtons);
    expect(crossTabBtn, 'Network UI must provide cross-tab jump button').toBeTruthy();
    await crossTabBtn.trigger('click');
    await ctx.flushAll();

    const compBtn = findButton(wrapper, /Componentes|Components/i);
    expect(compBtn.classes().join(' ')).toMatch(/bg-gray-900|border-blue|active/);
    expect(wrapper.text()).toContain('__input0');
    expect(wrapper.text()).not.toContain('__btn0');
    expect(wrapper.text()).not.toContain('__text0');
  });

  it('Pair 8: Cross-tab Reverse Search -> Live edit TwoWay binding -> Model & sibling control update in page', async () => {
    ctx = setupE2eContext();
    ctx.ui5Mock.createControl({
      id: '__mirrorText',
      type: 'sap.m.Text',
      bindings: [{ property: 'text', model: '', path: '/employee/name', mode: 'OneWay' }],
    });
    const crossTab = await tryImportProjectModule('src/composables/useCrossTabSearch.js');
    expect(crossTab).toBeTruthy();

    const wrapper = await ctx.mountApp();
    crossTab.requestComponentSearch({ query: '/employee/name', mode: 'model', source: 'Network' });
    await ctx.flushAll();

    expect(wrapper.text()).toContain('__input0');
    expect(wrapper.text()).not.toContain('__btn0');

    await clickComponentNode(wrapper, '__input0');
    await ctx.flushAll();

    const inspector = findInspectorContainer(wrapper) || wrapper;
    const valInput =
      findInputByValue(inspector, 'Renato Ordonho') ||
      findInput(inspector, /value|valor/i);
    expect(valInput, 'ControlInspector must expose editable binding/value input').toBeTruthy();
    await valInput.setValue('Ana Paula');
    await ctx.flushAll();

    const applyBtn = findButton(inspector, /Aplicar|Salvar|Apply|Save|Update/i);
    expect(applyBtn, 'ControlInspector Apply/Save button must exist').toBeTruthy();
    await applyBtn.trigger('click');
    await ctx.flushAll(30);

    expect(ctx.ui5Mock.modelsMap.get('').getProperty('/employee/name')).toBe('Ana Paula');
    expect(ctx.ui5Mock.controlsMap.get('__mirrorText').getText()).toBe('Ana Paula');
  });

  it('Pair 9: Element Picker -> Selects control -> Edit JSONModel via setModelProperty -> Page DOM updates', async () => {
    ctx = setupE2eContext();
    const wrapper = await ctx.mountApp();
    await switchMainTab(wrapper, 'Components');

    const pickerBtn = findButton(wrapper, /Picker|Selecionar|Inspecionar|Pick/i);
    expect(pickerBtn).toBeTruthy();
    await pickerBtn.trigger('click');
    await ctx.flushAll();

    ctx.ui5Mock.triggerDomEvent('__input0', 'click');
    await ctx.pageRuntimeMock.flushPostMessages(20);
    await ctx.flushAll();

    expect(wrapper.text()).toContain('/employee/name');
    expect(wrapper.text()).not.toMatch(/Selecione um componente na árvore|Select a component/i);

    const mainPane = wrapper.find('main');
    const componentsScope = mainPane.exists()
      ? mainPane
          .findAll('div')
          .find(
            (d) =>
              d.element.parentElement === mainPane.element &&
              /Árvore de Componentes|Component Tree/i.test(d.text())
          ) || mainPane
      : wrapper;
    const headerButtons = wrapper.find('header').exists()
      ? wrapper.find('header').findAll('button').map((b) => b.element)
      : [];
    const modelsBtn = findButtonExcluding(componentsScope, /Modelos|Models/i, headerButtons);
    expect(modelsBtn, 'Components tab must expose Models / ModelInspector toggle').toBeTruthy();
    await modelsBtn.trigger('click');
    await ctx.flushAll();

    const modelSelect = componentsScope.find('select');
    if (modelSelect.exists()) {
      const defOpt = modelSelect
        .findAll('option')
        .find((o) => /default|\(Default\)|^$/i.test(o.text()) || o.element.value === '');
      if (defOpt) {
        await modelSelect.setValue(defOpt.element.value);
        await ctx.flushAll();
      }
    }

    const inspector = findInspectorContainer(componentsScope) || componentsScope;
    const pathInput = findInput(inspector, /caminho|path/i);
    if (pathInput && !String(pathInput.element.value || '').includes('/employee/name')) {
      await pathInput.setValue('/employee/name');
    }
    const modelValInput =
      findInputByValue(inspector, 'Renato Ordonho') ||
      findInput(inspector, /valor|value/i);
    expect(modelValInput, 'ModelInspector must expose editable model property input').toBeTruthy();
    await modelValInput.setValue('Picker Updated Name');
    await ctx.flushAll();

    const saveBtn = findButtonExcluding(
      inspector,
      /Aplicar|Salvar|Apply|Save|Update/i,
      [modelsBtn.element]
    );
    expect(saveBtn, 'ModelInspector Apply/Save button must exist').toBeTruthy();
    await saveBtn.trigger('click');
    await ctx.flushAll(30);

    expect(ctx.ui5Mock.document.getElementById('__input0').textContent).toBe('Picker Updated Name');
  });

  it('Pair 10: Mocked XHR 500 -> content.js telemetry -> Network Erro filter -> Export PowerShell cURL', async () => {
    ctx = setupE2eContext({ loadDevTools: true });
    const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
    const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
    expect(pageBridge && exporter).toBeTruthy();

    const wrapper = await ctx.mountNetworkTab();
    await pageBridge.syncMockRulesToTab(1, [createMockRules().status500Error]);

    const xhrRes = await ctx.pageRuntimeMock.triggerPageXhr('GET', `${SERVICE_ROOT}/DeclarationsSet`);
    expect(xhrRes.status).toBe(500);
    await ctx.pageRuntimeMock.flushPostMessages(20);
    await ctx.flushAll();

    await clickButton(wrapper, /^Erro|Error$/i);
    expect(wrapper.text()).toContain('DeclarationsSet');

    const ps = exporter.toCurl(
      {
        method: 'GET',
        resolvedUrl: `${SERVICE_ROOT}/DeclarationsSet`,
        url: `${SERVICE_ROOT}/DeclarationsSet`,
        requestHeaders: [],
        requestBodyRaw: null,
      },
      { shell: 'powershell' }
    );
    expect(ps).toContain('DeclarationsSet');
  });

  it('Pair 11: MockStorage persistence + background.js registerContentScripts across panel remount', async () => {
    ctx = setupE2eContext();
    const mockStorage = await tryImportProjectModule('src/utils/mockStorage.js');
    const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
    expect(mockStorage && pageBridge).toBeTruthy();

    runExtensionScript('background.js');
    ctx.chromeMock.__test.triggerInstalled({ reason: 'update' });
    await ctx.flushAll();

    await mockStorage.setRules([createMockRules().exactPeriod]);
    const w1 = await ctx.mountNetworkTab();
    w1.unmount();

    const w2 = await ctx.mountNetworkTab();
    const reloadedRules = await mockStorage.getRules();
    expect(reloadedRules).toHaveLength(1);
    expect(reloadedRules[0].id).toBe('rule-period-exact');

    await pageBridge.syncMockRulesToTab(1, reloadedRules);
    const resp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/PeriodFilter`);
    expect((await resp.json()).d.results[0].Mocked).toBe(true);
    expect(w2.exists()).toBe(true);
  });

  it('Pair 12: UI5 2.x + same-origin iframe -> Reverse search finds iframe control -> Live edit with framePath', async () => {
    ctx = setupE2eContext({ ui5: { version: '2.0.0', compat1x: false, withDefaultFixtures: true } });
    let frameHelper;
    ctx.ui5Mock.addSameOriginIframe('sub-app', (f) => {
      frameHelper = f;
      f.createControl({
        id: 'frame-input',
        type: 'sap.m.Input',
        props: { value: 'Inside Iframe Value', enabled: true, visible: true },
      });
    });

    const wrapper = await ctx.mountComponentsTab();
    expect(wrapper.text()).toContain('frame-input');

    const searchMod = await tryImportProjectModule('src/utils/componentSearch.js');
    expect(searchMod).toBeTruthy();
    const api = ctx.ui5Mock.window.ui5Devtools;
    const matches = searchMod.searchComponentTree(api.createTree().arvore, {
      query: 'Inside Iframe Value',
      mode: 'value',
    });
    expect(matches.some((m) => m.id === 'frame-input')).toBe(true);

    const editRes = api.setControlProperty('frame-input', 'value', 'Updated Frame Value', matches[0].framePath);
    expect(editRes.sucesso).toBe(true);
    expect(frameHelper.window.sap.ui.core.Element.registry.get('frame-input').getValue()).toBe(
      'Updated Frame Value'
    );
  });
});
