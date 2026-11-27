const STATIC_ASSET_EXT_RE =
  /\.(?:js|mjs|cjs|css|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|html?|wasm|pdf|zip)$/i;

const ODATA_SYSTEM_QUERY_RE =
  /(?:^|&)(\$filter|\$select|\$expand|\$orderby|\$top|\$skip|\$count|\$inlinecount|\$format|\$search)=/i;

function getLocalName(node) {
  return node?.localName || (node?.nodeName ? node.nodeName.split(":").pop() : "");
}

function getChildrenByLocalName(parent, localName) {
  if (!parent || !parent.childNodes) return [];
  const out = [];
  for (let i = 0; i < parent.childNodes.length; i++) {
    const child = parent.childNodes[i];
    if (child.nodeType === 1 && getLocalName(child) === localName) {
      out.push(child);
    }
  }
  return out;
}

function getAllByLocalName(root, localName) {
  if (!root || !root.getElementsByTagName) return [];
  const all = root.getElementsByTagName("*");
  const out = [];
  for (let i = 0; i < all.length; i++) {
    if (getLocalName(all[i]) === localName) {
      out.push(all[i]);
    }
  }
  return out;
}

function getAttr(el, name) {
  if (!el || !el.attributes) return null;
  const direct = el.getAttribute(name);
  if (direct !== null) return direct;
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    if (attr.localName === name || attr.name === name) {
      return attr.value;
    }
  }
  return null;
}

function getSapAttr(el, localName) {
  if (!el || !el.attributes) return null;
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    const attrLocal = attr.localName || attr.name.split(":").pop();
    if (
      attr.name === `sap:${localName}` ||
      (attr.namespaceURI === "http://www.sap.com/Protocols/SAPData" &&
        attrLocal === localName)
    ) {
      return attr.value;
    }
  }
  return null;
}

function parseBoolAttr(val, defaultVal) {
  if (val == null || val === "") return defaultVal;
  return String(val).toLowerCase() === "true";
}

function parseIntAttr(val) {
  if (val == null || val === "") return null;
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) ? n : null;
}

function resolveTypeName(typeStr, aliasMap) {
  if (!typeStr) return "";
  const trimmed = String(typeStr).trim();
  const collMatch = trimmed.match(/^Collection\((.+)\)$/i);
  if (collMatch) {
    return `Collection(${resolveTypeName(collMatch[1], aliasMap)})`;
  }
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx > 0) {
    const prefix = trimmed.slice(0, dotIdx);
    const rest = trimmed.slice(dotIdx + 1);
    if (aliasMap.has(prefix)) {
      return `${aliasMap.get(prefix)}.${rest}`;
    }
  }
  return trimmed;
}

function shortTypeName(fullType) {
  if (!fullType) return "";
  const clean = String(fullType).replace(/^Collection\((.+)\)$/i, "$1");
  const idx = clean.lastIndexOf(".");
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function parsePropertyEl(propEl) {
  const name = getAttr(propEl, "Name") || "";
  const type = getAttr(propEl, "Type") || "Edm.String";
  const nullable = parseBoolAttr(getAttr(propEl, "Nullable"), true);
  const maxLength = parseIntAttr(getAttr(propEl, "MaxLength"));
  const precision = parseIntAttr(getAttr(propEl, "Precision"));
  const scale = parseIntAttr(getAttr(propEl, "Scale"));

  const prop = {
    name,
    type,
    nullable,
    maxLength,
    precision,
    scale,
  };

  const label = getSapAttr(propEl, "label");
  if (label !== null) prop.label = label;
  const creatable = getSapAttr(propEl, "creatable");
  if (creatable !== null) prop.creatable = parseBoolAttr(creatable, true);
  const updatable = getSapAttr(propEl, "updatable");
  if (updatable !== null) prop.updatable = parseBoolAttr(updatable, true);
  const filterable = getSapAttr(propEl, "filterable");
  if (filterable !== null) prop.filterable = parseBoolAttr(filterable, true);
  const sortable = getSapAttr(propEl, "sortable");
  if (sortable !== null) prop.sortable = parseBoolAttr(sortable, true);

  return prop;
}

function parseParameterEl(paramEl, aliasMap) {
  const rawType = getAttr(paramEl, "Type") || "Edm.String";
  const param = {
    name: getAttr(paramEl, "Name") || "",
    type: resolveTypeName(rawType, aliasMap),
  };
  const mode = getAttr(paramEl, "Mode");
  if (mode) param.mode = mode;
  const nullable = getAttr(paramEl, "Nullable");
  if (nullable !== null) param.nullable = parseBoolAttr(nullable, true);
  return param;
}

function emptyMetadataResult(error) {
  return {
    ok: false,
    version: null,
    namespace: "",
    namespaces: [],
    entitySets: [],
    entityTypes: [],
    complexTypes: [],
    associations: [],
    functionImports: [],
    error,
  };
}

export function parseEdmxMetadata(xmlString) {
  if (typeof xmlString !== "string" || !xmlString.trim()) {
    return emptyMetadataResult("Empty or invalid XML input");
  }
  if (typeof DOMParser === "undefined") {
    return emptyMetadataResult("DOMParser is not available in this environment");
  }

  let doc;
  try {
    const parser = new DOMParser();
    doc = parser.parseFromString(xmlString, "application/xml");
  } catch (err) {
    return emptyMetadataResult(err?.message || "Failed to parse XML");
  }

  const parserErrors = doc.getElementsByTagName("parsererror");
  const nsParserErrors = doc.getElementsByTagNameNS
    ? doc.getElementsByTagNameNS("*", "parsererror")
    : [];
  if (parserErrors.length > 0 || nsParserErrors.length > 0) {
    const errNode = parserErrors[0] || nsParserErrors[0];
    const msg =
      (errNode?.textContent || "").trim() || "Malformed XML document";
    return emptyMetadataResult(msg);
  }

  const edmxEls = getAllByLocalName(doc, "Edmx");
  const schemaEls = getAllByLocalName(doc, "Schema");
  if (edmxEls.length === 0 && schemaEls.length === 0) {
    return emptyMetadataResult("Document is not valid OData EDMX metadata");
  }

  const edmxEl = edmxEls[0] || null;
  const dataServicesEl = getAllByLocalName(doc, "DataServices")[0] || null;
  const edmxVersion = edmxEl ? getAttr(edmxEl, "Version") || "" : "";
  const dsVersion = dataServicesEl
    ? getAttr(dataServicesEl, "DataServiceVersion") || ""
    : "";

  const isV4 =
    edmxVersion.startsWith("4") ||
    dsVersion.startsWith("4") ||
    (edmxEl?.namespaceURI || "").includes("docs.oasis-open.org/odata/ns/") ||
    schemaEls.some((s) =>
      (s.namespaceURI || "").includes("docs.oasis-open.org/odata/ns/")
    );
  const version = isV4 ? "v4" : "v2";

  const aliasMap = new Map();
  const namespaces = [];
  for (const schemaEl of schemaEls) {
    const ns = getAttr(schemaEl, "Namespace") || "";
    const alias = getAttr(schemaEl, "Alias") || "";
    if (ns) namespaces.push(ns);
    if (ns && alias) aliasMap.set(alias, ns);
  }

  const associations = [];
  const associationMap = new Map();

  for (const schemaEl of schemaEls) {
    const ns = getAttr(schemaEl, "Namespace") || "";
    for (const assocEl of getChildrenByLocalName(schemaEl, "Association")) {
      const name = getAttr(assocEl, "Name") || "";
      const fullName = ns ? `${ns}.${name}` : name;
      const ends = getChildrenByLocalName(assocEl, "End").map((endEl) => ({
        type: resolveTypeName(getAttr(endEl, "Type") || "", aliasMap),
        multiplicity: getAttr(endEl, "Multiplicity") || "",
        role: getAttr(endEl, "Role") || "",
      }));
      const assoc = { name, fullName, namespace: ns, ends };
      associations.push(assoc);
      associationMap.set(fullName, assoc);
      if (name && !associationMap.has(name)) {
        associationMap.set(name, assoc);
      }
    }
  }

  const complexTypes = [];
  const entityTypes = [];
  const entityTypeMap = new Map();
  const entitySets = [];
  const functionImports = [];
  const v4OpsByFullName = new Map();

  for (const schemaEl of schemaEls) {
    const ns = getAttr(schemaEl, "Namespace") || "";

    for (const ctEl of getChildrenByLocalName(schemaEl, "ComplexType")) {
      const name = getAttr(ctEl, "Name") || "";
      const fullName = ns ? `${ns}.${name}` : name;
      const properties = getChildrenByLocalName(ctEl, "Property").map((p) => {
        const parsed = parsePropertyEl(p);
        return { ...parsed, type: resolveTypeName(parsed.type, aliasMap) };
      });
      complexTypes.push({ name, fullName, namespace: ns, properties });
    }

    for (const etEl of getChildrenByLocalName(schemaEl, "EntityType")) {
      const name = getAttr(etEl, "Name") || "";
      const fullName = ns ? `${ns}.${name}` : name;
      const baseTypeRaw = getAttr(etEl, "BaseType");
      const baseType = baseTypeRaw
        ? resolveTypeName(baseTypeRaw, aliasMap)
        : null;

      const keys = [];
      for (const keyEl of getChildrenByLocalName(etEl, "Key")) {
        for (const refEl of getChildrenByLocalName(keyEl, "PropertyRef")) {
          const refName = getAttr(refEl, "Name");
          if (refName) keys.push(refName);
        }
      }

      const properties = getChildrenByLocalName(etEl, "Property").map((p) => {
        const parsed = parsePropertyEl(p);
        return { ...parsed, type: resolveTypeName(parsed.type, aliasMap) };
      });

      const navigationProperties = getChildrenByLocalName(
        etEl,
        "NavigationProperty"
      ).map((navEl) => {
        const navName = getAttr(navEl, "Name") || "";
        const rawType = getAttr(navEl, "Type");
        const relationshipRaw = getAttr(navEl, "Relationship");
        const fromRole = getAttr(navEl, "FromRole");
        const toRole = getAttr(navEl, "ToRole");
        const partner = getAttr(navEl, "Partner");

        let isCollection = false;
        let targetType = null;

        if (rawType) {
          const resolvedType = resolveTypeName(rawType, aliasMap);
          const collMatch = resolvedType.match(/^Collection\((.+)\)$/i);
          if (collMatch) {
            isCollection = true;
            targetType = collMatch[1];
          } else {
            targetType = resolvedType;
          }
        } else if (relationshipRaw) {
          const resolvedRel = resolveTypeName(relationshipRaw, aliasMap);
          const assoc = associationMap.get(resolvedRel);
          if (assoc) {
            const targetEnd =
              assoc.ends.find((e) => e.role === toRole) ||
              assoc.ends.find((e) => e.role !== fromRole) ||
              null;
            if (targetEnd) {
              targetType = targetEnd.type || null;
              isCollection = targetEnd.multiplicity === "*";
            }
          }
        }

        const nav = {
          name: navName,
          isCollection,
          targetType,
        };
        if (rawType) nav.type = resolveTypeName(rawType, aliasMap);
        if (relationshipRaw) {
          nav.relationship = resolveTypeName(relationshipRaw, aliasMap);
        }
        if (fromRole) nav.fromRole = fromRole;
        if (toRole) nav.toRole = toRole;
        if (partner) nav.partner = partner;
        return nav;
      });

      const et = {
        name,
        fullName,
        namespace: ns,
        baseType,
        keys,
        properties,
        navigationProperties,
      };
      entityTypes.push(et);
      entityTypeMap.set(fullName, et);
      if (name && !entityTypeMap.has(name)) {
        entityTypeMap.set(name, et);
      }
    }

    for (const kind of ["Function", "Action"]) {
      for (const opEl of getChildrenByLocalName(schemaEl, kind)) {
        const name = getAttr(opEl, "Name") || "";
        const fullName = ns ? `${ns}.${name}` : name;
        const isBound = parseBoolAttr(getAttr(opEl, "IsBound"), false);
        const returnTypeEl = getChildrenByLocalName(opEl, "ReturnType")[0];
        const rawRet = returnTypeEl ? getAttr(returnTypeEl, "Type") : null;
        const returnType = rawRet ? resolveTypeName(rawRet, aliasMap) : null;
        const parameters = getChildrenByLocalName(opEl, "Parameter").map((p) =>
          parseParameterEl(p, aliasMap)
        );
        const opObj = {
          name,
          kind,
          returnType,
          entitySet: getAttr(opEl, "EntitySetPath") || null,
          isBound,
          parameters,
        };
        v4OpsByFullName.set(fullName, opObj);
        functionImports.push(opObj);
      }
    }
  }

  // Pass 4: EntityContainer (EntitySet, FunctionImport, ActionImport) and Annotations across all schemas
  for (const schemaEl of schemaEls) {
    for (const containerEl of getChildrenByLocalName(schemaEl, "EntityContainer")) {
      const containerName = getAttr(containerEl, "Name") || "";

      for (const esEl of getChildrenByLocalName(containerEl, "EntitySet")) {
        const name = getAttr(esEl, "Name") || "";
        const rawEt = getAttr(esEl, "EntityType") || "";
        const entityType = resolveTypeName(rawEt, aliasMap);
        const navBindings = getChildrenByLocalName(
          esEl,
          "NavigationPropertyBinding"
        ).map((bEl) => ({
          path: getAttr(bEl, "Path") || "",
          target: getAttr(bEl, "Target") || "",
        }));

        const es = {
          name,
          entityType,
          entityTypeName: shortTypeName(entityType),
          entityContainer: containerName,
        };
        const creatable = getSapAttr(esEl, "creatable");
        if (creatable !== null) es.creatable = parseBoolAttr(creatable, true);
        const updatable = getSapAttr(esEl, "updatable");
        if (updatable !== null) es.updatable = parseBoolAttr(updatable, true);
        const deletable = getSapAttr(esEl, "deletable");
        if (deletable !== null) es.deletable = parseBoolAttr(deletable, true);
        const searchable = getSapAttr(esEl, "searchable");
        if (searchable !== null) es.searchable = parseBoolAttr(searchable, false);
        if (navBindings.length > 0) {
          es.navigationPropertyBindings = navBindings;
        }
        entitySets.push(es);
      }

      for (const fiEl of getChildrenByLocalName(containerEl, "FunctionImport")) {
        const name = getAttr(fiEl, "Name") || "";
        const httpMethod =
          getAttr(fiEl, "HttpMethod") ||
          getSapAttr(fiEl, "HttpMethod") ||
          undefined;
        const rawRet = getAttr(fiEl, "ReturnType");
        const fnRef = getAttr(fiEl, "Function");
        const linkedOp = fnRef
          ? v4OpsByFullName.get(resolveTypeName(fnRef, aliasMap))
          : null;
        const parameters = getChildrenByLocalName(fiEl, "Parameter").map((p) =>
          parseParameterEl(p, aliasMap)
        );
        const fi = {
          name,
          kind: "FunctionImport",
          returnType: rawRet
            ? resolveTypeName(rawRet, aliasMap)
            : linkedOp?.returnType ?? null,
          entitySet: getAttr(fiEl, "EntitySet") || linkedOp?.entitySet || null,
          parameters: parameters.length > 0 ? parameters : linkedOp?.parameters || [],
        };
        if (httpMethod) fi.httpMethod = httpMethod.toUpperCase();
        functionImports.push(fi);
      }

      for (const aiEl of getChildrenByLocalName(containerEl, "ActionImport")) {
        const name = getAttr(aiEl, "Name") || "";
        const actRef = getAttr(aiEl, "Action");
        const linkedOp = actRef
          ? v4OpsByFullName.get(resolveTypeName(actRef, aliasMap))
          : null;
        functionImports.push({
          name,
          kind: "ActionImport",
          httpMethod: "POST",
          returnType: linkedOp?.returnType ?? null,
          entitySet: getAttr(aiEl, "EntitySet") || linkedOp?.entitySet || null,
          parameters: linkedOp?.parameters || [],
        });
      }
    }

    // V4 Vocabulary Annotations (e.g. Common.Label)
    for (const annsEl of getChildrenByLocalName(schemaEl, "Annotations")) {
      const target = resolveTypeName(getAttr(annsEl, "Target") || "", aliasMap);
      const slashIdx = target.indexOf("/");
      if (slashIdx <= 0) continue;
      const typeName = target.slice(0, slashIdx);
      const propName = target.slice(slashIdx + 1);
      const et = entityTypeMap.get(typeName);
      if (!et) continue;
      const prop = et.properties.find((p) => p.name === propName);
      if (!prop) continue;

      for (const annEl of getChildrenByLocalName(annsEl, "Annotation")) {
        const term = getAttr(annEl, "Term") || "";
        if (term === "Common.Label" || term.endsWith(".Label")) {
          let labelVal = getAttr(annEl, "String");
          if (labelVal == null) {
            const strChild = getChildrenByLocalName(annEl, "String")[0];
            if (strChild) {
              labelVal = (strChild.textContent || "").trim();
            }
          }
          if (labelVal != null && prop.label === undefined) {
            prop.label = labelVal;
          }
        }
      }
    }
  }

  return {
    ok: true,
    version,
    namespace: namespaces[0] || "",
    namespaces,
    entitySets,
    entityTypes,
    complexTypes,
    associations,
    functionImports,
  };
}

export function inferServiceRoot(url) {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const withoutHash = trimmed.split("#")[0];
  const qIdx = withoutHash.indexOf("?");
  const queryPart = qIdx >= 0 ? withoutHash.slice(qIdx + 1) : "";
  const cleanPathUrl = (qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash).replace(
    /\/+$/,
    ""
  );
  if (!cleanPathUrl) return null;

  if (/\/\$batch$/i.test(cleanPathUrl)) {
    const prefix = cleanPathUrl.slice(0, -"/$batch".length);
    return prefix || null;
  }
  if (/\/\$metadata$/i.test(cleanPathUrl)) {
    const prefix = cleanPathUrl.slice(0, -"/$metadata".length);
    return prefix || null;
  }

  const hasSpecialSuffix = /\/\$(?:value|count|ref)$/i.test(cleanPathUrl);
  const withoutSpecial = cleanPathUrl.replace(/\/\$(?:value|count|ref)$/i, "");

  if (
    !hasSpecialSuffix &&
    (STATIC_ASSET_EXT_RE.test(withoutSpecial) || /\.json$/i.test(withoutSpecial))
  ) {
    return null;
  }

  let origin = "";
  let pathOnly = withoutSpecial;
  const schemeMatch = withoutSpecial.match(/^([a-zA-Z][a-zA-Z\d+\-.]*:\/\/[^/]+)(.*)$/);
  if (schemeMatch) {
    origin = schemeMatch[1];
    pathOnly = schemeMatch[2] || "/";
  }

  const lowerPath = pathOnly.toLowerCase();
  const hasODataPathMarker =
    lowerPath.includes("/sap/opu/odata/") ||
    lowerPath.includes("/sap/opu/odata4/") ||
    lowerPath.includes("/odata/") ||
    lowerPath.includes("/odata4/") ||
    lowerPath.includes(".svc/") ||
    lowerPath.endsWith(".svc");
  const hasKeyPredicate = /\([^)]*\)/.test(pathOnly);
  const hasODataQuery = ODATA_SYSTEM_QUERY_RE.test(queryPart);

  if (
    !hasSpecialSuffix &&
    !hasODataPathMarker &&
    !hasKeyPredicate &&
    !hasODataQuery
  ) {
    return null;
  }

  const segments = pathOnly.split("/").filter(Boolean);
  if (segments.length === 0) return origin || null;

  const keyIdx = segments.findIndex((seg) => seg.includes("("));
  if (keyIdx >= 0) {
    const kept = segments.slice(0, keyIdx);
    const joined = kept.length > 0 ? `/${kept.join("/")}` : "";
    const out = origin ? `${origin}${joined}` : joined;
    return out || null;
  }

  if (lowerPath.includes("/sap/opu/odata4/")) {
    const versionIdx = segments.findIndex((seg) => /^\d{4}$/.test(seg));
    if (versionIdx >= 0 && versionIdx <= segments.length - 1) {
      const kept = segments.slice(0, versionIdx + 1);
      const joined = `/${kept.join("/")}`;
      return origin ? `${origin}${joined}` : joined;
    }
  }

  const svcIdx = segments.findIndex((seg) => /\.svc$/i.test(seg));
  if (svcIdx >= 0) {
    const kept = segments.slice(0, svcIdx + 1);
    const joined = `/${kept.join("/")}`;
    return origin ? `${origin}${joined}` : joined;
  }

  const sapOdataIdx = segments.findIndex(
    (seg, idx) =>
      seg.toLowerCase() === "odata" &&
      idx >= 2 &&
      segments[idx - 2].toLowerCase() === "sap" &&
      segments[idx - 1].toLowerCase() === "opu"
  );
  if (sapOdataIdx >= 0 && segments.length >= sapOdataIdx + 3) {
    const kept = segments.slice(0, sapOdataIdx + 3);
    const joined = `/${kept.join("/")}`;
    return origin ? `${origin}${joined}` : joined;
  }

  const odataIdx = segments.findIndex((seg) => /^odata4?$/i.test(seg));
  if (odataIdx >= 0) {
    const after = segments[odataIdx + 1] || "";
    if (/^v\d+(?:\.\d+)?$/i.test(after)) {
      if (segments.length >= odataIdx + 3) {
        const kept = segments.slice(0, odataIdx + 3);
        const joined = `/${kept.join("/")}`;
        return origin ? `${origin}${joined}` : joined;
      }
    } else if (segments.length === odataIdx + 2 && !hasSpecialSuffix) {
      const joined = `/${segments.join("/")}`;
      return origin ? `${origin}${joined}` : joined;
    }
  }

  if (!lowerPath.endsWith(".svc")) {
    segments.pop();
  }
  const joined = segments.length > 0 ? `/${segments.join("/")}` : "";
  const out = origin ? `${origin}${joined}` : joined;
  return out || null;
}

function findEntityTypeByName(entityTypes, fullOrShortName) {
  if (!fullOrShortName) return null;
  return (
    entityTypes.find((et) => et.fullName === fullOrShortName) ||
    entityTypes.find(
      (et) => et.name === shortTypeName(fullOrShortName) || et.name === fullOrShortName
    ) ||
    null
  );
}

function resolveEffectiveTypeMembers(entityType, entityTypes) {
  if (!entityType) {
    return { keys: [], properties: [], navigationProperties: [] };
  }

  const chain = [];
  const visited = new Set();
  let cur = entityType;
  while (cur && !visited.has(cur)) {
    visited.add(cur);
    chain.push(cur);
    cur = cur.baseType ? findEntityTypeByName(entityTypes, cur.baseType) : null;
  }
  chain.reverse(); // root ancestor -> derived

  const keySet = new Set();
  const propMap = new Map();
  const navMap = new Map();

  for (const et of chain) {
    for (const k of et.keys || []) {
      keySet.add(k);
    }
    for (const p of et.properties || []) {
      propMap.set(p.name, p);
    }
    for (const n of et.navigationProperties || []) {
      navMap.set(n.name, n);
    }
  }

  return {
    keys: Array.from(keySet),
    properties: Array.from(propMap.values()),
    navigationProperties: Array.from(navMap.values()),
  };
}

export function buildSampleQuery(entitySet, metadata, options = {}) {
  const setName =
    typeof entitySet === "string"
      ? entitySet.trim()
      : String(entitySet?.name ?? "").trim();

  if (!setName) return "";

  const entitySets = Array.isArray(metadata?.entitySets)
    ? metadata.entitySets
    : [];
  const entityTypes = Array.isArray(metadata?.entityTypes)
    ? metadata.entityTypes
    : [];

  const matchedSet =
    typeof entitySet === "object" && entitySet !== null
      ? entitySet
      : entitySets.find((es) => es.name === setName) || null;

  let matchedType = null;
  if (matchedSet) {
    matchedType =
      entityTypes.find((et) => et.fullName === matchedSet.entityType) ||
      entityTypes.find(
        (et) =>
          et.name === matchedSet.entityTypeName ||
          et.name === matchedSet.entityType
      ) ||
      null;
  }

  const effectiveMembers = resolveEffectiveTypeMembers(matchedType, entityTypes);
  const params = [];

  if (Array.isArray(options.select) && options.select.length > 0) {
    params.push(`$select=${options.select.join(",")}`);
  } else if (options.select !== false && effectiveMembers.properties.length > 0) {
    const keys = new Set(effectiveMembers.keys);
    const orderedProps = [
      ...effectiveMembers.properties.filter((p) => keys.has(p.name)),
      ...effectiveMembers.properties.filter((p) => !keys.has(p.name)),
    ];
    const picked = orderedProps.slice(0, 5).map((p) => p.name);
    if (picked.length > 0) {
      params.push(`$select=${picked.join(",")}`);
    }
  }

  if (Array.isArray(options.expand) && options.expand.length > 0) {
    params.push(`$expand=${options.expand.join(",")}`);
  } else if (
    options.expand === true &&
    effectiveMembers.navigationProperties.length > 0
  ) {
    params.push(`$expand=${effectiveMembers.navigationProperties[0].name}`);
  }

  if (typeof options.filter === "string" && options.filter.trim()) {
    params.push(`$filter=${options.filter.trim()}`);
  }

  if (typeof options.orderby === "string" && options.orderby.trim()) {
    params.push(`$orderby=${options.orderby.trim()}`);
  }

  if (options.top !== false) {
    const topVal =
      typeof options.top === "number" && Number.isFinite(options.top)
        ? options.top
        : 20;
    params.push(`$top=${topVal}`);
  }

  if (typeof options.skip === "number" && Number.isFinite(options.skip)) {
    params.push(`$skip=${options.skip}`);
  }

  if (options.count) {
    params.push(metadata?.version === "v4" ? "$count=true" : "$inlinecount=allpages");
  }

  if (typeof options.format === "string" && options.format.trim()) {
    params.push(`$format=${options.format.trim()}`);
  }

  const query = params.length > 0 ? `${setName}?${params.join("&")}` : setName;
  if (typeof options.serviceRoot === "string" && options.serviceRoot.trim()) {
    const cleanRoot = options.serviceRoot.trim().replace(/\/+$/, "");
    return `${cleanRoot}/${query}`;
  }
  return query;
}
