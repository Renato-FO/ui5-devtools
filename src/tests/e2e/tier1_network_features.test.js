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
  switchNetworkSubTab,
  selectRequestByText,
} from './helpers/mountHelpers.js';
import {
  SERVICE_ROOT,
  BATCH_BOUNDARY,
  BATCH_REQUEST_V2,
  BATCH_RESPONSE_V2,
  COMPLEX_ODATA_URL,
  VALUE_MEDIA_URL,
  EDMX_V2_XML,
  EDMX_V4_XML,
  ODATA_DATE_PAYLOAD,
  createMockRules,
} from './helpers/fixtures.js';

describe('Tier 1 — Network Features (F_R1, F_R2.1–F_R2.4, F_R4)', () => {
  let ctx = null;

  afterEach(() => {
    ctx?.teardown();
    ctx = null;
  });

  // =========================================================================
  // F_R1: Replay & Edit ($batch, sub-requests, OData queries, response) (>=6)
  // =========================================================================
  describe('F_R1: Replay & Edit', () => {
    it('replays a captured OData GET query via pageBridge and renders replayed response', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge, 'src/utils/pageBridge.js must exist per PROJECT.md').toBeTruthy();

      const wrapper = await ctx.mountNetworkTab();
      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/EmployeeSet?$top=5`, method: 'GET', status: 200 },
        JSON.stringify({ d: { results: [{ Pernr: '00012345', Ename: 'Initial' }] } })
      );

      await selectRequestByText(wrapper, 'EmployeeSet');
      const replayTrigger = await clickButton(wrapper, /Replay|Reenviar/i);
      await ctx.flushAll();

      const sendBtn =
        findButtonExcluding(wrapper, /^(Enviar|Send|Executar|Execute)(\s|$)/i, [replayTrigger.element]) ||
        findButtonExcluding(wrapper, /Enviar|Send|Executar|Execute|Reenviar|Replay/i, [replayTrigger.element]);
      expect(sendBtn, 'ReplayPanel submit button must exist').toBeTruthy();
      await sendBtn.trigger('click');
      await ctx.flushAll(30);

      expect(ctx.pageRuntimeMock.getNetworkHits().some((h) => h.url.includes('EmployeeSet'))).toBe(true);
      expect(wrapper.text()).toContain('backend');
    });

    it('edits OData query parameters before replay and sends modified URL to page fetch', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      const wrapper = await ctx.mountNetworkTab();
      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/TimeEventSet?$top=5`, method: 'GET', status: 200 },
        JSON.stringify({ d: { results: [] } })
      );
      await selectRequestByText(wrapper, 'TimeEventSet');

      const replayTrigger = await clickButton(wrapper, /Replay|Reenviar/i);
      await ctx.flushAll();

      const urlInput =
        findInputByValue(wrapper, /TimeEventSet/) ||
        findInput(wrapper, /URL|Endpoint/i);
      expect(urlInput, 'ReplayPanel URL input must exist (must not use [value*=] on v-model)').toBeTruthy();

      const editedUrl = `${SERVICE_ROOT}/TimeEventSet?$top=25&$filter=Status eq 'POSTED'`;
      await urlInput.setValue(editedUrl);
      await ctx.flushAll();

      const sendBtn =
        findButtonExcluding(wrapper, /^(Enviar|Send|Executar|Execute)(\s|$)/i, [replayTrigger.element]) ||
        findButtonExcluding(wrapper, /Enviar|Send|Executar|Execute|Reenviar|Replay/i, [replayTrigger.element]);
      expect(sendBtn, 'ReplayPanel submit button must exist').toBeTruthy();
      await sendBtn.trigger('click');
      await ctx.flushAll(30);

      const hits = ctx.pageRuntimeMock.getNetworkHits();
      expect(hits.some((h) => h.url.includes('$top=25'))).toBe(true);
    });

    it('replays POST mutation with automatic SAP x-csrf-token: Fetch handshake', async () => {
      ctx = setupE2eContext({ runtime: { requireCsrf: true, csrfToken: 'sap-csrf-token-42' } });
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge, 'pageBridge.js must implement executePageFetch with CSRF').toBeTruthy();

      const res = await pageBridge.executePageFetch({
        tabId: 1,
        url: `${SERVICE_ROOT}/TimeEventSet`,
        method: 'POST',
        headers: [{ name: 'Content-Type', value: 'application/json' }],
        body: JSON.stringify({ Pernr: '00012345', Hours: '8.00' }),
        fetchCsrfToken: true,
        csrfUrl: `${SERVICE_ROOT}/`,
      });

      expect(res.ok).toBe(true);
      expect(res.status).toBe(201);
      const hits = ctx.pageRuntimeMock.getNetworkHits();
      expect(hits.some((h) => h.headers.some(([k, v]) => k === 'x-csrf-token' && v === 'Fetch'))).toBe(
        true
      );
      expect(
        hits.some(
          (h) =>
            h.method === 'POST' &&
            h.headers.some(([k, v]) => k === 'x-csrf-token' && v === 'sap-csrf-token-42')
        )
      ).toBe(true);
    });

    it('replays a decoded $batch sub-request as a standalone OData request', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const batchParser = await tryImportProjectModule('src/utils/batchParser.js');
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(batchParser && pageBridge, 'batchParser.js & pageBridge.js required').toBeTruthy();

      const wrapper = await ctx.mountNetworkTab();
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

      await selectRequestByText(wrapper, /BATCH/i);
      const parsed = batchParser.parseBatchRequest(
        BATCH_REQUEST_V2,
        `multipart/mixed; boundary=${BATCH_BOUNDARY}`
      );
      const mergePart = parsed.parts.find((p) => p.method === 'MERGE');
      expect(mergePart).toBeTruthy();

      const res = await pageBridge.executePageFetch({
        tabId: 1,
        url: `${SERVICE_ROOT}/${mergePart.url}`,
        method: mergePart.method,
        headers: mergePart.headers,
        body: mergePart.bodyRaw,
      });
      expect(res.ok).toBe(true);
      expect(ctx.pageRuntimeMock.getNetworkHits().at(-1).method).toBe('MERGE');
    });

    it('replays a full $batch multipart payload and parses returned sub-responses', async () => {
      ctx = setupE2eContext();
      const batchParser = await tryImportProjectModule('src/utils/batchParser.js');
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(batchParser && pageBridge).toBeTruthy();

      const built = batchParser.buildBatchPayload([
        { method: 'GET', url: 'EmployeeSet?$top=1', headers: [{ name: 'Accept', value: 'application/json' }] },
        { method: 'POST', url: 'TimeEventSet', headers: [{ name: 'Content-Type', value: 'application/json' }], body: '{"Hours":"4"}' },
      ]);
      expect(built.contentType).toContain('multipart/mixed');

      const res = await pageBridge.executePageFetch({
        tabId: 1,
        url: `${SERVICE_ROOT}/$batch`,
        method: 'POST',
        headers: [{ name: 'Content-Type', value: built.contentType }],
        body: built.body,
      });
      expect(res.status).toBe(202);
      const respCt = res.headers.find((h) => h.name.toLowerCase() === 'content-type')?.value;
      const parsedRes = batchParser.parseBatchResponse(res.body, respCt);
      expect(parsedRes.parts.length).toBeGreaterThanOrEqual(5);
    });

    it('marks replayed requests with [REPLAY] / isReplayed in the Network list UI', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();
      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/PeriodFilter`, method: 'GET', status: 200 },
        JSON.stringify({ d: { results: [{ PeriodId: '2026-10' }] } })
      );

      await selectRequestByText(wrapper, 'PeriodFilter');
      const replayTrigger = await clickButton(wrapper, /Replay|Reenviar/i);
      await ctx.flushAll();
      const sendBtn =
        findButtonExcluding(wrapper, /^(Enviar|Send|Executar|Execute)(\s|$)/i, [replayTrigger.element]) ||
        findButtonExcluding(wrapper, /Enviar|Send|Executar|Execute|Reenviar|Replay/i, [replayTrigger.element]);
      expect(sendBtn, 'ReplayPanel submit button must be distinct from toolbar Replay trigger').toBeTruthy();
      await sendBtn.trigger('click');
      await ctx.flushAll(30);

      expect(wrapper.findAll('li').some((li) => /REPLAY/i.test(li.text()))).toBe(true);
    });
  });

  // =========================================================================
  // F_R2_1: Payload / Response / Headers Diff (>=5)
  // =========================================================================
  describe('F_R2_1: Payload / Response / Headers Diff', () => {
    it('computes structural JSON diff highlighting added, removed, and changed paths', async () => {
      const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
      expect(jsonDiff, 'src/utils/jsonDiff.js must exist').toBeTruthy();

      const before = { d: { results: [{ Pernr: '001', Hours: '8.00', Legacy: true }] } };
      const after = { d: { results: [{ Pernr: '001', Hours: '9.50', ApprovedBy: 'MGR1' }] } };
      const diff = jsonDiff.computeJsonDiff(before, after);

      expect(diff.stats.changed).toBe(1);
      expect(diff.stats.added).toBe(1);
      expect(diff.stats.removed).toBe(1);
      expect(diff.entries.some((e) => e.type === 'changed' && e.path.includes('Hours'))).toBe(true);
      expect(diff.entries.some((e) => e.type === 'added' && e.path.includes('ApprovedBy'))).toBe(true);
      expect(diff.entries.some((e) => e.type === 'removed' && e.path.includes('Legacy'))).toBe(true);
    });

    it('computes LCS line diff for text payloads and responses', async () => {
      const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
      expect(jsonDiff).toBeTruthy();

      const textA = 'line1\nHours: 8.00\nline3';
      const textB = 'line1\nHours: 9.50\nApproved: true\nline3';
      const lineDiff = jsonDiff.computeLineDiff(textA, textB);

      expect(lineDiff.stats.removed).toBeGreaterThanOrEqual(1);
      expect(lineDiff.stats.added).toBeGreaterThanOrEqual(2);
      expect(lineDiff.stats.unchanged).toBe(2);
      expect(lineDiff.hunks.some((h) => h.type === 'added' && h.text.includes('Approved: true'))).toBe(true);
    });

    it('opens DiffModal in Network UI and highlights differences between two captured responses', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();

      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/EmployeeSet?$top=1`, method: 'GET', status: 200 },
        JSON.stringify({ d: { results: [{ Pernr: '001', Status: 'DRAFT' }] } })
      );
      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/EmployeeSet?$top=2`, method: 'GET', status: 200 },
        JSON.stringify({ d: { results: [{ Pernr: '001', Status: 'APPROVED', Verified: true }] } })
      );

      await clickButton(wrapper, /Diff|Comparar/i);
      await ctx.flushAll();

      const selects = wrapper.findAll('select');
      if (selects.length >= 2) {
        const optsA = selects[0].findAll('option').filter((o) => o.element.value);
        const optsB = selects[1].findAll('option').filter((o) => o.element.value);
        if (optsA.length >= 2 && optsB.length >= 2) {
          await selects[0].setValue(optsA[0].element.value);
          await selects[1].setValue(optsB[1].element.value);
          await ctx.flushAll();
        }
      }

      expect(wrapper.text()).toContain('DRAFT');
      expect(wrapper.text()).toContain('APPROVED');
      expect(wrapper.text()).toContain('Verified');
    });

    it('compares request payloads between two POST requests', async () => {
      const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
      expect(jsonDiff).toBeTruthy();

      const reqA = { Pernr: '00012345', Hours: '8.00' };
      const reqB = { Pernr: '00012345', Hours: '10.00' };
      const diff = jsonDiff.computeJsonDiff(reqA, reqB);
      expect(diff.entries).toEqual([
        expect.objectContaining({ path: 'Hours', type: 'changed', before: '8.00', after: '10.00' }),
      ]);
    });

    it('compares request/response headers between original and replayed requests', async () => {
      const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
      expect(jsonDiff).toBeTruthy();

      const hA = [{ name: 'x-csrf-token', value: 'old' }, { name: 'accept', value: 'application/json' }];
      const hB = [{ name: 'x-csrf-token', value: 'new' }, { name: 'accept', value: 'application/json' }];
      const diff = jsonDiff.computeJsonDiff(hA, hB);
      expect(diff.stats.changed).toBe(1);
      expect(diff.entries[0].before).toBe('old');
      expect(diff.entries[0].after).toBe('new');
    });
  });

  // =========================================================================
  // F_R2_2: cURL (bash/PowerShell) & fetch Export (>=5)
  // =========================================================================
  describe('F_R2_2: cURL & fetch Export', () => {
    it('exports a captured GET request as valid bash cURL command', async () => {
      const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
      expect(exporter, 'src/utils/codeExporter.js must exist').toBeTruthy();

      const cmd = exporter.toCurl(
        {
          method: 'GET',
          resolvedUrl: `${SERVICE_ROOT}/EmployeeSet?$top=5`,
          url: `${SERVICE_ROOT}/EmployeeSet?$top=5`,
          requestHeaders: [{ name: 'Accept', value: 'application/json' }],
          requestBodyRaw: null,
        },
        { shell: 'bash' }
      );
      expect(cmd).toContain('curl');
      expect(cmd).toContain('EmployeeSet?$top=5');
      expect(cmd).toMatch(/-H\s+['"]Accept:\s*application\/json['"]/);
    });

    it('exports a POST request with JSON body as PowerShell cURL command', async () => {
      const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
      expect(exporter).toBeTruthy();

      const cmd = exporter.toCurl(
        {
          method: 'POST',
          resolvedUrl: `${SERVICE_ROOT}/TimeEventSet`,
          url: `${SERVICE_ROOT}/TimeEventSet`,
          requestHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          requestBodyRaw: '{"Pernr":"00012345","Hours":"8.00"}',
        },
        { shell: 'powershell' }
      );
      expect(cmd).toMatch(/curl\.exe|Invoke-WebRequest|Invoke-RestMethod/i);
      expect(cmd).toContain('POST');
      expect(cmd).toContain('00012345');
    });

    it('exports a request as a JavaScript fetch() snippet', async () => {
      const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
      expect(exporter).toBeTruthy();

      const snippet = exporter.toFetch({
        method: 'MERGE',
        resolvedUrl: `${SERVICE_ROOT}/TimeEventSet('001')`,
        url: `${SERVICE_ROOT}/TimeEventSet('001')`,
        requestHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        requestBodyRaw: '{"Hours":"7.50"}',
      });
      expect(snippet).toContain('fetch(');
      expect(snippet).toContain('MERGE');
      expect(snippet).toContain('7.50');
    });

    it('exports a decoded $batch sub-request with resolved serviceRoot URL via ExportModal UI', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();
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

      await selectRequestByText(wrapper, /BATCH/i);
      await selectRequestByText(wrapper, /TimeEventSet/i);
      const exportTrigger = await clickButton(wrapper, /Export|Exportar|cURL/i);
      await ctx.flushAll();

      const codeOutput = [
        ...wrapper.findAll('pre, code').map((el) => el.text()),
        ...wrapper.findAll('textarea').map((el) => el.element.value || ''),
      ].join('\n');

      expect(codeOutput).toContain(`${SERVICE_ROOT}/TimeEventSet`);
      expect(codeOutput).toMatch(/curl\s+|fetch\(/i);

      const modalCopyBtn = findButtonExcluding(wrapper, /Copiar|Copy/i, [exportTrigger.element]);
      expect(modalCopyBtn, 'ExportModal Copy button must exist').toBeTruthy();
      await modalCopyBtn.trigger('click');
      await ctx.flushAll();

      expect(ctx.clipboardWrites.length).toBeGreaterThan(0);
      expect(ctx.clipboardWrites.at(-1)).toContain(`${SERVICE_ROOT}/TimeEventSet`);
      expect(ctx.clipboardWrites.at(-1)).toMatch(/curl|fetch\(/i);
    });

    it('redacts sensitive Authorization and Cookie headers when redactAuth is true', async () => {
      const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
      expect(exporter).toBeTruthy();

      const req = {
        method: 'GET',
        resolvedUrl: `${SERVICE_ROOT}/UserLoggedSet`,
        url: `${SERVICE_ROOT}/UserLoggedSet`,
        requestHeaders: [
          { name: 'Authorization', value: 'Bearer SUPER_SECRET_JWT' },
          { name: 'Cookie', value: 'MYSAPSSO2=SECRET_COOKIE' },
          { name: 'Accept', value: 'application/json' },
        ],
        requestBodyRaw: null,
      };
      const curlOut = exporter.toCurl(req, { redactAuth: true });
      const fetchOut = exporter.toFetch(req, { redactAuth: true });

      expect(curlOut).not.toContain('SUPER_SECRET_JWT');
      expect(curlOut).not.toContain('SECRET_COOKIE');
      expect(fetchOut).not.toContain('SUPER_SECRET_JWT');
      expect(curlOut).toContain('Accept');
    });
  });

  // =========================================================================
  // F_R2_3: $metadata EDMX v2/v4 Load, Browse & Query Assist (>=5)
  // =========================================================================
  describe('F_R2_3: $metadata EDMX v2/v4 Inspector & Query Assist', () => {
    it('fetches $metadata EDMX from inspected page via pageBridge and renders entities in MetadataDrawer', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();
      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/EmployeeSet`, method: 'GET', status: 200 },
        JSON.stringify({ d: { results: [] } })
      );

      await selectRequestByText(wrapper, 'EmployeeSet');
      const metaTrigger = await clickButton(wrapper, /Metadata|\$metadata/i);
      await ctx.flushAll();

      const loadBtn = findButtonExcluding(wrapper, /Carregar|Load|Fetch|Buscar/i, [metaTrigger.element]);
      expect(loadBtn, 'MetadataDrawer Fetch/Load button must exist').toBeTruthy();
      await loadBtn.trigger('click');
      await ctx.flushAll(30);

      expect(ctx.pageRuntimeMock.getNetworkHits().some((h) => h.url.includes('$metadata'))).toBe(true);
      expect(wrapper.text()).toContain('TimeEventSet');
      expect(wrapper.text()).toContain('ApproveTimesheet');
    });

    it('parses OData v2 EDMX XML extracting EntitySets, Keys, Properties, NavProps, ComplexTypes, and FunctionImports', async () => {
      const meta = await tryImportProjectModule('src/utils/metadataParser.js');
      expect(meta, 'src/utils/metadataParser.js must exist').toBeTruthy();

      const parsed = meta.parseEdmxMetadata(EDMX_V2_XML);
      expect(parsed.ok).toBe(true);
      expect(parsed.version).toBe('v2');
      expect(parsed.namespace).toBe('ZCHR_MYTIMESHEET_V2_SRV');
      expect(parsed.entitySets.map((e) => e.name)).toEqual(
        expect.arrayContaining(['EmployeeSet', 'TimeEventSet'])
      );
      const timeEventType = parsed.entityTypes.find((t) => t.name === 'TimeEvent');
      expect(timeEventType.keys).toEqual(['Pernr', 'SeqNo']);
      expect(timeEventType.navigationProperties.some((n) => n.name === 'ToEmployee')).toBe(true);
      expect(parsed.complexTypes.some((c) => c.name === 'AuditInfo')).toBe(true);
      expect(parsed.functionImports.some((f) => f.name === 'ApproveTimesheet')).toBe(true);
    });

    it('parses OData v4 EDMX XML with NavigationPropertyBinding and Actions', async () => {
      const meta = await tryImportProjectModule('src/utils/metadataParser.js');
      expect(meta).toBeTruthy();

      const parsed = meta.parseEdmxMetadata(EDMX_V4_XML);
      expect(parsed.ok).toBe(true);
      expect(parsed.version).toBe('v4');
      expect(parsed.entitySets.map((e) => e.name)).toEqual(
        expect.arrayContaining(['SalesOrder', 'SalesOrderItem'])
      );
      const soType = parsed.entityTypes.find((t) => t.name === 'SalesOrderType');
      expect(soType.keys).toEqual(['SalesOrder']);
      expect(soType.navigationProperties.some((n) => n.name === '_Items')).toBe(true);
    });

    it('infers OData service root from request URL and builds valid sample query', async () => {
      const meta = await tryImportProjectModule('src/utils/metadataParser.js');
      expect(meta).toBeTruthy();

      expect(meta.inferServiceRoot(`${SERVICE_ROOT}/TimeEventSet?$top=10`)).toBe(SERVICE_ROOT);
      expect(meta.inferServiceRoot(`${SERVICE_ROOT}/$batch`)).toBe(SERVICE_ROOT);

      const parsed = meta.parseEdmxMetadata(EDMX_V2_XML);
      const sample = meta.buildSampleQuery('EmployeeSet', parsed, { top: 5 });
      expect(sample).toContain('EmployeeSet');
      expect(sample).toMatch(/\$top=5|\$select=/);
    });

    it('inserts generated $metadata sample query into Decode or Replay input in UI', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();
      const metaTrigger = await clickButton(wrapper, /Metadata|\$metadata/i);
      await ctx.flushAll();

      const xmlArea = wrapper.find('textarea');
      expect(xmlArea.exists(), 'MetadataDrawer XML paste textarea must exist').toBe(true);
      await xmlArea.setValue(EDMX_V2_XML);

      const parseBtn = findButtonExcluding(wrapper, /Parse|Analisar|Carregar|Load|Importar/i, [metaTrigger.element]);
      expect(parseBtn, 'MetadataDrawer parse/import button must exist').toBeTruthy();
      await parseBtn.trigger('click');
      await ctx.flushAll();

      expect(wrapper.text()).toContain('TimeEventSet');

      let insertBtn = findButtonExcluding(
        wrapper,
        /Inserir|Insert|Usar|Enviar.*Replay|Send.*Replay|Gerar.*Query|Decode|Decodificar/i,
        [metaTrigger.element, parseBtn.element]
      );
      if (!insertBtn) {
        const entityRow = wrapper.findAll('button, li').find((el) => el.text().includes('EmployeeSet'));
        expect(entityRow, 'EmployeeSet entry must be rendered in MetadataDrawer').toBeTruthy();
        await entityRow.trigger('click');
        await ctx.flushAll();
        insertBtn = findButtonExcluding(
          wrapper,
          /Inserir|Insert|Usar|Enviar.*Replay|Send.*Replay|Gerar.*Query|Decode|Decodificar/i,
          [metaTrigger.element, parseBtn.element]
        );
      }
      expect(insertBtn, 'MetadataDrawer must expose an Insert sample query button').toBeTruthy();
      await insertBtn.trigger('click');
      await ctx.flushAll();

      const insertedIntoInput = wrapper.findAll('input, textarea').some((el) => {
        const val = String(el.element.value || '');
        return val.includes('EmployeeSet') && !val.includes('<edmx:') && !val.includes('<EntitySet');
      });
      const insertedIntoDecodedView = /EmployeeSet\?\$/.test(wrapper.text());
      expect(
        insertedIntoInput || insertedIntoDecodedView,
        'Generated sample query for EmployeeSet must be inserted into Decode or Replay UI'
      ).toBe(true);
    });
  });

  // =========================================================================
  // F_R2_4: Local OData Mock Rules & fetch/XHR/$batch Interception (>=6)
  // =========================================================================
  describe('F_R2_4: Local OData Mock Rules & Interception', () => {
    it('creates, persists in chrome.storage.local, and syncs MockRules via pageBridge', async () => {
      ctx = setupE2eContext();
      const mockStorage = await tryImportProjectModule('src/utils/mockStorage.js');
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(mockStorage && pageBridge, 'mockStorage.js & pageBridge.js required').toBeTruthy();

      const rules = [createMockRules().substringEmployee];
      await mockStorage.setRules(rules);
      const loaded = await mockStorage.getRules();
      expect(loaded).toHaveLength(1);
      expect(loaded[0].id).toBe('rule-emp-sub');

      await pageBridge.syncMockRulesToTab(1, loaded);
      expect(ctx.ui5Mock.window.__ui5DevtoolsMockHook).toBeTruthy();
    });

    it('intercepts page window.fetch matching substring rule without hitting backend', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      await pageBridge.syncMockRulesToTab(1, [createMockRules().substringEmployee]);
      const resp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/EmployeeSet?$top=5`);
      const json = await resp.json();

      expect(resp.status).toBe(200);
      expect(json.d.results[0].Ename).toBe('Mocked Employee');
      expect(ctx.pageRuntimeMock.getNetworkHits()).toHaveLength(0);
    });

    it('intercepts page window.fetch matching exact and regex rules', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      const { exactPeriod, regexTimeEvent } = createMockRules();
      await pageBridge.syncMockRulesToTab(1, [exactPeriod, regexTimeEvent]);

      const r1 = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/PeriodFilter`);
      expect((await r1.json()).d.results[0].Mocked).toBe(true);

      const r2 = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/TimeEventSet?$top=3`);
      expect((await r2.json()).d.results[0].SeqNo).toBe('M01');
      expect(ctx.pageRuntimeMock.getNetworkHits()).toHaveLength(0);
    });

    it('intercepts XMLHttpRequest in isolated JSDOM page without read-only prototype TypeError', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      await pageBridge.syncMockRulesToTab(1, [createMockRules().substringEmployee]);
      const xhrRes = await ctx.pageRuntimeMock.triggerPageXhr(
        'GET',
        `${SERVICE_ROOT}/EmployeeSet?$top=2`
      );

      expect(xhrRes.status).toBe(200);
      expect(JSON.parse(xhrRes.responseText).d.results[0].Ename).toBe('Mocked Employee');
      expect(ctx.pageRuntimeMock.getNetworkHits()).toHaveLength(0);
    });

    it('intercepts $batch sub-requests when matchBatchSubRequests is true and reconstructs multipart response', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      const batchParser = await tryImportProjectModule('src/utils/batchParser.js');
      expect(pageBridge && batchParser).toBeTruthy();

      await pageBridge.syncMockRulesToTab(1, [createMockRules().substringEmployee]);
      const resp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/$batch`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/mixed; boundary=${BATCH_BOUNDARY}` },
        body: BATCH_REQUEST_V2,
      });

      const bodyText = await resp.text();
      expect(bodyText).toContain('Mocked Employee');
    });

    it('relays mock hit telemetry via postMessage -> content.js -> runtime.sendMessage and registers document_start in background.js', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      runExtensionScript('background.js');
      ctx.chromeMock.__test.triggerInstalled({ reason: 'install' });
      await ctx.flushAll();
      const reg = await ctx.chromeMock.scripting.getRegisteredContentScripts();
      expect(reg.some((s) => s.runAt === 'document_start' && s.world === 'MAIN')).toBe(true);

      const wrapper = await ctx.mountNetworkTab();
      await pageBridge.syncMockRulesToTab(1, [createMockRules().substringEmployee]);
      await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/EmployeeSet?$top=1`);
      await ctx.pageRuntimeMock.flushPostMessages(20);
      await ctx.flushAll();

      expect(wrapper.text()).toMatch(/MOCKED/i);
    });

    it('creates, edits, toggles, and deletes MockRules via MockManagerModal UI and syncs to page networkHook', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const mockStorage = await tryImportProjectModule('src/utils/mockStorage.js');
      expect(mockStorage).toBeTruthy();

      const wrapper = await ctx.mountNetworkTab();
      const mockTrigger = await clickButton(wrapper, /Mocks?|Mock Manager|Gerenciar Mocks|Interceptar/i);
      await ctx.flushAll();

      const patternInput = findInput(wrapper, /Padrão|Pattern|URL/i);
      expect(patternInput, 'MockManagerModal URL pattern input must exist').toBeTruthy();
      await patternInput.setValue('EmployeeSet');

      const bodyArea = wrapper.find('textarea');
      expect(bodyArea.exists(), 'MockManagerModal body textarea must exist').toBe(true);
      await bodyArea.setValue(
        JSON.stringify({ d: { results: [{ Pernr: '88888888', Ename: 'UI Created Mock' }] } })
      );

      const saveBtn = findButtonExcluding(
        wrapper,
        /Salvar|Save|Adicionar|Add|Criar|Create/i,
        [mockTrigger.element]
      );
      expect(saveBtn, 'MockManagerModal save/add button must exist').toBeTruthy();
      await saveBtn.trigger('click');
      await ctx.flushAll(30);

      const storedAfterCreate = await mockStorage.getRules();
      expect(storedAfterCreate).toHaveLength(1);
      expect(storedAfterCreate[0].urlPattern).toBe('EmployeeSet');

      const rCreated = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/EmployeeSet`);
      expect((await rCreated.json()).d.results[0].Ename).toBe('UI Created Mock');
      expect(ctx.pageRuntimeMock.getNetworkHits()).toHaveLength(0);

      // Edit created rule via UI
      const editBtn = findButtonExcluding(wrapper, /Editar|Edit/i, [mockTrigger.element]);
      if (editBtn) {
        await editBtn.trigger('click');
        await ctx.flushAll();
      }
      const editBodyArea =
        findInputByValue(wrapper, /UI Created Mock/) || wrapper.find('textarea');
      expect(editBodyArea && editBodyArea.exists()).toBe(true);
      await editBodyArea.setValue(
        JSON.stringify({ d: { results: [{ Pernr: '88888888', Ename: 'UI Edited Mock' }] } })
      );
      const updateBtn = findButtonExcluding(
        wrapper,
        /Salvar|Save|Atualizar|Update|Aplicar|Apply/i,
        [mockTrigger.element]
      );
      expect(updateBtn, 'MockManagerModal save/update button must exist').toBeTruthy();
      await updateBtn.trigger('click');
      await ctx.flushAll(30);

      const rEdited = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/EmployeeSet`);
      expect((await rEdited.json()).d.results[0].Ename).toBe('UI Edited Mock');
      expect(ctx.pageRuntimeMock.getNetworkHits()).toHaveLength(0);

      // Toggle rule disabled via UI
      const toggleCheckbox = wrapper.findAll('input[type="checkbox"]').at(-1);
      const toggleBtn = findButtonExcluding(
        wrapper,
        /Desativar|Ativar|Disable|Enable|Toggle|Ativo/i,
        [mockTrigger.element]
      );
      expect(
        Boolean((toggleCheckbox && toggleCheckbox.exists()) || toggleBtn),
        'MockManagerModal must expose a rule enable/disable toggle'
      ).toBe(true);
      if (toggleBtn) {
        await toggleBtn.trigger('click');
      } else {
        await toggleCheckbox.setValue(false);
      }
      await ctx.flushAll(30);

      const rDisabled = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/EmployeeSet`);
      expect((await rDisabled.json()).d.results[0].Source).toBe('backend');
      expect(ctx.pageRuntimeMock.getNetworkHits()).toHaveLength(1);

      // Delete rule via UI
      const deleteBtn = findButtonExcluding(
        wrapper,
        /Excluir|Remover|Delete|Remove/i,
        [mockTrigger.element]
      );
      expect(deleteBtn, 'MockManagerModal delete button must exist').toBeTruthy();
      await deleteBtn.trigger('click');
      await ctx.flushAll(30);

      expect(await mockStorage.getRules()).toHaveLength(0);
    });

    it('creates a pre-filled MockRule from selected captured request in MockManagerModal', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const mockStorage = await tryImportProjectModule('src/utils/mockStorage.js');
      expect(mockStorage).toBeTruthy();

      const wrapper = await ctx.mountNetworkTab();
      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/TimeEventSet?$top=3`, method: 'GET', status: 200 },
        JSON.stringify({ d: { results: [{ Pernr: '00012345', SeqNo: 'PRE01', Hours: '6.00' }] } })
      );
      await selectRequestByText(wrapper, 'TimeEventSet');

      const mockTrigger = await clickButton(wrapper, /Mocks?|Mock Manager|Gerenciar Mocks|Interceptar/i);
      await ctx.flushAll();

      const fromSelectedBtn = findButtonExcluding(
        wrapper,
        /Selecionada|Selected|From Request|Usar Atual|Criar Mock/i,
        [mockTrigger.element]
      );
      if (fromSelectedBtn) {
        await fromSelectedBtn.trigger('click');
        await ctx.flushAll();
      }

      const prefilledPattern = findInputByValue(wrapper, /TimeEventSet/);
      expect(prefilledPattern, 'MockManagerModal must pre-fill pattern from selected request').toBeTruthy();

      const saveBtn = findButtonExcluding(
        wrapper,
        /Salvar|Save|Adicionar|Add|Criar|Create/i,
        [mockTrigger.element]
      );
      expect(saveBtn, 'MockManagerModal save button must exist').toBeTruthy();
      await saveBtn.trigger('click');
      await ctx.flushAll(30);

      const saved = await mockStorage.getRules();
      expect(saved.some((r) => r.urlPattern.includes('TimeEventSet'))).toBe(true);

      ctx.pageRuntimeMock.clearNetworkHits();
      const intercepted = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/TimeEventSet?$top=3`);
      expect((await intercepted.json()).d.results[0].SeqNo).toBe('PRE01');
      expect(ctx.pageRuntimeMock.getNetworkHits()).toHaveLength(0);
    });
  });

  // =========================================================================
  // F_R4: decodeTab, payloadTab, headersTab, responseTab, devTools.js & Filters (>=5)
  // =========================================================================
  describe('F_R4: Network Viewers, Decode Tab & Capture Pipeline', () => {
    it('decodeTab safely decodes OData URL, lists params, and removes a query param without crashing', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();

      await ctx.emitCapturedRequest(
        { url: COMPLEX_ODATA_URL, method: 'GET', status: 200 },
        JSON.stringify({ d: { results: [] } })
      );
      await selectRequestByText(wrapper, 'TimeEventSet');
      await switchNetworkSubTab(wrapper, 'decode');

      expect(wrapper.text()).not.toContain('This feature is not yet implemented');
      expect(wrapper.text()).toContain('$filter');
      expect(wrapper.text()).toContain('$select');

      const findDecodeRemoveBtns = () =>
        wrapper.findAll('button').filter((b) => {
          const title = b.attributes('title') || '';
          const aria = b.attributes('aria-label') || '';
          const txt = b.text().trim();
          return (
            /Remover|Remove|Excluir|Delete|×|✕/i.test(title) ||
            /Remover|Remove|Excluir|Delete|×|✕/i.test(aria) ||
            /^(Remover|Remove|Excluir|×|✕)$/i.test(txt)
          );
        });

      const removeBtnsBefore = findDecodeRemoveBtns();
      expect(
        removeBtnsBefore.length,
        'decodeTab must render accessible remove buttons for query parameters'
      ).toBeGreaterThan(0);

      const inlineCountBtn =
        removeBtnsBefore.find(
          (b) =>
            b.element.parentElement?.textContent?.includes('$inlinecount') ||
            b.element.parentElement?.querySelector?.('input')?.value === '$inlinecount'
        ) || removeBtnsBefore.at(-1);

      await inlineCountBtn.trigger('click');
      await ctx.flushAll();

      const removeBtnsAfter = findDecodeRemoveBtns();
      expect(removeBtnsAfter.length).toBeLessThan(removeBtnsBefore.length);
      expect(wrapper.text()).not.toContain('allpages');
      const hasAllpagesInput = wrapper
        .findAll('input')
        .some((el) => String(el.element.value || '').includes('allpages'));
      expect(hasAllpagesInput).toBe(false);
    });

    it('odataUrl parses complex $filter with AND/OR/parentheses and rebuilds valid URL', async () => {
      const odataUrl = await tryImportProjectModule('src/utils/odataUrl.js');
      expect(odataUrl, 'src/utils/odataUrl.js must exist').toBeTruthy();

      const parsed = odataUrl.parseODataUrl(COMPLEX_ODATA_URL);
      expect(parsed.valid).toBe(true);
      expect(parsed.systemOptions.$top).toBe('20');
      expect(parsed.systemOptions.$expand).toBe('ToEmployee');
      expect(parsed.filterParseError).toBeFalsy();
      expect(parsed.filterAst).toBeTruthy();

      const rebuilt = odataUrl.buildODataUrl(parsed);
      expect(rebuilt).toContain('TimeEventSet');
      expect(rebuilt).toContain('$select=Pernr,WorkDate,Status,Hours');
    });

    it('payloadTab displays JSON payload and $batch payload cleanly on normalized requests', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();

      await ctx.emitCapturedRequest(
        {
          url: `${SERVICE_ROOT}/TimeEventSet`,
          method: 'POST',
          status: 201,
          postData: { text: JSON.stringify({ Pernr: '00012345', Hours: '8.00' }) },
        },
        JSON.stringify({ d: { Pernr: '00012345' } })
      );
      await selectRequestByText(wrapper, 'TimeEventSet');
      await switchNetworkSubTab(wrapper, 'payload');

      expect(wrapper.text()).not.toContain('No payload to display');
      expect(wrapper.text()).toContain('00012345');
    });

    it('headersTab renders request & response headers including duplicate header names', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();

      await ctx.emitCapturedRequest(
        {
          url: `${SERVICE_ROOT}/EmployeeSet`,
          method: 'GET',
          status: 200,
          responseHeaders: [
            { name: 'set-cookie', value: 'A=1' },
            { name: 'set-cookie', value: 'B=2' },
          ],
        },
        '{}'
      );
      await selectRequestByText(wrapper, 'EmployeeSet');
      await switchNetworkSubTab(wrapper, 'headers');

      expect(wrapper.text()).toContain('A=1');
      expect(wrapper.text()).toContain('B=2');
    });

    it('responseTab renders JSON with /Date(...)/ timestamps and JsonViewer nodes', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();

      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/TimeEventSet`, method: 'GET', status: 200 },
        JSON.stringify(ODATA_DATE_PAYLOAD)
      );
      await selectRequestByText(wrapper, 'TimeEventSet');
      await switchNetworkSubTab(wrapper, 'response');

      expect(wrapper.text()).toContain('/Date(1754006400000)/');
    });

    it('devTools.js captures tabId, durationMs, mimeType and Network filter tabs filter Batch, GET, $value, Erro', async () => {
      ctx = setupE2eContext({ inspectedTabId: 1, loadDevTools: true });
      const received = [];
      ctx.chromeMock.runtime.onMessage.addListener((msg) => received.push(msg));

      const wrapper = await ctx.mountNetworkTab();
      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/EmployeeSet`, method: 'GET', status: 200, time: 88, mimeType: 'application/json' },
        JSON.stringify({ d: { results: [] } })
      );
      await ctx.emitCapturedRequest(
        { url: VALUE_MEDIA_URL, method: 'GET', status: 200, mimeType: 'application/pdf' },
        'PDF_BYTES'
      );
      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/BrokenSet`, method: 'GET', status: 500, statusText: 'Internal Server Error' },
        'Server Error'
      );

      expect(received[0].data.tabId).toBe(1);
      expect(received[0].data.durationMs).toBe(88);
      expect(received[0].data.mimeType).toBe('application/json');

      await clickButton(wrapper, /^\$value$/i);
      expect(wrapper.text()).toContain('DeclarationFileSet');
      expect(wrapper.text()).not.toContain('BrokenSet');

      await clickButton(wrapper, /^Erro|Error$/i);
      expect(wrapper.text()).toContain('BrokenSet');
      expect(wrapper.text()).not.toContain('EmployeeSet');
    });
  });
});
