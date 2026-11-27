const SYSTEM_OPTION_KEYS = [
  "$select",
  "$expand",
  "$orderby",
  "$top",
  "$skip",
  "$count",
  "$inlinecount",
  "$format",
  "$search",
];

const LOGICAL_OPS = new Set(["and", "or"]);
const COMPARISON_OPS = new Set(["eq", "ne", "gt", "lt", "ge", "le", "has", "in"]);
const ARITHMETIC_OPS = new Set(["add", "sub", "mul", "div", "mod"]);
const NON_ASSOC_RIGHT_OPS = new Set(["sub", "div", "mod"]);
const TYPED_PREFIXES = new Set([
  "datetime",
  "datetimeoffset",
  "guid",
  "time",
  "duration",
  "date",
  "timeofday",
  "geography",
  "geometry",
  "binary",
  "x",
]);

const initialMetaBySystemOptions = new WeakMap();
const initialMetaByQueryParams = new WeakMap();
const initialMetaByQueryItem = new WeakMap();
const initialMetaByFilterAst = new WeakMap();
const INITIAL_META_SYM = Symbol("odataInitialMeta");

function emptySystemOptions() {
  return {
    $select: null,
    $expand: null,
    $orderby: null,
    $top: null,
    $skip: null,
    $count: null,
    $inlinecount: null,
    $format: null,
    $search: null,
  };
}

export function safeDecodeURIComponent(str) {
  if (str == null) return "";
  const input = String(str);
  if (!input.includes("%")) return input;

  return input.replace(/(?:%[0-9A-Fa-f]{2})+/g, (seq) => {
    try {
      return decodeURIComponent(seq);
    } catch {
      const tokens = seq.match(/%[0-9A-Fa-f]{2}/g) || [seq];
      let out = "";
      let idx = 0;
      while (idx < tokens.length) {
        let decodedRun = null;
        for (let len = Math.min(4, tokens.length - idx); len >= 1; len--) {
          const slice = tokens.slice(idx, idx + len).join("");
          try {
            decodedRun = decodeURIComponent(slice);
            out += decodedRun;
            idx += len;
            break;
          } catch {
            decodedRun = null;
          }
        }
        if (decodedRun === null) {
          out += tokens[idx];
          idx += 1;
        }
      }
      return out;
    }
  });
}

function decodeQueryComponent(raw) {
  if (raw == null) return "";
  return safeDecodeURIComponent(String(raw).replace(/\+/g, " "));
}

function encodeODataKey(key) {
  return encodeURIComponent(String(key ?? ""))
    .replace(/%24/g, "$")
    .replace(/%2D/g, "-")
    .replace(/%5F/g, "_")
    .replace(/%2E/g, ".")
    .replace(/%7E/g, "~");
}

function encodeODataValue(value) {
  return encodeURIComponent(String(value ?? ""))
    .replace(/%24/g, "$")
    .replace(/%2C/g, ",")
    .replace(/%27/g, "'")
    .replace(/%28/g, "(")
    .replace(/%29/g, ")")
    .replace(/%3A/g, ":")
    .replace(/%2F/g, "/")
    .replace(/%2A/g, "*")
    .replace(/%40/g, "@")
    .replace(/%21/g, "!");
}

function tokenizeFilter(input) {
  const tokens = [];
  const len = input.length;
  let i = 0;

  function isExpectingValue() {
    if (tokens.length === 0) return true;
    const prev = tokens[tokens.length - 1];
    return (
      prev.type === "LPAREN" ||
      prev.type === "COMMA" ||
      prev.type === "OP" ||
      prev.type === "NOT"
    );
  }

  function readSingleQuotedString(startIdx) {
    let j = startIdx + 1;
    let value = "";
    while (j < len) {
      const ch = input[j];
      if (ch === "'") {
        if (j + 1 < len && input[j + 1] === "'") {
          value += "'";
          j += 2;
          continue;
        }
        return {
          value,
          raw: input.slice(startIdx, j + 1),
          nextIndex: j + 1,
        };
      }
      value += ch;
      j += 1;
    }
    throw new Error(`Unterminated string literal at position ${startIdx}`);
  }

  while (i < len) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === "(") {
      tokens.push({ type: "LPAREN", value: "(", pos: i });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "RPAREN", value: ")", pos: i });
      i += 1;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "COMMA", value: ",", pos: i });
      i += 1;
      continue;
    }
    if (ch === ":") {
      tokens.push({ type: "COLON", value: ":", pos: i });
      i += 1;
      continue;
    }

    if (ch === "'") {
      const str = readSingleQuotedString(i);
      tokens.push({
        type: "STRING",
        value: str.value,
        raw: str.raw,
        pos: i,
      });
      i = str.nextIndex;
      continue;
    }

    if (
      (ch === "-" &&
        isExpectingValue() &&
        i + 1 < len &&
        /[0-9]/.test(input[i + 1])) ||
      /[0-9]/.test(ch)
    ) {
      const start = i;
      if (input[i] === "-") i += 1;
      while (i < len && /[0-9]/.test(input[i])) i += 1;
      if (i < len && input[i] === "." && /[0-9]/.test(input[i + 1] || "")) {
        i += 1;
        while (i < len && /[0-9]/.test(input[i])) i += 1;
      }
      if (i < len && (input[i] === "e" || input[i] === "E")) {
        let expEnd = i + 1;
        if (input[expEnd] === "+" || input[expEnd] === "-") expEnd += 1;
        if (expEnd < len && /[0-9]/.test(input[expEnd])) {
          i = expEnd;
          while (i < len && /[0-9]/.test(input[i])) i += 1;
        }
      }
      const numericText = input.slice(start, i);
      if (i < len && /[lLmMdDfF]/.test(input[i])) {
        i += 1;
      }
      const raw = input.slice(start, i);
      const parsedNum = Number(numericText);
      if (Number.isNaN(parsedNum)) {
        throw new Error(`Invalid numeric literal '${raw}' at position ${start}`);
      }
      tokens.push({
        type: "NUMBER",
        value: parsedNum,
        raw,
        pos: start,
      });
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (
        i < len &&
        (/[A-Za-z0-9_$/]/.test(input[i]) ||
          (input[i] === "." &&
            i + 1 < len &&
            /[A-Za-z0-9_$]/.test(input[i + 1])))
      ) {
        i += 1;
      }
      const word = input.slice(start, i);
      const lower = word.toLowerCase();

      if (
        i < len &&
        input[i] === "'" &&
        (TYPED_PREFIXES.has(lower) || word.includes("."))
      ) {
        const str = readSingleQuotedString(i);
        tokens.push({
          type: "TYPED_LITERAL",
          dataType: TYPED_PREFIXES.has(lower) ? lower : word,
          value: str.value,
          raw: word + str.raw,
          pos: start,
        });
        i = str.nextIndex;
        continue;
      }

      if (lower === "true" || lower === "false") {
        tokens.push({
          type: "BOOLEAN",
          value: lower === "true",
          raw: word,
          pos: start,
        });
      } else if (lower === "null") {
        tokens.push({
          type: "NULL",
          value: null,
          raw: word,
          pos: start,
        });
      } else if (lower === "not") {
        tokens.push({ type: "NOT", value: "not", pos: start });
      } else if (
        LOGICAL_OPS.has(lower) ||
        COMPARISON_OPS.has(lower) ||
        ARITHMETIC_OPS.has(lower)
      ) {
        tokens.push({ type: "OP", value: lower, pos: start });
      } else {
        tokens.push({ type: "IDENT", value: word, pos: start });
      }
      continue;
    }

    throw new Error(`Unexpected character '${ch}' at position ${i}`);
  }

  return tokens;
}

export function parseFilterExpression(filterStr) {
  if (filterStr == null) return null;
  if (typeof filterStr !== "string") {
    throw new Error("Filter expression must be a string");
  }
  const trimmed = filterStr.trim();
  if (!trimmed) return null;

  const tokens = tokenizeFilter(trimmed);
  let cursor = 0;

  function peek() {
    return tokens[cursor] || null;
  }

  function consume() {
    const tok = tokens[cursor] || null;
    cursor += 1;
    return tok;
  }

  function parseOr() {
    let left = parseAnd();
    while (peek()?.type === "OP" && peek().value === "or") {
      const op = consume().value;
      const right = parseAnd();
      left = { type: "LogicalExpression", operator: op, left, right };
    }
    return left;
  }

  function parseAnd() {
    let left = parseNot();
    while (peek()?.type === "OP" && peek().value === "and") {
      const op = consume().value;
      const right = parseNot();
      left = { type: "LogicalExpression", operator: op, left, right };
    }
    return left;
  }

  function parseNot() {
    if (peek()?.type === "NOT") {
      consume();
      const argument = parseNot();
      return { type: "UnaryExpression", operator: "not", argument };
    }
    return parseComparison();
  }

  function parseComparison() {
    let left = parseAdditive();
    while (peek()?.type === "OP" && COMPARISON_OPS.has(peek().value)) {
      const op = consume().value;
      if (op === "in" && peek()?.type === "LPAREN") {
        const openTok = consume();
        const elements = [];
        if (peek()?.type !== "RPAREN") {
          elements.push(parseOr());
          while (peek()?.type === "COMMA") {
            consume();
            elements.push(parseOr());
          }
        }
        const close = peek();
        if (!close || close.type !== "RPAREN") {
          throw new Error(
            `Expected ')' closing 'in' list at position ${openTok.pos}`
          );
        }
        consume();
        left = {
          type: "BinaryExpression",
          operator: "in",
          left,
          right: { type: "ListExpression", elements },
        };
        continue;
      }
      const right = parseAdditive();
      left = { type: "BinaryExpression", operator: op, left, right };
    }
    return left;
  }

  function parseAdditive() {
    let left = parseMultiplicative();
    while (
      peek()?.type === "OP" &&
      (peek().value === "add" || peek().value === "sub")
    ) {
      const op = consume().value;
      const right = parseMultiplicative();
      left = { type: "BinaryExpression", operator: op, left, right };
    }
    return left;
  }

  function parseMultiplicative() {
    let left = parsePrimary();
    while (
      peek()?.type === "OP" &&
      (peek().value === "mul" ||
        peek().value === "div" ||
        peek().value === "mod")
    ) {
      const op = consume().value;
      const right = parsePrimary();
      left = { type: "BinaryExpression", operator: op, left, right };
    }
    return left;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) {
      throw new Error("Unexpected end of $filter expression");
    }

    if (tok.type === "LPAREN") {
      consume();
      const expr = parseOr();
      const close = peek();
      if (!close || close.type !== "RPAREN") {
        throw new Error(
          `Expected ')' to match '(' at position ${tok.pos}`
        );
      }
      consume();
      return { type: "Group", expression: expr };
    }

    if (tok.type === "STRING") {
      consume();
      return {
        type: "Literal",
        dataType: "string",
        value: tok.value,
        raw: tok.raw,
      };
    }

    if (tok.type === "NUMBER") {
      consume();
      return {
        type: "Literal",
        dataType: "number",
        value: tok.value,
        raw: tok.raw,
      };
    }

    if (tok.type === "BOOLEAN") {
      consume();
      return {
        type: "Literal",
        dataType: "boolean",
        value: tok.value,
        raw: tok.raw,
      };
    }

    if (tok.type === "NULL") {
      consume();
      return {
        type: "Literal",
        dataType: "null",
        value: null,
        raw: tok.raw,
      };
    }

    if (tok.type === "TYPED_LITERAL") {
      consume();
      return {
        type: "Literal",
        dataType: tok.dataType,
        value: tok.value,
        raw: tok.raw,
      };
    }

    if (tok.type === "IDENT") {
      consume();
      if (peek()?.type === "LPAREN") {
        consume();
        const firstArg = peek();
        const secondArg = tokens[cursor + 1] || null;
        if (
          firstArg &&
          (firstArg.type === "IDENT" ||
            firstArg.type === "OP" ||
            firstArg.type === "NOT") &&
          secondArg?.type === "COLON"
        ) {
          const varTok = consume();
          consume(); // ':'
          const predicate = parseOr();
          const close = peek();
          if (!close || close.type !== "RPAREN") {
            throw new Error(
              `Expected ')' closing lambda expression '${tok.value}' at position ${tok.pos}`
            );
          }
          consume();
          const slashIdx = tok.value.lastIndexOf("/");
          const target = slashIdx >= 0 ? tok.value.slice(0, slashIdx) : "";
          const operator =
            slashIdx >= 0 ? tok.value.slice(slashIdx + 1) : tok.value;
          return {
            type: "LambdaExpression",
            target,
            operator,
            variable: varTok.value,
            predicate,
          };
        }

        const args = [];
        if (peek()?.type !== "RPAREN") {
          args.push(parseOr());
          while (peek()?.type === "COMMA") {
            consume();
            args.push(parseOr());
          }
        }
        const close = peek();
        if (!close || close.type !== "RPAREN") {
          throw new Error(
            `Expected ')' closing function call '${tok.value}' at position ${tok.pos}`
          );
        }
        consume();
        return {
          type: "CallExpression",
          callee: tok.value,
          arguments: args,
        };
      }
      return { type: "Identifier", name: tok.value };
    }

    throw new Error(
      `Unexpected token '${tok.value}' at position ${tok.pos}`
    );
  }

  const ast = parseOr();
  if (cursor < tokens.length) {
    const extra = tokens[cursor];
    throw new Error(
      `Unexpected trailing token '${extra.value}' at position ${extra.pos}`
    );
  }
  return ast;
}

function getPrecedence(node) {
  if (!node || typeof node !== "object") return 99;
  if (node.type === "LogicalExpression") {
    return node.operator === "or" ? 1 : 2;
  }
  if (node.type === "UnaryExpression") return 3;
  if (node.type === "BinaryExpression") {
    if (COMPARISON_OPS.has(node.operator)) return 4;
    if (node.operator === "add" || node.operator === "sub") return 5;
    if (
      node.operator === "mul" ||
      node.operator === "div" ||
      node.operator === "mod"
    ) {
      return 6;
    }
    return 4;
  }
  return 99;
}

export function serializeFilterAst(ast) {
  if (!ast || typeof ast !== "object") return "";

  switch (ast.type) {
    case "Group":
      return `(${serializeFilterAst(ast.expression)})`;

    case "UnaryExpression": {
      const inner = serializeFilterAst(ast.argument);
      const needsParens =
        ast.argument?.type !== "Group" &&
        getPrecedence(ast.argument) < getPrecedence(ast);
      return `not ${needsParens ? `(${inner})` : inner}`;
    }

    case "LogicalExpression": {
      const myPrec = getPrecedence(ast);
      const leftStr = serializeFilterAst(ast.left);
      const rightStr = serializeFilterAst(ast.right);
      const wrapLeft =
        ast.left?.type !== "Group" && getPrecedence(ast.left) < myPrec;
      const wrapRight =
        ast.right?.type !== "Group" && getPrecedence(ast.right) < myPrec;
      return `${wrapLeft ? `(${leftStr})` : leftStr} ${ast.operator} ${
        wrapRight ? `(${rightStr})` : rightStr
      }`;
    }

    case "BinaryExpression": {
      const myPrec = getPrecedence(ast);
      const leftStr = serializeFilterAst(ast.left);
      const rightStr = serializeFilterAst(ast.right);
      const wrapLeft =
        ast.left?.type !== "Group" && getPrecedence(ast.left) < myPrec;
      const rightPrec = getPrecedence(ast.right);
      const wrapRight =
        ast.right?.type !== "Group" &&
        (rightPrec < myPrec ||
          (rightPrec === myPrec &&
            ast.right?.type === "BinaryExpression" &&
            (NON_ASSOC_RIGHT_OPS.has(ast.operator) ||
              (ast.operator === "mul" && ast.right.operator !== "mul") ||
              COMPARISON_OPS.has(ast.operator))));
      return `${wrapLeft ? `(${leftStr})` : leftStr} ${ast.operator} ${
        wrapRight ? `(${rightStr})` : rightStr
      }`;
    }

    case "ListExpression": {
      const els = Array.isArray(ast.elements)
        ? ast.elements.map((el) => serializeFilterAst(el)).join(", ")
        : "";
      return `(${els})`;
    }

    case "LambdaExpression": {
      const prefix = ast.target ? `${ast.target}/` : "";
      if (!ast.variable) {
        return `${prefix}${ast.operator}()`;
      }
      return `${prefix}${ast.operator}(${ast.variable}: ${serializeFilterAst(
        ast.predicate
      )})`;
    }

    case "CallExpression": {
      const args = Array.isArray(ast.arguments)
        ? ast.arguments.map((arg) => serializeFilterAst(arg)).join(", ")
        : "";
      return `${ast.callee}(${args})`;
    }

    case "Identifier":
      return String(ast.name ?? "");

    case "Literal": {
      if (ast.dataType === "string" || typeof ast.value === "string" && !ast.dataType) {
        return `'${String(ast.value ?? "").replace(/'/g, "''")}'`;
      }
      if (ast.dataType === "boolean" || typeof ast.value === "boolean") {
        return ast.value ? "true" : "false";
      }
      if (ast.dataType === "null" || ast.value === null) {
        return "null";
      }
      if (ast.dataType === "number" || typeof ast.value === "number") {
        if (ast.raw != null) {
          const rawStr = String(ast.raw);
          const m = rawStr.match(/^(.+?)([lLmMdDfF])?$/);
          if (m && typeof ast.value === "number" && Object.is(Number(m[1]), ast.value)) {
            return rawStr;
          }
          if (m?.[2] && typeof ast.value === "number") {
            return `${ast.value}${m[2]}`;
          }
        }
        return String(ast.value);
      }
      if (ast.dataType) {
        if (typeof ast.raw === "string" && ast.raw.includes("'")) {
          const prefix = ast.raw.slice(0, ast.raw.indexOf("'"));
          return `${prefix}'${String(ast.value ?? "").replace(/'/g, "''")}'`;
        }
        return (
          ast.raw ??
          `${ast.dataType}'${String(ast.value ?? "").replace(/'/g, "''")}'`
        );
      }
      return String(ast.raw ?? ast.value ?? "");
    }

    default:
      return "";
  }
}

function resolveBasePart(rawBase, baseUrl) {
  if (!baseUrl || /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(rawBase)) {
    return rawBase;
  }
  const cleanBase = String(baseUrl).trim();
  if (!cleanBase) return rawBase;

  try {
    if (rawBase.startsWith("/")) {
      return new URL(rawBase, cleanBase).toString().split("#")[0].split("?")[0];
    }
    const baseWithSlash = cleanBase.endsWith("/") ? cleanBase : `${cleanBase}/`;
    return new URL(rawBase, baseWithSlash).toString().split("#")[0].split("?")[0];
  } catch {
    if (rawBase.startsWith("/")) {
      const m = cleanBase.match(/^([a-zA-Z][a-zA-Z\d+\-.]*:\/\/[^/]+)/);
      return m ? `${m[1]}${rawBase}` : rawBase;
    }
    return `${cleanBase.replace(/\/+$/, "")}/${rawBase.replace(/^\.\//, "")}`;
  }
}

export function parseODataUrl(url, baseUrl = "") {
  const emptyResult = {
    valid: false,
    basePath: "",
    resourcePath: "",
    hash: "",
    queryParams: [],
    filterRaw: null,
    filterAst: null,
    filterParseError: null,
    systemOptions: emptySystemOptions(),
  };

  if (typeof url !== "string") return emptyResult;
  const trimmed = url.trim();
  if (!trimmed) return emptyResult;

  const hashIdx = trimmed.indexOf("#");
  const hash = hashIdx >= 0 ? trimmed.slice(hashIdx) : "";
  const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;

  const queryIdx = withoutHash.indexOf("?");
  const rawBaseInput =
    queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
  const rawQuery = queryIdx >= 0 ? withoutHash.slice(queryIdx + 1) : "";

  if (!rawBaseInput && !rawQuery) return emptyResult;

  const resolvedBase = resolveBasePart(rawBaseInput, baseUrl);
  let valid = true;
  let resourcePath = resolvedBase;

  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(resolvedBase)) {
    try {
      const parsedUrl = new URL(resolvedBase);
      if (
        (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") &&
        !parsedUrl.hostname
      ) {
        valid = false;
      }
      resourcePath = parsedUrl.pathname || "/";
    } catch {
      valid = false;
    }
  } else if (!resolvedBase || /[\x00-\x1f]/.test(resolvedBase)) {
    valid = false;
  }

  const queryParams = [];
  const systemOptions = emptySystemOptions();

  if (rawQuery) {
    const segments = rawQuery.split("&");
    for (let idx = 0; idx < segments.length; idx++) {
      const seg = segments[idx];
      if (!seg) continue;
      const eqIdx = seg.indexOf("=");
      const rawKey = eqIdx >= 0 ? seg.slice(0, eqIdx) : seg;
      const rawValue = eqIdx >= 0 ? seg.slice(eqIdx + 1) : "";
      const key = decodeQueryComponent(rawKey);
      const value = decodeQueryComponent(rawValue);

      queryParams.push({
        id: `qp_${idx}_${key}`,
        key,
        value,
        rawValue,
      });

      if (Object.hasOwn(systemOptions, key)) {
        systemOptions[key] = value;
      }
    }
  }

  const filterParam = queryParams.find((p) => p.key === "$filter");
  const filterRaw = filterParam ? filterParam.value : null;
  let filterAst = null;
  let filterParseError = null;

  if (filterRaw !== null && filterRaw.trim() !== "") {
    try {
      filterAst = parseFilterExpression(filterRaw);
    } catch (err) {
      filterParseError = err?.message || String(err);
    }
  }

  const initialMeta = {
    initialSys: new Map(Object.entries(systemOptions)),
    initialQKeys: new Set(queryParams.map((p) => p.key)),
    initialFilterRaw: filterRaw,
    initialFilterAst: filterAst,
    initialFilterAstSerialized: filterAst ? serializeFilterAst(filterAst) : null,
  };
  Object.defineProperty(systemOptions, INITIAL_META_SYM, {
    value: initialMeta,
    enumerable: true,
    configurable: true,
    writable: true,
  });
  initialMetaBySystemOptions.set(systemOptions, initialMeta);
  initialMetaByQueryParams.set(queryParams, initialMeta);
  for (const item of queryParams) {
    Object.defineProperty(item, INITIAL_META_SYM, {
      value: initialMeta,
      enumerable: true,
      configurable: true,
      writable: true,
    });
    initialMetaByQueryItem.set(item, initialMeta);
  }
  if (filterAst && typeof filterAst === "object") {
    initialMetaByFilterAst.set(filterAst, initialMeta);
  }

  return {
    valid,
    basePath: resolvedBase,
    resourcePath,
    hash,
    queryParams,
    filterRaw,
    filterAst,
    filterParseError,
    systemOptions,
    [INITIAL_META_SYM]: initialMeta,
  };
}

function findInitialMeta(parsed) {
  if (parsed[INITIAL_META_SYM]) {
    return parsed[INITIAL_META_SYM];
  }
  if (parsed.systemOptions && typeof parsed.systemOptions === "object") {
    if (parsed.systemOptions[INITIAL_META_SYM]) {
      return parsed.systemOptions[INITIAL_META_SYM];
    }
    const m = initialMetaBySystemOptions.get(parsed.systemOptions);
    if (m) return m;
  }
  if (Array.isArray(parsed.queryParams)) {
    const m = initialMetaByQueryParams.get(parsed.queryParams);
    if (m) return m;
    for (const item of parsed.queryParams) {
      if (item && typeof item === "object") {
        if (item[INITIAL_META_SYM]) {
          return item[INITIAL_META_SYM];
        }
        const im = initialMetaByQueryItem.get(item);
        if (im) return im;
      }
    }
  }
  if (parsed.filterAst && typeof parsed.filterAst === "object") {
    const m = initialMetaByFilterAst.get(parsed.filterAst);
    if (m) return m;
  }
  return null;
}

export function buildODataUrl(parsed) {
  if (!parsed || typeof parsed !== "object") return "";

  const baseRaw = String(parsed.basePath || parsed.resourcePath || "").trim();
  const base = baseRaw.split("#")[0].split("?")[0];
  const hash =
    typeof parsed.hash === "string" && parsed.hash
      ? parsed.hash.startsWith("#")
        ? parsed.hash
        : `#${parsed.hash}`
      : "";

  const paramsList = [];
  const hasQueryParams = Array.isArray(parsed.queryParams);
  const meta = findInitialMeta(parsed);

  if (hasQueryParams) {
    for (const item of parsed.queryParams) {
      if (!item || !item.key) continue;
      paramsList.push({
        key: String(item.key),
        value: String(item.value ?? ""),
        rawValue: item.rawValue,
      });
    }
  }

  if (parsed.systemOptions && typeof parsed.systemOptions === "object") {
    for (const key of SYSTEM_OPTION_KEYS) {
      const hasOwnKey = Object.hasOwn(parsed.systemOptions, key);
      const sysVal = parsed.systemOptions[key];
      const hasNonEmpty =
        sysVal !== null && sysVal !== undefined && String(sysVal) !== "";
      const existingIdx = paramsList.findIndex((p) => p.key === key);

      if (!hasQueryParams) {
        if (hasNonEmpty) {
          paramsList.push({ key, value: String(sysVal) });
        }
        continue;
      }

      if (meta) {
        const initVal = meta.initialSys.get(key);
        const sysKeyChanged = hasOwnKey && sysVal !== initVal;

        if (hasNonEmpty) {
          const strVal = String(sysVal);
          if (existingIdx >= 0) {
            if (sysKeyChanged) {
              paramsList[existingIdx] = { key, value: strVal };
            }
          } else if (sysKeyChanged) {
            paramsList.push({ key, value: strVal });
          }
        } else if (existingIdx >= 0 && sysKeyChanged) {
          paramsList.splice(existingIdx, 1);
        }
      } else {
        if (hasNonEmpty) {
          const strVal = String(sysVal);
          if (existingIdx >= 0) {
            paramsList[existingIdx] = { key, value: strVal };
          } else {
            paramsList.push({ key, value: strVal });
          }
        } else if (hasOwnKey && existingIdx >= 0) {
          paramsList.splice(existingIdx, 1);
        }
      }
    }
  }

  const qpFilterIdx = paramsList.findIndex((p) => p.key === "$filter");
  if (meta) {
    const qpFilterVal = qpFilterIdx >= 0 ? paramsList[qpFilterIdx].value : null;
    const qpFilterModified =
      qpFilterIdx >= 0 && qpFilterVal !== meta.initialFilterRaw;
    const filterRawChanged = parsed.filterRaw !== meta.initialFilterRaw;
    const currentAstStr = parsed.filterAst
      ? serializeFilterAst(parsed.filterAst)
      : null;
    const filterAstChanged =
      parsed.filterAst !== meta.initialFilterAst ||
      currentAstStr !== meta.initialFilterAstSerialized;

    if (!qpFilterModified && (filterRawChanged || filterAstChanged)) {
      let nextFilterVal = null;
      if (filterRawChanged && !filterAstChanged) {
        nextFilterVal =
          typeof parsed.filterRaw === "string" && parsed.filterRaw.trim()
            ? parsed.filterRaw
            : null;
      } else if (filterAstChanged && !filterRawChanged) {
        nextFilterVal = currentAstStr && currentAstStr.trim() ? currentAstStr : null;
      } else {
        if (typeof parsed.filterRaw === "string" && parsed.filterRaw.trim()) {
          nextFilterVal = parsed.filterRaw;
        } else if (currentAstStr && currentAstStr.trim()) {
          nextFilterVal = currentAstStr;
        }
      }

      if (nextFilterVal !== null) {
        if (qpFilterIdx >= 0) {
          paramsList[qpFilterIdx] = { key: "$filter", value: nextFilterVal };
        } else {
          paramsList.unshift({ key: "$filter", value: nextFilterVal });
        }
      } else if (qpFilterIdx >= 0) {
        paramsList.splice(qpFilterIdx, 1);
      }
    }
  } else if (qpFilterIdx < 0) {
    let filterVal = null;
    if (typeof parsed.filterRaw === "string" && parsed.filterRaw.trim()) {
      filterVal = parsed.filterRaw;
    } else if (parsed.filterAst) {
      filterVal = serializeFilterAst(parsed.filterAst);
    }
    if (filterVal) {
      paramsList.unshift({ key: "$filter", value: filterVal });
    }
  }

  if (paramsList.length === 0) {
    return `${base}${hash}`;
  }

  const encodedPairs = paramsList.map((p) => {
    const encodedKey = encodeODataKey(p.key);
    if (
      typeof p.rawValue === "string" &&
      decodeQueryComponent(p.rawValue) === p.value
    ) {
      return `${encodedKey}=${p.rawValue}`;
    }
    return `${encodedKey}=${encodeODataValue(p.value)}`;
  });

  return `${base}?${encodedPairs.join("&")}${hash}`;
}
