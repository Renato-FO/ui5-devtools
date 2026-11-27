import { describe, it, expect, afterEach } from 'vitest';
import {
  setupE2eContext,
  tryImportProjectModule,
  findButton,
  findButtonExcluding,
  findInput,
  findInputByValue,
  clickComponentNode,
  findComponentNode,
  findInspectorContainer,
  switchMainTab,
  switchNetworkSubTab,
  selectRequestByText,
} from './helpers/mountHelpers.js';
import {
  SERVICE_ROOT,
  DECLARATIONS_SERVICE_ROOT,
  BATCH_BOUNDARY,
  BATCH_REQUEST_V2,
  BATCH_RESPONSE_V2,
  XML_ERROR_RESPONSE,
  HTML_500_RESPONSE,
  MALFORMED_PERCENT_URL,
  ODATA_DATE_PAYLOAD,
  createLargePayload,
  createMockRules,
  loadExistingBatchFixture,
} from './helpers/fixtures.js';

describe('Tier 4 — Real-World SAPUI5 Fiori End-to-End Workflows', () => {
  let ctx = null;

  afterEach(() => {
    ctx?.teardown();
    ctx = null;
  });

  it('Workflow 1: Timesheet Approval (ZCHR_MYTIMESHEET_V2_SRV) $batch Debugging & Replay', async () => {
    ctx = setupE2eContext({
      loadDevTools: true,
      runtime: { requireCsrf: true, csrfToken: 'sap-csrf-token-42' },
    });
    const batchParser = await tryImportProjectModule('src/utils/batchParser.js');
    const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
    const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
    expect(batchParser && pageBridge && jsonDiff).toBeTruthy();

    const timeEventsFixture = loadExistingBatchFixture('TimeEventSet.json');
    const wrapper = await ctx.mountApp();

    // 1. Capture $batch request from Timesheet Fiori app
    await ctx.emitCapturedRequest(
      {
        url: `${SERVICE_ROOT}/$batch`,
        method: 'POST',
        status: 202,
        requestHeaders: [{ name: 'Content-Type', value: `multipart/mixed; boundary=${BATCH_BOUNDARY}` }],
        responseHeaders: [{ name: 'content-type', value: `multipart/mixed; boundary=${BATCH_BOUNDARY}` }],
        postData: { text: BATCH_REQUEST_V2 },
      },
      BATCH_RESPONSE_V2
    );

    // 2. Expand batch parent & inspect sub-requests
    await selectRequestByText(wrapper, /BATCH/i);
    expect(wrapper.text()).toContain('TimeEventSet');

    // 3. Parse sub-requests, edit MERGE hours, replay with CSRF token handshake
    const parsedBatch = batchParser.parseBatchRequest(
      BATCH_REQUEST_V2,
      `multipart/mixed; boundary=${BATCH_BOUNDARY}`
    );
    const mergeSub = parsedBatch.parts.find((p) => p.method === 'MERGE');
    expect(mergeSub).toBeTruthy();

    const editedBody = JSON.stringify({ Hours: '9.00', Note: 'Overtime approved' });
    const replayRes = await pageBridge.executePageFetch({
      tabId: 1,
      url: `${SERVICE_ROOT}/${mergeSub.url}`,
      method: 'MERGE',
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      body: editedBody,
      fetchCsrfToken: true,
      csrfUrl: `${SERVICE_ROOT}/`,
    });
    expect(replayRes.ok).toBe(true);

    // 4. Diff baseline TimeEventSet fixture vs edited payload
    const diff = jsonDiff.computeJsonDiff(
      { Hours: '7.50', Note: 'Adjusted', count: timeEventsFixture?.d?.__count ?? '0' },
      { Hours: '9.00', Note: 'Overtime approved', count: timeEventsFixture?.d?.__count ?? '0' }
    );
    expect(diff.stats.changed).toBe(2);
  });

  it('Workflow 2: Employee Directory (ZCHR_DECLARATIONS_V2_SRV) $metadata Query Crafting & cURL/fetch Export', async () => {
    ctx = setupE2eContext({ loadDevTools: true });
    const meta = await tryImportProjectModule('src/utils/metadataParser.js');
    const odataUrl = await tryImportProjectModule('src/utils/odataUrl.js');
    const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
    const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
    expect(meta && odataUrl && pageBridge && exporter).toBeTruthy();

    const employeeFixture = loadExistingBatchFixture('EmployeeSet.json');
    const wrapper = await ctx.mountApp();

    // 1. Capture initial request so serviceRoot is known
    await ctx.emitCapturedRequest(
      {
        url: `${DECLARATIONS_SERVICE_ROOT}/EmployeeSet?$top=1`,
        method: 'GET',
        status: 200,
        requestHeaders: [{ name: 'Authorization', value: 'Bearer PROD_TOKEN_SECRET' }],
      },
      JSON.stringify(employeeFixture)
    );

    // 2. Fetch $metadata from page and parse EDMX v2
    const metaRes = await pageBridge.executePageFetch({
      tabId: 1,
      url: `${SERVICE_ROOT}/$metadata`,
      method: 'GET',
      headers: [],
    });
    expect(metaRes.ok).toBe(true);
    expect(metaRes.body).toContain('EntityType');
    const parsedMeta = meta.parseEdmxMetadata(metaRes.body);
    expect(parsedMeta.ok).toBe(true);

    // 3. Build sample query from EmployeeSet and validate via odataUrl
    const sample = meta.buildSampleQuery('EmployeeSet', parsedMeta, { top: 5 });
    const fullUrl = sample.startsWith('http') ? sample : `${SERVICE_ROOT}/${sample.replace(/^\/+/, '')}`;
    const parsedUrl = odataUrl.parseODataUrl(fullUrl);
    expect(parsedUrl.valid).toBe(true);

    // 4. Execute crafted query against page and export both bash cURL (redacted) & fetch
    const queryRes = await pageBridge.executePageFetch({
      tabId: 1,
      url: fullUrl,
      method: 'GET',
      headers: [{ name: 'Authorization', value: 'Bearer PROD_TOKEN_SECRET' }],
    });
    expect(queryRes.ok).toBe(true);

    const curlCmd = exporter.toCurl(
      {
        method: 'GET',
        resolvedUrl: fullUrl,
        url: fullUrl,
        requestHeaders: [{ name: 'Authorization', value: 'Bearer PROD_TOKEN_SECRET' }],
        requestBodyRaw: null,
      },
      { shell: 'bash', redactAuth: true }
    );
    const fetchCode = exporter.toFetch(
      {
        method: 'GET',
        resolvedUrl: fullUrl,
        url: fullUrl,
        requestHeaders: [{ name: 'Authorization', value: 'Bearer PROD_TOKEN_SECRET' }],
        requestBodyRaw: null,
      },
      { redactAuth: true }
    );

    expect(curlCmd).not.toContain('PROD_TOKEN_SECRET');
    expect(fetchCode).not.toContain('PROD_TOKEN_SECRET');
    expect(curlCmd).toContain('EmployeeSet');
    expect(wrapper.text()).toContain('EmployeeSet');
  });

  it('Workflow 3: Offline Fiori Local Mock Development Without Backend (fetch + XHR + $batch)', async () => {
    ctx = setupE2eContext({ loadDevTools: true });
    const mockStorage = await tryImportProjectModule('src/utils/mockStorage.js');
    const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
    const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
    expect(mockStorage && pageBridge && jsonDiff).toBeTruthy();

    const wrapper = await ctx.mountNetworkTab();
    const { substringEmployee, status204Delete, regexTimeEvent } = createMockRules();
    const rules = [substringEmployee, status204Delete, regexTimeEvent];

    // 1. Persist mock rules & sync into inspected page
    await mockStorage.setRules(rules);
    await pageBridge.syncMockRulesToTab(1, rules);

    // 2. Execute page fetch, XHR, DELETE 204, and $batch with zero backend hits
    const fetchResp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/EmployeeSet?$top=5`);
    const fetchJson = await fetchResp.json();
    expect(fetchJson.d.results[0].Ename).toBe('Mocked Employee');

    const delResp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/TimeEventSet('001')`, {
      method: 'DELETE',
    });
    expect(delResp.status).toBe(204);

    const xhrResp = await ctx.pageRuntimeMock.triggerPageXhr('GET', `${SERVICE_ROOT}/EmployeeSet`);
    expect(JSON.parse(xhrResp.responseText).d.results[0].Ename).toBe('Mocked Employee');

    const batchResp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/$batch`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/mixed; boundary=${BATCH_BOUNDARY}` },
      body: BATCH_REQUEST_V2,
    });
    expect(await batchResp.text()).toContain('Mocked Employee');
    expect(ctx.pageRuntimeMock.getNetworkHits()).toHaveLength(0);

    // 3. Flush postMessage telemetry & verify [MOCKED] indicators
    await ctx.pageRuntimeMock.flushPostMessages(25);
    await ctx.flushAll();
    expect(wrapper.text()).toMatch(/MOCKED/i);

    // 4. Diff mocked response against real baseline fixture
    const realEmployee = loadExistingBatchFixture('EmployeeSet.json');
    const diff = jsonDiff.computeJsonDiff(realEmployee, fetchJson);
    expect(diff.entries.length).toBeGreaterThan(0);
  });

  it('Workflow 4: Live JSONModel Form Debugging & Reverse Lookup of Broken Binding', async () => {
    ctx = setupE2eContext({ ui5: { version: '1.128.0', compat1x: true, withDefaultFixtures: false } });
    ctx.ui5Mock.registerModel('formModel', {
      employee: { name: 'João Pedro', department: 'Engineering', hours: '8.00', approved: false },
    });
    ctx.ui5Mock.createControl({
      id: 'empNameInput',
      type: 'sap.m.Input',
      props: { enabled: true, visible: true },
      bindings: [{ property: 'value', model: 'formModel', path: '/employee/name', mode: 'TwoWay' }],
    });
    ctx.ui5Mock.createControl({
      id: 'empSummaryText',
      type: 'sap.m.Text',
      props: { visible: true },
      bindings: [{ property: 'text', model: 'formModel', path: '/employee/name', mode: 'OneWay' }],
    });
    ctx.ui5Mock.createControl({
      id: 'empApproveCheck',
      type: 'sap.m.CheckBox',
      props: { text: 'Approved', enabled: true, visible: true },
      bindings: [{ property: 'selected', model: 'formModel', path: '/employee/approved', mode: 'TwoWay' }],
    });

    const searchMod = await tryImportProjectModule('src/utils/componentSearch.js');
    expect(searchMod).toBeTruthy();

    const wrapper = await ctx.mountApp();
    await switchMainTab(wrapper, 'Components');

    // 1. Reverse search by displayed value
    const searchInput = findInput(wrapper, /Filtrar|Buscar|Search|Filter/i);
    expect(searchInput).toBeTruthy();
    await searchInput.setValue('João Pedro');
    await ctx.flushAll();
    expect(wrapper.text()).toContain('empNameInput');
    expect(wrapper.text()).not.toContain('empApproveCheck');

    // 2. Clear filter, select empApproveCheck, and mutate binding & JSONModel live via UI
    await searchInput.setValue('');
    await ctx.flushAll();

    await clickComponentNode(wrapper, 'empApproveCheck');
    await ctx.flushAll();

    const inspector = findInspectorContainer(wrapper) || wrapper;
    const selectedCheckbox = inspector.find('input[type="checkbox"]');
    if (selectedCheckbox.exists()) {
      await selectedCheckbox.setValue(true);
    } else {
      const selInput =
        findInputByValue(inspector, 'false') ||
        findInput(inspector, /selected|selecionado|valor|value/i);
      expect(selInput, 'ControlInspector must expose editable selected input').toBeTruthy();
      await selInput.setValue('true');
    }
    await ctx.flushAll();

    const applyPropBtn = findButton(inspector, /Aplicar|Salvar|Apply|Save|Update/i);
    expect(applyPropBtn, 'ControlInspector Apply/Save button must exist').toBeTruthy();
    await applyPropBtn.trigger('click');
    await ctx.flushAll(30);

    // Edit formModel /employee/name via ModelInspector UI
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
      const formOpt = modelSelect
        .findAll('option')
        .find((o) => o.text().includes('formModel') || o.element.value === 'formModel');
      expect(formOpt, 'formModel option must exist in ModelInspector').toBeTruthy();
      await modelSelect.setValue(formOpt.element.value);
      await ctx.flushAll();
    }

    const modelScope = findInspectorContainer(componentsScope) || componentsScope;
    const pathInput = findInput(modelScope, /caminho|path/i);
    if (pathInput && !String(pathInput.element.value || '').includes('/employee/name')) {
      await pathInput.setValue('/employee/name');
    }
    const modelValInput =
      findInputByValue(modelScope, 'João Pedro') || findInput(modelScope, /valor|value/i);
    expect(modelValInput, 'ModelInspector must expose editable model property input').toBeTruthy();
    await modelValInput.setValue('João Pedro (Verified)');
    await ctx.flushAll();

    const saveModelBtn = findButtonExcluding(
      modelScope,
      /Aplicar|Salvar|Apply|Save|Update/i,
      [modelsBtn.element]
    );
    expect(saveModelBtn, 'ModelInspector Apply/Save button must exist').toBeTruthy();
    await saveModelBtn.trigger('click');
    await ctx.flushAll(30);

    expect(ctx.ui5Mock.controlsMap.get('empNameInput').getValue()).toBe('João Pedro (Verified)');
    expect(ctx.ui5Mock.controlsMap.get('empSummaryText').getText()).toBe('João Pedro (Verified)');
    expect(ctx.ui5Mock.modelsMap.get('formModel').getProperty('/employee/approved')).toBe(true);
  });

  it('Workflow 5: Cross-Tab Network OData Field -> Components Reverse Search -> Highlight & Live Edit', async () => {
    ctx = setupE2eContext({ loadDevTools: true });
    const wrapper = await ctx.mountApp();
    const userFixture = loadExistingBatchFixture('UserLoggedSet.json');

    // 1. Capture backend UserLoggedSet response in Network tab
    await ctx.emitCapturedRequest(
      { url: `${SERVICE_ROOT}/UserLoggedSet`, method: 'GET', status: 200 },
      JSON.stringify(userFixture)
    );
    await selectRequestByText(wrapper, 'UserLoggedSet');
    await switchNetworkSubTab(wrapper, 'response');
    await ctx.flushAll();

    // 2. Cross-tab jump from Network field value ("RENATO ORDONHO") via UI to Components tab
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
          /RENATO ORDONHO/i.test(el.text()) &&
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

    // 3. Hover matched control to highlight in inspected page DOM
    const nodeEl = findComponentNode(wrapper, '__input0');
    expect(nodeEl).toBeTruthy();
    await nodeEl.trigger('mouseover');
    await ctx.flushAll();
    const overlay = ctx.ui5Mock.document.getElementById('ui5-devtool-highlight-overlay');
    expect(overlay).toBeTruthy();
    expect(overlay.style.display).toBe('block');

    // 4. Live edit control binding via ControlInspector UI
    await clickComponentNode(wrapper, '__input0');
    await ctx.flushAll();

    const inspector = findInspectorContainer(wrapper) || wrapper;
    const valInput =
      findInputByValue(inspector, 'Renato Ordonho') ||
      findInput(inspector, /value|valor/i);
    expect(valInput, 'ControlInspector value input must exist').toBeTruthy();
    await valInput.setValue('Renato CrossTab Edited');
    await ctx.flushAll();

    const applyBtn = findButton(inspector, /Aplicar|Salvar|Apply|Save|Update/i);
    expect(applyBtn, 'ControlInspector Apply/Save button must exist').toBeTruthy();
    await applyBtn.trigger('click');
    await ctx.flushAll(30);

    expect(ctx.ui5Mock.modelsMap.get('').getProperty('/employee/name')).toBe(
      'Renato CrossTab Edited'
    );
  });

  it('Workflow 6: Multi-Tab Isolation & Production Edge Resilience (204, XML, HTML 500, 1MB+, XSS)', async () => {
    ctx = setupE2eContext({ inspectedTabId: 1, loadDevTools: true });
    ctx.ui5Mock.createControl({
      id: '__xssWorkflowCtrl"><img src=x onerror="window.__xssWf=1">',
      type: 'sap.m.Text<img src=x onerror="window.__xssWf=1">',
      props: { text: '<script>window.__xssWf=1;</script>Safe Label' },
    });

    const wrapper = await ctx.mountApp();

    // 1. Background tab (tabId 42) capture must be ignored
    await ctx.chromeMock.runtime.sendMessage({
      type: 'network-request',
      tabId: 42,
      data: {
        tabId: 42,
        url: `${SERVICE_ROOT}/BackgroundTabOnlySet`,
        method: 'GET',
        status: 200,
        requestHeaders: [],
        responseHeaders: [],
        responseBody: '{}',
      },
    });

    // 2. Edge payloads on inspected tab 1
    await ctx.emitCapturedRequest(
      { url: `${SERVICE_ROOT}/DeleteNoContent`, method: 'DELETE', status: 204, mimeType: '' },
      ''
    );
    await ctx.emitCapturedRequest(
      { url: `${SERVICE_ROOT}/XmlFault`, method: 'GET', status: 404, mimeType: 'application/xml' },
      XML_ERROR_RESPONSE
    );
    await ctx.emitCapturedRequest(
      { url: `${SERVICE_ROOT}/AbapDump`, method: 'GET', status: 500, mimeType: 'text/html' },
      HTML_500_RESPONSE
    );
    await ctx.emitCapturedRequest(
      { url: `${SERVICE_ROOT}/HugeSet`, method: 'GET', status: 200, mimeType: 'application/json' },
      createLargePayload(1050000)
    );
    await ctx.emitCapturedRequest(
      { url: MALFORMED_PERCENT_URL, method: 'GET', status: 200 },
      JSON.stringify(ODATA_DATE_PAYLOAD)
    );

    expect(wrapper.text()).not.toContain('BackgroundTabOnlySet');
    expect(wrapper.text()).toContain('DeleteNoContent');
    expect(wrapper.text()).toContain('HugeSet');

    // 3. Switch across response & decode tabs on edge requests without crash
    await selectRequestByText(wrapper, 'DeleteNoContent');
    await switchNetworkSubTab(wrapper, 'response');
    expect(wrapper.text()).not.toContain('Invalid JSON');
    expect(wrapper.text()).toMatch(/204|No Content|Sem conteúdo|Sem corpo|Vazio|Empty|No data/i);

    await selectRequestByText(wrapper, 'EmployeeSet');
    await switchNetworkSubTab(wrapper, 'decode');
    expect(wrapper.text()).toMatch(/\$filter|Name/i);

    // 4. Switch to Components and verify XSS text is safely escaped
    await switchMainTab(wrapper, 'Components');
    expect(wrapper.text()).toContain('Safe Label');
    expect(wrapper.findAll('script')).toHaveLength(0);
    expect(wrapper.findAll('img')).toHaveLength(0);
    expect(window.__xssWf).toBeUndefined();
  });
});
