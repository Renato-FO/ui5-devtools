2026-12-01
Status: ✅ Completed
Task: Implement OData Query Builder Visual with $metadata autocomplete and bump to v1.0.3.

Implementation:
- Created `src/views/tabs/Network/components/QueryBuilderModal.vue` supporting visual construction of `$select`, `$expand`, `$filter`, `$orderby`, `$top`, `$skip`, and `$count` using EntitySets/Properties/NavigationProperties from `cachedMetadata`.
- Integrated `QueryBuilderModal` and `Query Builder` toolbar button into `src/views/tabs/Network/index.vue`, wired to `handleInsertQuery` for one-click testing in `ReplayPanel`.
- Updated `design.md`, bumped version to `1.0.3` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Implement Binding Trace (origin tracking + broken binding health detection) and bump to v1.0.2.

Implementation:
- Added `_getControlOriginSafely` and `_evaluateBindingHealth` in `public/utils/controls.js` to capture `viewName`, `controllerName`, `fragmentName`, `ownerComponent`, and detect `missing_model`, `unresolved_path`, and `undefined_value` bindings.
- Updated `src/views/tabs/Components/components/ControlInspector.vue` to display the control origin block and binding health badges.
- Bumped version to `1.0.2` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Add filters to WaterfallModal, deduplicate Network requests, and package dist zip for Chrome Web Store.

Implementation:
- Added text search and type/status filters (`All`, `$batch`, `GET`, `POST`, `Erros`, `Mocked`) to `src/views/tabs/Network/components/WaterfallModal.vue`.
- Added request deduplication in `ingestRawRequest` in `src/views/tabs/Network/index.vue` to prevent duplicate entries when the same request arrives from both `devTools.js` and `networkHook.js`.
- Built `dist/` with `npm run build` and packaged `ui5-devtools-dist.zip`.

2026-11-30
Status: ✅ Completed
Task: Implement OData Timeline / Waterfall performance view in Network tab.

Implementation:
- Created `src/utils/waterfall.js` to compute chronological timeline offsets, bar percentages, slow-request flags, and duplicate OData call detection.
- Created `src/views/tabs/Network/components/WaterfallModal.vue` displaying summary metrics, slow-request threshold filter, and interactive waterfall bars that select the corresponding request.
- Integrated `WaterfallModal` and a `Timeline` toolbar button into `src/views/tabs/Network/index.vue`.
- Updated `design.md` with `WaterfallModal.vue` in the Mermaid component diagram.
- Verified `npm run build` succeeds cleanly.

2026-11-27
Status: ⚠️ Partially Completed
Task: Implement differential features beyond official SAP UI5 DevTools (replay/edit `$batch` & queries, diff, cURL/fetch export, `$metadata` inspector, local OData mock, live binding/model editing, reverse search, and complete `decodeTab`/`payloadTab`).

Implementation:
- Upgraded MV3 bridge and page hook (`background.js`, `src/scripts/content.js`, `src/devTools.js`, `src/utils/pageBridge.js`, `public/utils/networkHook.js`, `src/utils/mockStorage.js`, `src/utils/requestNormalizer.js`, `src/composables/useCrossTabSearch.js`).
- Implemented OData/Diff/Export/`$metadata` utilities (`src/utils/batchParser.js`, `src/utils/odataUrl.js`, `src/utils/jsonDiff.js`, `src/utils/codeExporter.js`, `src/utils/metadataParser.js`).
- Implemented Components tab live editing, element picker, and reverse search (`public/utils/controls.js`, `src/utils/valueCoercion.js`, `src/utils/componentSearch.js`, `src/views/tabs/Components/index.vue`, `ComponentTreeNode.vue`, `ControlInspector.vue`, `ModelInspector.vue`).
- Completed Network tab overhaul (`src/views/tabs/Network/index.vue`, `decodeTab.vue`, `payloadTab.vue`, `headersTab.vue`, `responseTab.vue`, `JsonNode.vue`, `ReplayPanel.vue`, `DiffModal.vue`, `ExportModal.vue`, `MetadataDrawer.vue`, `MockManagerModal.vue`).
- Updated `design.md` with the current Vue SFC Mermaid diagram.
- Verified `npm run build` succeeds cleanly (Manifest V3 `dist/`).
- Unit tests (`m1Bridge.test.js`, `odataUtils.test.js`, `componentsTab.test.js`, `networkTab.test.js`, `JsonViewer.test.js`) pass; 1 E2E test in `src/tests/e2e/tier1_network_features.test.js` (`devTools.js captures tabId...`) still fails on `received[0].data.tabId`.

2025-08-03
Status: ✅ Completed
Task: Fix the Payload tab in the Network view.

Implementation:
- Identified that the Payload tab was not using the `payloadTab.vue` component.
- Imported `payloadTab.vue` into `src/views/tabs/Network/index.vue`.
- Replaced the incorrect `<pre>` tag with the `<PayloadTab>` component, passing the `selectedRequest` prop.
- Verified the build process successfully.

Reference affected files:
- `src/views/tabs/Network/index.vue`
- `src/views/tabs/Network/components/payloadTab.vue`

2026-12-01
Status: ✅ Completed
Task: Implement OData Query Builder Visual with $metadata autocomplete and bump to v1.0.3.

Implementation:
- Created `src/views/tabs/Network/components/QueryBuilderModal.vue` supporting visual construction of `$select`, `$expand`, `$filter`, `$orderby`, `$top`, `$skip`, and `$count` using EntitySets/Properties/NavigationProperties from `cachedMetadata`.
- Integrated `QueryBuilderModal` and `Query Builder` toolbar button into `src/views/tabs/Network/index.vue`, wired to `handleInsertQuery` for one-click testing in `ReplayPanel`.
- Updated `design.md`, bumped version to `1.0.3` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Implement Binding Trace (origin tracking + broken binding health detection) and bump to v1.0.2.

Implementation:
- Added `_getControlOriginSafely` and `_evaluateBindingHealth` in `public/utils/controls.js` to capture `viewName`, `controllerName`, `fragmentName`, `ownerComponent`, and detect `missing_model`, `unresolved_path`, and `undefined_value` bindings.
- Updated `src/views/tabs/Components/components/ControlInspector.vue` to display the control origin block and binding health badges.
- Bumped version to `1.0.2` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Add filters to WaterfallModal, deduplicate Network requests, and package dist zip for Chrome Web Store.

Implementation:
- Added text search and type/status filters (`All`, `$batch`, `GET`, `POST`, `Erros`, `Mocked`) to `src/views/tabs/Network/components/WaterfallModal.vue`.
- Added request deduplication in `ingestRawRequest` in `src/views/tabs/Network/index.vue` to prevent duplicate entries when the same request arrives from both `devTools.js` and `networkHook.js`.
- Built `dist/` with `npm run build` and packaged `ui5-devtools-dist.zip`.

2026-11-30
Status: ✅ Completed
Task: Implement OData Timeline / Waterfall performance view in Network tab.

Implementation:
- Created `src/utils/waterfall.js` to compute chronological timeline offsets, bar percentages, slow-request flags, and duplicate OData call detection.
- Created `src/views/tabs/Network/components/WaterfallModal.vue` displaying summary metrics, slow-request threshold filter, and interactive waterfall bars that select the corresponding request.
- Integrated `WaterfallModal` and a `Timeline` toolbar button into `src/views/tabs/Network/index.vue`.
- Updated `design.md` with `WaterfallModal.vue` in the Mermaid component diagram.
- Verified `npm run build` succeeds cleanly.

2026-11-27
Status: ⚠️ Partially Completed
Task: Implement differential features beyond official SAP UI5 DevTools (replay/edit `$batch` & queries, diff, cURL/fetch export, `$metadata` inspector, local OData mock, live binding/model editing, reverse search, and complete `decodeTab`/`payloadTab`).

Implementation:
- Upgraded MV3 bridge and page hook (`background.js`, `src/scripts/content.js`, `src/devTools.js`, `src/utils/pageBridge.js`, `public/utils/networkHook.js`, `src/utils/mockStorage.js`, `src/utils/requestNormalizer.js`, `src/composables/useCrossTabSearch.js`).
- Implemented OData/Diff/Export/`$metadata` utilities (`src/utils/batchParser.js`, `src/utils/odataUrl.js`, `src/utils/jsonDiff.js`, `src/utils/codeExporter.js`, `src/utils/metadataParser.js`).
- Implemented Components tab live editing, element picker, and reverse search (`public/utils/controls.js`, `src/utils/valueCoercion.js`, `src/utils/componentSearch.js`, `src/views/tabs/Components/index.vue`, `ComponentTreeNode.vue`, `ControlInspector.vue`, `ModelInspector.vue`).
- Completed Network tab overhaul (`src/views/tabs/Network/index.vue`, `decodeTab.vue`, `payloadTab.vue`, `headersTab.vue`, `responseTab.vue`, `JsonNode.vue`, `ReplayPanel.vue`, `DiffModal.vue`, `ExportModal.vue`, `MetadataDrawer.vue`, `MockManagerModal.vue`).
- Updated `design.md` with the current Vue SFC Mermaid diagram.
- Verified `npm run build` succeeds cleanly (Manifest V3 `dist/`).
- Unit tests (`m1Bridge.test.js`, `odataUtils.test.js`, `componentsTab.test.js`, `networkTab.test.js`, `JsonViewer.test.js`) pass; 1 E2E test in `src/tests/e2e/tier1_network_features.test.js` (`devTools.js captures tabId...`) still fails on `received[0].data.tabId`.

2025-08-03
Status: ✅ Completed
Task: Modify the Network index to use the responseTab component.

Implementation:
- Modified `src/views/tabs/Network/index.vue` to use the `responseTab.vue` component instead of the `TestTab.vue` component.
- Removed the old `syntaxHighlight` and `getFormattedBody` functions, as they are no longer needed.
- Verified the build process successfully.

Reference affected files:
- `src/views/tabs/Network/index.vue`

2026-12-01
Status: ✅ Completed
Task: Implement OData Query Builder Visual with $metadata autocomplete and bump to v1.0.3.

Implementation:
- Created `src/views/tabs/Network/components/QueryBuilderModal.vue` supporting visual construction of `$select`, `$expand`, `$filter`, `$orderby`, `$top`, `$skip`, and `$count` using EntitySets/Properties/NavigationProperties from `cachedMetadata`.
- Integrated `QueryBuilderModal` and `Query Builder` toolbar button into `src/views/tabs/Network/index.vue`, wired to `handleInsertQuery` for one-click testing in `ReplayPanel`.
- Updated `design.md`, bumped version to `1.0.3` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Implement Binding Trace (origin tracking + broken binding health detection) and bump to v1.0.2.

Implementation:
- Added `_getControlOriginSafely` and `_evaluateBindingHealth` in `public/utils/controls.js` to capture `viewName`, `controllerName`, `fragmentName`, `ownerComponent`, and detect `missing_model`, `unresolved_path`, and `undefined_value` bindings.
- Updated `src/views/tabs/Components/components/ControlInspector.vue` to display the control origin block and binding health badges.
- Bumped version to `1.0.2` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Add filters to WaterfallModal, deduplicate Network requests, and package dist zip for Chrome Web Store.

Implementation:
- Added text search and type/status filters (`All`, `$batch`, `GET`, `POST`, `Erros`, `Mocked`) to `src/views/tabs/Network/components/WaterfallModal.vue`.
- Added request deduplication in `ingestRawRequest` in `src/views/tabs/Network/index.vue` to prevent duplicate entries when the same request arrives from both `devTools.js` and `networkHook.js`.
- Built `dist/` with `npm run build` and packaged `ui5-devtools-dist.zip`.

2026-11-30
Status: ✅ Completed
Task: Implement OData Timeline / Waterfall performance view in Network tab.

Implementation:
- Created `src/utils/waterfall.js` to compute chronological timeline offsets, bar percentages, slow-request flags, and duplicate OData call detection.
- Created `src/views/tabs/Network/components/WaterfallModal.vue` displaying summary metrics, slow-request threshold filter, and interactive waterfall bars that select the corresponding request.
- Integrated `WaterfallModal` and a `Timeline` toolbar button into `src/views/tabs/Network/index.vue`.
- Updated `design.md` with `WaterfallModal.vue` in the Mermaid component diagram.
- Verified `npm run build` succeeds cleanly.

2026-11-27
Status: ⚠️ Partially Completed
Task: Implement differential features beyond official SAP UI5 DevTools (replay/edit `$batch` & queries, diff, cURL/fetch export, `$metadata` inspector, local OData mock, live binding/model editing, reverse search, and complete `decodeTab`/`payloadTab`).

Implementation:
- Upgraded MV3 bridge and page hook (`background.js`, `src/scripts/content.js`, `src/devTools.js`, `src/utils/pageBridge.js`, `public/utils/networkHook.js`, `src/utils/mockStorage.js`, `src/utils/requestNormalizer.js`, `src/composables/useCrossTabSearch.js`).
- Implemented OData/Diff/Export/`$metadata` utilities (`src/utils/batchParser.js`, `src/utils/odataUrl.js`, `src/utils/jsonDiff.js`, `src/utils/codeExporter.js`, `src/utils/metadataParser.js`).
- Implemented Components tab live editing, element picker, and reverse search (`public/utils/controls.js`, `src/utils/valueCoercion.js`, `src/utils/componentSearch.js`, `src/views/tabs/Components/index.vue`, `ComponentTreeNode.vue`, `ControlInspector.vue`, `ModelInspector.vue`).
- Completed Network tab overhaul (`src/views/tabs/Network/index.vue`, `decodeTab.vue`, `payloadTab.vue`, `headersTab.vue`, `responseTab.vue`, `JsonNode.vue`, `ReplayPanel.vue`, `DiffModal.vue`, `ExportModal.vue`, `MetadataDrawer.vue`, `MockManagerModal.vue`).
- Updated `design.md` with the current Vue SFC Mermaid diagram.
- Verified `npm run build` succeeds cleanly (Manifest V3 `dist/`).
- Unit tests (`m1Bridge.test.js`, `odataUtils.test.js`, `componentsTab.test.js`, `networkTab.test.js`, `JsonViewer.test.js`) pass; 1 E2E test in `src/tests/e2e/tier1_network_features.test.js` (`devTools.js captures tabId...`) still fails on `received[0].data.tabId`.

2025-08-03
Status: ✅ Completed
Task: Clean up the Test tab.

Implementation:
- Emptied the `src/views/tabs/Network/components/testTab.vue` component to prepare it for future testing purposes.
- Verified the build process successfully.

Reference affected files:
- `src/views/tabs/Network/components/testTab.vue`

2026-12-01
Status: ✅ Completed
Task: Implement OData Query Builder Visual with $metadata autocomplete and bump to v1.0.3.

Implementation:
- Created `src/views/tabs/Network/components/QueryBuilderModal.vue` supporting visual construction of `$select`, `$expand`, `$filter`, `$orderby`, `$top`, `$skip`, and `$count` using EntitySets/Properties/NavigationProperties from `cachedMetadata`.
- Integrated `QueryBuilderModal` and `Query Builder` toolbar button into `src/views/tabs/Network/index.vue`, wired to `handleInsertQuery` for one-click testing in `ReplayPanel`.
- Updated `design.md`, bumped version to `1.0.3` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Implement Binding Trace (origin tracking + broken binding health detection) and bump to v1.0.2.

Implementation:
- Added `_getControlOriginSafely` and `_evaluateBindingHealth` in `public/utils/controls.js` to capture `viewName`, `controllerName`, `fragmentName`, `ownerComponent`, and detect `missing_model`, `unresolved_path`, and `undefined_value` bindings.
- Updated `src/views/tabs/Components/components/ControlInspector.vue` to display the control origin block and binding health badges.
- Bumped version to `1.0.2` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Add filters to WaterfallModal, deduplicate Network requests, and package dist zip for Chrome Web Store.

Implementation:
- Added text search and type/status filters (`All`, `$batch`, `GET`, `POST`, `Erros`, `Mocked`) to `src/views/tabs/Network/components/WaterfallModal.vue`.
- Added request deduplication in `ingestRawRequest` in `src/views/tabs/Network/index.vue` to prevent duplicate entries when the same request arrives from both `devTools.js` and `networkHook.js`.
- Built `dist/` with `npm run build` and packaged `ui5-devtools-dist.zip`.

2026-11-30
Status: ✅ Completed
Task: Implement OData Timeline / Waterfall performance view in Network tab.

Implementation:
- Created `src/utils/waterfall.js` to compute chronological timeline offsets, bar percentages, slow-request flags, and duplicate OData call detection.
- Created `src/views/tabs/Network/components/WaterfallModal.vue` displaying summary metrics, slow-request threshold filter, and interactive waterfall bars that select the corresponding request.
- Integrated `WaterfallModal` and a `Timeline` toolbar button into `src/views/tabs/Network/index.vue`.
- Updated `design.md` with `WaterfallModal.vue` in the Mermaid component diagram.
- Verified `npm run build` succeeds cleanly.

2026-11-27
Status: ⚠️ Partially Completed
Task: Implement differential features beyond official SAP UI5 DevTools (replay/edit `$batch` & queries, diff, cURL/fetch export, `$metadata` inspector, local OData mock, live binding/model editing, reverse search, and complete `decodeTab`/`payloadTab`).

Implementation:
- Upgraded MV3 bridge and page hook (`background.js`, `src/scripts/content.js`, `src/devTools.js`, `src/utils/pageBridge.js`, `public/utils/networkHook.js`, `src/utils/mockStorage.js`, `src/utils/requestNormalizer.js`, `src/composables/useCrossTabSearch.js`).
- Implemented OData/Diff/Export/`$metadata` utilities (`src/utils/batchParser.js`, `src/utils/odataUrl.js`, `src/utils/jsonDiff.js`, `src/utils/codeExporter.js`, `src/utils/metadataParser.js`).
- Implemented Components tab live editing, element picker, and reverse search (`public/utils/controls.js`, `src/utils/valueCoercion.js`, `src/utils/componentSearch.js`, `src/views/tabs/Components/index.vue`, `ComponentTreeNode.vue`, `ControlInspector.vue`, `ModelInspector.vue`).
- Completed Network tab overhaul (`src/views/tabs/Network/index.vue`, `decodeTab.vue`, `payloadTab.vue`, `headersTab.vue`, `responseTab.vue`, `JsonNode.vue`, `ReplayPanel.vue`, `DiffModal.vue`, `ExportModal.vue`, `MetadataDrawer.vue`, `MockManagerModal.vue`).
- Updated `design.md` with the current Vue SFC Mermaid diagram.
- Verified `npm run build` succeeds cleanly (Manifest V3 `dist/`).
- Unit tests (`m1Bridge.test.js`, `odataUtils.test.js`, `componentsTab.test.js`, `networkTab.test.js`, `JsonViewer.test.js`) pass; 1 E2E test in `src/tests/e2e/tier1_network_features.test.js` (`devTools.js captures tabId...`) still fails on `received[0].data.tabId`.

2025-08-03
Status: ✅ Completed
Task: Replace the content of the Response tab with the content of the Test tab.

Implementation:
- Replaced the content of `src/views/tabs/Network/components/responseTab.vue` with the content of `src/views/tabs/Network/components/testTab.vue`.
- Verified the build process successfully.

Reference affected files:
- `src/views/tabs/Network/components/responseTab.vue`
- `src/views/tabs/Network/components/testTab.vue`

2026-12-01
Status: ✅ Completed
Task: Implement OData Query Builder Visual with $metadata autocomplete and bump to v1.0.3.

Implementation:
- Created `src/views/tabs/Network/components/QueryBuilderModal.vue` supporting visual construction of `$select`, `$expand`, `$filter`, `$orderby`, `$top`, `$skip`, and `$count` using EntitySets/Properties/NavigationProperties from `cachedMetadata`.
- Integrated `QueryBuilderModal` and `Query Builder` toolbar button into `src/views/tabs/Network/index.vue`, wired to `handleInsertQuery` for one-click testing in `ReplayPanel`.
- Updated `design.md`, bumped version to `1.0.3` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Implement Binding Trace (origin tracking + broken binding health detection) and bump to v1.0.2.

Implementation:
- Added `_getControlOriginSafely` and `_evaluateBindingHealth` in `public/utils/controls.js` to capture `viewName`, `controllerName`, `fragmentName`, `ownerComponent`, and detect `missing_model`, `unresolved_path`, and `undefined_value` bindings.
- Updated `src/views/tabs/Components/components/ControlInspector.vue` to display the control origin block and binding health badges.
- Bumped version to `1.0.2` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Add filters to WaterfallModal, deduplicate Network requests, and package dist zip for Chrome Web Store.

Implementation:
- Added text search and type/status filters (`All`, `$batch`, `GET`, `POST`, `Erros`, `Mocked`) to `src/views/tabs/Network/components/WaterfallModal.vue`.
- Added request deduplication in `ingestRawRequest` in `src/views/tabs/Network/index.vue` to prevent duplicate entries when the same request arrives from both `devTools.js` and `networkHook.js`.
- Built `dist/` with `npm run build` and packaged `ui5-devtools-dist.zip`.

2026-11-30
Status: ✅ Completed
Task: Implement OData Timeline / Waterfall performance view in Network tab.

Implementation:
- Created `src/utils/waterfall.js` to compute chronological timeline offsets, bar percentages, slow-request flags, and duplicate OData call detection.
- Created `src/views/tabs/Network/components/WaterfallModal.vue` displaying summary metrics, slow-request threshold filter, and interactive waterfall bars that select the corresponding request.
- Integrated `WaterfallModal` and a `Timeline` toolbar button into `src/views/tabs/Network/index.vue`.
- Updated `design.md` with `WaterfallModal.vue` in the Mermaid component diagram.
- Verified `npm run build` succeeds cleanly.

2026-11-27
Status: ⚠️ Partially Completed
Task: Implement differential features beyond official SAP UI5 DevTools (replay/edit `$batch` & queries, diff, cURL/fetch export, `$metadata` inspector, local OData mock, live binding/model editing, reverse search, and complete `decodeTab`/`payloadTab`).

Implementation:
- Upgraded MV3 bridge and page hook (`background.js`, `src/scripts/content.js`, `src/devTools.js`, `src/utils/pageBridge.js`, `public/utils/networkHook.js`, `src/utils/mockStorage.js`, `src/utils/requestNormalizer.js`, `src/composables/useCrossTabSearch.js`).
- Implemented OData/Diff/Export/`$metadata` utilities (`src/utils/batchParser.js`, `src/utils/odataUrl.js`, `src/utils/jsonDiff.js`, `src/utils/codeExporter.js`, `src/utils/metadataParser.js`).
- Implemented Components tab live editing, element picker, and reverse search (`public/utils/controls.js`, `src/utils/valueCoercion.js`, `src/utils/componentSearch.js`, `src/views/tabs/Components/index.vue`, `ComponentTreeNode.vue`, `ControlInspector.vue`, `ModelInspector.vue`).
- Completed Network tab overhaul (`src/views/tabs/Network/index.vue`, `decodeTab.vue`, `payloadTab.vue`, `headersTab.vue`, `responseTab.vue`, `JsonNode.vue`, `ReplayPanel.vue`, `DiffModal.vue`, `ExportModal.vue`, `MetadataDrawer.vue`, `MockManagerModal.vue`).
- Updated `design.md` with the current Vue SFC Mermaid diagram.
- Verified `npm run build` succeeds cleanly (Manifest V3 `dist/`).
- Unit tests (`m1Bridge.test.js`, `odataUtils.test.js`, `componentsTab.test.js`, `networkTab.test.js`, `JsonViewer.test.js`) pass; 1 E2E test in `src/tests/e2e/tier1_network_features.test.js` (`devTools.js captures tabId...`) still fails on `received[0].data.tabId`.

2025-08-03
Status: ✅ Completed
Task: Fix issues with Headers tab and revert theme changes.

Implementation:
- Removed the sticky header feature from `src/views/tabs/Network/components/headersTab.vue` to fix a scrolling bug.
- Reverted the background color of `src/views/tabs/Network/components/headersTab.vue`, `src/views/tabs/Network/components/payloadTab.vue`, and `src/views/tabs/Network/components/decodeTab.vue`.
- Kept the themed text colors for key-value pairs.
- Investigated the "Extension context invalidated" error and concluded it is likely due to the development environment's hot-reloading.
- Verified the build process successfully.

Reference affected files:
- `src/views/tabs/Network/components/headersTab.vue`
- `src/views/tabs/Network/components/payloadTab.vue`
- `src/views/tabs/Network/components/decodeTab.vue`

2026-12-01
Status: ✅ Completed
Task: Implement OData Query Builder Visual with $metadata autocomplete and bump to v1.0.3.

Implementation:
- Created `src/views/tabs/Network/components/QueryBuilderModal.vue` supporting visual construction of `$select`, `$expand`, `$filter`, `$orderby`, `$top`, `$skip`, and `$count` using EntitySets/Properties/NavigationProperties from `cachedMetadata`.
- Integrated `QueryBuilderModal` and `Query Builder` toolbar button into `src/views/tabs/Network/index.vue`, wired to `handleInsertQuery` for one-click testing in `ReplayPanel`.
- Updated `design.md`, bumped version to `1.0.3` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Implement Binding Trace (origin tracking + broken binding health detection) and bump to v1.0.2.

Implementation:
- Added `_getControlOriginSafely` and `_evaluateBindingHealth` in `public/utils/controls.js` to capture `viewName`, `controllerName`, `fragmentName`, `ownerComponent`, and detect `missing_model`, `unresolved_path`, and `undefined_value` bindings.
- Updated `src/views/tabs/Components/components/ControlInspector.vue` to display the control origin block and binding health badges.
- Bumped version to `1.0.2` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Add filters to WaterfallModal, deduplicate Network requests, and package dist zip for Chrome Web Store.

Implementation:
- Added text search and type/status filters (`All`, `$batch`, `GET`, `POST`, `Erros`, `Mocked`) to `src/views/tabs/Network/components/WaterfallModal.vue`.
- Added request deduplication in `ingestRawRequest` in `src/views/tabs/Network/index.vue` to prevent duplicate entries when the same request arrives from both `devTools.js` and `networkHook.js`.
- Built `dist/` with `npm run build` and packaged `ui5-devtools-dist.zip`.

2026-11-30
Status: ✅ Completed
Task: Implement OData Timeline / Waterfall performance view in Network tab.

Implementation:
- Created `src/utils/waterfall.js` to compute chronological timeline offsets, bar percentages, slow-request flags, and duplicate OData call detection.
- Created `src/views/tabs/Network/components/WaterfallModal.vue` displaying summary metrics, slow-request threshold filter, and interactive waterfall bars that select the corresponding request.
- Integrated `WaterfallModal` and a `Timeline` toolbar button into `src/views/tabs/Network/index.vue`.
- Updated `design.md` with `WaterfallModal.vue` in the Mermaid component diagram.
- Verified `npm run build` succeeds cleanly.

2026-11-27
Status: ⚠️ Partially Completed
Task: Implement differential features beyond official SAP UI5 DevTools (replay/edit `$batch` & queries, diff, cURL/fetch export, `$metadata` inspector, local OData mock, live binding/model editing, reverse search, and complete `decodeTab`/`payloadTab`).

Implementation:
- Upgraded MV3 bridge and page hook (`background.js`, `src/scripts/content.js`, `src/devTools.js`, `src/utils/pageBridge.js`, `public/utils/networkHook.js`, `src/utils/mockStorage.js`, `src/utils/requestNormalizer.js`, `src/composables/useCrossTabSearch.js`).
- Implemented OData/Diff/Export/`$metadata` utilities (`src/utils/batchParser.js`, `src/utils/odataUrl.js`, `src/utils/jsonDiff.js`, `src/utils/codeExporter.js`, `src/utils/metadataParser.js`).
- Implemented Components tab live editing, element picker, and reverse search (`public/utils/controls.js`, `src/utils/valueCoercion.js`, `src/utils/componentSearch.js`, `src/views/tabs/Components/index.vue`, `ComponentTreeNode.vue`, `ControlInspector.vue`, `ModelInspector.vue`).
- Completed Network tab overhaul (`src/views/tabs/Network/index.vue`, `decodeTab.vue`, `payloadTab.vue`, `headersTab.vue`, `responseTab.vue`, `JsonNode.vue`, `ReplayPanel.vue`, `DiffModal.vue`, `ExportModal.vue`, `MetadataDrawer.vue`, `MockManagerModal.vue`).
- Updated `design.md` with the current Vue SFC Mermaid diagram.
- Verified `npm run build` succeeds cleanly (Manifest V3 `dist/`).
- Unit tests (`m1Bridge.test.js`, `odataUtils.test.js`, `componentsTab.test.js`, `networkTab.test.js`, `JsonViewer.test.js`) pass; 1 E2E test in `src/tests/e2e/tier1_network_features.test.js` (`devTools.js captures tabId...`) still fails on `received[0].data.tabId`.

2025-08-03
Status: ❌ Not Completed
Task: Apply a consistent theme to the Headers, Payload, and Decode tabs.

Implementation:
- The user was not satisfied with the result and requested to revert the changes.

Reference affected files:
- `src/views/tabs/Network/components/testTab.vue`
- `src/views/tabs/Network/components/headersTab.vue`
- `src/views/tabs/Network/components/payloadTab.vue`
- `src/views/tabs/Network/components/decodeTab.vue`

2026-12-01
Status: ✅ Completed
Task: Implement OData Query Builder Visual with $metadata autocomplete and bump to v1.0.3.

Implementation:
- Created `src/views/tabs/Network/components/QueryBuilderModal.vue` supporting visual construction of `$select`, `$expand`, `$filter`, `$orderby`, `$top`, `$skip`, and `$count` using EntitySets/Properties/NavigationProperties from `cachedMetadata`.
- Integrated `QueryBuilderModal` and `Query Builder` toolbar button into `src/views/tabs/Network/index.vue`, wired to `handleInsertQuery` for one-click testing in `ReplayPanel`.
- Updated `design.md`, bumped version to `1.0.3` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Implement Binding Trace (origin tracking + broken binding health detection) and bump to v1.0.2.

Implementation:
- Added `_getControlOriginSafely` and `_evaluateBindingHealth` in `public/utils/controls.js` to capture `viewName`, `controllerName`, `fragmentName`, `ownerComponent`, and detect `missing_model`, `unresolved_path`, and `undefined_value` bindings.
- Updated `src/views/tabs/Components/components/ControlInspector.vue` to display the control origin block and binding health badges.
- Bumped version to `1.0.2` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Add filters to WaterfallModal, deduplicate Network requests, and package dist zip for Chrome Web Store.

Implementation:
- Added text search and type/status filters (`All`, `$batch`, `GET`, `POST`, `Erros`, `Mocked`) to `src/views/tabs/Network/components/WaterfallModal.vue`.
- Added request deduplication in `ingestRawRequest` in `src/views/tabs/Network/index.vue` to prevent duplicate entries when the same request arrives from both `devTools.js` and `networkHook.js`.
- Built `dist/` with `npm run build` and packaged `ui5-devtools-dist.zip`.

2026-11-30
Status: ✅ Completed
Task: Implement OData Timeline / Waterfall performance view in Network tab.

Implementation:
- Created `src/utils/waterfall.js` to compute chronological timeline offsets, bar percentages, slow-request flags, and duplicate OData call detection.
- Created `src/views/tabs/Network/components/WaterfallModal.vue` displaying summary metrics, slow-request threshold filter, and interactive waterfall bars that select the corresponding request.
- Integrated `WaterfallModal` and a `Timeline` toolbar button into `src/views/tabs/Network/index.vue`.
- Updated `design.md` with `WaterfallModal.vue` in the Mermaid component diagram.
- Verified `npm run build` succeeds cleanly.

2026-11-27
Status: ⚠️ Partially Completed
Task: Implement differential features beyond official SAP UI5 DevTools (replay/edit `$batch` & queries, diff, cURL/fetch export, `$metadata` inspector, local OData mock, live binding/model editing, reverse search, and complete `decodeTab`/`payloadTab`).

Implementation:
- Upgraded MV3 bridge and page hook (`background.js`, `src/scripts/content.js`, `src/devTools.js`, `src/utils/pageBridge.js`, `public/utils/networkHook.js`, `src/utils/mockStorage.js`, `src/utils/requestNormalizer.js`, `src/composables/useCrossTabSearch.js`).
- Implemented OData/Diff/Export/`$metadata` utilities (`src/utils/batchParser.js`, `src/utils/odataUrl.js`, `src/utils/jsonDiff.js`, `src/utils/codeExporter.js`, `src/utils/metadataParser.js`).
- Implemented Components tab live editing, element picker, and reverse search (`public/utils/controls.js`, `src/utils/valueCoercion.js`, `src/utils/componentSearch.js`, `src/views/tabs/Components/index.vue`, `ComponentTreeNode.vue`, `ControlInspector.vue`, `ModelInspector.vue`).
- Completed Network tab overhaul (`src/views/tabs/Network/index.vue`, `decodeTab.vue`, `payloadTab.vue`, `headersTab.vue`, `responseTab.vue`, `JsonNode.vue`, `ReplayPanel.vue`, `DiffModal.vue`, `ExportModal.vue`, `MetadataDrawer.vue`, `MockManagerModal.vue`).
- Updated `design.md` with the current Vue SFC Mermaid diagram.
- Verified `npm run build` succeeds cleanly (Manifest V3 `dist/`).
- Unit tests (`m1Bridge.test.js`, `odataUtils.test.js`, `componentsTab.test.js`, `networkTab.test.js`, `JsonViewer.test.js`) pass; 1 E2E test in `src/tests/e2e/tier1_network_features.test.js` (`devTools.js captures tabId...`) still fails on `received[0].data.tabId`.

2025-08-03
Status: ⚠️ Partially Completed
Task: Apply a consistent theme to the Test tab.

Implementation:
- Applied a new color palette to `src/views/tabs/Network/components/testTab.vue`.
- The user was not satisfied with the result and requested to revert the changes.

Reference affected files:
- `src/views/tabs/Network/components/testTab.vue`

2026-12-01
Status: ✅ Completed
Task: Implement OData Query Builder Visual with $metadata autocomplete and bump to v1.0.3.

Implementation:
- Created `src/views/tabs/Network/components/QueryBuilderModal.vue` supporting visual construction of `$select`, `$expand`, `$filter`, `$orderby`, `$top`, `$skip`, and `$count` using EntitySets/Properties/NavigationProperties from `cachedMetadata`.
- Integrated `QueryBuilderModal` and `Query Builder` toolbar button into `src/views/tabs/Network/index.vue`, wired to `handleInsertQuery` for one-click testing in `ReplayPanel`.
- Updated `design.md`, bumped version to `1.0.3` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Implement Binding Trace (origin tracking + broken binding health detection) and bump to v1.0.2.

Implementation:
- Added `_getControlOriginSafely` and `_evaluateBindingHealth` in `public/utils/controls.js` to capture `viewName`, `controllerName`, `fragmentName`, `ownerComponent`, and detect `missing_model`, `unresolved_path`, and `undefined_value` bindings.
- Updated `src/views/tabs/Components/components/ControlInspector.vue` to display the control origin block and binding health badges.
- Bumped version to `1.0.2` in `package.json` and `manifest.json`, ran `npm run build`, and updated `ui5-devtools-dist.zip`.

2026-12-01
Status: ✅ Completed
Task: Add filters to WaterfallModal, deduplicate Network requests, and package dist zip for Chrome Web Store.

Implementation:
- Added text search and type/status filters (`All`, `$batch`, `GET`, `POST`, `Erros`, `Mocked`) to `src/views/tabs/Network/components/WaterfallModal.vue`.
- Added request deduplication in `ingestRawRequest` in `src/views/tabs/Network/index.vue` to prevent duplicate entries when the same request arrives from both `devTools.js` and `networkHook.js`.
- Built `dist/` with `npm run build` and packaged `ui5-devtools-dist.zip`.

2026-11-30
Status: ✅ Completed
Task: Implement OData Timeline / Waterfall performance view in Network tab.

Implementation:
- Created `src/utils/waterfall.js` to compute chronological timeline offsets, bar percentages, slow-request flags, and duplicate OData call detection.
- Created `src/views/tabs/Network/components/WaterfallModal.vue` displaying summary metrics, slow-request threshold filter, and interactive waterfall bars that select the corresponding request.
- Integrated `WaterfallModal` and a `Timeline` toolbar button into `src/views/tabs/Network/index.vue`.
- Updated `design.md` with `WaterfallModal.vue` in the Mermaid component diagram.
- Verified `npm run build` succeeds cleanly.

2026-11-27
Status: ⚠️ Partially Completed
Task: Implement differential features beyond official SAP UI5 DevTools (replay/edit `$batch` & queries, diff, cURL/fetch export, `$metadata` inspector, local OData mock, live binding/model editing, reverse search, and complete `decodeTab`/`payloadTab`).

Implementation:
- Upgraded MV3 bridge and page hook (`background.js`, `src/scripts/content.js`, `src/devTools.js`, `src/utils/pageBridge.js`, `public/utils/networkHook.js`, `src/utils/mockStorage.js`, `src/utils/requestNormalizer.js`, `src/composables/useCrossTabSearch.js`).
- Implemented OData/Diff/Export/`$metadata` utilities (`src/utils/batchParser.js`, `src/utils/odataUrl.js`, `src/utils/jsonDiff.js`, `src/utils/codeExporter.js`, `src/utils/metadataParser.js`).
- Implemented Components tab live editing, element picker, and reverse search (`public/utils/controls.js`, `src/utils/valueCoercion.js`, `src/utils/componentSearch.js`, `src/views/tabs/Components/index.vue`, `ComponentTreeNode.vue`, `ControlInspector.vue`, `ModelInspector.vue`).
- Completed Network tab overhaul (`src/views/tabs/Network/index.vue`, `decodeTab.vue`, `payloadTab.vue`, `headersTab.vue`, `responseTab.vue`, `JsonNode.vue`, `ReplayPanel.vue`, `DiffModal.vue`, `ExportModal.vue`, `MetadataDrawer.vue`, `MockManagerModal.vue`).
- Updated `design.md` with the current Vue SFC Mermaid diagram.
- Verified `npm run build` succeeds cleanly (Manifest V3 `dist/`).
- Unit tests (`m1Bridge.test.js`, `odataUtils.test.js`, `componentsTab.test.js`, `networkTab.test.js`, `JsonViewer.test.js`) pass; 1 E2E test in `src/tests/e2e/tier1_network_features.test.js` (`devTools.js captures tabId...`) still fails on `received[0].data.tabId`.

2025-08-03
Status: ✅ Completed
Task: Format dates in JsonViewer component.

Implementation:
- Modified `src/views/tabs/Network/components/JsonNode.vue` to format dates in the format `dd/MM/yyyy hh:mm:ss - /Date(...)`.
- Added a computed property to detect and format date strings.
- Updated the template to display the formatted date.

Reference affected files:
- `src/views/tabs/Network/components/JsonNode.vue`

2025-08-02
Task: Adjust main.js to use MockJsonViewer in development mode.

Implementation:
- Added the import for `MockJsonViewer` in `src/main.js`.
- Verified the build process successfully.

Reference affected files:
- `src/main.js`

2025-08-01
Task: Create a mock component for JsonViewer and configure for development.

Implementation:
- Created `src/views/tests/MockJsonViewer.vue` to display `DeclarationsSet.json`.
- Modified `src/main.js` to conditionally mount `MockJsonViewer` during `npm run dev`.

2026-12-02
Status: ✅ Completed
Task: Implement Events & Lifecycle Visualizer and Router & Navigation Inspector tabs.

Implementation:
- Added `startEventCapture`, `stopEventCapture`, `getCapturedEvents`, `clearCapturedEvents`, `inspectUi5Router`, `navigateUi5Hash`, and `clearNavHistory` in `src/utils/pageBridge.js`.
- Created `src/views/tabs/Events/index.vue` to capture UI5 control events (`press`, `change`, `selectionChange`, `dataReceived`, or all events) in real time with filtering and parameter inspection.
- Created `src/views/tabs/Router/index.vue` to inspect `sap.ui.core.routing.Router` configuration, routes, targets, active route/hash, and navigation history, with hash navigation support.
- Registered both new tabs (`Eventos`, `Router`) in `src/App.vue` using `v-show`.
- Added unit tests in `src/tests/eventsTab.test.js` and `src/tests/routerTab.test.js` and updated `design.md`.
