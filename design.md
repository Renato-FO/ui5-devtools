# Design System

This document outlines the reusable Vue components in this project.

## Component Chart

```mermaid
flowchart TD
    subgraph "Root"
        App[App.vue]
        Popup[popup/index.vue]
    end

    subgraph "Tabs"
        direction LR
        App --> B[Components/index.vue]
        App --> C[Network/index.vue]
        App --> Q[Events/index.vue]
        App --> R[Router/index.vue]
    end

    subgraph "Components Tab"
        direction LR
        B --> B1[ComponentTreeNode.vue]
        B --> B2[ControlInspector.vue]
        B --> B3[ModelInspector.vue]
    end

    subgraph "Network Tab"
        direction LR
        C --> D[headersTab.vue]
        C --> E[responseTab.vue]
        C --> F[decodeTab.vue]
        C --> G[payloadTab.vue]
        C --> J[ReplayPanel.vue]
        C --> K[DiffModal.vue]
        C --> L[ExportModal.vue]
        C --> M[MetadataDrawer.vue]
        C --> N[MockManagerModal.vue]
        C --> O[WaterfallModal.vue]
        C --> P[QueryBuilderModal.vue]
    end

    subgraph "Shared Tree Nodes"
        direction LR
        E --> I[JsonNode.vue]
        G --> I
    end
```

## Views

### `src/views/devtools/requests/index.vue`

**Purpose:** Displays a list of network requests.

**Props:** None

**Events:** None

**Description:** This component listens for `network-request` events on the `window` and displays the details of each request in a table.

### `src/views/tabs/Components/index.vue`

**Purpose:** Displays a tree of UI5 components.

**Props:** None

**Events:** None

**Description:** This component injects a script into the inspected window to get the UI5 component tree and displays it. It also allows the user to select a component to view its properties and highlight it on the page.

### `src/views/tabs/Network/index.vue`

**Purpose:** A network inspector for UI5 applications.

**Props:** None

**Events:** None

**Description:** This component listens for network requests and displays them in a filterable list. It allows the user to inspect the headers, payload, and response of each request. It also has a "decode" tab to analyze and modify URL parameters.

### `src/views/tabs/Network/components/headersTab.vue`

**Purpose:** Displays the request and response headers of a network request.

**Props:**

*   `selectedRequest`: The selected network request object.

**Events:** None

**Description:** A simple component that shows the request and response headers.

### `src/views/tabs/Network/components/responseTab.vue`

**Purpose:** Displays a formatted JSON response.

**Props:**

*   `data`: The JSON data to display.

**Events:** None

**Description:** This component renders a collapsible JSON tree using the `JsonViewer` component.

### `src/views/tabs/Network/components/JsonViewer.vue`

**Purpose:** Renders a JSON object or array as a collapsible tree.

**Props:**

*   `data`: The JSON data (Object or Array) to display.
*   `initialExpandLevel`: The initial level of expansion for the tree.

**Events:** None

**Description:** This component serves as the entry point for rendering a JSON tree, utilizing `JsonNode` for the recursive rendering of each node.

### `src/views/tabs/Network/components/JsonNode.vue`

**Purpose:** Recursively renders a node within a JSON tree.

**Props:**

*   `data`: The data for the current node.
*   `nodeKey`: The key of the current node.
*   `expandLevel`: The current expansion level.

**Events:** None

**Description:** This component is responsible for rendering individual nodes in the JSON tree. It handles the display of different data types (objects, arrays, strings, etc.) and formats date strings. It also manages the expansion and truncation of nodes.

### `src/views/tabs/Network/components/decodeTab.vue`

**Purpose:** This component is currently empty.

### `src/views/tabs/Network/components/payloadTab.vue`

**Purpose:** This component is currently empty.