const INT_TYPES = new Set([
  "int",
  "integer",
  "sap.ui.model.type.integer",
  "sap.ui.model.odata.type.int16",
  "sap.ui.model.odata.type.int32",
  "sap.ui.model.odata.type.int64",
  "sap.ui.model.odata.type.byte",
  "sap.ui.model.odata.type.sbyte",
]);

const FLOAT_TYPES = new Set([
  "float",
  "number",
  "double",
  "decimal",
  "sap.ui.model.type.float",
  "sap.ui.model.odata.type.decimal",
  "sap.ui.model.odata.type.double",
  "sap.ui.model.odata.type.single",
]);

const BOOLEAN_TYPES = new Set([
  "boolean",
  "bool",
  "sap.ui.model.type.boolean",
  "sap.ui.model.odata.type.boolean",
]);

const DATE_TYPES = new Set([
  "date",
  "datetime",
  "datetimeoffset",
  "sap.ui.model.type.date",
  "sap.ui.model.type.datetime",
  "sap.ui.model.odata.type.datetime",
  "sap.ui.model.odata.type.datetimeoffset",
]);

const OBJECT_TYPES = new Set([
  "object",
  "json",
  "sap.ui.model.type.object",
]);

const ODATA_DATE_RE = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/;
const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const INT_RE = /^[+-]?\d+$/;
const FLOAT_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

export function normalizeUi5Type(ui5Type) {
  if (!ui5Type) return "string";
  const key = String(ui5Type).trim().toLowerCase();
  if (!key) return "string";
  if (BOOLEAN_TYPES.has(key)) return "boolean";
  if (INT_TYPES.has(key)) return "int";
  if (FLOAT_TYPES.has(key)) return "float";
  if (DATE_TYPES.has(key)) return "date";
  if (OBJECT_TYPES.has(key)) return "object";
  if (key === "array") return "array";
  if (key === "any" || key === "auto") return "any";
  return "string";
}

export function inferUi5Type(value, explicitType) {
  if (explicitType !== undefined && explicitType !== null && String(explicitType).trim() !== "") {
    return normalizeUi5Type(explicitType);
  }
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return Number.isInteger(value) ? "int" : "float";
  if (value instanceof Date) return "date";
  if (Array.isArray(value)) return "array";
  if (value !== null && typeof value === "object") return "object";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (ODATA_DATE_RE.test(trimmed)) return "date";
    return "string";
  }
  return "any";
}

export function coercePropertyValue(rawInput, ui5Type = "string") {
  if (rawInput === undefined) {
    return { ok: false, value: undefined, error: "Valor indefinido." };
  }

  const resolvedType = normalizeUi5Type(ui5Type);

  if (resolvedType === "boolean") {
    if (typeof rawInput === "boolean") {
      return { ok: true, value: rawInput };
    }
    const trimmed = String(rawInput).trim().toLowerCase();
    if (trimmed === "true") return { ok: true, value: true };
    if (trimmed === "false") return { ok: true, value: false };
    return {
      ok: false,
      value: undefined,
      error: 'Valor booleano inválido. Use "true" ou "false".',
    };
  }

  if (resolvedType === "int") {
    if (typeof rawInput === "number") {
      return Number.isSafeInteger(rawInput)
        ? { ok: true, value: rawInput }
        : { ok: false, value: undefined, error: "Número inteiro inválido." };
    }
    const trimmed = String(rawInput).trim();
    if (!INT_RE.test(trimmed)) {
      return { ok: false, value: undefined, error: "Número inteiro inválido." };
    }
    const num = Number(trimmed);
    if (!Number.isSafeInteger(num)) {
      return {
        ok: false,
        value: undefined,
        error: "Número inteiro fora do intervalo seguro.",
      };
    }
    return { ok: true, value: num };
  }

  if (resolvedType === "float") {
    if (typeof rawInput === "number") {
      return Number.isFinite(rawInput)
        ? { ok: true, value: rawInput }
        : { ok: false, value: undefined, error: "Número decimal inválido." };
    }
    const trimmed = String(rawInput).trim();
    if (!FLOAT_RE.test(trimmed)) {
      return { ok: false, value: undefined, error: "Número decimal inválido." };
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      return { ok: false, value: undefined, error: "Número decimal inválido." };
    }
    return { ok: true, value: num };
  }

  if (resolvedType === "date") {
    if (rawInput instanceof Date) {
      return !Number.isNaN(rawInput.getTime())
        ? { ok: true, value: rawInput }
        : { ok: false, value: undefined, error: "Data inválida." };
    }
    const trimmed = String(rawInput).trim();
    const odataMatch = ODATA_DATE_RE.exec(trimmed);
    if (odataMatch) {
      const d = new Date(Number(odataMatch[1]));
      if (!Number.isNaN(d.getTime())) {
        return { ok: true, value: d };
      }
      return { ok: false, value: undefined, error: "Data OData inválida." };
    }
    if (ISO_DATE_RE.test(trimmed)) {
      const d = new Date(trimmed);
      if (!Number.isNaN(d.getTime())) {
        return { ok: true, value: d };
      }
    }
    return {
      ok: false,
      value: undefined,
      error: "Formato de data inválido. Use ISO 8601 ou /Date(...)/.",
    };
  }

  if (resolvedType === "object" || resolvedType === "array") {
    if (rawInput === null) {
      return resolvedType === "array"
        ? { ok: false, value: undefined, error: "Esperado um array JSON." }
        : { ok: true, value: null };
    }
    if (typeof rawInput === "object") {
      if (resolvedType === "array" && !Array.isArray(rawInput)) {
        return { ok: false, value: undefined, error: "Esperado um array JSON." };
      }
      return { ok: true, value: rawInput };
    }
    const trimmed = String(rawInput).trim();
    if (trimmed === "") {
      return { ok: false, value: undefined, error: "JSON não pode ser vazio." };
    }
    if (trimmed === "null") {
      return resolvedType === "array"
        ? { ok: false, value: undefined, error: "Esperado um array JSON." }
        : { ok: true, value: null };
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (resolvedType === "array" && !Array.isArray(parsed)) {
        return { ok: false, value: undefined, error: "Esperado um array JSON." };
      }
      if (resolvedType === "object" && (typeof parsed !== "object" || parsed === null)) {
        return { ok: false, value: undefined, error: "Esperado um objeto JSON." };
      }
      return { ok: true, value: parsed };
    } catch {
      return { ok: false, value: undefined, error: "JSON inválido." };
    }
  }

  if (resolvedType === "string") {
    if (rawInput === null) {
      return { ok: true, value: "" };
    }
    return { ok: true, value: String(rawInput) };
  }

  // resolvedType === "any"
  if (rawInput === null) {
    return { ok: true, value: null };
  }
  if (typeof rawInput === "boolean") {
    return { ok: true, value: rawInput };
  }
  if (typeof rawInput === "number") {
    return Number.isFinite(rawInput)
      ? { ok: true, value: rawInput }
      : { ok: false, value: undefined, error: "Número inválido." };
  }
  if (rawInput instanceof Date) {
    return !Number.isNaN(rawInput.getTime())
      ? { ok: true, value: rawInput }
      : { ok: false, value: undefined, error: "Data inválida." };
  }
  if (typeof rawInput === "object") {
    return { ok: true, value: rawInput };
  }

  const str = String(rawInput);
  const trimmed = str.trim();
  if (trimmed === "") {
    return { ok: true, value: str };
  }
  if (trimmed === "null") {
    return { ok: true, value: null };
  }
  if (trimmed === "true") {
    return { ok: true, value: true };
  }
  if (trimmed === "false") {
    return { ok: true, value: false };
  }
  if (INT_RE.test(trimmed)) {
    const num = Number(trimmed);
    return Number.isSafeInteger(num)
      ? { ok: true, value: num }
      : { ok: true, value: str };
  }
  if (FLOAT_RE.test(trimmed)) {
    const num = Number(trimmed);
    return Number.isFinite(num)
      ? { ok: true, value: num }
      : { ok: true, value: str };
  }
  const odataMatch = ODATA_DATE_RE.exec(trimmed);
  if (odataMatch) {
    const d = new Date(Number(odataMatch[1]));
    if (!Number.isNaN(d.getTime())) {
      return { ok: true, value: d };
    }
  }
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      return { ok: true, value: JSON.parse(trimmed) };
    } catch {
      return { ok: false, value: undefined, error: "JSON inválido." };
    }
  }

  return { ok: true, value: str };
}

export function coerceValue(rawInput, ui5Type = "string") {
  if (ui5Type !== undefined && ui5Type !== null && String(ui5Type).trim().toLowerCase() === "null") {
    return null;
  }
  const result = coercePropertyValue(rawInput, ui5Type);
  return result.ok ? result.value : rawInput;
}
