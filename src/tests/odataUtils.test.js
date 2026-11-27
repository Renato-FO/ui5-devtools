import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

import {
  parseBatchRequest,
  parseBatchResponse,
  buildBatchPayload,
} from "../utils/batchParser.js";
import {
  normalizeRequest,
  registerBatchParsers,
} from "../utils/requestNormalizer.js";
import {
  safeDecodeURIComponent,
  parseODataUrl,
  buildODataUrl,
  parseFilterExpression,
  serializeFilterAst,
} from "../utils/odataUrl.js";
import { computeLineDiff, computeJsonDiff } from "../utils/jsonDiff.js";
import { toCurl, toFetch } from "../utils/codeExporter.js";
import {
  parseEdmxMetadata,
  inferServiceRoot,
  buildSampleQuery,
} from "../utils/metadataParser.js";

const BATCHES_DIR = path.resolve(__dirname, "./responses/batches");
function readExistingFixtureText(fileName) {
  return fs.readFileSync(path.join(BATCHES_DIR, fileName), "utf8");
}

describe("F4: src/utils/batchParser.js & requestNormalizer.js wiring", () => {
  afterEach(() => {
    registerBatchParsers({ parseBatchRequest, parseBatchResponse });
  });

  it("parses $batch request with GET and nested changeset containing POST, PUT, PATCH, MERGE, DELETE", () => {
    const payload = [
      "--batch_123",
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "",
      "GET EmployeeSet?$top=5&$format=json HTTP/1.1",
      "Accept: application/json",
      "",
      "",
      "--batch_123",
      "Content-Type: multipart/mixed; boundary=cs_abc",
      "",
      "--cs_abc",
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      "Content-ID: 1",
      "",
      "POST TimeEventSet HTTP/1.1",
      "Content-Type: application/json",
      "",
      '{"Hours":"8.00"}',
      "--cs_abc",
      "Content-Type: application/http",
      "Content-ID: 2",
      "",
      "PUT EmployeeSet('001') HTTP/1.1",
      "Content-Type: application/json",
      "",
      '{"Email":"a@b.test"}',
      "--cs_abc",
      "Content-Type: application/http",
      "Content-ID: 3",
      "",
      "PATCH TimeEventSet('001') HTTP/1.1",
      "",
      '{"Status":"SUBMITTED"}',
      "--cs_abc",
      "Content-Type: application/http",
      "Content-ID: 4",
      "",
      "MERGE TimeEventSet('002') HTTP/1.1",
      "",
      '{"Note":"Adjusted"}',
      "--cs_abc",
      "Content-Type: application/http",
      "Content-ID: 5",
      "",
      "DELETE TimeEventSet('999') HTTP/1.1",
      "",
      "",
      "--cs_abc--",
      "--batch_123--",
    ].join("\r\n");

    const parsed = parseBatchRequest(
      payload,
      "multipart/mixed; boundary=batch_123"
    );
    expect(parsed.boundary).toBe("batch_123");
    expect(parsed.parts).toHaveLength(6);
    expect(parsed.parts.map((p) => p.method)).toEqual([
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "MERGE",
      "DELETE",
    ]);
    expect(parsed.parts[0]).toMatchObject({
      index: 0,
      changesetId: null,
      contentId: null,
      method: "GET",
      url: "EmployeeSet?$top=5&$format=json",
      httpVersion: "HTTP/1.1",
      bodyRaw: "",
      bodyJson: null,
    });
    expect(parsed.parts[1]).toMatchObject({
      index: 1,
      changesetId: "cs_abc",
      contentId: "1",
      method: "POST",
      bodyJson: { Hours: "8.00" },
    });
    expect(parsed.parts[5]).toMatchObject({
      index: 5,
      changesetId: "cs_abc",
      contentId: "5",
      method: "DELETE",
      bodyRaw: "",
      bodyJson: null,
    });
  });

  it("handles quoted/case-insensitive/parameterized boundaries, body sniffing, prefix collisions, and LF newlines", () => {
    const payload = [
      "--batch",
      "Content-Type: application/http",
      "",
      "POST NotesSet HTTP/1.1",
      "Content-Type: application/json",
      "",
      '{"text":"line1\\n--batch_note\\nline3"}',
      "--batch--",
    ].join("\n");

    const parsedWithQuotedCt = parseBatchRequest(
      payload,
      'multipart/mixed; charset=utf-8; Boundary="batch"'
    );
    expect(parsedWithQuotedCt.boundary).toBe("batch");
    expect(parsedWithQuotedCt.parts).toHaveLength(1);
    expect(parsedWithQuotedCt.parts[0].bodyJson).toEqual({
      text: "line1\n--batch_note\nline3",
    });

    // Sniffs boundary when header omitted
    const sniffed = parseBatchRequest(payload, "");
    expect(sniffed.boundary).toBe("batch");
    expect(sniffed.parts).toHaveLength(1);
  });

  it("parses $batch responses including 204 No Content, 400/500 errors, and existing fixture payloads", () => {
    const declarationsRaw = readExistingFixtureText("DeclarationsSet.json");
    const buttonsRaw = readExistingFixtureText("buttonsControl.json");

    const resPayload = [
      "--batch_res",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 200 OK",
      "Content-Type: application/json",
      "",
      declarationsRaw.trim(),
      "--batch_res",
      "Content-Type: multipart/mixed; boundary=cs_res",
      "",
      "--cs_res",
      "Content-Type: application/http",
      "Content-ID: 1",
      "",
      "HTTP/1.1 204 No Content",
      "",
      "",
      "--cs_res",
      "Content-Type: application/http",
      "Content-ID: 2",
      "",
      "HTTP/1.1 201 Created",
      "Content-Type: application/json",
      "",
      buttonsRaw.trim(),
      "--cs_res--",
      "--batch_res",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 400 Bad Request",
      "Content-Type: application/xml",
      "",
      "<error><code>SY/400</code></error>",
      "--batch_res--",
    ].join("\r\n");

    const parsed = parseBatchResponse(
      resPayload,
      'multipart/mixed; boundary="batch_res"'
    );
    expect(parsed.parts).toHaveLength(4);
    expect(parsed.parts[0].status).toBe(200);
    expect(parsed.parts[0].bodyJson).toEqual(JSON.parse(declarationsRaw));
    expect(parsed.parts[1]).toMatchObject({
      changesetId: "cs_res",
      contentId: "1",
      status: 204,
      statusText: "No Content",
      bodyRaw: "",
      bodyJson: null,
    });
    expect(parsed.parts[2]).toMatchObject({
      changesetId: "cs_res",
      contentId: "2",
      status: 201,
    });
    expect(parsed.parts[3]).toMatchObject({
      status: 400,
      statusText: "Bad Request",
      bodyJson: null,
    });
    expect(parsed.parts[3].bodyRaw).toContain("SY/400");
  });

  it("builds $batch payload with contiguous changeset grouping and round-trips through parseBatchRequest", () => {
    const built = buildBatchPayload(
      [
        { method: "GET", url: "EmployeeSet?$top=2", headers: [{ name: "Accept", value: "application/json" }] },
        { method: "POST", url: "TimeEventSet", changesetId: "cs_1", contentId: "1", bodyJson: { Hours: "4" } },
        { method: "DELETE", url: "TimeEventSet('1')", changesetId: "cs_1", contentId: "2" },
        { method: "GET", url: "PeriodFilter" },
        { method: "PATCH", url: "TimeEventSet('2')", changesetId: "cs_1", contentId: "3", bodyRaw: '{"Hours":"5"}' },
      ],
      "batch_roundtrip"
    );

    expect(built.boundary).toBe("batch_roundtrip");
    expect(built.contentType).toBe("multipart/mixed; boundary=batch_roundtrip");

    const reparsed = parseBatchRequest(built.body, built.contentType);
    expect(reparsed.parts).toHaveLength(5);
    expect(reparsed.parts.map((p) => p.method)).toEqual([
      "GET",
      "POST",
      "DELETE",
      "GET",
      "PATCH",
    ]);
    expect(reparsed.parts.map((p) => p.changesetId)).toEqual([
      null,
      "cs_1",
      "cs_1",
      null,
      "cs_1",
    ]);
    expect(reparsed.parts[1].bodyJson).toEqual({ Hours: "4" });
    expect(reparsed.parts[2].bodyRaw).toBe("");
    expect(reparsed.parts[4].bodyJson).toEqual({ Hours: "5" });
  });

  it("handles empty or malformed inputs gracefully without throwing", () => {
    expect(parseBatchRequest("", "")).toEqual({ boundary: null, parts: [] });
    expect(parseBatchResponse(null, "")).toEqual({ boundary: null, parts: [] });
    expect(parseBatchRequest("--b1--", "multipart/mixed; boundary=b1")).toEqual({
      boundary: "b1",
      parts: [],
    });
    const malformedRes = parseBatchResponse(
      "--b1\nInvalid garbage chunk\n--b1--",
      "multipart/mixed; boundary=b1"
    );
    expect(malformedRes.parts).toHaveLength(1);
    expect(malformedRes.parts[0].status).toBe(0);
  });

  it("auto-wires into requestNormalizer.js and pairs sub-requests by Content-ID and mismatched counts", () => {
    const reqBody = [
      "--batch_norm",
      "Content-Type: multipart/mixed; boundary=cs_req",
      "",
      "--cs_req",
      "Content-Type: application/http",
      "Content-ID: 1",
      "",
      "POST ASet HTTP/1.1",
      "",
      '{"id":1}',
      "--cs_req",
      "Content-Type: application/http",
      "Content-ID: 2",
      "",
      "POST BSet HTTP/1.1",
      "",
      '{"id":2}',
      "--cs_req--",
      "--batch_norm--",
    ].join("\r\n");

    const resBodyReordered = [
      "--batch_norm_res",
      "Content-Type: multipart/mixed; boundary=cs_res",
      "",
      "--cs_res",
      "Content-Type: application/http",
      "Content-ID: 2",
      "",
      "HTTP/1.1 201 Created",
      "",
      '{"created":"B"}',
      "--cs_res",
      "Content-Type: application/http",
      "Content-ID: 1",
      "",
      "HTTP/1.1 201 Created",
      "",
      '{"created":"A"}',
      "--cs_res--",
      "--batch_norm_res--",
    ].join("\r\n");

    const norm = normalizeRequest({
      id: "b-1",
      method: "POST",
      url: "https://sap.example.test/sap/opu/odata/sap/ZSRV/$batch",
      status: 202,
      requestHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=batch_norm" }],
      responseHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=batch_norm_res" }],
      requestBodyRaw: reqBody,
      responseBodyRaw: resBodyReordered,
    });

    expect(norm.children).toHaveLength(2);
    expect(norm.children[0].url).toBe("ASet");
    expect(norm.children[0].responseBodyJson).toEqual({ created: "A" });
    expect(norm.children[1].url).toBe("BSet");
    expect(norm.children[1].responseBodyJson).toEqual({ created: "B" });
  });
});

describe("F5: src/utils/odataUrl.js", () => {
  it("safely decodes malformed percent sequences without throwing URIError and preserves %2B vs +", () => {
    expect(safeDecodeURIComponent("%E0%A4%A")).toBe("%E0%A4%A");
    expect(safeDecodeURIComponent("%C3%A7%E0%A4%A%ZZ")).toBe("ç%E0%A4%A%ZZ");

    const parsed = parseODataUrl(
      "https://sap.example.test/odata/ZSRV/EmployeeSet?$filter=Name%20eq%20'%E0%A4%A'+and+Code+eq+'A%2BB'"
    );
    expect(parsed.valid).toBe(true);
    expect(parsed.filterRaw).toBe("Name eq '%E0%A4%A' and Code eq 'A+B'");
    expect(parsed.filterParseError).toBeNull();
  });

  it("parses complex OData URL with system options, custom params, hash, and baseUrl resolution", () => {
    const url =
      "TimeEventSet?$filter=(Pernr%20eq%20'00012345'%20and%20(Status%20eq%20'APPROVED'%20or%20Status%20eq%20'POSTED'))&$select=Pernr,WorkDate,Status&$expand=ToEmployee&$orderby=WorkDate%20desc&$top=20&$skip=5&$count=true&$format=json&custom=1&custom=2#sec1";
    const parsed = parseODataUrl(url, "https://sap.example.test/sap/opu/odata/sap/ZSRV");

    expect(parsed.valid).toBe(true);
    expect(parsed.basePath).toBe("https://sap.example.test/sap/opu/odata/sap/ZSRV/TimeEventSet");
    expect(parsed.resourcePath).toBe("/sap/opu/odata/sap/ZSRV/TimeEventSet");
    expect(parsed.hash).toBe("#sec1");
    expect(parsed.systemOptions).toMatchObject({
      $select: "Pernr,WorkDate,Status",
      $expand: "ToEmployee",
      $orderby: "WorkDate desc",
      $top: "20",
      $skip: "5",
      $count: "true",
      $format: "json",
    });
    expect(parsed.queryParams.filter((p) => p.key === "custom")).toHaveLength(2);
    expect(parsed.filterAst).toBeTruthy();
    expect(parsed.filterParseError).toBeNull();

    const rebuilt = buildODataUrl(parsed);
    expect(rebuilt).toContain("$select=Pernr,WorkDate,Status");
    expect(rebuilt).toContain("$top=20");
    expect(rebuilt).toContain("custom=1&custom=2");
    expect(rebuilt.endsWith("#sec1")).toBe(true);
  });

  it("handles systemOptions mutation and queryParams removal accurately in buildODataUrl", () => {
    const parsed = parseODataUrl(
      "https://sap.example.test/odata/ZSRV/TimeEventSet?$filter=Status%20eq%20'OPEN'&$inlinecount=allpages"
    );
    const withTop = buildODataUrl({
      ...parsed,
      systemOptions: { ...parsed.systemOptions, $top: "5" },
    });
    expect(withTop).toContain("$top=5");
    expect(withTop).toContain("$inlinecount=allpages");

    const withoutInline = buildODataUrl({
      ...parsed,
      queryParams: parsed.queryParams.filter((p) => p.key !== "$inlinecount"),
    });
    expect(withoutInline).not.toContain("$inlinecount");
  });

  it("parses and serializes $filter AST with quoted logic words, escaped quotes, functions, and typed literals", () => {
    const expr =
      "not (Name eq 'Work and Home or Office' and Owner eq 'O''Brien') and (substringof('sap', tolower(Department)) or CreatedAt ge datetime'2025-01-01T00:00:00') and Hours gt -2.5 and Active eq true and DeletedAt eq null and Id eq guid'12345678-1234-1234-1234-123456789012'";
    const ast = parseFilterExpression(expr);
    expect(ast).toBeTruthy();

    const serialized = serializeFilterAst(ast);
    expect(serialized).toContain("'Work and Home or Office'");
    expect(serialized).toContain("'O''Brien'");
    expect(serialized).toContain("substringof('sap', tolower(Department))");
    expect(serialized).toContain("datetime'2025-01-01T00:00:00'");
    expect(serialized).toContain("guid'12345678-1234-1234-1234-123456789012'");
    expect(serialized).toContain("-2.5");
    expect(serialized).toContain("Active eq true");
    expect(serialized).toContain("DeletedAt eq null");

    // Re-parses cleanly
    expect(() => parseFilterExpression(serialized)).not.toThrow();
  });

  it("reports filterParseError on malformed $filter without throwing in parseODataUrl", () => {
    expect(() => parseFilterExpression("Name eq 'unclosed")).toThrow();
    expect(() => parseFilterExpression("(A eq 1")).toThrow();
    expect(() => parseFilterExpression("A eq 1 )")).toThrow();

    const parsed = parseODataUrl(
      "https://sap.example.test/odata/ZSRV/EmployeeSet?$filter=Name%20eq%20'unclosed"
    );
    expect(parsed.valid).toBe(true);
    expect(parsed.filterAst).toBeNull();
    expect(parsed.filterParseError).toBeTruthy();
  });
});

describe("F6: src/utils/jsonDiff.js", () => {
  it("computes exact LCS line diffs with CRLF normalization and empty-string edge cases", () => {
    expect(computeLineDiff("", "")).toEqual({
      hunks: [],
      stats: { added: 0, removed: 0, unchanged: 0 },
    });

    const fromEmpty = computeLineDiff("", "a\r\nb");
    expect(fromEmpty.stats).toEqual({ added: 2, removed: 0, unchanged: 0 });
    expect(fromEmpty.hunks.map((h) => h.lineB)).toEqual([1, 2]);

    const diff = computeLineDiff("a\r\nb\r\nc", "a\nx\ny\nc");
    expect(diff.stats).toEqual({ added: 2, removed: 1, unchanged: 2 });
    expect(diff.hunks.filter((h) => h.type === "unchanged").map((h) => h.text)).toEqual(["a", "c"]);
  });

  it("handles 1.24MB+ EmployeeSet.json pretty-printed line diff cleanly via Patience/anchor fallback", () => {
    const raw = readExistingFixtureText("EmployeeSet.json");
    const jsonA = JSON.parse(raw);
    const jsonB = structuredClone(jsonA);
    if (jsonB?.d) {
      jsonB.d.__modifiedMarker = "MODIFIED_NAME_E2E";
    }
    const textA = JSON.stringify(jsonA, null, 2);
    const textB = JSON.stringify(jsonB, null, 2);

    const t0 = Date.now();
    const diff = computeLineDiff(textA, textB);
    const elapsed = Date.now() - t0;

    expect(elapsed).toBeLessThan(3000);
    expect(diff.stats.added).toBeGreaterThanOrEqual(1);
    expect(diff.stats.unchanged).toBeGreaterThanOrEqual(50);
  });

  it("exercises Patience/anchor and lookahead fallback for >250,000 DP cells without hanging", () => {
    const baseLines = Array.from({ length: 800 }, (_, i) => `row_${i}: val_${i}`);
    const modLines = [...baseLines];
    modLines[5] = "row_5: CHANGED_TOP";
    modLines[795] = "row_795: CHANGED_BOTTOM";
    const patienceDiff = computeLineDiff(baseLines.join("\n"), modLines.join("\n"));
    expect(patienceDiff.stats).toEqual({ added: 2, removed: 2, unchanged: 798 });

    // All-duplicate lines force Stage 2 bounded lookahead (>250,000 cells, 0 unique anchors)
    const dupA = Array.from({ length: 600 }, (_, i) =>
      i === 10 ? "A_DIFF" : i === 590 ? "A_END" : "DUP_LINE"
    ).join("\n");
    const dupB = Array.from({ length: 600 }, (_, i) =>
      i === 10 ? "B_DIFF" : i === 590 ? "B_END" : "DUP_LINE"
    ).join("\n");
    const lookaheadDiff = computeLineDiff(dupA, dupB);
    expect(lookaheadDiff.stats.unchanged).toBeGreaterThan(500);
    expect(lookaheadDiff.stats.added).toBe(2);
    expect(lookaheadDiff.stats.removed).toBe(2);
  });

  it("computes structural JSON diffs with ignoreMetadata, type mismatches, arrays, and cyclic object guard", () => {
    const a = {
      __metadata: { uri: "http://v1" },
      "@odata.etag": "W/1",
      count: 1,
      flag: null,
      items: [1, 2, 3],
      nested: { keep: true, drop: "x" },
    };
    const b = {
      __metadata: { uri: "http://v2" },
      "@odata.etag": "W/2",
      count: "1",
      flag: undefined,
      items: [1, 9],
      nested: { keep: true, add: { __metadata: { id: "m" }, val: 42 } },
    };

    const withMeta = computeJsonDiff(a, b, { ignoreMetadata: false });
    expect(withMeta.entries.some((e) => e.path.includes("__metadata"))).toBe(true);
    expect(withMeta.entries.some((e) => e.path.includes("@odata.etag"))).toBe(true);

    const noMeta = computeJsonDiff(a, b, { ignoreMetadata: true });
    expect(noMeta.entries.some((e) => e.path.includes("__metadata"))).toBe(false);
    expect(noMeta.entries.some((e) => e.path.includes("@odata.etag"))).toBe(false);
    expect(noMeta.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "count", type: "changed", before: 1, after: "1" }),
        expect.objectContaining({ path: "flag", type: "changed", before: null, after: undefined }),
        expect.objectContaining({ path: "items[1]", type: "changed", before: 2, after: 9 }),
        expect.objectContaining({ path: "items[2]", type: "removed", before: 3 }),
        expect.objectContaining({ path: "nested.drop", type: "removed", before: "x" }),
        expect.objectContaining({ path: "nested.add", type: "added", after: { val: 42 } }),
      ])
    );

    // Cyclic object safety
    const c1 = { name: "root" };
    c1.self = c1;
    const c2 = { name: "root" };
    c2.self = c2;
    const cycDiff = computeJsonDiff(c1, c2);
    expect(cycDiff.entries).toEqual([]);
  });
});

describe("F7: src/utils/codeExporter.js", () => {
  it("exports bash & PowerShell cURL with escaping, $batch ANSI-C CRLF, header stripping, and auth redaction", () => {
    const req = {
      method: "POST",
      url: "EmployeeSet?$filter=Ename eq 'O''Brien'",
      serviceRoot: "https://sap.example.test/sap/opu/odata/sap/ZSRV",
      requestHeaders: [
        { name: ":method", value: "POST" },
        { name: ":path", value: "/sap/opu/odata/sap/ZSRV/EmployeeSet" },
        { name: "Host", value: "sap.example.test" },
        { name: "Content-Length", value: "18" },
        { name: "Authorization", value: "Bearer SECRET_JWT" },
        { name: "Cookie", value: "MYSAPSSO2=SECRET_COOKIE" },
        { name: "x-csrf-token", value: "CSRF_SECRET" },
        { name: "Content-Type", value: "application/json" },
      ],
      requestBodyRaw: '{"note":"it\'s ok"}',
    };

    const bashOut = toCurl(req, { shell: "bash", redactAuth: true });
    expect(bashOut).toContain("curl -X 'POST'");
    expect(bashOut).toContain("https://sap.example.test/sap/opu/odata/sap/ZSRV/EmployeeSet?$filter=Ename eq '\\''O'\\'''\\''Brien'\\''");
    expect(bashOut).not.toContain(":method");
    expect(bashOut).not.toContain("Host:");
    expect(bashOut).not.toContain("Content-Length:");
    expect(bashOut).not.toContain("SECRET_JWT");
    expect(bashOut).not.toContain("SECRET_COOKIE");
    expect(bashOut).not.toContain("CSRF_SECRET");
    expect(bashOut).toContain("<REDACTED>");
    expect(bashOut).toContain("Content-Type: application/json");
    expect(bashOut).toContain("--data-raw '{\"note\":\"it'\\''s ok\"}'");

    const psOut = toCurl(req, { shell: "powershell", redactAuth: true });
    expect(psOut.startsWith("curl.exe ")).toBe(true);
    expect(psOut).toContain("$filter=Ename eq ''O''''Brien''");
    expect(psOut).toContain("`");

    // Multiline $batch payload uses $'...' in bash and `r`n in PowerShell
    const batchReq = {
      method: "POST",
      resolvedUrl: "https://sap.example.test/sap/opu/odata/sap/ZSRV/$batch",
      requestHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      requestBodyRaw: "--b1\r\nContent-Type: application/http\r\n\r\nGET EmployeeSet HTTP/1.1\r\n\r\n--b1--",
    };
    const batchBash = toCurl(batchReq, { shell: "bash" });
    expect(batchBash).toContain("$'--b1\\r\\n");
    const batchPs = toCurl(batchReq, { shell: "powershell" });
    expect(batchPs).toContain("`r`n");
  });

  it("exports fetch() stripping WHATWG forbidden headers and omitting GET/HEAD/empty body", () => {
    const getSnippet = toFetch({
      method: "GET",
      url: "EmployeeSet?$top=3",
      requestHeaders: [
        { name: ":authority", value: "sap.example.test" },
        { name: "Cookie", value: "a=b" },
        { name: "Sec-Fetch-Mode", value: "cors" },
        { name: "Proxy-Connection", value: "keep-alive" },
        { name: "User-Agent", value: "Chrome" },
        { name: "Accept", value: "application/json" },
      ],
      requestBodyRaw: "ignored-get-body",
    }, { baseUrl: "https://sap.example.test/odata/ZSRV" });

    expect(getSnippet).toContain('fetch("https://sap.example.test/odata/ZSRV/EmployeeSet?$top=3"');
    expect(getSnippet).not.toContain("Cookie");
    expect(getSnippet).not.toContain("Sec-Fetch-Mode");
    expect(getSnippet).not.toContain("Proxy-Connection");
    expect(getSnippet).not.toContain("User-Agent");
    expect(getSnippet).not.toContain(":authority");
    expect(getSnippet).toContain('"Accept": "application/json"');
    expect(getSnippet).not.toContain("body:");

    const mergeSnippet = toFetch({
      method: "MERGE",
      resolvedUrl: "https://sap.example.test/odata/ZSRV/TimeEventSet('1')",
      requestHeaders: [{ name: "Content-Type", value: "application/json" }],
      requestBodyRaw: '{"Hours":"9.00"}',
    });
    expect(mergeSnippet).toContain('"MERGE"');
    expect(mergeSnippet).toContain("body: JSON.stringify(");
    expect(mergeSnippet).toContain('"Hours": "9.00"');
  });
});

describe("F8: src/utils/metadataParser.js", () => {
  it("parses OData v2 EDMX with composite keys, sap:* facets, associations, complexTypes, and functionImports", () => {
    const v2Xml = `<?xml version="1.0" encoding="utf-8"?>
    <edmx:Edmx Version="1.0" xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx" xmlns:sap="http://www.sap.com/Protocols/SAPData">
      <edmx:DataServices m:DataServiceVersion="2.0" xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata">
        <Schema Namespace="ZSRV" Alias="Self" xmlns="http://schemas.microsoft.com/ado/2008/09/edm">
          <ComplexType Name="Addr">
            <Property Name="City" Type="Edm.String" MaxLength="40" />
          </ComplexType>
          <EntityType Name="Emp">
            <Key><PropertyRef Name="Pernr"/><PropertyRef Name="Bukrs"/></Key>
            <Property Name="Pernr" Type="Edm.String" Nullable="false" MaxLength="8" sap:label="ID" sap:creatable="false" sap:sortable="true" />
            <Property Name="Bukrs" Type="Edm.String" Nullable="false" MaxLength="4" />
            <Property Name="Salary" Type="Edm.Decimal" Precision="10" Scale="2" />
            <NavigationProperty Name="ToItems" Relationship="Self.EmpItems" FromRole="E" ToRole="I" />
          </EntityType>
          <EntityType Name="Item">
            <Key><PropertyRef Name="Id"/></Key>
            <Property Name="Id" Type="Edm.String" Nullable="false" />
          </EntityType>
          <Association Name="EmpItems">
            <End Type="Self.Emp" Multiplicity="1" Role="E" />
            <End Type="Self.Item" Multiplicity="*" Role="I" />
          </Association>
          <EntityContainer Name="ZSRV_Entities">
            <EntitySet Name="EmpSet" EntityType="Self.Emp" sap:creatable="true" sap:deletable="false" />
            <EntitySet Name="ItemSet" EntityType="ZSRV.Item" />
            <FunctionImport Name="Approve" ReturnType="ZSRV.Item" EntitySet="ItemSet" m:HttpMethod="POST">
              <Parameter Name="Pernr" Type="Edm.String" Mode="In" />
            </FunctionImport>
          </EntityContainer>
        </Schema>
      </edmx:DataServices>
    </edmx:Edmx>`;

    const parsed = parseEdmxMetadata(v2Xml);
    expect(parsed.ok).toBe(true);
    expect(parsed.version).toBe("v2");
    expect(parsed.namespace).toBe("ZSRV");
    expect(parsed.complexTypes).toHaveLength(1);
    expect(parsed.associations).toHaveLength(1);
    expect(parsed.entitySets[0]).toMatchObject({
      name: "EmpSet",
      entityType: "ZSRV.Emp",
      creatable: true,
      deletable: false,
    });
    const emp = parsed.entityTypes.find((t) => t.name === "Emp");
    expect(emp.keys).toEqual(["Pernr", "Bukrs"]);
    expect(emp.properties[0]).toMatchObject({
      name: "Pernr",
      nullable: false,
      maxLength: 8,
      label: "ID",
      creatable: false,
      sortable: true,
    });
    expect(emp.properties[2]).toMatchObject({
      name: "Salary",
      precision: 10,
      scale: 2,
    });
    expect(emp.navigationProperties[0]).toMatchObject({
      name: "ToItems",
      isCollection: true,
      targetType: "ZSRV.Item",
    });
    expect(parsed.functionImports[0]).toMatchObject({
      name: "Approve",
      httpMethod: "POST",
      entitySet: "ItemSet",
    });
  });

  it("parses OData v4 EDMX with Alias resolution, Collection nav props, Annotations, Actions, and missing EntityContainer", () => {
    const v4Xml = `<?xml version="1.0" encoding="utf-8"?>
    <Edmx Version="4.0" xmlns="http://docs.oasis-open.org/odata/ns/edmx">
      <DataServices>
        <Schema Namespace="com.example.sales" Alias="Sales" xmlns="http://docs.oasis-open.org/odata/ns/edm">
          <EntityType Name="Order">
            <Key><PropertyRef Name="Id"/></Key>
            <Property Name="Id" Type="Edm.String" Nullable="false" />
            <NavigationProperty Name="Items" Type="Collection(Sales.OrderItem)" />
          </EntityType>
          <EntityType Name="OrderItem">
            <Key><PropertyRef Name="ItemId"/></Key>
            <Property Name="ItemId" Type="Edm.String" Nullable="false" />
          </EntityType>
          <Action Name="Close" IsBound="true">
            <Parameter Name="in" Type="Sales.Order" />
          </Action>
          <Annotations Target="Sales.Order/Id">
            <Annotation Term="Common.Label" String="Order Identifier" />
          </Annotations>
        </Schema>
      </DataServices>
    </Edmx>`;

    const parsed = parseEdmxMetadata(v4Xml);
    expect(parsed.ok).toBe(true);
    expect(parsed.version).toBe("v4");
    expect(parsed.entitySets).toEqual([]);
    const order = parsed.entityTypes.find((t) => t.name === "Order");
    expect(order.properties[0].label).toBe("Order Identifier");
    expect(order.navigationProperties[0]).toMatchObject({
      name: "Items",
      isCollection: true,
      targetType: "com.example.sales.OrderItem",
    });
    expect(parsed.functionImports[0]).toMatchObject({
      name: "Close",
      kind: "Action",
      isBound: true,
    });
  });

  it("rejects malformed XML, empty strings, HTML error pages, and non-EDMX XML cleanly", () => {
    expect(parseEdmxMetadata("").ok).toBe(false);
    expect(parseEdmxMetadata("<?xml version='1.0'?><edmx:Edmx><Broken").ok).toBe(false);
    expect(parseEdmxMetadata("<!DOCTYPE html><html><body>500</body></html>").ok).toBe(false);
    expect(parseEdmxMetadata("<error><code>404</code></error>").ok).toBe(false);
  });

  it("infers OData service roots accurately and returns null for non-OData URLs", () => {
    expect(
      inferServiceRoot("https://sap.example.test/sap/opu/odata/sap/ZSRV/$metadata")
    ).toBe("https://sap.example.test/sap/opu/odata/sap/ZSRV");
    expect(
      inferServiceRoot("https://sap.example.test/sap/opu/odata/sap/ZSRV/$batch")
    ).toBe("https://sap.example.test/sap/opu/odata/sap/ZSRV");
    expect(
      inferServiceRoot("https://sap.example.test/sap/opu/odata/sap/ZSRV/Orders(1)/ToItems")
    ).toBe("https://sap.example.test/sap/opu/odata/sap/ZSRV");
    expect(
      inferServiceRoot("https://sap.example.test/sap/opu/odata4/sap/zsd/srvd/sap/zsd/0001/SalesOrder?$top=5")
    ).toBe("https://sap.example.test/sap/opu/odata4/sap/zsd/srvd/sap/zsd/0001");
    expect(inferServiceRoot("https://sap.example.test/static/main.js")).toBeNull();
    expect(inferServiceRoot("https://example.com/api/users")).toBeNull();
    expect(inferServiceRoot("")).toBeNull();
  });

  it("builds sample queries from parsed metadata that round-trip through parseODataUrl", () => {
    const v2Xml = `<?xml version="1.0"?>
      <edmx:Edmx Version="1.0" xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx">
        <edmx:DataServices>
          <Schema Namespace="ZSRV" xmlns="http://schemas.microsoft.com/ado/2008/09/edm">
            <EntityType Name="Emp">
              <Key><PropertyRef Name="Pernr"/></Key>
              <Property Name="Pernr" Type="Edm.String"/>
              <Property Name="Ename" Type="Edm.String"/>
              <NavigationProperty Name="ToDept" Relationship="ZSRV.R" FromRole="A" ToRole="B"/>
            </EntityType>
            <EntityContainer Name="C"><EntitySet Name="EmpSet" EntityType="ZSRV.Emp"/></EntityContainer>
          </Schema>
        </edmx:DataServices>
      </edmx:Edmx>`;

    const meta = parseEdmxMetadata(v2Xml);
    const sample = buildSampleQuery("EmpSet", meta, {
      top: 10,
      expand: true,
      count: true,
      serviceRoot: "https://sap.example.test/sap/opu/odata/sap/ZSRV",
    });

    expect(sample).toBe(
      "https://sap.example.test/sap/opu/odata/sap/ZSRV/EmpSet?$select=Pernr,Ename&$expand=ToDept&$top=10&$inlinecount=allpages"
    );
    const parsedUrl = parseODataUrl(sample);
    expect(parsedUrl.valid).toBe(true);
    expect(parsedUrl.systemOptions.$top).toBe("10");
    expect(parsedUrl.systemOptions.$select).toBe("Pernr,Ename");
    expect(parsedUrl.systemOptions.$expand).toBe("ToDept");
    expect(parsedUrl.systemOptions.$inlinecount).toBe("allpages");
  });
});

describe("M2 Remediation Edge Cases (F4-F8)", () => {
  afterEach(() => {
    registerBatchParsers({ parseBatchRequest, parseBatchResponse });
  });

  it("F4: normalizes RFC 2392 <Content-ID>, avoids stealing tagged responses, and propagates atomic changeset errors", () => {
    const mixedReq = [
      "--b1",
      "Content-Type: application/http",
      "",
      "GET UntaggedSet HTTP/1.1",
      "",
      "",
      "--b1",
      "Content-Type: multipart/mixed; boundary=cs1",
      "",
      "--cs1",
      "Content-Type: application/http",
      "Content-ID: <1>",
      "",
      "POST FirstSet HTTP/1.1",
      "",
      '{"id":1}',
      "--cs1",
      "Content-Type: application/http",
      "Content-ID: <2>",
      "",
      "POST SecondSet HTTP/1.1",
      "",
      '{"id":2}',
      "--cs1--",
      "--b1--",
    ].join("\r\n");

    const reorderedRes = [
      "--b1",
      "Content-Type: application/http",
      "Content-ID: 2",
      "",
      "HTTP/1.1 201 Created",
      "",
      '{"res":2}',
      "--b1",
      "Content-Type: application/http",
      "Content-ID: 1",
      "",
      "HTTP/1.1 201 Created",
      "",
      '{"res":1}',
      "--b1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 200 OK",
      "",
      '{"list":[]}',
      "--b1--",
    ].join("\r\n");

    const norm = normalizeRequest({
      id: "b-cid",
      method: "POST",
      url: "https://sap.example.test/sap/opu/odata/sap/ZSRV/$batch",
      status: 202,
      requestHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      responseHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      requestBodyRaw: mixedReq,
      responseBodyRaw: reorderedRes,
    });

    expect(norm.children.map((c) => c.status)).toEqual([200, 201, 201]);
    expect(norm.children[0].responseBodyJson).toEqual({ list: [] });
    expect(norm.children[1].contentId).toBe("1");
    expect(norm.children[1].responseBodyJson).toEqual({ res: 1 });
    expect(norm.children[2].responseBodyJson).toEqual({ res: 2 });

    // Atomic changeset failure: 1 GET (200) + 2-part changeset -> 1 error (400)
    const atomicFailRes = [
      "--b1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 200 OK",
      "",
      '{"ok":true}',
      "--b1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 400 Bad Request",
      "Content-Type: application/json",
      "",
      '{"error":{"code":"400"}}',
      "--b1--",
    ].join("\r\n");

    const atomicNorm = normalizeRequest({
      id: "b-atomic",
      method: "POST",
      url: "https://sap.example.test/sap/opu/odata/sap/ZSRV/$batch",
      status: 202,
      requestHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      responseHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      requestBodyRaw: mixedReq,
      responseBodyRaw: atomicFailRes,
    });

    expect(atomicNorm.children.map((c) => c.status)).toEqual([200, 400, 400]);
    expect(atomicNorm.children[2].responseBodyJson).toEqual({ error: { code: "400" } });
  });

  it("F4: parses non-HTTP MIME error parts cleanly and sanitizes/serializes buildBatchPayload", () => {
    const res = parseBatchResponse(
      '--b1\r\nContent-Type: application/json; charset=utf-8\r\n\r\n{"error":{"code":"400","message":"Bad Request"}}\r\n--b1--',
      "multipart/mixed; boundary=b1"
    );
    expect(res.parts).toHaveLength(1);
    expect(res.parts[0].bodyRaw).toBe('{"error":{"code":"400","message":"Bad Request"}}');
    expect(res.parts[0].bodyJson).toEqual({ error: { code: "400", message: "Bad Request" } });
    expect(res.parts[0].headers).toEqual([
      { name: "Content-Type", value: "application/json; charset=utf-8" },
    ]);

    const built = buildBatchPayload([
      { method: "POST", url: "Orders", bodyRaw: "", bodyJson: { OrderID: 42 } },
      { method: "GET", url: "Orders\r\nX-Injected: evil", bodyRaw: "", bodyJson: null, contentId: "1\r\nX-Cid: evil" },
    ]);
    const reparsed = parseBatchRequest(built.body, built.contentType);
    expect(reparsed.parts[0].bodyJson).toEqual({ OrderID: 42 });
    expect(reparsed.parts[1].headers).toEqual([]);
    expect(reparsed.parts[1].bodyRaw).toBe("");
    expect(built.body).not.toContain("\nX-Injected:");
    expect(built.body).not.toContain("\nX-Cid:");
  });

  it("F5: buildODataUrl prevents deleted key resurrection, supports clearing & filterRaw sync, and parses OData v4 $filter constructs", () => {
    const p1 = parseODataUrl("https://host/svc/Orders?$top=10&$skip=0&$select=Id");
    const u1 = buildODataUrl({
      ...p1,
      queryParams: p1.queryParams.filter((q) => q.key !== "$top"),
      systemOptions: { ...p1.systemOptions, $skip: "20" },
    });
    expect(u1).toBe("https://host/svc/Orders?$skip=20&$select=Id");

    const p2 = parseODataUrl("https://host/svc/Orders?$top=10&$skip=0&$select=Id");
    p2.queryParams.splice(0, 1);
    const u2 = buildODataUrl({ ...p2, systemOptions: { ...p2.systemOptions } });
    expect(u2).toBe("https://host/svc/Orders?$skip=0&$select=Id");

    const p3 = parseODataUrl("https://host/svc/Orders?$top=10&$skip=5&$filter=Id eq 1");
    p3.systemOptions.$top = "";
    p3.systemOptions.$skip = undefined;
    p3.filterRaw = "Id eq 99";
    const u3 = buildODataUrl(p3);
    expect(u3).toBe("https://host/svc/Orders?$filter=Id%20eq%2099");

    // OData v4 $filter constructs: dotted types/enums, in(...), any/all lambdas, duration, right-assoc parens
    for (const expr of [
      "cast(Id, Edm.String) eq '1'",
      "Status in ('Open', 'Closed')",
      "Items/any(d: d/Quantity gt 5)",
      "Items/all(d: d/Ready eq true)",
      "Elapsed gt duration'P1D'",
      "Status eq Sales.Status'Open'",
    ]) {
      const ast = parseFilterExpression(expr);
      expect(ast).toBeTruthy();
      expect(() => parseFilterExpression(serializeFilterAst(ast))).not.toThrow();
    }

    const subAst = {
      type: "BinaryExpression",
      operator: "sub",
      left: { type: "Identifier", name: "a" },
      right: {
        type: "BinaryExpression",
        operator: "sub",
        left: { type: "Identifier", name: "b" },
        right: { type: "Identifier", name: "c" },
      },
    };
    expect(serializeFilterAst(subAst)).toBe("a sub (b sub c)");
  });

  it("F6: respects maxDepth: 0, strips cyclic metadata back-edges, and runs Myers LCS on large repeating diffs", () => {
    const cyc = { __metadata: { secret: 1 }, keep: 2 };
    cyc.self = cyc;

    const max0 = computeJsonDiff({ wrap: cyc }, { wrap: { a: 1 } }, { ignoreMetadata: true, maxDepth: 0 });
    expect(max0.entries).toHaveLength(1);
    expect(max0.entries[0].path).toBe("$");
    expect("__metadata" in max0.entries[0].before.wrap.self).toBe(false);

    const removedCyc = computeJsonDiff({ obj: cyc }, {}, { ignoreMetadata: true });
    expect("__metadata" in removedCyc.entries[0].before.self).toBe(false);

    const linesA = ["PREFIX_A", ...Array.from({ length: 600 }, (_, i) => `L_${i % 20}`), "SUFFIX_A"];
    const linesB = [
      "PREFIX_B",
      ...linesA.slice(1, 201),
      ...Array.from({ length: 70 }, (_, k) => `INS_${k % 10}`),
      ...linesA.slice(201, 601),
      "SUFFIX_B",
    ];
    const lineDiff = computeLineDiff(linesA.join("\n"), linesB.join("\n"));
    expect(lineDiff.stats).toEqual({ added: 72, removed: 2, unchanged: 600 });
  });

  it("F7: escapes double quotes for PowerShell 5.1 curl.exe and preserves raw OData single quotes on batch sub-request export", () => {
    const psSingle = toCurl(
      {
        method: "POST",
        url: "https://example.com/odata/Orders",
        requestHeaders: [{ name: "Content-Type", value: "application/json" }],
        requestBodyRaw: '{"name":"O\'Brien","active":true}',
      },
      { shell: "powershell" }
    );
    expect(psSingle).toContain("--data-raw");
    expect(psSingle).toContain("`n");
    expect(psSingle).toContain('\\`"name\\`": \\`"O\'Brien\\`"');
    expect(psSingle).toContain('\\`"active\\`": true');

    const psMulti = toCurl(
      {
        method: "POST",
        url: "https://example.com/odata/Orders",
        requestHeaders: [{ name: "Content-Type", value: "application/json" }],
        requestBodyRaw: '{\n  "name": "O\'Brien",\n  "var": "$HOME"\n}',
      },
      { shell: "powershell" }
    );
    expect(psMulti).toContain('\\`"name\\`": \\`"O\'Brien\\`"');
    expect(psMulti).toContain('\\`"`$HOME\\`"');

    const norm = normalizeRequest({
      url: "https://example.com/sap/opu/odata/svc/$batch",
      method: "POST",
      requestHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      requestBodyRaw:
        "--b1\r\nContent-Type: application/http\r\n\r\nGET Employees?$filter=LastName eq 'O''Brien' HTTP/1.1\r\n\r\n\r\n--b1--",
    });
    const subCurl = toCurl(norm.children[0]);
    const subFetch = toFetch(norm.children[0]);
    expect(subCurl).not.toContain("%27");
    expect(subFetch).toContain("https://example.com/sap/opu/odata/svc/Employees?$filter=LastName eq 'O''Brien'");
  });

  it("F8: resolves forward cross-schema Annotations & <String> labels, BaseType inheritance, exact entityType match, and bare service roots", () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
      <edmx:Edmx Version="4.0" xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
        <edmx:DataServices>
          <Schema Namespace="MyApp.Annotations" xmlns="http://docs.oasis-open.org/odata/ns/edm">
            <Annotations Target="MyApp.Model.Order/CustomerId">
              <Annotation Term="Common.Label" String="Customer ID"/>
            </Annotations>
            <Annotations Target="MyApp.Model.Order/Total">
              <Annotation Term="com.sap.vocabularies.Common.v1.Label"><String>Total Amount</String></Annotation>
            </Annotations>
            <EntityContainer Name="Main">
              <EntitySet Name="Items" EntityType="Ns2.Item"/>
              <EntitySet Name="Orders" EntityType="MyApp.Model.Order"/>
              <FunctionImport Name="GetOpen" Function="MyApp.Model.FetchOpen" EntitySet="Orders"/>
            </EntityContainer>
          </Schema>
          <Schema Namespace="MyApp.Model" xmlns="http://docs.oasis-open.org/odata/ns/edm">
            <EntityType Name="BaseEntity">
              <Key><PropertyRef Name="Id"/></Key>
              <Property Name="Id" Type="Edm.String"/>
            </EntityType>
            <EntityType Name="Order" BaseType="MyApp.Model.BaseEntity">
              <Property Name="CustomerId" Type="Edm.String"/>
              <Property Name="Total" Type="Edm.Decimal"/>
            </EntityType>
            <EntityType Name="Item">
              <Key><PropertyRef Name="WrongKey"/></Key>
              <Property Name="WrongKey" Type="Edm.String"/>
            </EntityType>
            <Function Name="FetchOpen"><ReturnType Type="Collection(MyApp.Model.Order)"/></Function>
          </Schema>
          <Schema Namespace="Ns2" xmlns="http://docs.oasis-open.org/odata/ns/edm">
            <EntityType Name="Item">
              <Key><PropertyRef Name="RightKey"/></Key>
              <Property Name="RightKey" Type="Edm.String"/>
            </EntityType>
          </Schema>
        </edmx:DataServices>
      </edmx:Edmx>`;

    const meta = parseEdmxMetadata(xml);
    expect(meta.ok).toBe(true);
    const order = meta.entityTypes.find((t) => t.name === "Order");
    expect(order.properties.find((p) => p.name === "CustomerId")?.label).toBe("Customer ID");
    expect(order.properties.find((p) => p.name === "Total")?.label).toBe("Total Amount");
    expect(meta.functionImports.find((f) => f.name === "GetOpen")?.returnType).toBe(
      "Collection(MyApp.Model.Order)"
    );

    expect(buildSampleQuery("Items", meta)).toBe("Items?$select=RightKey&$top=20");
    expect(buildSampleQuery("Orders", meta)).toBe("Orders?$select=Id,CustomerId,Total&$top=20");

    expect(inferServiceRoot("https://host/sap/opu/odata/sap/ZMY_SRV")).toBe(
      "https://host/sap/opu/odata/sap/ZMY_SRV"
    );
    expect(inferServiceRoot("https://host/sap/opu/odata4/sap/zsd/srvd/sap/zsd/0001")).toBe(
      "https://host/sap/opu/odata4/sap/zsd/srvd/sap/zsd/0001"
    );
    expect(inferServiceRoot("https://host/odata/v4/ServiceName")).toBe(
      "https://host/odata/v4/ServiceName"
    );
  });

  it("F4: prevents Pass 2 response stealing after Content-ID atomic changeset failure and preserves sequential GET order", () => {
    const reqBody = [
      "--b1",
      "Content-Type: multipart/mixed; boundary=cs1",
      "",
      "--cs1",
      "Content-Type: application/http",
      "Content-ID: 1",
      "",
      "POST A HTTP/1.1",
      "",
      '{"a":1}',
      "--cs1",
      "Content-Type: application/http",
      "Content-ID: 2",
      "",
      "POST B HTTP/1.1",
      "",
      '{"b":2}',
      "--cs1--",
      "--b1",
      "Content-Type: application/http",
      "",
      "GET C HTTP/1.1",
      "",
      "",
      "--b1--",
    ].join("\r\n");

    const resBody = [
      "--b1",
      "Content-Type: application/http",
      "Content-ID: 2",
      "",
      "HTTP/1.1 400 Bad Request",
      "",
      '{"err":"b"}',
      "--b1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 200 OK",
      "",
      '{"c":1}',
      "--b1--",
    ].join("\r\n");

    const norm = normalizeRequest({
      url: "https://host/svc/$batch",
      method: "POST",
      requestHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      responseHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      requestBodyRaw: reqBody,
      responseBodyRaw: resBody,
    });
    expect(norm.children.map((c) => `${c.method}:${c.status}`)).toEqual([
      "POST:400",
      "POST:400",
      "GET:200",
    ]);
    expect(norm.children[2].responseBodyJson).toEqual({ c: 1 });

    // Collapsed untagged changeset must not swap subsequent GET(/A) and GET(/B)
    const collapsedReq = [
      "--b1",
      "Content-Type: multipart/mixed; boundary=cs1",
      "",
      "--cs1",
      "Content-Type: application/http",
      "",
      "POST P1 HTTP/1.1",
      "",
      "{}",
      "--cs1",
      "Content-Type: application/http",
      "",
      "POST P2 HTTP/1.1",
      "",
      "{}",
      "--cs1--",
      "--b1",
      "Content-Type: application/http",
      "",
      "GET A HTTP/1.1",
      "",
      "",
      "--b1",
      "Content-Type: application/http",
      "",
      "GET B HTTP/1.1",
      "",
      "",
      "--b1--",
    ].join("\r\n");

    const collapsedRes = [
      "--b1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 400 Bad Request",
      "",
      '{"err":"cs"}',
      "--b1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 200 OK",
      "",
      '{"path":"A"}',
      "--b1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 200 OK",
      "",
      '{"path":"B"}',
      "--b1--",
    ].join("\r\n");

    const collapsedNorm = normalizeRequest({
      url: "https://host/svc/$batch",
      method: "POST",
      requestHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      responseHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      requestBodyRaw: collapsedReq,
      responseBodyRaw: collapsedRes,
    });
    expect(collapsedNorm.children.map((c) => c.status)).toEqual([400, 400, 200, 200]);
    expect(collapsedNorm.children[2].responseBodyJson).toEqual({ path: "A" });
    expect(collapsedNorm.children[3].responseBodyJson).toEqual({ path: "B" });
  });

  it("F4: sanitizes whitespace, control chars, quotes, and semicolons from buildBatchPayload boundaries for clean round-trip", () => {
    const built = buildBatchPayload(
      [{ method: "POST", url: "Orders", changesetId: "cs1\r\nX-CS: 1", bodyJson: { x: 1 } }],
      "b1\r\nX-B: 1; evil='1\"\\"
    );
    expect(built.boundary).not.toMatch(/[\s;"'\\]/);
    expect(built.contentType).toBe(`multipart/mixed; boundary=${built.boundary}`);
    const parsed = parseBatchRequest(built.body, built.contentType);
    expect(parsed.parts).toHaveLength(1);
    expect(parsed.parts[0].bodyJson).toEqual({ x: 1 });
    expect(parsed.parts[0].changesetId).not.toMatch(/[\s;"'\\]/);
  });

  it("F5: tracks initial metadata across double-cloned queryParams/systemOptions and supports in-place Literal.value edits", () => {
    const p = parseODataUrl("https://host/svc/Orders?$top=10&$skip=0&$select=Id");
    const cloned = {
      ...p,
      queryParams: p.queryParams.map((q) => ({ ...q })).filter((q) => q.key !== "$top"),
      systemOptions: { ...p.systemOptions, $skip: "20" },
    };
    expect(buildODataUrl(cloned)).toBe("https://host/svc/Orders?$skip=20&$select=Id");

    const emptied = {
      ...p,
      queryParams: [],
      systemOptions: { ...p.systemOptions },
    };
    expect(buildODataUrl(emptied)).toBe("https://host/svc/Orders");

    const pNum = parseODataUrl("https://host/svc/Orders?$filter=Id eq 1");
    pNum.filterAst.right.value = 42;
    expect(buildODataUrl(pNum)).toBe("https://host/svc/Orders?$filter=Id%20eq%2042");

    const decAst = parseFilterExpression("Amount eq 10.50m");
    expect(serializeFilterAst(decAst)).toBe("Amount eq 10.50m");
    decAst.right.value = 20.5;
    expect(serializeFilterAst(decAst)).toBe("Amount eq 20.5m");

    const typedAst = parseFilterExpression("Id eq guid'11111111-1111-1111-1111-111111111111'");
    typedAst.right.value = "22222222-2222-2222-2222-222222222222";
    expect(serializeFilterAst(typedAst)).toBe("Id eq guid'22222222-2222-2222-2222-222222222222'");
  });

  it("F7: handles PowerShell 5.1 compact JSON spaces/tabs/quotes, stdin fallback for non-JSON conflicts, and URL quote/path resolution", () => {
    const compactSpaceJson = toCurl(
      {
        method: "POST",
        url: "https://example.com/odata/Orders",
        requestHeaders: [
          { name: "Content-Type", value: "application/json" },
          { name: "X-Custom", value: 'say "hi" there' },
        ],
        requestBodyJson: {
          filter: "Name eq 'John Doe'",
          path: "C:\\temp\\",
          msg: 'say "hi"',
          tab: "x\ty",
        },
      },
      { shell: "powershell" }
    );
    expect(compactSpaceJson.startsWith("curl.exe ")).toBe(true);
    expect(compactSpaceJson).toContain("--data-raw");
    expect(compactSpaceJson).toContain("`n  \\`\"filter\\`\": \\`\"Name eq 'John Doe'\\`\"");
    expect(compactSpaceJson).toContain("X-Custom: say \\\"hi\\\" there");

    // JSON primitive / non-JSON string with unquoted-space parity conflict routes to UTF-8 stdin pipe
    const nonJsonConflict = toCurl(
      {
        method: "POST",
        url: "https://example.com/odata/Orders",
        requestHeaders: [{ name: "Content-Type", value: "application/x-www-form-urlencoded" }],
        requestBodyRaw: 'a=1&b="x y"&c=$HOME&d=João',
      },
      { shell: "powershell" }
    );
    expect(nonJsonConflict).toContain("$OutputEncoding = [System.Text.UTF8Encoding]::new($false);");
    expect(nonJsonConflict).toContain("--data-binary '@-'");
    expect(nonJsonConflict).toContain('\'a=1&b="x y"&c=$HOME&d=João\' | curl.exe');

    const jsonStringPrimitive = toCurl(
      {
        method: "POST",
        url: "https://example.com/odata/Orders",
        requestBodyRaw: '"hello world"',
      },
      { shell: "powershell" }
    );
    expect(jsonStringPrimitive).toContain("--data-binary '@-'");
    expect(jsonStringPrimitive).toContain("'\"hello world\"' | curl.exe");

    // deriveBaseFromResolved with %27 in resolvedUrl must not duplicate /Sub/Sub/
    const subCurl = toCurl({
      method: "GET",
      url: "Sub/Employees('O''Brien')?$filter=Name eq 'O''Brien'",
      resolvedUrl:
        "https://example.com/sap/opu/odata/svc/Sub/Employees(%27O%27%27Brien%27)?$filter=Name%20eq%20%27O%27%27Brien%27",
      serviceRoot: "",
    });
    expect(subCurl).toContain(
      "https://example.com/sap/opu/odata/svc/Sub/Employees('\\''O'\\'''\\''Brien'\\'')?$filter=Name eq '\\''O'\\'''\\''Brien'\\''"
    );
    expect(subCurl).not.toContain("/Sub/Sub/");

    // Absolute req.url with options.baseUrl preserves raw OData quotes instead of falling back to resolvedUrl
    const absWithBase = toCurl(
      {
        method: "GET",
        url: "https://old.example.com/svc/Orders?$filter=Name eq 'O''Brien'",
        resolvedUrl:
          "https://old.example.com/svc/Orders?$filter=Name%20eq%20%27O%27%27Brien%27",
      },
      { baseUrl: "https://new.example.com" }
    );
    expect(absWithBase).toContain("https://old.example.com/svc/Orders?$filter=Name eq ");
    expect(absWithBase).not.toContain("%27");
  });

  it("F4: scopes atomic changeset error checks to contiguous response groups when non-contiguous changesets reuse boundary names", () => {
    const reqBody = [
      "--b1",
      "Content-Type: multipart/mixed; boundary=cs1",
      "",
      "--cs1",
      "Content-Type: application/http",
      "",
      "POST A HTTP/1.1",
      "",
      '{"a":1}',
      "--cs1",
      "Content-Type: application/http",
      "",
      "POST B HTTP/1.1",
      "",
      '{"b":2}',
      "--cs1--",
      "--b1",
      "Content-Type: application/http",
      "",
      "GET X HTTP/1.1",
      "",
      "",
      "--b1",
      "Content-Type: multipart/mixed; boundary=cs1",
      "",
      "--cs1",
      "Content-Type: application/http",
      "",
      "POST C HTTP/1.1",
      "",
      '{"c":3}',
      "--cs1",
      "Content-Type: application/http",
      "",
      "POST D HTTP/1.1",
      "",
      '{"d":4}',
      "--cs1--",
      "--b1--",
    ].join("\r\n");

    const resBody = [
      "--b1",
      "Content-Type: multipart/mixed; boundary=cs1",
      "",
      "--cs1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 400 Bad Request",
      "",
      '{"err":"first_cs1"}',
      "--cs1--",
      "--b1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 200 OK",
      "",
      '{"x":1}',
      "--b1",
      "Content-Type: multipart/mixed; boundary=cs1",
      "",
      "--cs1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 201 Created",
      "",
      '{"id":"c"}',
      "--cs1",
      "Content-Type: application/http",
      "",
      "HTTP/1.1 201 Created",
      "",
      '{"id":"d"}',
      "--cs1--",
      "--b1--",
    ].join("\r\n");

    const norm = normalizeRequest({
      url: "https://host/svc/$batch",
      method: "POST",
      requestHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      responseHeaders: [{ name: "Content-Type", value: "multipart/mixed; boundary=b1" }],
      requestBodyRaw: reqBody,
      responseBodyRaw: resBody,
    });

    expect(norm.children.map((c) => c.status)).toEqual([400, 400, 200, 201, 201]);
    expect(norm.children[0].responseBodyJson).toEqual({ err: "first_cs1" });
    expect(norm.children[1].responseBodyJson).toEqual({ err: "first_cs1" });
    expect(norm.children[2].responseBodyJson).toEqual({ x: 1 });
    expect(norm.children[3].responseBodyJson).toEqual({ id: "c" });
    expect(norm.children[4].responseBodyJson).toEqual({ id: "d" });
  });

  it("F4: disambiguates buildBatchPayload changesetId when it collides with outer batch boundary directly or after sanitization", () => {
    const builtSanitized = buildBatchPayload(
      [
        { method: "POST", url: "Orders", changesetId: "b;1", bodyJson: { a: 1 } },
        { method: "GET", url: "Items" },
      ],
      "b;1"
    );
    expect(builtSanitized.boundary).toBe("b1");
    const parsedSanitized = parseBatchRequest(
      builtSanitized.body,
      builtSanitized.contentType
    );
    expect(parsedSanitized.parts).toHaveLength(2);
    expect(parsedSanitized.parts[0].bodyJson).toEqual({ a: 1 });
    expect(parsedSanitized.parts[0].changesetId).not.toBe(builtSanitized.boundary);
    expect(parsedSanitized.parts[1].method).toBe("GET");
    expect(parsedSanitized.parts[1].url).toBe("Items");

    const builtDirect = buildBatchPayload(
      [
        { method: "POST", url: "Orders", changesetId: "b1", bodyJson: { a: 1 } },
        { method: "POST", url: "Orders2", changesetId: "b1", bodyJson: { b: 2 } },
        { method: "POST", url: "Orders3", changesetId: "cs_b1", bodyJson: { c: 3 } },
        { method: "GET", url: "Items" },
      ],
      "b1"
    );
    const parsedDirect = parseBatchRequest(
      builtDirect.body,
      builtDirect.contentType
    );
    expect(parsedDirect.parts).toHaveLength(4);
    expect(parsedDirect.parts[0].changesetId).toBe(parsedDirect.parts[1].changesetId);
    expect(parsedDirect.parts[0].changesetId).not.toBe("b1");
    expect(parsedDirect.parts[2].changesetId).toBe("cs_b1");
    expect(parsedDirect.parts[0].changesetId).not.toBe(parsedDirect.parts[2].changesetId);
    expect(parsedDirect.parts[3].method).toBe("GET");
  });

  it("F7: resolves leading ../, ../../, and embedded ./ segments in deriveBaseFromResolved without duplicating path prefixes", () => {
    const fetchOneUp = toFetch({
      method: "GET",
      url: "../Sub/Items/Orders('O''Brien')?$filter=Id eq 1",
      resolvedUrl:
        "https://example.com/sap/opu/odata/Sub/Items/Orders(%27O%27%27Brien%27)?$filter=Id%20eq%201",
      serviceRoot: "",
    });
    expect(fetchOneUp).toContain(
      'fetch("https://example.com/sap/opu/odata/Sub/Items/Orders(\'O\'\'Brien\')?$filter=Id eq 1"'
    );
    expect(fetchOneUp).not.toContain("/Sub/Sub/");

    const fetchTwoUp = toFetch({
      method: "GET",
      url: "../../Sub/./Items/Orders('O''Brien')?$filter=Id eq 1",
      resolvedUrl:
        "https://example.com/sap/opu/odata/Sub/Items/Orders(%27O%27%27Brien%27)?$filter=Id%20eq%201",
      serviceRoot: "",
    });
    expect(fetchTwoUp).toContain(
      'fetch("https://example.com/sap/opu/odata/Sub/Items/Orders(\'O\'\'Brien\')?$filter=Id eq 1"'
    );
    expect(fetchTwoUp).not.toContain("/Sub/Sub/");

    const curlDotEmbedded = toCurl({
      method: "GET",
      url: "./Sub/./Orders('O''Brien')?$top=5",
      resolvedUrl:
        "https://example.com/sap/opu/odata/svc/Sub/Orders(%27O%27%27Brien%27)?$top=5",
      serviceRoot: "",
    });
    expect(curlDotEmbedded).toContain(
      "https://example.com/sap/opu/odata/svc/Sub/Orders('\\''O'\\'''\\''Brien'\\'')?$top=5"
    );
    expect(curlDotEmbedded).not.toContain("/Sub/Sub/");
  });
});
