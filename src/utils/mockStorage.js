export const MOCK_RULES_KEY = "ui5_devtools_mock_rules";
export const MOCK_ENABLED_KEY = "ui5_devtools_mock_enabled";

const VALID_MATCH_TYPES = new Set(["substring", "exact", "regex"]);
const VALID_METHODS = new Set([
  "ALL",
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "MERGE",
  "DELETE",
]);

const STATUS_TEXT_MAP = {
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "No Content",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
};

let memoryStore = {
  [MOCK_RULES_KEY]: [],
  [MOCK_ENABLED_KEY]: true,
};

function cloneValue(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function generateRuleId() {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `mock_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeRuleHeaders(headers) {
  if (!headers) return [];
  if (Array.isArray(headers)) {
    return headers
      .filter((h) => h && h.name != null && String(h.name).trim() !== "")
      .map((h) => ({
        name: String(h.name).trim(),
        value: String(h.value ?? ""),
      }));
  }
  if (typeof headers === "object") {
    return Object.entries(headers)
      .filter(([k]) => String(k).trim() !== "")
      .map(([name, value]) => ({
        name: String(name).trim(),
        value: String(value ?? ""),
      }));
  }
  return [];
}

function hasChromeStorage() {
  return (
    typeof chrome !== "undefined" &&
    Boolean(chrome?.storage?.local) &&
    typeof chrome.storage.local.get === "function" &&
    typeof chrome.storage.local.set === "function"
  );
}

function storageGet(key) {
  if (!hasChromeStorage()) {
    return Promise.resolve({ [key]: cloneValue(memoryStore[key]) });
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      const lastError =
        typeof chrome !== "undefined" ? chrome.runtime?.lastError : null;
      if (lastError) {
        reject(new Error(lastError.message || String(lastError)));
      } else {
        resolve(result || {});
      }
    };

    try {
      const maybePromise = chrome.storage.local.get([key], finish);
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(finish, (err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err);
      }
    }
  });
}

function storageSet(items) {
  const cloned = cloneValue(items);
  if (!hasChromeStorage()) {
    Object.assign(memoryStore, cloned);
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      const lastError =
        typeof chrome !== "undefined" ? chrome.runtime?.lastError : null;
      if (lastError) {
        reject(new Error(lastError.message || String(lastError)));
      } else {
        resolve();
      }
    };

    try {
      const maybePromise = chrome.storage.local.set(cloned, finish);
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(finish, (err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err);
      }
    }
  });
}

export function resetMemoryStorage() {
  memoryStore = {
    [MOCK_RULES_KEY]: [],
    [MOCK_ENABLED_KEY]: true,
  };
}

export function normalizeMockRule(raw = {}) {
  const parsedStatus = Number.parseInt(raw.status, 10);
  const status = Number.isFinite(parsedStatus)
    ? Math.min(599, Math.max(100, parsedStatus))
    : 200;

  const parsedDelay = Number(raw.delayMs);
  const delayMs =
    Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 0;

  const rawMethod = String(raw.method ?? "ALL")
    .trim()
    .toUpperCase();
  const method = VALID_METHODS.has(rawMethod) ? rawMethod : "ALL";

  const matchType = VALID_MATCH_TYPES.has(raw.matchType)
    ? raw.matchType
    : "substring";

  let body = "";
  if (raw.body !== undefined && raw.body !== null) {
    body =
      typeof raw.body === "string" ? raw.body : JSON.stringify(raw.body, null, 2);
  }

  const urlPattern = String(raw.urlPattern ?? "");
  const name =
    raw.name !== undefined && String(raw.name).trim() !== ""
      ? String(raw.name).trim()
      : urlPattern || "Mock Rule";

  const statusText =
    raw.statusText !== undefined && raw.statusText !== null
      ? String(raw.statusText)
      : STATUS_TEXT_MAP[status] || "OK";

  return {
    id: raw.id ? String(raw.id) : generateRuleId(),
    name,
    enabled: raw.enabled !== false,
    matchType,
    urlPattern,
    method,
    status,
    statusText,
    headers: normalizeRuleHeaders(raw.headers),
    body,
    delayMs,
    matchBatchSubRequests: raw.matchBatchSubRequests !== false,
  };
}

export function createDefaultRule(overrides = {}) {
  return normalizeMockRule({
    name: "",
    enabled: true,
    matchType: "substring",
    urlPattern: "",
    method: "ALL",
    status: 200,
    statusText: "OK",
    headers: [{ name: "content-type", value: "application/json" }],
    body: "{}",
    delayMs: 0,
    matchBatchSubRequests: true,
    ...overrides,
  });
}

export function validateMockRule(rule) {
  const errors = [];
  if (!rule || typeof rule !== "object") {
    return { valid: false, errors: ["Regra inválida."] };
  }

  const pattern = String(rule.urlPattern ?? "").trim();
  if (!pattern) {
    errors.push("urlPattern é obrigatório.");
  }

  if (!VALID_MATCH_TYPES.has(rule.matchType)) {
    errors.push("matchType deve ser 'substring', 'exact' ou 'regex'.");
  }

  if (rule.matchType === "regex" && pattern) {
    try {
      new RegExp(pattern);
    } catch (err) {
      errors.push(`Expressão regular inválida: ${err.message}`);
    }
  }

  const statusNum = Number(rule.status);
  if (!Number.isInteger(statusNum) || statusNum < 100 || statusNum > 599) {
    errors.push("status deve estar entre 100 e 599.");
  }

  const delayNum = Number(rule.delayMs ?? 0);
  if (!Number.isFinite(delayNum) || delayNum < 0) {
    errors.push("delayMs deve ser maior ou igual a 0.");
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export async function getRules() {
  const data = await storageGet(MOCK_RULES_KEY);
  const rawList = Array.isArray(data?.[MOCK_RULES_KEY])
    ? data[MOCK_RULES_KEY]
    : [];
  return cloneValue(rawList.map((r) => normalizeMockRule(r)));
}

export async function setRules(rules) {
  const normalized = (Array.isArray(rules) ? rules : []).map((r) =>
    normalizeMockRule(r)
  );
  await storageSet({ [MOCK_RULES_KEY]: normalized });
  return cloneValue(normalized);
}

export async function saveRule(rule) {
  const normalized = normalizeMockRule(rule);
  const current = await getRules();
  const index = current.findIndex((item) => item.id === normalized.id);
  if (index >= 0) {
    current[index] = normalized;
  } else {
    current.push(normalized);
  }
  await setRules(current);
  return cloneValue(normalized);
}

export async function deleteRule(id) {
  const current = await getRules();
  const filtered = current.filter((item) => item.id !== id);
  return setRules(filtered);
}

export async function toggleRule(id, enabled) {
  const current = await getRules();
  const target = current.find((item) => item.id === id);
  if (!target) return null;

  target.enabled =
    enabled !== undefined ? Boolean(enabled) : !Boolean(target.enabled);
  await setRules(current);
  return cloneValue(target);
}

export async function clearRules() {
  await setRules([]);
}

export async function getGlobalEnabled() {
  const data = await storageGet(MOCK_ENABLED_KEY);
  if (data && typeof data[MOCK_ENABLED_KEY] === "boolean") {
    return data[MOCK_ENABLED_KEY];
  }
  return true;
}

export async function setGlobalEnabled(enabled) {
  const next = Boolean(enabled);
  await storageSet({ [MOCK_ENABLED_KEY]: next });
  return next;
}
