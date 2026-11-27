import { describe, it, expect, afterEach } from 'vitest';
import {
  setupE2eContext,
  tryImportProjectModule,
  switchMainTab,
  switchNetworkSubTab,
  selectRequestByText,
} from './helpers/mountHelpers.js';
import {
  SERVICE_ROOT,
  BATCH_BOUNDARY,
  BATCH_REQUEST_V2,
  BATCH_RESPONSE_V2,
  BATCH_QUOTED_BOUNDARY,
  BATCH_QUOTED_REQUEST,
  BATCH_QUOTED_RESPONSE,
  BATCH_MISMATCHED_REQUEST,
  BATCH_MISMATCHED_RESPONSE,
  MALFORMED_EDMX_XML,
  MALFORMED_PERCENT_URL,
  QUOTED_LOGIC_FILTER_URL,
  XML_ERROR_RESPONSE,
  HTML_500_RESPONSE,
  createLargePayload,
  createMockRules,
} from './helpers/fixtures.js';

describe('Tier 2 — Boundary, Edge & Negative Paths (All 8 Feature Areas)', () => {
  let ctx = null;

  afterEach(() => {
    ctx?.teardown();
    ctx = null;
  });

  // =========================================================================
  // Area 1: F_R1 Replay Boundaries (5 tests)
  // =========================================================================
  describe('F_R1 Boundaries: Replay & Edit', () => {
    it('returns structured 403 error when SAP CSRF token fetch is denied', async () => {
      ctx = setupE2eContext({ runtime: { requireCsrf: true, failCsrfFetch: true } });
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      const res = await pageBridge.executePageFetch({
        tabId: 1,
        url: `${SERVICE_ROOT}/TimeEventSet`,
        method: 'POST',
        headers: [{ name: 'Content-Type', value: 'application/json' }],
        body: '{}',
        fetchCsrfToken: true,
        csrfUrl: `${SERVICE_ROOT}/`,
      });
      expect(res.ok).toBe(false);
      expect(res.status).toBe(403);
    });

    it('handles 204 No Content response during replay without JSON.parse crash', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      const res = await pageBridge.executePageFetch({
        tabId: 1,
        url: `${SERVICE_ROOT}/TimeEventSet('001')`,
        method: 'DELETE',
        headers: [],
      });
      expect(res.ok).toBe(true);
      expect(res.status).toBe(204);
      expect(res.body).toBe('');
    });

    it('resolves relative replay URL against inspected page origin and preserves custom headers', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      const res = await pageBridge.executePageFetch({
        tabId: 1,
        url: '/sap/opu/odata/sap/ZCHR_MYTIMESHEET_V2_SRV/EmployeeSet',
        method: 'GET',
        headers: [{ name: 'X-Custom-Header', value: 'Val-123' }],
      });
      expect(res.ok).toBe(true);
      const hit = ctx.pageRuntimeMock.getNetworkHits().at(-1);
      expect(hit.headers).toContainEqual(['x-custom-header', 'Val-123']);
    });

    it('catches network failure / rejected fetch cleanly and returns { ok: false, error }', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      ctx.ui5Mock.window.fetch = async () => {
        throw new TypeError('Failed to fetch');
      };

      const res = await pageBridge.executePageFetch({
        tabId: 1,
        url: `${SERVICE_ROOT}/EmployeeSet`,
        method: 'GET',
        headers: [],
      });
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/Failed to fetch/i);
    });

    it('parses and replays $batch containing PUT, PATCH, MERGE, and DELETE inside changeset', async () => {
      const batchParser = await tryImportProjectModule('src/utils/batchParser.js');
      expect(batchParser).toBeTruthy();

      const parsed = batchParser.parseBatchRequest(
        BATCH_REQUEST_V2,
        `multipart/mixed; boundary=${BATCH_BOUNDARY}`
      );
      const methods = parsed.parts.map((p) => p.method);
      expect(methods).toEqual(expect.arrayContaining(['GET', 'POST', 'MERGE', 'PATCH', 'PUT', 'DELETE']));
      expect(parsed.parts.filter((p) => p.changesetId)).toHaveLength(5);
    });
  });

  // =========================================================================
  // Area 2: F_R2_1 Diff Boundaries (5 tests)
  // =========================================================================
  describe('F_R2_1 Boundaries: Diff Engine', () => {
    it('reports zero diffs when comparing identical objects and texts', async () => {
      const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
      expect(jsonDiff).toBeTruthy();

      const obj = { a: 1, b: [true, 'x'] };
      const jDiff = jsonDiff.computeJsonDiff(obj, structuredClone(obj));
      expect(jDiff.entries).toHaveLength(0);
      expect(jDiff.stats.added + jDiff.stats.removed + jDiff.stats.changed).toBe(0);

      const lDiff = jsonDiff.computeLineDiff('alpha\nbeta', 'alpha\nbeta');
      expect(lDiff.stats.added).toBe(0);
      expect(lDiff.stats.removed).toBe(0);
    });

    it('handles null, undefined, empty object, and primitive-vs-object mismatches cleanly', async () => {
      const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
      expect(jsonDiff).toBeTruthy();

      const d1 = jsonDiff.computeJsonDiff(null, { id: 1 });
      expect(d1.entries.length).toBeGreaterThan(0);

      const d2 = jsonDiff.computeJsonDiff({}, { nested: { x: 10 } });
      expect(d2.stats.added).toBeGreaterThanOrEqual(1);
    });

    it('handles array length growth and shrinkage cleanly', async () => {
      const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
      expect(jsonDiff).toBeTruthy();

      const diff = jsonDiff.computeJsonDiff({ items: [1, 2] }, { items: [1, 2, 3, 4] });
      expect(diff.stats.added).toBe(2);
    });

    it('computes line diff on non-JSON XML and HTML error texts without throwing', async () => {
      const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
      expect(jsonDiff).toBeTruthy();

      const diff = jsonDiff.computeLineDiff(XML_ERROR_RESPONSE, HTML_500_RESPONSE);
      expect(diff.hunks.length).toBeGreaterThan(0);
      expect(diff.stats.added).toBeGreaterThan(0);
      expect(diff.stats.removed).toBeGreaterThan(0);
    });

    it('computes line diff on large 1000+ line payloads without hanging or crashing', async () => {
      const jsonDiff = await tryImportProjectModule('src/utils/jsonDiff.js');
      expect(jsonDiff).toBeTruthy();

      const linesA = Array.from({ length: 1200 }, (_, i) => `row_${i}: ${i}`).join('\n');
      const linesB = Array.from({ length: 1200 }, (_, i) =>
        i === 600 ? 'row_600: CHANGED' : `row_${i}: ${i}`
      ).join('\n');
      const diff = jsonDiff.computeLineDiff(linesA, linesB);
      expect(diff.stats.changed ?? diff.stats.added).toBeGreaterThanOrEqual(1);
    });
  });

  // =========================================================================
  // Area 3: F_R2_2 Export Boundaries (5 tests)
  // =========================================================================
  describe('F_R2_2 Boundaries: cURL & fetch Export', () => {
    it('escapes single quotes in bash cURL URL and body safely', async () => {
      const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
      expect(exporter).toBeTruthy();

      const out = exporter.toCurl(
        {
          method: 'POST',
          resolvedUrl: `${SERVICE_ROOT}/EmployeeSet?$filter=Ename eq 'O''Brien'`,
          url: `${SERVICE_ROOT}/EmployeeSet?$filter=Ename eq 'O''Brien'`,
          requestHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          requestBodyRaw: `{"note":"it's ok"}`,
        },
        { shell: 'bash' }
      );
      expect(out).toContain("''");
      expect(out).toMatch(/'\\''|"'/);
    });

    it('escapes PowerShell special characters ($, quotes) cleanly', async () => {
      const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
      expect(exporter).toBeTruthy();

      const out = exporter.toCurl(
        {
          method: 'GET',
          resolvedUrl: `${SERVICE_ROOT}/TimeEventSet?$filter=Status eq 'POSTED'&$top=5`,
          url: `${SERVICE_ROOT}/TimeEventSet?$filter=Status eq 'POSTED'&$top=5`,
          requestHeaders: [],
          requestBodyRaw: null,
        },
        { shell: 'powershell' }
      );
      expect(out).toContain('$filter');
      expect(out).toContain('POSTED');
    });

    it('omits body flags for bodyless GET and DELETE requests', async () => {
      const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
      expect(exporter).toBeTruthy();

      const curlDel = exporter.toCurl({
        method: 'DELETE',
        resolvedUrl: `${SERVICE_ROOT}/TimeEventSet('001')`,
        url: `${SERVICE_ROOT}/TimeEventSet('001')`,
        requestHeaders: [],
        requestBodyRaw: null,
      });
      const fetchDel = exporter.toFetch({
        method: 'DELETE',
        resolvedUrl: `${SERVICE_ROOT}/TimeEventSet('001')`,
        url: `${SERVICE_ROOT}/TimeEventSet('001')`,
        requestHeaders: [],
        requestBodyRaw: '',
      });
      expect(curlDel).not.toMatch(/--data|-d\s/);
      expect(fetchDel).not.toMatch(/\bbody:\s*['"]/);
    });

    it('resolves relative $batch sub-request URL using baseUrl option', async () => {
      const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
      expect(exporter).toBeTruthy();

      const out = exporter.toFetch(
        {
          method: 'GET',
          url: 'EmployeeSet?$top=3',
          resolvedUrl: '',
          serviceRoot: SERVICE_ROOT,
          requestHeaders: [],
          requestBodyRaw: null,
        },
        { baseUrl: SERVICE_ROOT }
      );
      expect(out).toContain(`${SERVICE_ROOT}/EmployeeSet?$top=3`);
    });

    it('redacts Authorization, Cookie, and x-csrf-token case-insensitively', async () => {
      const exporter = await tryImportProjectModule('src/utils/codeExporter.js');
      expect(exporter).toBeTruthy();

      const out = exporter.toCurl(
        {
          method: 'POST',
          resolvedUrl: `${SERVICE_ROOT}/TimeEventSet`,
          url: `${SERVICE_ROOT}/TimeEventSet`,
          requestHeaders: [
            { name: 'authorization', value: 'Basic dXNlcjpwYXNz' },
            { name: 'COOKIE', value: 'session=xyz' },
            { name: 'X-CSRF-Token', value: 'csrf-secret-99' },
            { name: 'Accept', value: 'application/json' },
          ],
          requestBodyRaw: '{}',
        },
        { redactAuth: true }
      );
      expect(out).not.toContain('dXNlcjpwYXNz');
      expect(out).not.toContain('session=xyz');
      expect(out).not.toContain('csrf-secret-99');
      expect(out).toContain('Accept');
    });
  });

  // =========================================================================
  // Area 4: F_R2_3 $metadata Boundaries (5 tests)
  // =========================================================================
  describe('F_R2_3 Boundaries: $metadata EDMX Parser', () => {
    it('returns { ok: false, error } on malformed EDMX XML without throwing', async () => {
      const meta = await tryImportProjectModule('src/utils/metadataParser.js');
      expect(meta).toBeTruthy();

      const res = meta.parseEdmxMetadata(MALFORMED_EDMX_XML);
      expect(res.ok).toBe(false);
      expect(res.error).toBeTruthy();
    });

    it('returns { ok: false, error } on empty or HTML non-EDMX responses', async () => {
      const meta = await tryImportProjectModule('src/utils/metadataParser.js');
      expect(meta).toBeTruthy();

      expect(meta.parseEdmxMetadata('').ok).toBe(false);
      expect(meta.parseEdmxMetadata(HTML_500_RESPONSE).ok).toBe(false);
    });

    it('handles composite multi-property keys in EntityTypes and sample key predicates', async () => {
      const meta = await tryImportProjectModule('src/utils/metadataParser.js');
      expect(meta).toBeTruthy();

      const xml = `<?xml version="1.0"?>
        <edmx:Edmx Version="1.0" xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx">
          <edmx:DataServices>
            <Schema Namespace="ZTEST" xmlns="http://schemas.microsoft.com/ado/2008/09/edm">
              <EntityType Name="Item">
                <Key><PropertyRef Name="DocId"/><PropertyRef Name="ItemNo"/></Key>
                <Property Name="DocId" Type="Edm.String"/>
                <Property Name="ItemNo" Type="Edm.String"/>
              </EntityType>
              <EntityContainer Name="C"><EntitySet Name="ItemSet" EntityType="ZTEST.Item"/></EntityContainer>
            </Schema>
          </edmx:DataServices>
        </edmx:Edmx>`;
      const parsed = meta.parseEdmxMetadata(xml);
      expect(parsed.ok).toBe(true);
      expect(parsed.entityTypes[0].keys).toEqual(['DocId', 'ItemNo']);
    });

    it('inferServiceRoot returns null for non-OData URLs and strips $batch/$metadata suffixes', async () => {
      const meta = await tryImportProjectModule('src/utils/metadataParser.js');
      expect(meta).toBeTruthy();

      expect(meta.inferServiceRoot(`${SERVICE_ROOT}/$metadata`)).toBe(SERVICE_ROOT);
      expect(meta.inferServiceRoot(`${SERVICE_ROOT}/$batch`)).toBe(SERVICE_ROOT);
      expect(meta.inferServiceRoot('https://sap.example.test/static/main.js')).toBeNull();
    });

    it('handles EntityType with no NavigationProperties or missing EntityContainer gracefully', async () => {
      const meta = await tryImportProjectModule('src/utils/metadataParser.js');
      expect(meta).toBeTruthy();

      const minimalXml = `<?xml version="1.0"?>
        <edmx:Edmx Version="4.0" xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
          <edmx:DataServices>
            <Schema Namespace="Minimal" xmlns="http://docs.oasis-open.org/odata/ns/edm">
              <EntityType Name="Solo"><Key><PropertyRef Name="Id"/></Key><Property Name="Id" Type="Edm.String"/></EntityType>
            </Schema>
          </edmx:DataServices>
        </edmx:Edmx>`;
      const parsed = meta.parseEdmxMetadata(minimalXml);
      expect(parsed.ok).toBe(true);
      expect(parsed.entityTypes).toHaveLength(1);
      expect(parsed.entitySets).toEqual([]);
    });
  });

  // =========================================================================
  // Area 5: F_R2_4 Mock & networkHook.js Boundaries (6 tests)
  // =========================================================================
  describe('F_R2_4 Boundaries: Local Mock & networkHook.js', () => {
    it('returns valid Response(null, { status: 204 }) without TypeError on 204 mock rules', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      await pageBridge.syncMockRulesToTab(1, [createMockRules().status204Delete]);
      const resp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/TimeEventSet('001')`, {
        method: 'DELETE',
      });
      expect(resp.status).toBe(204);
      expect(await resp.text()).toBe('');
    });

    it('ignores invalid regex in MockRule without breaking page fetch or subsequent valid rules', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      const { invalidRegexRule, substringEmployee } = createMockRules();
      await pageBridge.syncMockRulesToTab(1, [invalidRegexRule, substringEmployee]);

      const resp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/EmployeeSet`);
      const json = await resp.json();
      expect(json.d.results[0].Ename).toBe('Mocked Employee');
    });

    it('passes through to real backend when MockRule is disabled', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      await pageBridge.syncMockRulesToTab(1, [createMockRules().disabledRule]);
      const resp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/EmployeeSet`);
      const json = await resp.json();

      expect(json.d.results[0].Source).toBe('backend');
      expect(ctx.pageRuntimeMock.getNetworkHits()).toHaveLength(1);
    });

    it('passes through on HTTP method mismatch and matches when method is ALL', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      const { status204Delete, regexTimeEvent } = createMockRules();
      await pageBridge.syncMockRulesToTab(1, [status204Delete]); // DELETE only
      const getResp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/TimeEventSet`, { method: 'GET' });
      expect((await getResp.json()).d.results[0].Source).toBe('backend');

      await pageBridge.syncMockRulesToTab(1, [regexTimeEvent]); // method: ALL
      const postResp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/TimeEventSet`, { method: 'POST' });
      expect((await postResp.json()).d.results[0].SeqNo).toBe('M01');
    });

    it('applies delayMs on mocked fetch responses before resolving', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      await pageBridge.syncMockRulesToTab(1, [createMockRules().delayedRule]);
      const start = Date.now();
      const resp = await ctx.ui5Mock.window.fetch(`${SERVICE_ROOT}/UserLoggedSet`);
      const elapsed = Date.now() - start;
      expect((await resp.json()).d.results[0].User).toBe('DELAYED_MOCK');
      expect(elapsed).toBeGreaterThanOrEqual(15);
    });

    it('handles jsdom read-only XMLHttpRequest prototype accessors cleanly on mocked 500 error', async () => {
      ctx = setupE2eContext();
      const pageBridge = await tryImportProjectModule('src/utils/pageBridge.js');
      expect(pageBridge).toBeTruthy();

      await pageBridge.syncMockRulesToTab(1, [createMockRules().status500Error]);
      const xhrRes = await ctx.pageRuntimeMock.triggerPageXhr('GET', `${SERVICE_ROOT}/DeclarationsSet`);
      expect(xhrRes.status).toBe(500);
      expect(xhrRes.responseText).toContain('MOCK/500');
    });
  });

  // =========================================================================
  // Area 6: F_R3_1 Live Editing Boundaries (5 tests)
  // =========================================================================
  describe('F_R3_1 Boundaries: Live Editing & Coercion', () => {
    it('coerces edge strings "", "0", "-42.5", "null", and invalid JSON safely', async () => {
      const coercion = await tryImportProjectModule('src/utils/valueCoercion.js');
      expect(coercion).toBeTruthy();

      const coerce = coercion.coerceValue || coercion.coercePropertyValue;
      expect(coerce('0', 'int')).toBe(0);
      expect(coerce('-42.5', 'float')).toBeCloseTo(-42.5);
      expect(coerce('', 'string')).toBe('');
      expect(coerce('null', 'null')).toBeNull();
      expect(coerce('{bad json', 'object')).toBe('{bad json');
    });

    it('returns { sucesso: false, erro } when editing a nonexistent control ID', async () => {
      ctx = setupE2eContext();
      const api = ctx.ui5Mock.loadControlsScript();
      expect(typeof api.setControlProperty).toBe('function');

      const res = api.setControlProperty('__does_not_exist__', 'text', 'Hello');
      expect(res.sucesso).toBe(false);
      expect(res.erro).toBeTruthy();
    });

    it('updates nested array element path via setModelProperty without corrupting siblings', async () => {
      ctx = setupE2eContext();
      ctx.ui5Mock.registerModel('cart', {
        items: [
          { sku: 'A', qty: 1 },
          { sku: 'B', qty: 2 },
        ],
      });
      const api = ctx.ui5Mock.loadControlsScript();
      expect(typeof api.setModelProperty).toBe('function');

      const res = api.setModelProperty('', 'cart', '/items/1/qty', 9);
      expect(res.sucesso).toBe(true);
      expect(ctx.ui5Mock.modelsMap.get('cart').getProperty('/items/1/qty')).toBe(9);
      expect(ctx.ui5Mock.modelsMap.get('cart').getProperty('/items/0/qty')).toBe(1);
    });

    it('applies empty string "" without skipping update as falsy value', async () => {
      ctx = setupE2eContext();
      const api = ctx.ui5Mock.loadControlsScript();
      expect(typeof api.setControlProperty).toBe('function');

      const res = api.setControlProperty('__input0', 'value', '');
      expect(res.sucesso).toBe(true);
      expect(ctx.ui5Mock.controlsMap.get('__input0').getValue()).toBe('');
    });

    it('handles composite binding (parts) safely during inspection and mutation', async () => {
      ctx = setupE2eContext();
      ctx.ui5Mock.createControl({
        id: '__compText',
        type: 'sap.m.Text',
        bindings: [
          {
            property: 'text',
            mode: 'OneWay',
            parts: [
              { model: '', path: '/employee/pernr' },
              { model: '', path: '/employee/name' },
            ],
          },
        ],
      });
      const api = ctx.ui5Mock.loadControlsScript();
      const tree = api.createTree();
      expect(tree.sucesso).toBe(true);
      expect(JSON.stringify(tree.arvore)).toContain('/employee/pernr');
    });
  });

  // =========================================================================
  // Area 7: F_R3_2 Reverse Search Boundaries (5 tests)
  // =========================================================================
  describe('F_R3_2 Boundaries: Reverse Search', () => {
    it('returns full tree on empty or whitespace-only query', async () => {
      ctx = setupE2eContext();
      const searchMod = await tryImportProjectModule('src/utils/componentSearch.js');
      expect(searchMod).toBeTruthy();

      const api = ctx.ui5Mock.loadControlsScript();
      const tree = api.createTree().arvore;
      const matches = searchMod.searchComponentTree(tree, { query: '   ', mode: 'all' });
      expect(matches.length).toBeGreaterThanOrEqual(3);
    });

    it('performs case-insensitive partial matching across text, value, and path', async () => {
      ctx = setupE2eContext();
      const searchMod = await tryImportProjectModule('src/utils/componentSearch.js');
      expect(searchMod).toBeTruthy();

      const api = ctx.ui5Mock.loadControlsScript();
      const tree = api.createTree().arvore;
      const matches = searchMod.searchComponentTree(tree, { query: 'ORDONHO', mode: 'all' });
      expect(matches.some((m) => m.id === '__input0')).toBe(true);
    });

    it('returns empty results cleanly when zero controls match search query', async () => {
      ctx = setupE2eContext();
      const wrapper = await ctx.mountComponentsTab();
      const input = wrapper.find('input');
      await input.setValue('__ZZZ_NO_MATCH_999__');
      await ctx.flushAll();

      expect(wrapper.text()).toMatch(/Nenhum componente encontrado|No components/i);
    });

    it('treats regex metacharacters in search query literally without SyntaxError', async () => {
      ctx = setupE2eContext();
      const searchMod = await tryImportProjectModule('src/utils/componentSearch.js');
      expect(searchMod).toBeTruthy();

      const api = ctx.ui5Mock.loadControlsScript();
      const tree = api.createTree().arvore;
      expect(() =>
        searchMod.searchComponentTree(tree, { query: '([$.*+?])', mode: 'all' })
      ).not.toThrow();
    });

    it('handles circular references in model/binding objects without crashing createTree or search', async () => {
      ctx = setupE2eContext();
      const circular = { name: 'Loop' };
      circular.self = circular;
      ctx.ui5Mock.registerModel('circModel', circular);
      ctx.ui5Mock.createControl({
        id: '__circText',
        type: 'sap.m.Text',
        bindings: [{ property: 'text', model: 'circModel', path: '/', mode: 'OneWay' }],
      });

      const api = ctx.ui5Mock.loadControlsScript();
      const tree = api.createTree();
      expect(tree.sucesso).toBe(true);
      expect(JSON.stringify(tree.arvore)).toContain('__circText');
    });
  });

  // =========================================================================
  // Area 8: F_R4 Network & Components Resilience Boundaries (6 tests)
  // =========================================================================
  describe('F_R4 Boundaries: Hardening, XSS, Encoding & Resilience', () => {
    it('handles malformed %E0%A4%A URL in odataUrl and decodeTab without URIError', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const odataUrl = await tryImportProjectModule('src/utils/odataUrl.js');
      expect(odataUrl).toBeTruthy();

      expect(() => odataUrl.parseODataUrl(MALFORMED_PERCENT_URL)).not.toThrow();
      const wrapper = await ctx.mountNetworkTab();
      await ctx.emitCapturedRequest({ url: MALFORMED_PERCENT_URL, method: 'GET', status: 200 }, '{}');
      await selectRequestByText(wrapper, 'EmployeeSet');
      await switchNetworkSubTab(wrapper, 'decode');
      expect(wrapper.text()).not.toContain('This feature is not yet implemented');
      expect(wrapper.text()).toContain('EmployeeSet');
      expect(wrapper.text()).toContain('$filter');
      const hasMalformedOrDecodedValue =
        wrapper.text().includes('%E0%A4%A') ||
        wrapper.findAll('input').some((el) => String(el.element.value || '').includes('%E0%A4%A'));
      expect(hasMalformedOrDecodedValue).toBe(true);
    });

    it('preserves quoted "and"/"or" inside $filter string literals without splitting wrongly', async () => {
      const odataUrl = await tryImportProjectModule('src/utils/odataUrl.js');
      expect(odataUrl).toBeTruthy();

      const parsed = odataUrl.parseODataUrl(QUOTED_LOGIC_FILTER_URL);
      expect(parsed.filterParseError).toBeFalsy();
      const serialized = odataUrl.serializeFilterAst(parsed.filterAst);
      expect(serialized).toContain('Work and Home or Office');
    });

    it('handles quoted $batch boundary and mismatched part count without dropping batch or crashing', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const batchParser = await tryImportProjectModule('src/utils/batchParser.js');
      expect(batchParser).toBeTruthy();

      const qReq = batchParser.parseBatchRequest(
        BATCH_QUOTED_REQUEST,
        `multipart/mixed; boundary="${BATCH_QUOTED_BOUNDARY}"`
      );
      expect(qReq.parts).toHaveLength(1);
      expect(qReq.parts[0].url).toBe('UserLoggedSet');

      const qRes = batchParser.parseBatchResponse(
        BATCH_QUOTED_RESPONSE,
        `multipart/mixed; boundary="${BATCH_QUOTED_BOUNDARY}"`
      );
      expect(qRes.parts).toHaveLength(1);

      const wrapper = await ctx.mountNetworkTab();
      await ctx.emitCapturedRequest(
        {
          url: `${SERVICE_ROOT}/$batch`,
          method: 'POST',
          status: 202,
          requestHeaders: [{ name: 'Content-Type', value: `multipart/mixed; boundary=${BATCH_BOUNDARY}` }],
          responseHeaders: [{ name: 'content-type', value: `multipart/mixed; boundary=${BATCH_BOUNDARY}` }],
          postData: { text: BATCH_MISMATCHED_REQUEST },
        },
        BATCH_MISMATCHED_RESPONSE
      );
      expect(wrapper.text()).toContain('BATCH');
    });

    it('handles 204 empty body, XML error, HTML 500, and 1MB+ JSON in responseTab without crashing', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();

      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/NoContent`, method: 'DELETE', status: 204, mimeType: '' },
        ''
      );
      await selectRequestByText(wrapper, 'NoContent');
      await switchNetworkSubTab(wrapper, 'response');
      expect(wrapper.text()).not.toContain('Invalid JSON');
      expect(wrapper.text()).toMatch(/204|No Content|Sem conteúdo|Sem corpo|Vazio|Empty|No data/i);

      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/XmlErr`, method: 'GET', status: 404, mimeType: 'application/xml' },
        XML_ERROR_RESPONSE
      );
      await selectRequestByText(wrapper, 'XmlErr');
      expect(wrapper.text()).toContain('SY/530');

      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/Html500`, method: 'GET', status: 500, mimeType: 'text/html' },
        HTML_500_RESPONSE
      );
      await selectRequestByText(wrapper, 'Html500');
      expect(wrapper.text()).toContain('500');

      const largeJson = createLargePayload(1050000);
      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/LargeSet`, method: 'GET', status: 200, mimeType: 'application/json' },
        largeJson
      );
      await selectRequestByText(wrapper, 'LargeSet');
      await switchNetworkSubTab(wrapper, 'response');
      expect(wrapper.text()).not.toContain('Invalid JSON');
      expect(wrapper.text()).toMatch(/AAAA|results|see more|truncat|Large|MB|KB/i);
    });

    it('formats OData /Date(ms-offset)/ timezone offsets and negative epochs without NaN', async () => {
      ctx = setupE2eContext({ loadDevTools: true });
      const wrapper = await ctx.mountNetworkTab();

      await ctx.emitCapturedRequest(
        { url: `${SERVICE_ROOT}/DateTestSet`, method: 'GET', status: 200 },
        JSON.stringify({
          d: {
            offsetDate: '/Date(1754006400000-0300)/',
            negDate: '/Date(-86400000)/',
          },
        })
      );
      await selectRequestByText(wrapper, 'DateTestSet');
      await switchNetworkSubTab(wrapper, 'response');

      const text = wrapper.text();
      expect(text).not.toContain('NaN');
      expect(text).toMatch(/(\d{2}\/\d{2}\/2025|2025-\d{2}-\d{2})[^/]*\/Date\(1754006400000-0300\)\//);
      expect(text).toMatch(/(\d{2}\/\d{2}\/1969|1969-\d{2}-\d{2})[^/]*\/Date\(-86400000\)\//);
    });

    it('prevents XSS script injection in Components tree and filters Network captures by inspected tabId', async () => {
      ctx = setupE2eContext({ inspectedTabId: 1, loadDevTools: true });
      ctx.ui5Mock.createControl({
        id: '__xssCtrl"><img src=x onerror="window.__xssExecuted=true">',
        type: 'sap.m.Text<script>window.__xssExecuted=true;</script>',
        props: { text: '<img src=x onerror="window.__xssExecuted=true">SafeXssText' },
      });

      const appWrapper = await ctx.mountApp();
      // Emit capture belonging to another tabId (99) directly on runtime bus
      await ctx.chromeMock.runtime.sendMessage({
        type: 'network-request',
        tabId: 99,
        data: {
          tabId: 99,
          url: `${SERVICE_ROOT}/OtherTabSecretSet`,
          method: 'GET',
          status: 200,
          requestHeaders: [],
          responseHeaders: [],
          responseBody: '{}',
        },
      });
      await ctx.flushAll();
      expect(appWrapper.text()).not.toContain('OtherTabSecretSet');

      await switchMainTab(appWrapper, 'Components');
      expect(appWrapper.findAll('script')).toHaveLength(0);
      expect(appWrapper.findAll('img')).toHaveLength(0);
      expect(appWrapper.text()).toContain('SafeXssText');
      expect(window.__xssExecuted).toBeUndefined();
    });
  });
});
