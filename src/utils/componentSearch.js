const MAX_MODEL_WALK_DEPTH = 50;
const DEFAULT_SEARCH_LIMIT = 500;

export function normalizeModelName(name) {
  if (name === null || name === undefined) return "";
  const trimmed = String(name).trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower === "(default)" || lower === "default" || lower === "undefined") {
    return "";
  }
  return trimmed;
}

export function normalizeModelPath(path) {
  if (path === null || path === undefined) return "";
  let s = String(path).trim();
  if (!s) return "";
  s = s.replace(/\/+/g, "/");
  if (!s.startsWith("/")) {
    s = "/" + s;
  }
  if (s.length > 1 && s.endsWith("/")) {
    s = s.slice(0, -1);
  }
  return s;
}

export function stripODataKeys(path) {
  if (!path) return "";
  return String(path)
    .replace(/\([^)]*\)/g, "")
    .replace(/\/+/g, "/");
}

function joinContextAndPath(contextPath, rawPath) {
  if (!rawPath || rawPath === "N/A") {
    return contextPath ? String(contextPath) : "";
  }
  const p = String(rawPath);
  if (p.startsWith("/")) return p;
  if (contextPath) {
    return `${String(contextPath).replace(/\/$/, "")}/${p}`;
  }
  return p;
}

export function resolveBindingPaths(binding) {
  if (!binding || typeof binding !== "object") return [];
  const out = [];
  const seen = new Set();

  const addCandidate = (raw) => {
    if (!raw || raw === "N/A") return;
    const norm = normalizeModelPath(raw);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  };

  if (Array.isArray(binding.parts) && binding.parts.length > 0) {
    for (const part of binding.parts) {
      if (!part) continue;
      if (part.resolvedPath) addCandidate(part.resolvedPath);
      if (part.contextPath || part.path) {
        addCandidate(joinContextAndPath(part.contextPath, part.path));
      }
      if (part.path && (!part.contextPath || String(part.path).trim().startsWith("/"))) {
        addCandidate(part.path);
      }
    }
  } else {
    if (binding.resolvedPath) {
      if (String(binding.resolvedPath).includes(", ")) {
        String(binding.resolvedPath)
          .split(",")
          .forEach((p) => addCandidate(p.trim()));
      } else {
        addCandidate(binding.resolvedPath);
      }
    }
    if (binding.contextPath || binding.path) {
      if (binding.path && String(binding.path).includes(", ")) {
        String(binding.path)
          .split(",")
          .forEach((p) => addCandidate(joinContextAndPath(binding.contextPath, p.trim())));
      } else {
        addCandidate(joinContextAndPath(binding.contextPath, binding.path));
      }
    }
  }

  return out;
}

function valueToSearchText(val) {
  if (val === null || val === undefined) return "";
  if (typeof val === "object") {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

function extractPropertiesEntries(properties) {
  const entries = [];
  if (!properties) return entries;
  if (Array.isArray(properties)) {
    for (const item of properties) {
      if (!item || typeof item !== "object") continue;
      entries.push({
        name: item.name != null ? String(item.name) : "",
        value: item.value,
      });
    }
  } else if (typeof properties === "object") {
    for (const [k, v] of Object.entries(properties)) {
      const val =
        v && typeof v === "object" && Object.prototype.hasOwnProperty.call(v, "value")
          ? v.value
          : v;
      entries.push({ name: k, value: val });
    }
  }
  return entries;
}

function matchPathText(candidateStrings, qLower, qStripped) {
  for (const cand of candidateStrings) {
    if (!cand || cand === "N/A") continue;
    const lower = String(cand).toLowerCase();
    if (lower.includes(qLower)) return true;
    const stripped = stripODataKeys(lower);
    if (stripped.includes(qLower) || (qStripped && stripped.includes(qStripped))) {
      return true;
    }
  }
  return false;
}

export function searchControls(tree, query, mode = "all") {
  const validMode = mode === "value" || mode === "model" ? mode : "all";
  const trimmed = String(query ?? "").trim();
  const safeTree = Array.isArray(tree) ? tree : [];

  if (!trimmed) {
    return {
      matchingIds: new Set(),
      expandedIds: new Set(),
      filteredTree: safeTree,
      matchReasons: new Map(),
    };
  }

  const gtIdx = trimmed.indexOf(">");
  const hasModelSyntax = gtIdx !== -1;
  const qModelRaw = hasModelSyntax ? trimmed.slice(0, gtIdx).trim() : "";
  const qModelNorm = hasModelSyntax ? normalizeModelName(qModelRaw).toLowerCase() : "";
  const qPathRaw = hasModelSyntax ? trimmed.slice(gtIdx + 1).trim() : trimmed;
  const qLower = qPathRaw.toLowerCase();
  const qStripped = stripODataKeys(qLower);

  const matchingIds = new Set();
  const expandedIds = new Set();
  const matchReasons = new Map();

  function evaluateNode(node) {
    if (!node || typeof node !== "object") return false;
    const reasons = new Set();

    if (!hasModelSyntax) {
      if (validMode === "all") {
        if (node.id && String(node.id).toLowerCase().includes(qLower)) {
          reasons.add("id");
        }
        if (node.name && String(node.name).toLowerCase().includes(qLower)) {
          reasons.add("name");
        }
      }

      if (validMode === "all" || validMode === "value") {
        if (node.value != null && valueToSearchText(node.value).toLowerCase().includes(qLower)) {
          reasons.add("value");
        }
        for (const prop of extractPropertiesEntries(node.properties)) {
          if (
            validMode === "all" &&
            prop.name &&
            prop.name.toLowerCase().includes(qLower)
          ) {
            reasons.add("property");
          }
          if (
            prop.value !== undefined &&
            prop.value !== null &&
            valueToSearchText(prop.value).toLowerCase().includes(qLower)
          ) {
            reasons.add("property-value");
          }
        }
      } else if (validMode === "all") {
        // unreachable, kept explicit
      }
    }

    const bindings = Array.isArray(node.bindings) ? node.bindings : [];
    for (const binding of bindings) {
      if (!binding || typeof binding !== "object") continue;

      if (!hasModelSyntax) {
        if (validMode === "all" && binding.property) {
          if (String(binding.property).toLowerCase().includes(qLower)) {
            reasons.add("binding-property");
          }
        }
        if (validMode === "all" || validMode === "value") {
          if (
            binding.value !== undefined &&
            binding.value !== null &&
            valueToSearchText(binding.value).toLowerCase().includes(qLower)
          ) {
            reasons.add("binding-value");
          }
          if (Array.isArray(binding.parts)) {
            for (const part of binding.parts) {
              if (
                part &&
                part.value !== undefined &&
                part.value !== null &&
                valueToSearchText(part.value).toLowerCase().includes(qLower)
              ) {
                reasons.add("binding-value");
              }
            }
          }
        }
      }

      if (validMode === "all" || validMode === "model") {
        const candidates =
          Array.isArray(binding.parts) && binding.parts.length > 0
            ? binding.parts
            : [binding];

        for (const cand of candidates) {
          if (!cand) continue;
          const candModelRaw = cand.model !== undefined ? cand.model : binding.model;
          const candModelNorm = normalizeModelName(candModelRaw).toLowerCase();
          const pathStrings = [
            cand.resolvedPath,
            joinContextAndPath(cand.contextPath, cand.path),
            cand.path,
            cand.contextPath,
          ].filter(Boolean);

          if (hasModelSyntax) {
            const modelMatched =
              qModelRaw === "*"
                ? true
                : qModelNorm === ""
                ? candModelNorm === ""
                : candModelNorm === qModelNorm || candModelNorm.includes(qModelNorm);

            if (modelMatched) {
              if (!qLower || matchPathText(pathStrings, qLower, qStripped)) {
                reasons.add("binding-model");
                if (qLower) reasons.add("binding-path");
              }
            }
          } else {
            if (
              (candModelRaw && String(candModelRaw).toLowerCase().includes(qLower)) ||
              ((qLower === "default" || qLower === "(default)") && candModelNorm === "")
            ) {
              reasons.add("binding-model");
            }
            if (matchPathText(pathStrings, qLower, qStripped)) {
              reasons.add("binding-path");
            }
          }
        }
      }
    }

    if (reasons.size > 0 && node.id) {
      matchingIds.add(node.id);
      matchReasons.set(node.id, Array.from(reasons));
      return true;
    }
    return false;
  }

  function filterNodes(nodes) {
    const result = [];
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const selfMatch = evaluateNode(node);
      const children = Array.isArray(node.content) ? filterNodes(node.content) : [];
      if (children.length > 0 && node.id) {
        expandedIds.add(node.id);
      }
      if (selfMatch || children.length > 0) {
        result.push({
          ...node,
          content: children,
        });
      }
    }
    return result;
  }

  const filteredTree = filterNodes(safeTree);
  return {
    matchingIds,
    expandedIds,
    filteredTree,
    matchReasons,
  };
}

export function searchComponentTree(tree, queryOrOptions = {}, maybeMode = "all") {
  const safeTree = Array.isArray(tree) ? tree : [];
  let query = "";
  let mode = maybeMode;
  if (typeof queryOrOptions === "string") {
    query = queryOrOptions;
  } else if (queryOrOptions && typeof queryOrOptions === "object") {
    query = queryOrOptions.query ?? "";
    if (queryOrOptions.mode !== undefined) {
      mode = queryOrOptions.mode;
    }
  }

  const trimmed = String(query ?? "").trim();
  const flatNodes = [];
  function collectAll(nodes) {
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      flatNodes.push(node);
      if (Array.isArray(node.content) && node.content.length > 0) {
        collectAll(node.content);
      }
    }
  }
  collectAll(safeTree);

  if (!trimmed) {
    return flatNodes;
  }

  const { matchingIds } = searchControls(safeTree, trimmed, mode);
  return flatNodes.filter((node) => node.id && matchingIds.has(node.id));
}

export function findControlsByModelPath(tree, modelName, path) {
  const safeTree = Array.isArray(tree) ? tree : [];
  const isWildcardModel = modelName === "*";
  const targetModel = isWildcardModel ? "*" : normalizeModelName(modelName).toLowerCase();
  const targetPath = normalizeModelPath(path);
  if (!targetPath) return [];

  const targetHasKeys = /\([^)]*\)/.test(targetPath);
  const targetStripped = stripODataKeys(targetPath);
  const targetWithoutLeadingSlash = targetPath.slice(1);
  const results = [];

  function doesCandidateMatchPath(cand, candPathRaw) {
    const normCand = normalizeModelPath(candPathRaw);
    if (!normCand) return false;
    if (normCand === targetPath) return true;
    if (targetPath !== "/" && normCand.startsWith(targetPath + "/")) return true;
    if (
      !cand.contextPath &&
      cand.path &&
      !String(cand.path).startsWith("/")
    ) {
      const bareCand = normCand.startsWith("/") ? normCand.slice(1) : normCand;
      if (
        bareCand &&
        (targetPath.endsWith("/" + bareCand) || targetWithoutLeadingSlash === bareCand)
      ) {
        return true;
      }
    }
    if (!targetHasKeys && stripODataKeys(normCand) === targetStripped) {
      return true;
    }
    return false;
  }

  function visit(nodes) {
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const bindings = Array.isArray(node.bindings) ? node.bindings : [];
      const matchedBindings = [];
      const matchedPaths = new Set();

      for (const binding of bindings) {
        if (!binding || typeof binding !== "object") continue;
        const candidates =
          Array.isArray(binding.parts) && binding.parts.length > 0
            ? binding.parts
            : [binding];
        let bindingMatched = false;

        for (const cand of candidates) {
          if (!cand) continue;
          const candModel = normalizeModelName(
            cand.model !== undefined ? cand.model : binding.model
          ).toLowerCase();

          if (!isWildcardModel && candModel !== targetModel) {
            continue;
          }

          const candPaths = resolveBindingPaths(cand);
          for (const cp of candPaths) {
            if (doesCandidateMatchPath(cand, cp)) {
              bindingMatched = true;
              matchedPaths.add(cp);
            }
          }
        }

        if (bindingMatched) {
          matchedBindings.push(binding);
        }
      }

      if (matchedBindings.length > 0) {
        results.push({
          control: node,
          bindings: matchedBindings,
          model: isWildcardModel ? "*" : normalizeModelName(modelName) || "(Default)",
          resolvedPaths: Array.from(matchedPaths),
        });
      }

      if (Array.isArray(node.content) && node.content.length > 0) {
        visit(node.content);
      }
    }
  }

  visit(safeTree);
  return results;
}

export function searchModelData(models, query, options = {}) {
  const safeModels = Array.isArray(models) ? models : [];
  const trimmed = String(query ?? "").trim();
  if (!trimmed) return [];

  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : DEFAULT_SEARCH_LIMIT;
  const gtIdx = trimmed.indexOf(">");
  const hasModelSyntax = gtIdx !== -1;
  const qModelRaw = hasModelSyntax ? trimmed.slice(0, gtIdx).trim() : "";
  const qModelNorm = hasModelSyntax ? normalizeModelName(qModelRaw).toLowerCase() : "";
  const qTerm = (hasModelSyntax ? trimmed.slice(gtIdx + 1).trim() : trimmed).toLowerCase();

  const hits = [];

  for (const model of safeModels) {
    if (!model || typeof model !== "object") continue;
    if (hits.length >= limit) break;

    const modelDisplayName = model.name || "(Default)";
    const modelNorm = normalizeModelName(modelDisplayName).toLowerCase();

    if (hasModelSyntax && qModelRaw !== "*") {
      const modelMatch =
        qModelNorm === ""
          ? modelNorm === ""
          : modelNorm === qModelNorm || modelNorm.includes(qModelNorm);
      if (!modelMatch) continue;
    }

    if (!hasModelSyntax && modelDisplayName.toLowerCase().includes(qTerm)) {
      hits.push({
        ownerId: model.ownerId || "__core__",
        ownerName: model.ownerName || "",
        modelName: modelDisplayName,
        modelType: model.type || "",
        path: "/",
        value: model.data,
        matchType: "model",
      });
      if (hits.length >= limit) break;
    }

    const seen = new WeakSet();

    function walkData(current, currentPath, depth) {
      if (hits.length >= limit) return;
      if (depth > MAX_MODEL_WALK_DEPTH) return;

      if (current === null || current === undefined || typeof current !== "object") {
        if (current !== null && current !== undefined) {
          const valText = String(current).toLowerCase();
          if (!qTerm || valText.includes(qTerm)) {
            hits.push({
              ownerId: model.ownerId || "__core__",
              ownerName: model.ownerName || "",
              modelName: modelDisplayName,
              modelType: model.type || "",
              path: currentPath || "/",
              value: current,
              matchType: "value",
            });
          }
        }
        return;
      }

      if (seen.has(current)) return;
      seen.add(current);

      if (current instanceof Date) {
        const valText = current.toISOString().toLowerCase();
        if (!qTerm || valText.includes(qTerm)) {
          hits.push({
            ownerId: model.ownerId || "__core__",
            ownerName: model.ownerName || "",
            modelName: modelDisplayName,
            modelType: model.type || "",
            path: currentPath || "/",
            value: current.toISOString(),
            matchType: "value",
          });
        }
        return;
      }

      const entries = Array.isArray(current)
        ? current.map((v, idx) => [String(idx), v])
        : Object.entries(current);

      for (const [key, val] of entries) {
        if (hits.length >= limit) break;
        const nextPath =
          currentPath === "/" ? `/${key}` : `${currentPath}/${key}`;
        const keyMatched = !qTerm || key.toLowerCase().includes(qTerm);
        const pathMatched =
          !qTerm || (qTerm.includes("/") && nextPath.toLowerCase().includes(qTerm));

        if (keyMatched || pathMatched) {
          if (val !== null && typeof val === "object") {
            hits.push({
              ownerId: model.ownerId || "__core__",
              ownerName: model.ownerName || "",
              modelName: modelDisplayName,
              modelType: model.type || "",
              path: nextPath,
              value: Array.isArray(val) ? `[Array(${val.length})]` : "[Object]",
              matchType: keyMatched ? "key" : "path",
            });
            walkData(val, nextPath, depth + 1);
            continue;
          } else {
            hits.push({
              ownerId: model.ownerId || "__core__",
              ownerName: model.ownerName || "",
              modelName: modelDisplayName,
              modelType: model.type || "",
              path: nextPath,
              value: val,
              matchType: keyMatched ? "key" : "path",
            });
            continue;
          }
        }

        walkData(val, nextPath, depth + 1);
      }
    }

    if (model.data !== undefined && model.data !== null) {
      walkData(model.data, "/", 0);
    }
  }

  return hits.slice(0, limit);
}
