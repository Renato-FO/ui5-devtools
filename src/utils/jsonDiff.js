const MAX_DP_CELLS = 250_000;
const MAX_MYERS_D = 512;
const LOOKAHEAD_WINDOW = 256;

function toLines(val) {
  if (val == null || val === "") return [];
  return String(val).replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
}

function lcsExactHunks(linesA, startA, endA, linesB, startB, endB) {
  const m = endA - startA;
  const n = endB - startB;
  const width = n + 1;
  const dp = new Uint32Array((m + 1) * width);

  for (let i = m - 1; i >= 0; i--) {
    const rowOffset = i * width;
    const nextRowOffset = (i + 1) * width;
    const lineA = linesA[startA + i];
    for (let j = n - 1; j >= 0; j--) {
      if (lineA === linesB[startB + j]) {
        dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
      } else {
        const down = dp[nextRowOffset + j];
        const right = dp[rowOffset + j + 1];
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  const hunks = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (linesA[startA + i] === linesB[startB + j]) {
      hunks.push({
        type: "unchanged",
        lineA: startA + i + 1,
        lineB: startB + j + 1,
        text: linesA[startA + i],
      });
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
      hunks.push({
        type: "removed",
        lineA: startA + i + 1,
        lineB: null,
        text: linesA[startA + i],
      });
      i += 1;
    } else {
      hunks.push({
        type: "added",
        lineA: null,
        lineB: startB + j + 1,
        text: linesB[startB + j],
      });
      j += 1;
    }
  }

  while (i < m) {
    hunks.push({
      type: "removed",
      lineA: startA + i + 1,
      lineB: null,
      text: linesA[startA + i],
    });
    i += 1;
  }

  while (j < n) {
    hunks.push({
      type: "added",
      lineA: null,
      lineB: startB + j + 1,
      text: linesB[startB + j],
    });
    j += 1;
  }

  return hunks;
}

function myersExactHunks(linesA, startA, endA, linesB, startB, endB, maxAllowedD = MAX_MYERS_D) {
  const m = endA - startA;
  const n = endB - startB;
  const maxD = Math.min(m + n, maxAllowedD);
  const offset = maxD;
  const v = new Int32Array(2 * maxD + 1);
  v[offset + 1] = 0;
  const trace = [];
  let foundD = -1;

  for (let d = 0; d <= maxD; d++) {
    trace.push(v.slice(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < m && y < n && linesA[startA + x] === linesB[startB + y]) {
        x += 1;
        y += 1;
      }
      v[offset + k] = x;
      if (x >= m && y >= n) {
        foundD = d;
        break;
      }
    }
    if (foundD !== -1) break;
  }

  if (foundD === -1) return null;

  const reversedHunks = [];
  let x = m;
  let y = n;

  for (let d = foundD; d >= 0; d--) {
    const snapV = trace[d];
    const k = x - y;
    if (d === 0) {
      while (x > 0 && y > 0) {
        x -= 1;
        y -= 1;
        reversedHunks.push({
          type: "unchanged",
          lineA: startA + x + 1,
          lineB: startB + y + 1,
          text: linesA[startA + x],
        });
      }
      break;
    }

    const vDown = k + 1 <= d - 1 ? snapV[k + 1 + d] : -1;
    const vRight = k - 1 >= -(d - 1) ? snapV[k - 1 + d] : -1;
    const prevK = k === -d || (k !== d && vDown > vRight) ? k + 1 : k - 1;
    const prevX = snapV[prevK + d];
    const prevY = prevX - prevK;

    while (x > prevX && y > prevY) {
      x -= 1;
      y -= 1;
      reversedHunks.push({
        type: "unchanged",
        lineA: startA + x + 1,
        lineB: startB + y + 1,
        text: linesA[startA + x],
      });
    }

    if (x > prevX) {
      x -= 1;
      reversedHunks.push({
        type: "removed",
        lineA: startA + x + 1,
        lineB: null,
        text: linesA[startA + x],
      });
    } else if (y > prevY) {
      y -= 1;
      reversedHunks.push({
        type: "added",
        lineA: null,
        lineB: startB + y + 1,
        text: linesB[startB + y],
      });
    }
  }

  reversedHunks.reverse();
  return reversedHunks;
}

function findUniqueAnchors(linesA, startA, endA, linesB, startB, endB) {
  const mapA = new Map();
  for (let i = startA; i < endA; i++) {
    const line = linesA[i];
    mapA.set(line, mapA.has(line) ? -1 : i);
  }

  const mapB = new Map();
  for (let j = startB; j < endB; j++) {
    const line = linesB[j];
    mapB.set(line, mapB.has(line) ? -1 : j);
  }

  const pairs = [];
  for (let i = startA; i < endA; i++) {
    const line = linesA[i];
    if (mapA.get(line) !== i) continue;
    const j = mapB.get(line);
    if (j !== undefined && j !== -1) {
      pairs.push([i, j]);
    }
  }

  if (pairs.length === 0) return [];

  // Longest Increasing Subsequence over pair[1] (indices in B)
  const tails = [];
  const prev = new Int32Array(pairs.length).fill(-1);

  for (let k = 0; k < pairs.length; k++) {
    const targetB = pairs[k][1];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][1] < targetB) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[k] = tails[lo - 1];
    tails[lo] = k;
  }

  const anchors = [];
  let cur = tails[tails.length - 1];
  while (cur !== -1) {
    anchors.push(pairs[cur]);
    cur = prev[cur];
  }
  anchors.reverse();
  return anchors;
}

function lookaheadDiffHunks(linesA, startA, endA, linesB, startB, endB) {
  const hunks = [];
  let i = startA;
  let j = startB;

  while (i < endA && j < endB) {
    if (linesA[i] === linesB[j]) {
      hunks.push({
        type: "unchanged",
        lineA: i + 1,
        lineB: j + 1,
        text: linesA[i],
      });
      i += 1;
      j += 1;
      continue;
    }

    let bestDist = Infinity;
    let matchA = -1;
    let matchB = -1;

    const maxA = Math.min(endA, i + LOOKAHEAD_WINDOW);
    const maxB = Math.min(endB, j + LOOKAHEAD_WINDOW);

    for (let da = 0; da < maxA - i && da < bestDist; da++) {
      for (let db = 0; db < maxB - j && da + db < bestDist; db++) {
        if (da === 0 && db === 0) continue;
        if (linesA[i + da] === linesB[j + db]) {
          bestDist = da + db;
          matchA = i + da;
          matchB = j + db;
        }
      }
    }

    if (matchA !== -1) {
      while (i < matchA) {
        hunks.push({
          type: "removed",
          lineA: i + 1,
          lineB: null,
          text: linesA[i],
        });
        i += 1;
      }
      while (j < matchB) {
        hunks.push({
          type: "added",
          lineA: null,
          lineB: j + 1,
          text: linesB[j],
        });
        j += 1;
      }
    } else {
      hunks.push({
        type: "removed",
        lineA: i + 1,
        lineB: null,
        text: linesA[i],
      });
      hunks.push({
        type: "added",
        lineA: null,
        lineB: j + 1,
        text: linesB[j],
      });
      i += 1;
      j += 1;
    }
  }

  while (i < endA) {
    hunks.push({
      type: "removed",
      lineA: i + 1,
      lineB: null,
      text: linesA[i],
    });
    i += 1;
  }

  while (j < endB) {
    hunks.push({
      type: "added",
      lineA: null,
      lineB: j + 1,
      text: linesB[j],
    });
    j += 1;
  }

  return hunks;
}

function diffSpan(linesA, startA, endA, linesB, startB, endB, allowAnchors = true) {
  let sA = startA;
  let eA = endA;
  let sB = startB;
  let eB = endB;

  const prefixHunks = [];
  while (sA < eA && sB < eB && linesA[sA] === linesB[sB]) {
    prefixHunks.push({
      type: "unchanged",
      lineA: sA + 1,
      lineB: sB + 1,
      text: linesA[sA],
    });
    sA += 1;
    sB += 1;
  }

  const suffixHunks = [];
  while (eA > sA && eB > sB && linesA[eA - 1] === linesB[eB - 1]) {
    suffixHunks.push({
      type: "unchanged",
      lineA: eA,
      lineB: eB,
      text: linesA[eA - 1],
    });
    eA -= 1;
    eB -= 1;
  }
  suffixHunks.reverse();

  const m = eA - sA;
  const n = eB - sB;
  let middleHunks = [];

  if (m === 0 && n === 0) {
    middleHunks = [];
  } else if (m === 0) {
    for (let j = sB; j < eB; j++) {
      middleHunks.push({
        type: "added",
        lineA: null,
        lineB: j + 1,
        text: linesB[j],
      });
    }
  } else if (n === 0) {
    for (let i = sA; i < eA; i++) {
      middleHunks.push({
        type: "removed",
        lineA: i + 1,
        lineB: null,
        text: linesA[i],
      });
    }
  } else if (m * n <= MAX_DP_CELLS) {
    middleHunks = lcsExactHunks(linesA, sA, eA, linesB, sB, eB);
  } else {
    const myers = myersExactHunks(linesA, sA, eA, linesB, sB, eB, MAX_MYERS_D);
    if (myers) {
      middleHunks = myers;
    } else if (allowAnchors) {
      const anchors = findUniqueAnchors(linesA, sA, eA, linesB, sB, eB);
      if (anchors.length > 0) {
        let curA = sA;
        let curB = sB;
        for (const [anchorA, anchorB] of anchors) {
          const sub = diffSpan(linesA, curA, anchorA, linesB, curB, anchorB, false);
          for (const h of sub) middleHunks.push(h);
          middleHunks.push({
            type: "unchanged",
            lineA: anchorA + 1,
            lineB: anchorB + 1,
            text: linesA[anchorA],
          });
          curA = anchorA + 1;
          curB = anchorB + 1;
        }
        const tail = diffSpan(linesA, curA, eA, linesB, curB, eB, false);
        for (const h of tail) middleHunks.push(h);
      } else {
        middleHunks = lookaheadDiffHunks(linesA, sA, eA, linesB, sB, eB);
      }
    } else {
      middleHunks = lookaheadDiffHunks(linesA, sA, eA, linesB, sB, eB);
    }
  }

  return [...prefixHunks, ...middleHunks, ...suffixHunks];
}

export function computeLineDiff(textA, textB) {
  const linesA = toLines(textA);
  const linesB = toLines(textB);
  const hunks = diffSpan(linesA, 0, linesA.length, linesB, 0, linesB.length, true);

  let added = 0;
  let removed = 0;
  let unchanged = 0;
  for (const h of hunks) {
    if (h.type === "added") added += 1;
    else if (h.type === "removed") removed += 1;
    else unchanged += 1;
  }

  return {
    hunks,
    stats: { added, removed, unchanged },
  };
}

function isPlainObject(val) {
  if (val === null || typeof val !== "object" || Array.isArray(val)) {
    return false;
  }
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function isMetadataKey(key) {
  return key === "__metadata" || key.startsWith("@odata.");
}

function stripMetadata(val, cloned = new WeakMap()) {
  if (val === null || typeof val !== "object") return val;
  if (cloned.has(val)) return cloned.get(val);

  if (Array.isArray(val)) {
    const out = [];
    cloned.set(val, out);
    for (let i = 0; i < val.length; i++) {
      out.push(stripMetadata(val[i], cloned));
    }
    return out;
  }

  if (isPlainObject(val)) {
    const out = {};
    cloned.set(val, out);
    for (const key of Object.keys(val)) {
      if (isMetadataKey(key)) continue;
      out[key] = stripMetadata(val[key], cloned);
    }
    return out;
  }

  return val;
}

function formatPropPath(base, key) {
  const cleanKey = String(key);
  if (!base) {
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(cleanKey)
      ? cleanKey
      : `[${JSON.stringify(cleanKey)}]`;
  }
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(cleanKey)) {
    return `${base}.${cleanKey}`;
  }
  return `${base}[${JSON.stringify(cleanKey)}]`;
}

export function computeJsonDiff(objA, objB, options = {}) {
  const ignoreMetadata = Boolean(options.ignoreMetadata);
  const maxDepth =
    typeof options.maxDepth === "number" &&
    Number.isFinite(options.maxDepth) &&
    options.maxDepth >= 0
      ? options.maxDepth
      : 100;

  const entries = [];
  const stats = { added: 0, removed: 0, changed: 0 };
  const activePairs = new Map();

  const snap = (val) => (ignoreMetadata ? stripMetadata(val) : val);

  function addActivePair(a, b) {
    let set = activePairs.get(a);
    if (!set) {
      set = new Set();
      activePairs.set(a, set);
    }
    set.add(b);
  }

  function removeActivePair(a, b) {
    const set = activePairs.get(a);
    if (!set) return;
    set.delete(b);
    if (set.size === 0) activePairs.delete(a);
  }

  function walk(a, b, path, depth) {
    if (Object.is(a, b)) return;

    if (depth >= maxDepth) {
      entries.push({
        path: path || "$",
        type: "changed",
        before: snap(a),
        after: snap(b),
      });
      stats.changed += 1;
      return;
    }

    if (Array.isArray(a) && Array.isArray(b)) {
      if (activePairs.get(a)?.has(b)) return;
      addActivePair(a, b);
      const maxLen = Math.max(a.length, b.length);
      for (let i = 0; i < maxLen; i++) {
        const childPath = `${path}[${i}]`;
        if (i >= a.length) {
          entries.push({
            path: childPath,
            type: "added",
            before: undefined,
            after: snap(b[i]),
          });
          stats.added += 1;
        } else if (i >= b.length) {
          entries.push({
            path: childPath,
            type: "removed",
            before: snap(a[i]),
            after: undefined,
          });
          stats.removed += 1;
        } else {
          walk(a[i], b[i], childPath, depth + 1);
        }
      }
      removeActivePair(a, b);
      return;
    }

    if (isPlainObject(a) && isPlainObject(b)) {
      if (activePairs.get(a)?.has(b)) return;
      addActivePair(a, b);

      const keysA = Object.keys(a).filter(
        (k) => !ignoreMetadata || !isMetadataKey(k)
      );
      const keysB = Object.keys(b).filter(
        (k) => !ignoreMetadata || !isMetadataKey(k)
      );
      const allKeys = new Set([...keysA, ...keysB]);

      for (const key of allKeys) {
        const childPath = formatPropPath(path, key);
        const inA = Object.hasOwn(a, key);
        const inB = Object.hasOwn(b, key);

        if (!inA && inB) {
          entries.push({
            path: childPath,
            type: "added",
            before: undefined,
            after: snap(b[key]),
          });
          stats.added += 1;
        } else if (inA && !inB) {
          entries.push({
            path: childPath,
            type: "removed",
            before: snap(a[key]),
            after: undefined,
          });
          stats.removed += 1;
        } else {
          walk(a[key], b[key], childPath, depth + 1);
        }
      }

      removeActivePair(a, b);
      return;
    }

    entries.push({
      path: path || "$",
      type: "changed",
      before: snap(a),
      after: snap(b),
    });
    stats.changed += 1;
  }

  walk(objA, objB, "", 0);

  return { entries, stats };
}
