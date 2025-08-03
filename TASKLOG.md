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

2025-08-03
Status: ✅ Completed
Task: Modify the Network index to use the responseTab component.

Implementation:
- Modified `src/views/tabs/Network/index.vue` to use the `responseTab.vue` component instead of the `TestTab.vue` component.
- Removed the old `syntaxHighlight` and `getFormattedBody` functions, as they are no longer needed.
- Verified the build process successfully.

Reference affected files:
- `src/views/tabs/Network/index.vue`

2025-08-03
Status: ✅ Completed
Task: Clean up the Test tab.

Implementation:
- Emptied the `src/views/tabs/Network/components/testTab.vue` component to prepare it for future testing purposes.
- Verified the build process successfully.

Reference affected files:
- `src/views/tabs/Network/components/testTab.vue`

2025-08-03
Status: ✅ Completed
Task: Replace the content of the Response tab with the content of the Test tab.

Implementation:
- Replaced the content of `src/views/tabs/Network/components/responseTab.vue` with the content of `src/views/tabs/Network/components/testTab.vue`.
- Verified the build process successfully.

Reference affected files:
- `src/views/tabs/Network/components/responseTab.vue`
- `src/views/tabs/Network/components/testTab.vue`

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

2025-08-03
Status: ⚠️ Partially Completed
Task: Apply a consistent theme to the Test tab.

Implementation:
- Applied a new color palette to `src/views/tabs/Network/components/testTab.vue`.
- The user was not satisfied with the result and requested to revert the changes.

Reference affected files:
- `src/views/tabs/Network/components/testTab.vue`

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