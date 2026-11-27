# UI5 DevTools (`ui5-debugger`)

Extensão Chrome (**Manifest V3**, 100% client-side) para desenvolvedores **SAPUI5 / Fiori**, construída com **Vue 3 (`<script setup>`) + Vite + Tailwind CSS**, sem dependências externas em runtime.

Além da inspeção básica de controles e requisições, o projeto entrega recursos avançados ausentes no UI5 DevTools oficial da SAP.

---

## Funcionalidades

### 🌐 Aba Network (Rede)
- **Captura e Filtros OData**: captura requisições da aba inspecionada com filtros rápidos (`Todas`, `Batch`, `GET`, `$value`, `Erro`, `Mocked`, `Replayed`) e busca por URL.
- **Decodificação (`decodeTab`) e Payload (`payloadTab`)**: decodificação de URLs OData, editor de `$filter` e opções de sistema (`$select`, `$expand`, `$orderby`, `$top`, `$skip`, `$count`, etc.), além de visualização estruturada de payloads e sub-requisições `$batch`.
- **Replay e Edição (`ReplayPanel`)**: reenvio direto ou editado de requisições OData e sub-requisições `$batch` (método, URL, cabeçalhos, corpo e suporte a handshake `x-csrf-token`).
- **Comparação / Diff (`DiffModal`)**: diff estrutural (JSON) e por linha entre duas requisições ou respostas capturadas.
- **Exportação (`ExportModal`)**: exporta qualquer requisição ou sub-requisição `$batch` como comando `cURL` (Bash / PowerShell) ou snippet `fetch()`, com opção de redigir cabeçalhos sensíveis (`Authorization`, `Cookie`).
- **Inspetor de `$metadata` (`MetadataDrawer`)**: carrega e consulta `EntitySets`, propriedades, chaves e `NavigationProperties` (EDMX v2/v4) para auxiliar na montagem de queries.
- **Mock Local OData (`MockManagerModal`)**: intercepta `fetch` e `XMLHttpRequest` na página inspecionada por regras (`substring`, `exact`, `regex`), incluindo sub-requisições de `$batch`, sem depender do backend.

### 🧩 Aba Components (Componentes)
- **Árvore de Controles e Element Picker**: inspeção da árvore `sap.ui.getCore()` (incluindo `iframes` acessíveis) com destaque visual na página e seleção direta por clique.
- **Edição ao Vivo (`ControlInspector` e `ModelInspector`)**: edição de propriedades, bindings e dados de modelos em memória (como `JSONModel`) refletindo imediatamente na aplicação sem recarregar a página.
- **Busca Reversa e Cross-Tab**: busca por ID, valor/texto exibido ou `model>path`, com salto direto entre valores da aba Network e controles/modelos na aba Components.

---

## Stack & Arquitetura

- **Vue 3** (`<script setup>`)
- **Vite** (bundle Manifest V3 para `dist/`)
- **Tailwind CSS**
- **Vitest** (testes unitários e E2E em `src/tests/`)
- Arquitetura detalhada dos componentes Vue em [`design.md`](./design.md) e histórico de tarefas em [`TASKLOG.md`](./TASKLOG.md).

---

## Como usar e desenvolver

### Pré-requisitos
- Node.js 18+ e npm

### Instalação e Build
```bash
npm install
npm run build
```

O build gera a extensão pronta em `dist/` (com `manifest.json`).

### Carregar no Chrome
1. Abra `chrome://extensions/`
2. Ative o **Modo do desenvolvedor**
3. Clique em **Carregar sem compactação** e selecione a pasta `dist/`

### Testes
```bash
npm test
```
