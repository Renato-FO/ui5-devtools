<script setup>
import { ref, onMounted, computed, watch } from "vue";

import ResponseTab from "./components/responseTab.vue";
import HeadersTab from "./components/headersTab.vue";
import PayloadTab from "./components/payloadTab.vue";

const requests = ref([]);
const filterText = ref("");
const selectedRequestId = ref(null);
const activeRequestTab = ref("response");
const activeFilter = ref("All");
const copySuccess = ref(false);

const decodedUrlInfo = ref({ base: "", params: [] });
const newFilter = ref({ key: "", op: "eq", value: "" });

function parseBatchResponse(batchString) {
  if (!batchString || typeof batchString !== "string") return null;
  const firstLine = batchString.substring(0, batchString.indexOf("\r\n"));
  if (!firstLine) return null;
  const boundary = firstLine.trim();

  const batchId = crypto.randomUUID();
  const parts = batchString.split(boundary).slice(1, -1);
  const jsonObjects = [];

  for (const part of parts) {
    const httpResponseStartIndex = part.indexOf("HTTP/1.1");
    if (httpResponseStartIndex === -1) continue;

    const responsePart = part.substring(httpResponseStartIndex);
    const separator = "\r\n\r\n";
    const bodyStartIndex = responsePart.indexOf(separator);
    if (bodyStartIndex === -1) continue;

    const headerBlock = responsePart.substring(0, bodyStartIndex);
    const bodyString = responsePart
      .substring(bodyStartIndex + separator.length)
      .trim();

    const statusLine = headerBlock.split("\r\n")[0];
    const statusMatch = statusLine.match(/HTTP\/\d\.\d\s(\d{3})\s(.+)/);
    const status = statusMatch ? parseInt(statusMatch[1], 10) : 0;
    const statusText = statusMatch
      ? statusMatch[2].trim()
      : "Status Desconhecido";

    let body = null;
    if (bodyString) {
      try {
        body = JSON.parse(bodyString);
      } catch (e) {
        body = bodyString;
      }
    }
    jsonObjects.push({ id: batchId, status, statusText, body });
  }
  return jsonObjects.length > 0 ? jsonObjects : null;
}

function parseBatchPayload(payloadText, requestHeaders) {
  const contentTypeHeader = requestHeaders.find(
    (h) => h.name.toLowerCase() === "content-type"
  );
  if (
    !payloadText ||
    !contentTypeHeader ||
    !contentTypeHeader.value.includes("multipart/mixed")
  ) {
    return null;
  }

  const boundaryMatch = contentTypeHeader.value.match(/boundary=(.+)/);
  if (!boundaryMatch) return null;
  const boundary = `--${boundaryMatch[1]}`;

  const parts = payloadText
    .split(boundary)
    .filter((part) => part.trim() !== "" && part.trim() !== "--");
  const subRequests = [];

  for (const part of parts) {
    const requestLineMatch = part.match(/^(GET|POST)\s(.+?)\sHTTP/m);
    if (requestLineMatch) {
      subRequests.push({
        method: requestLineMatch[1],
        url: requestLineMatch[2],
        rawPart: part.trim(),
      });
    }
  }
  return subRequests.length > 0 ? subRequests : null;
}

onMounted(() => {
  chrome.runtime.onMessage.addListener((message) => {
    if (message.type !== "network-request") return;

    const req = message.data;
    const contentTypeHeader = req.responseHeaders.find(
      (h) => h.name.toLowerCase() === "content-type"
    );
    const isBatch =
      contentTypeHeader && contentTypeHeader.value.includes("multipart/mixed");

    if (isBatch) {
      const subPayloads = parseBatchPayload(
        req.payload.text,
        req.requestHeaders
      );
      const subResponses = parseBatchResponse(req.responseBody);

      if (
        subPayloads &&
        subResponses &&
        subPayloads.length === subResponses.length
      ) {
        const batchId = crypto.randomUUID();
        const children = subPayloads.map((payload, index) => {
          const response = subResponses[index];
          return {
            ...req,
            id: `${batchId}-${index}`,
            name: getRequestName(payload.url),
            subtitle: payload.url,
            url: payload.url,
            method: payload.method,
            status: response.status,
            statusText: response.statusText,
            payload: { text: payload.rawPart },
            responseBody: JSON.stringify(response.body),
            isSubRequest: true,
          };
        });

        requests.value.unshift({
          ...req,
          id: batchId,
          name: getRequestName(req.url),
          subtitle: req.url,
          children: children,
          isExpanded: false,
        });
      } else {
        requests.value.unshift({
          ...req,
          id: crypto.randomUUID(),
          name: getRequestName(req.url),
          subtitle: req.url,
        });
      }
    } else {
      requests.value.unshift({
        ...req,
        id: crypto.randomUUID(),
        name: getRequestName(req.url),
        subtitle: req.url,
      });
    }
  });
});

function getRawBody(type) {
  const req = selectedRequest.value;
  if (!req) return "";

  const body = type === "response" ? req.responseBody : req.payload?.text;
  if (!body) return "";

  try {
    // Try to parse and stringify for pretty printing if it's a JSON string
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch (e) {
    // If it's not a valid JSON string, return the raw body
    return body;
  }
}

const filteredRequests = computed(() => {
  let items = requests.value;
  const query = filterText.value.toLowerCase().trim();
  const filter = activeFilter.value;

  if (filter !== "All") {
    items = items.filter((req) => {
      if (filter === "Batch") return !!req.children;
      if (filter === "GET") return req.method === "GET" && !req.children;
      if (filter === "$value") {
        if (req.children) {
          return req.children.some(
            (child) => child.method === "GET" && child.url.includes("$value")
          );
        }
        return req.method === "GET" && req.url.includes("$value");
      }
      if (filter === "Error") {
        if (req.children)
          return req.children.some((child) => child.status >= 400);
        return req.status >= 400;
      }
      return false;
    });
  }

  if (!query) return items;

  return items
    .map((req) => {
      if (!req.children) {
        return req.name.toLowerCase().includes(query) ||
          req.subtitle.toLowerCase().includes(query)
          ? req
          : null;
      } else {
        const parentMatches =
          req.name.toLowerCase().includes(query) ||
          req.subtitle.toLowerCase().includes(query);
        const matchingChildren = req.children.filter(
          (child) =>
            child.name.toLowerCase().includes(query) ||
            child.subtitle.toLowerCase().includes(query)
        );
        if (parentMatches || matchingChildren.length > 0) {
          return {
            ...req,
            children: parentMatches ? req.children : matchingChildren,
            isExpanded: true,
          };
        }
        return null;
      }
    })
    .filter(Boolean);
});

const selectedRequest = computed(() => {
  if (!selectedRequestId.value) return null;
  for (const req of requests.value) {
    if (req.id === selectedRequestId.value) return req;
    if (req.children) {
      const child = req.children.find((c) => c.id === selectedRequestId.value);
      if (child) return child;
    }
  }
  return null;
});

function selectRequest(id) {
  selectedRequestId.value = id;
  activeRequestTab.value = "response";
  copySuccess.value = false;
}

function toggleRequestExpansion(id) {
  const request = requests.value.find((r) => r.id === id);
  if (request) {
    request.isExpanded = !request.isExpanded;
  }
}

function getRequestName(urlString) {
  try {
    let path = urlString.split("?")[0];
    path = path.split("(")[0];

    if (path.includes("$batch")) {
      const parts = path.split("/");
      return `BATCH - ${parts[parts.indexOf("$batch") - 1] || "Request"}`;
    }

    const lastSegment = path.substring(path.lastIndexOf("/") + 1);
    if (lastSegment) return lastSegment;

    return urlString;
  } catch (e) {
    return urlString;
  }
}

function clearRequests() {
  requests.value = [];
  selectedRequestId.value = null;
  filterText.value = "";
  activeFilter.value = "All";
}

function copyContent(type) {
  const content = getRawBody(type);
  const textarea = document.createElement("textarea");
  textarea.value = content;
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    document.execCommand("copy");
    copySuccess.value = true;
    setTimeout(() => {
      copySuccess.value = false;
    }, 2000);
  } catch (err) {
    console.error("Falha ao copiar:", err);
  }
  document.body.removeChild(textarea);
}

watch(selectedRequest, (newReq) => {
  if (newReq && newReq.url) {
    const params = [];
    const [base, search] = newReq.url.split("?");

    if (search) {
      const searchParams = new URLSearchParams(search);
      for (const [key, value] of searchParams.entries()) {
        if (key === "$filter") {
          const filterParam = {
            id: crypto.randomUUID(),
            key: "$filter",
            isFilter: true,
            parts: [],
          };

          const orGroups = [];
          let tempFilter = value.replace(/\(([^)]+)\)/g, (match) => {
            orGroups.push(match);
            return `__OR_GROUP_${orGroups.length - 1}__`;
          });

          const andParts = tempFilter.split(/ and /i).filter((p) => p.trim());

          for (const part of andParts) {
            if (part.startsWith("__OR_GROUP_")) {
              const groupIndex = parseInt(part.split("_")[3]);
              const groupContent = orGroups[groupIndex].slice(1, -1);
              const conditions = groupContent.split(/ or /i);
              if (conditions.length > 0) {
                const firstConditionKey = conditions[0].trim().split(" ")[0];
                filterParam.parts.push({
                  id: crypto.randomUUID(),
                  key: firstConditionKey,
                  isOrGroup: true,
                  values: conditions.map((c) => ({
                    id: crypto.randomUUID(),
                    value: c.trim().split(" ").slice(2).join(" "),
                  })),
                });
              }
            } else {
              const [partKey, op, ...partValue] = part.trim().split(" ");
              if (partKey && op && partValue.length > 0) {
                filterParam.parts.push({
                  id: crypto.randomUUID(),
                  key: partKey,
                  op,
                  value: partValue.join(" "),
                });
              }
            }
          }
          params.push(filterParam);
        } else {
          params.push({ id: crypto.randomUUID(), key, value });
        }
      }
    }
    decodedUrlInfo.value = { base, params };
  } else {
    decodedUrlInfo.value = { base: "", params: [] };
  }
  newFilter.value = { key: "", op: "eq", value: "" };
});

const decodedUrlString = computed(() => {
  const { base, params } = decodedUrlInfo.value;
  if (!base) return "";

  const queryParts = params.map((p) => {
    if (p.isFilter) {
      const filterString = p.parts
        .map((part) => {
          if (part.isOrGroup) {
            return `(${part.values
              .map((v) => `${part.key} eq ${v.value}`)
              .join(" or ")})`;
          }
          return `${part.key} ${part.op} ${part.value}`;
        })
        .filter(Boolean)
        .join(" and ");
      return `$filter=${filterString}`;
    }
    return `${p.key}=${p.value}`;
  });

  const queryString = queryParts.join("&");
  return queryString ? `${base}?${queryString}` : base;
});

function addFilter() {
  if (newFilter.value.key && newFilter.value.value) {
    let filterParam = decodedUrlInfo.value.params.find(
      (p) => p.key === "$filter"
    );
    if (!filterParam) {
      filterParam = {
        id: crypto.randomUUID(),
        key: "$filter",
        isFilter: true,
        parts: [],
      };
      decodedUrlInfo.value.params.push(filterParam);
    }

    const orGroupPart = filterParam.parts.find(
      (p) => p.isOrGroup && p.key === newFilter.value.key
    );
    if (orGroupPart) {
      orGroupPart.values.push({
        id: crypto.randomUUID(),
        value: `'${newFilter.value.value}'`,
      });
    } else {
      const simplePart = filterParam.parts.find(
        (p) => !p.isOrGroup && p.key === newFilter.value.key
      );
      if (simplePart) {
        const oldValue = simplePart.value;
        simplePart.isOrGroup = true;
        simplePart.values = [
          { id: crypto.randomUUID(), value: oldValue },
          { id: crypto.randomUUID(), value: `'${newFilter.value.value}'` },
        ];
        delete simplePart.op;
        delete simplePart.value;
      } else {
        filterParam.parts.push({
          ...newFilter.value,
          value: `'${newFilter.value.value}'`,
          id: crypto.randomUUID(),
        });
      }
    }

    newFilter.value = { key: "", op: "eq", value: "" };
  }
}

function removeFilterPart(filterId, partId, valueId = null) {
  const filterParam = decodedUrlInfo.value.params.find(
    (p) => p.id === filterId
  );
  if (!filterParam) return;

  const part = filterParam.parts.find((p) => p.id === partId);
  if (!part) return;

  if (part.isOrGroup && valueId) {
    part.values = part.values.filter((v) => v.id !== valueId);
    if (part.values.length === 1) {
      part.value = part.values[0].value;
      part.op = "eq";
      delete part.isOrGroup;
      delete part.values;
    }
  } else {
    filterParam.parts = filterParam.parts.filter((p) => p.id !== partId);
  }

  if (filterParam.parts.length === 0) {
    decodedUrlInfo.value.params = decodedUrlInfo.value.params.filter(
      (p) => p.id !== filterId
    );
  }
}
</script>

<template>
  <div class="flex w-full h-full">
    <div class="w-2/5 flex flex-col border-r border-gray-700 bg-gray-800/50">
      <div class="p-3 border-b border-gray-700 space-y-3">
        <div class="flex items-center justify-between">
          <h1 class="text-xl font-bold text-white">Requisições</h1>
          <button
            @click="clearRequests"
            title="Limpar"
            class="p-2 text-gray-400 hover:text-white hover:bg-gray-700 rounded-full"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
            </svg>
          </button>
        </div>
        <input
          type="text"
          v-model="filterText"
          placeholder="Filtrar..."
          class="w-full p-2 bg-gray-900/50 border border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <div class="flex space-x-2">
          <button
            @click="activeFilter = 'All'"
            class="px-3 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === 'All'
                ? 'bg-blue-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            Todas
          </button>
          <button
            @click="activeFilter = 'Batch'"
            class="px-3 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === 'Batch'
                ? 'bg-blue-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            Batch
          </button>
          <button
            @click="activeFilter = 'GET'"
            class="px-3 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === 'GET'
                ? 'bg-blue-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            GET
          </button>
          <button
            @click="activeFilter = '$value'"
            class="px-3 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === '$value'
                ? 'bg-teal-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            $value
          </button>
          <button
            @click="activeFilter = 'Error'"
            class="px-3 py-1 text-xs rounded-full transition-all duration-200"
            :class="
              activeFilter === 'Error'
                ? 'bg-red-600 text-white shadow-md'
                : 'bg-gray-700 hover:bg-gray-600'
            "
          >
            Erro
          </button>
        </div>
      </div>
      <ul class="flex-grow overflow-y-auto">
        <template v-for="r in filteredRequests" :key="r.id">
          <li
            @click="
              r.children ? toggleRequestExpansion(r.id) : selectRequest(r.id)
            "
            class="p-2 border-b border-gray-800 cursor-pointer flex items-center transition-colors duration-150 group"
            :class="{
              selected: selectedRequestId === r.id && !r.isSubRequest,
              'is-parent': r.children,
            }"
          >
            <div class="w-6 flex-shrink-0 flex justify-center items-center">
              <svg
                v-if="r.children"
                class="w-4 h-4 text-gray-400 transition-transform duration-200"
                :class="{ 'rotate-90': r.isExpanded }"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M9 5l7 7-7 7"
                ></path>
              </svg>
            </div>
            <div class="flex-grow truncate pr-2">
              <div class="font-semibold text-white truncate">{{ r.name }}</div>
              <div class="text-xs text-gray-400 truncate">{{ r.subtitle }}</div>
            </div>
            <div class="flex flex-col items-end flex-shrink-0 w-16">
              <span
                :class="[
                  'font-bold text-xs px-2 py-1 rounded-full',
                  {
                    'bg-green-900 text-green-300':
                      r.status >= 200 && r.status < 300,
                    'bg-yellow-900 text-yellow-300':
                      r.status >= 400 && r.status < 500,
                    'bg-red-900 text-red-300': r.status >= 500,
                    'bg-blue-900 text-blue-300':
                      r.status < 200 || (r.status >= 300 && r.status < 400),
                  },
                ]"
                >{{ r.method }}</span
              >
              <span
                :class="[
                  'font-semibold text-sm mt-1',
                  {
                    'text-green-400': r.status >= 200 && r.status < 300,
                    'text-yellow-400': r.status >= 400 && r.status < 500,
                    'text-red-400': r.status >= 500,
                    'text-blue-400':
                      r.status < 200 || (r.status >= 300 && r.status < 400),
                  },
                ]"
                >{{ r.status }}</span
              >
            </div>
          </li>
          <ul v-if="r.isExpanded && r.children" class="bg-gray-800/30">
            <li
              v-for="child in r.children"
              :key="child.id"
              @click.stop="selectRequest(child.id)"
              class="p-2 border-b border-gray-900 cursor-pointer flex items-center transition-colors duration-150 group is-child"
              :class="{ selected: selectedRequestId === child.id }"
            >
              <div class="w-6 flex-shrink-0"></div>
              <div class="flex-grow truncate pr-2 pl-2">
                <div class="font-semibold text-white truncate">
                  {{ child.name }}
                </div>
                <div class="text-xs text-gray-400 truncate">
                  {{ child.subtitle }}
                </div>
              </div>
              <div class="flex flex-col items-end flex-shrink-0 w-16">
                <span
                  :class="[
                    'font-bold text-xs px-2 py-1 rounded-full',
                    {
                      'bg-green-900 text-green-300':
                        child.status >= 200 && child.status < 300,
                      'bg-yellow-900 text-yellow-300':
                        child.status >= 400 && child.status < 500,
                      'bg-red-900 text-red-300': child.status >= 500,
                      'bg-blue-900 text-blue-300':
                        child.status < 200 ||
                        (child.status >= 300 && child.status < 400),
                    },
                  ]"
                  >{{ child.method }}</span
                >
                <span
                  :class="[
                    'font-semibold text-sm mt-1',
                    {
                      'text-green-400':
                        child.status >= 200 && child.status < 300,
                      'text-yellow-400':
                        child.status >= 400 && child.status < 500,
                      'text-red-400': child.status >= 500,
                      'text-blue-400':
                        child.status < 200 ||
                        (child.status >= 300 && child.status < 400),
                    },
                  ]"
                  >{{ child.status }}</span
                >
              </div>
            </li>
          </ul>
        </template>
      </ul>
    </div>
    <div class="w-3/5 flex flex-col">
      <div
        v-if="!selectedRequest"
        class="flex items-center justify-center h-full text-gray-500"
      >
        Selecione uma requisição para ver os detalhes.
      </div>
      <div v-else class="flex flex-col h-full">
        <div
          class="flex items-center justify-between border-b border-gray-700 p-2 bg-gray-800"
        >
          <div class="flex space-x-1">
            <button
              @click="activeRequestTab = 'headers'"
              :class="[
                'px-4 py-2 text-sm rounded-md',
                activeRequestTab === 'headers'
                  ? 'bg-blue-600'
                  : 'text-gray-400 hover:bg-gray-700',
              ]"
            >
              Cabeçalhos
            </button>
            <button
              @click="activeRequestTab = 'payload'"
              :class="[
                'px-4 py-2 text-sm rounded-md',
                activeRequestTab === 'payload'
                  ? 'bg-blue-600'
                  : 'text-gray-400 hover:bg-gray-700',
              ]"
            >
              Payload
            </button>
            <button
              @click="activeRequestTab = 'response'"
              :class="[
                'px-4 py-2 text-sm rounded-md',
                activeRequestTab === 'response'
                  ? 'bg-blue-600'
                  : 'text-gray-400 hover:bg-gray-700',
              ]"
            >
              Resposta
            </button>
            <button
              @click="activeRequestTab = 'decode'"
              :class="[
                'px-4 py-2 text-sm rounded-md',
                activeRequestTab === 'decode'
                  ? 'bg-blue-600'
                  : 'text-gray-400 hover:bg-gray-700',
              ]"
            >
              Decodificar
            </button>
          </div>
          <div v-if="activeRequestTab !== 'headers'" class="relative">
            <button
              @click="copyContent(activeRequestTab)"
              class="px-3 py-1 text-xs bg-gray-600 hover:bg-gray-500 rounded-md"
            >
              Copiar
            </button>
            <span
              v-if="copySuccess"
              class="absolute top-full mt-1 right-0 text-xs bg-green-600 text-white px-2 py-1 rounded-md"
              >Copiado!</span
            >
          </div>
        </div>
        <div class="flex-grow overflow-auto font-mono text-sm">
          <div v-if="activeRequestTab === 'headers'" class="p-3 space-y-4">
            <HeadersTab :selectedRequest="selectedRequest" />
          </div>
          <div v-if="activeRequestTab === 'payload'" class="p-3">
            <PayloadTab :selectedRequest="selectedRequest" />
          </div>
          <div v-if="activeRequestTab === 'response'" class="p-3">
            <ResponseTab :data="JSON.parse(selectedRequest.responseBody)" />
          </div>
          <div v-if="activeRequestTab === 'decode'" class="p-4 space-y-4">
            <div>
              <h3 class="text-lg font-bold text-white mb-2">
                URL Decodificada
              </h3>
              <div class="p-2 bg-gray-900 rounded break-all text-green-400">
                {{ decodeURIComponent(decodedUrlString) }}
              </div>
            </div>
            <div>
              <h3 class="text-lg font-bold text-white mb-2">
                Parâmetros da Consulta
              </h3>
              <div class="space-y-2">
                <template
                  v-for="param in decodedUrlInfo.params"
                  :key="param.id"
                >
                  <div v-if="param.isFilter" class="bg-gray-800/50 p-2 rounded">
                    <div class="flex items-center space-x-2">
                      <span class="font-bold text-blue-400">{{
                        param.key
                      }}</span>
                    </div>
                    <div class="pl-4 mt-2 space-y-2">
                      <template v-for="part in param.parts" :key="part.id">
                        <!-- Grupo OR -->
                        <div
                          v-if="part.isOrGroup"
                          class="bg-gray-700/50 p-2 rounded"
                        >
                          <span class="font-semibold text-purple-400"
                            >{{ part.key }} (Grupo OR)</span
                          >
                          <div
                            v-for="v in part.values"
                            :key="v.id"
                            class="flex items-center space-x-2 pl-4 pt-1"
                          >
                            <input
                              type="text"
                              v-model="v.value"
                              class="w-full p-1 bg-gray-800 border border-gray-600 rounded"
                            />
                            <button
                              @click="removeFilterPart(param.id, part.id, v.id)"
                              class="p-1 text-red-400 hover:text-red-200"
                            >
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                class="h-5 w-5"
                                viewBox="0 0 20 20"
                                fill="currentColor"
                              >
                                <path
                                  fill-rule="evenodd"
                                  d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z"
                                  clip-rule="evenodd"
                                />
                              </svg>
                            </button>
                          </div>
                        </div>
                        <div v-else class="flex items-center space-x-2">
                          <input
                            type="text"
                            v-model="part.key"
                            class="w-1/3 p-1 bg-gray-700 border border-gray-600 rounded"
                          />
                          <input
                            type="text"
                            v-model="part.value"
                            class="w-2/3 p-1 bg-gray-700 border border-gray-600 rounded"
                          />
                          <button
                            @click="removeFilterPart(param.id, part.id)"
                            class="p-1 text-red-400 hover:text-red-200"
                          >
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              class="h-5 w-5"
                              viewBox="0 0 20 20"
                              fill="currentColor"
                            >
                              <path
                                fill-rule="evenodd"
                                d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z"
                                clip-rule="evenodd"
                              />
                            </svg>
                          </button>
                        </div>
                      </template>
                    </div>
                  </div>
                  <div v-else class="flex items-center space-x-2">
                    <input
                      type="text"
                      v-model="param.key"
                      class="w-1/3 p-1 bg-gray-800 border border-gray-600 rounded"
                    />
                    <input
                      type="text"
                      v-model="param.value"
                      class="w-2/3 p-1 bg-gray-800 border border-gray-600 rounded"
                    />
                    <button
                      @click="removeQueryParam(param.id)"
                      class="p-1 text-red-400 hover:text-red-200"
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        class="h-5 w-5"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                      >
                        <path
                          fill-rule="evenodd"
                          d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z"
                          clip-rule="evenodd"
                        />
                      </svg>
                    </button>
                  </div>
                </template>
              </div>
            </div>
            <div>
              <h3 class="text-lg font-bold text-white mb-2 mt-4">
                Adicionar Novo Filtro
              </h3>
              <div class="flex items-center space-x-2">
                <input
                  type="text"
                  v-model="newFilter.key"
                  placeholder="chave"
                  class="w-1/3 p-1 bg-gray-800 border border-gray-600 rounded"
                />
                <input
                  type="text"
                  v-model="newFilter.value"
                  placeholder="valor"
                  class="w-2/3 p-1 bg-gray-800 border border-gray-600 rounded"
                />
                <button
                  @click="addFilter"
                  class="p-1 text-green-400 hover:text-green-200"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    class="h-5 w-5"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                  >
                    <path
                      fill-rule="evenodd"
                      d="M10 5a1 1 0 011 1v3h3a1 1 0 110 2h-3v3a1 1 0 11-2 0v-3H6a1 1 0 110-2h3V6a1 1 0 011-1z"
                      clip-rule="evenodd"
                    />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
.json-key {
  color: #9cdcfe;
}
.json-colon {
  color: #d4d4d4;
}
.json-string {
  color: #ce9178;
}
.json-number {
  color: #b5cea8;
}
.json-boolean,
.json-null {
  color: #569cd6;
}
.json-date {
  color: #c586c0;
}
.json-comma {
  color: #d4d4d4;
}
.header-key {
  color: #9cdcfe;
  font-weight: bold;
}
.header-value {
  color: #ce9178;
}

.is-parent {
  background-color: rgba(75, 85, 99, 0.6);
}
.is-child {
  padding-left: 2rem;
  background-color: rgba(55, 65, 81, 0.2);
}
.selected {
  background-color: rgba(30, 64, 175, 0.6) !important;
  border-left: 4px solid #3b82f6;
}
.is-child.selected {
  background-color: rgba(30, 64, 175, 0.8) !important;
}
</style>
