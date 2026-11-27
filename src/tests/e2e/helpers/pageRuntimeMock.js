import fs from 'node:fs';
import path from 'node:path';
import {
  BATCH_BOUNDARY,
  BATCH_RESPONSE_V2,
  EDMX_V2_XML,
  EDMX_V4_XML,
  SERVICE_ROOT,
} from './fixtures.js';

const PROJECT_ROOT = path.resolve(__dirname, '../../../..');

function normalizeHeadersInput(headersInit) {
  const out = [];
  if (!headersInit) return out;
  if (typeof headersInit.forEach === 'function') {
    headersInit.forEach((v, k) => out.push([String(k).toLowerCase(), String(v)]));
    return out;
  }
  if (Array.isArray(headersInit)) {
    for (const [k, v] of headersInit) out.push([String(k).toLowerCase(), String(v)]);
    return out;
  }
  for (const [k, v] of Object.entries(headersInit)) {
    out.push([String(k).toLowerCase(), String(v)]);
  }
  return out;
}

function getHeader(headersArr, name) {
  const target = name.toLowerCase();
  const found = headersArr.find(([k]) => k === target);
  return found ? found[1] : null;
}

class MockHeaders {
  constructor(init) {
    this._map = new Map();
    for (const [k, v] of normalizeHeadersInput(init)) {
      this._map.set(k, v);
    }
  }
  get(k) {
    return this._map.get(String(k).toLowerCase()) ?? null;
  }
  set(k, v) {
    this._map.set(String(k).toLowerCase(), String(v));
  }
  has(k) {
    return this._map.has(String(k).toLowerCase());
  }
  delete(k) {
    this._map.delete(String(k).toLowerCase());
  }
  forEach(cb) {
    for (const [k, v] of this._map.entries()) cb(v, k, this);
  }
  entries() {
    return this._map.entries();
  }
  [Symbol.iterator]() {
    return this._map.entries();
  }
}

class MockResponse {
  constructor(body = null, init = {}) {
    const status = init.status ?? 200;
    // Mirror Fetch spec: null-body statuses (204, 205, 304) reject non-null bodies
    if ((status === 204 || status === 205 || status === 304) && body !== null && body !== undefined) {
      throw new TypeError(`Response with null body status ${status} cannot have a body`);
    }
    this.status = status;
    this.statusText = init.statusText ?? (status === 204 ? 'No Content' : 'OK');
    this.ok = status >= 200 && status < 300;
    this.headers = init.headers instanceof MockHeaders ? init.headers : new MockHeaders(init.headers);
    this._body = body == null ? '' : String(body);
    this.bodyUsed = false;
  }
  async text() {
    this.bodyUsed = true;
    return this._body;
  }
  async json() {
    this.bodyUsed = true;
    return JSON.parse(this._body);
  }
  clone() {
    return new MockResponse(
      this.status === 204 || this.status === 205 || this.status === 304 ? null : this._body,
      {
        status: this.status,
        statusText: this.statusText,
        headers: this.headers,
      }
    );
  }
}

/**
 * Installs deterministic window.fetch + XMLHttpRequest backend simulation inside pageDom.window
 * BEFORE public/utils/networkHook.js is injected.
 */
export function createPageRuntimeMock(pageDom, options = {}) {
  const {
    requireCsrf = false,
    csrfToken = 'sap-csrf-token-42',
    failCsrfFetch = false,
  } = options;

  const win = pageDom.window;
  const routes = [];
  const networkHits = [];
  let csrfEnabled = requireCsrf;
  let csrfFetchShouldFail = failCsrfFetch;

  win.Headers = MockHeaders;
  win.Response = MockResponse;

  function addRoute(matcher, handler) {
    routes.push({ matcher, handler });
  }

  function resolveBackendResponse(url, method, headersArr, body) {
    networkHits.push({ url, method, headers: headersArr, body });

    for (let i = routes.length - 1; i >= 0; i--) {
      const { matcher, handler } = routes[i];
      const matched =
        typeof matcher === 'function'
          ? matcher(url, method, headersArr, body)
          : matcher instanceof RegExp
          ? matcher.test(url)
          : String(url).includes(String(matcher));
      if (matched) {
        return handler({ url, method, headers: headersArr, body });
      }
    }

    // CSRF Token Fetch handshake
    const csrfReq = getHeader(headersArr, 'x-csrf-token');
    if (csrfReq && csrfReq.toLowerCase() === 'fetch') {
      if (csrfFetchShouldFail) {
        return {
          status: 403,
          statusText: 'Forbidden',
          headers: { 'content-type': 'text/plain' },
          body: 'CSRF token fetch denied',
        };
      }
      return {
        status: 200,
        statusText: 'OK',
        headers: {
          'x-csrf-token': csrfToken,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ d: { ok: true } }),
      };
    }

    // Mutating CSRF check
    if (csrfEnabled && ['POST', 'PUT', 'PATCH', 'MERGE', 'DELETE'].includes(method)) {
      if (csrfReq !== csrfToken) {
        return {
          status: 403,
          statusText: 'Forbidden',
          headers: { 'content-type': 'text/plain' },
          body: 'CSRF token validation failed',
        };
      }
    }

    if (url.includes('$metadata')) {
      const xml = url.includes('odata4') ? EDMX_V4_XML : EDMX_V2_XML;
      return {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/xml; charset=utf-8' },
        body: xml,
      };
    }

    if (url.includes('$batch')) {
      return {
        status: 202,
        statusText: 'Accepted',
        headers: { 'content-type': `multipart/mixed; boundary=${BATCH_BOUNDARY}` },
        body: BATCH_RESPONSE_V2,
      };
    }

    if (method === 'DELETE' || url.includes('/NoContent')) {
      return {
        status: 204,
        statusText: 'No Content',
        headers: {},
        body: null,
      };
    }

    if (url.includes('EmployeeSet')) {
      return {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          d: { results: [{ Pernr: '00012345', Ename: 'Renato Ordonho', Source: 'backend' }] },
        }),
      };
    }

    if (url.includes('TimeEventSet')) {
      return {
        status: method === 'POST' ? 201 : 200,
        statusText: method === 'POST' ? 'Created' : 'OK',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          d: { results: [{ Pernr: '00012345', SeqNo: '001', Hours: '8.00', Source: 'backend' }] },
        }),
      };
    }

    if (url.includes('PeriodFilter')) {
      return {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ d: { results: [{ PeriodId: '2026-11', Source: 'backend' }] } }),
      };
    }

    return {
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ d: { url, method, ok: true, source: 'backend' } }),
    };
  }

  // Install window.fetch in pageDom BEFORE networkHook.js is injected
  win.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    const method = String(init.method || input?.method || 'GET').toUpperCase();
    const headersArr = normalizeHeadersInput(init.headers || input?.headers);
    const body = init.body ?? null;

    const resSpec = resolveBackendResponse(url, method, headersArr, body);
    const nullStatus = resSpec.status === 204 || resSpec.status === 205 || resSpec.status === 304;
    return new MockResponse(nullStatus ? null : resSpec.body ?? '', {
      status: resSpec.status,
      statusText: resSpec.statusText,
      headers: resSpec.headers,
    });
  };

  // Preserve jsdom's native read-only XMLHttpRequest prototype getters (status, responseText, etc.)
  // while routing passthrough open/send calls to the deterministic backend simulator.
  const NativeXHR = win.XMLHttpRequest;
  const origOpen = NativeXHR.prototype.open;
  const origSetHeader = NativeXHR.prototype.setRequestHeader;
  const origSend = NativeXHR.prototype.send;
  const origGetAllResponseHeaders = NativeXHR.prototype.getAllResponseHeaders;
  const origGetResponseHeader = NativeXHR.prototype.getResponseHeader;

  NativeXHR.prototype.open = function (method, url) {
    this.__mockReq = {
      method: String(method || 'GET').toUpperCase(),
      url: String(url || ''),
      headers: [],
      responseHeaders: {},
    };
  };

  NativeXHR.prototype.setRequestHeader = function (name, value) {
    if (this.__mockReq) {
      this.__mockReq.headers.push([String(name).toLowerCase(), String(value)]);
    }
  };

  NativeXHR.prototype.getAllResponseHeaders = function () {
    const hdrs = this.__mockReq?.responseHeaders || {};
    return Object.entries(hdrs)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\r\n');
  };

  NativeXHR.prototype.getResponseHeader = function (name) {
    const hdrs = this.__mockReq?.responseHeaders || {};
    const key = Object.keys(hdrs).find((k) => k.toLowerCase() === String(name).toLowerCase());
    return key ? hdrs[key] : null;
  };

  NativeXHR.prototype.send = function (body = null) {
    const req = this.__mockReq || { method: 'GET', url: '', headers: [] };
    const resSpec = resolveBackendResponse(req.url, req.method, req.headers, body);
    req.responseHeaders = resSpec.headers || {};
    const responseBody = resSpec.body == null ? '' : String(resSpec.body);

    Object.defineProperty(this, 'readyState', { configurable: true, get: () => 4 });
    Object.defineProperty(this, 'status', { configurable: true, get: () => resSpec.status });
    Object.defineProperty(this, 'statusText', {
      configurable: true,
      get: () => resSpec.statusText || 'OK',
    });
    Object.defineProperty(this, 'responseText', { configurable: true, get: () => responseBody });
    Object.defineProperty(this, 'response', { configurable: true, get: () => responseBody });
    Object.defineProperty(this, 'responseURL', { configurable: true, get: () => req.url });

    queueMicrotask(() => {
      this.dispatchEvent(new win.Event('readystatechange'));
      this.dispatchEvent(new win.Event('load'));
      this.dispatchEvent(new win.Event('loadend'));
    });
  };

  function injectNetworkHook() {
    const hookPath = path.join(PROJECT_ROOT, 'public/utils/networkHook.js');
    if (!fs.existsSync(hookPath)) {
      throw new Error('public/utils/networkHook.js does not exist yet');
    }
    const code = fs.readFileSync(hookPath, 'utf8');
    win.eval(code);
    return win.__ui5DevtoolsMockHook;
  }

  async function triggerPageXhr(method, url, body = null, headers = {}) {
    return new Promise((resolve, reject) => {
      const xhr = new win.XMLHttpRequest();
      xhr.open(method, url, true);
      for (const [k, v] of Object.entries(headers)) {
        xhr.setRequestHeader(k, v);
      }
      xhr.onload = () => {
        resolve({
          status: xhr.status,
          statusText: xhr.statusText,
          responseText: xhr.responseText,
          headers: xhr.getAllResponseHeaders(),
        });
      };
      xhr.onerror = (err) => reject(err);
      xhr.send(body);
    });
  }

  async function flushPostMessages(ms = 10) {
    await new Promise((r) => setTimeout(r, ms));
  }

  return {
    addRoute,
    setRequireCsrf(flag) {
      csrfEnabled = !!flag;
    },
    setFailCsrfFetch(flag) {
      csrfFetchShouldFail = !!flag;
    },
    getNetworkHits() {
      return [...networkHits];
    },
    clearNetworkHits() {
      networkHits.length = 0;
    },
    injectNetworkHook,
    triggerPageXhr,
    flushPostMessages,
    defaultServiceRoot: SERVICE_ROOT,
    teardown() {
      NativeXHR.prototype.open = origOpen;
      NativeXHR.prototype.setRequestHeader = origSetHeader;
      NativeXHR.prototype.send = origSend;
      NativeXHR.prototype.getAllResponseHeaders = origGetAllResponseHeaders;
      NativeXHR.prototype.getResponseHeader = origGetResponseHeader;
      routes.length = 0;
      networkHits.length = 0;
    },
  };
}
