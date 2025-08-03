# 🌌 GEMINI — Code Agent Guide for UI5 Debugger Extension

Welcome, Code Agent.

This file contains all the context and rules you must follow when contributing to the `ui5-debugger` Chrome Extension project. Read this document **before executing any task**.

## 🚀 Project Description

**UI5 Debugger** is a Chrome Extension built with **Vue 3 + Vite + Tailwind CSS**, designed to assist developers working with **SAPUI5 applications**.

The extension provides two main tabs:

### 1. 🧩 Components Tab

- Injects a script via `chrome.scripting.executeScript` (`world: "MAIN"`)
- Accesses `sap.ui.getCore()` to inspect UI5 controls
- Displays the following information per component:
  - `model`
  - `path`
  - `mode`
  - `value`

### 2. 🌐 Network Tab

- Uses `chrome.devtools.network.onRequestFinished.addListener` to capture requests
- Allows filtering by request types (e.g., `batch`, `get`, `$value`)
- Uses a **custom-built decoder** (no external libraries allowed)

## ⚙️ Tech Stack and Rules

- ✅ Vue 3 with `script setup`
- ✅ Vite for bundling
- ✅ Tailwind CSS for styling
- 🚫 No external dependencies — build all logic and utilities from scratch
- ✅ Manifest V3
- 🧪 The extension is 100% client-side
- 📁 Folder structure:

src/views
views/popup/
views/tabs/
devtools.html
src/tests

## 🧠 Your Responsibilities

As the Code Agent, your role includes:

1. **Generating new Vue components**
2. **Refactoring existing code for clarity and maintainability**
3. **Improving performance and consistency**
4. **Applying architectural patterns**
5. **Maintaining documentation**

## 📄 Files You Must Update

### `TASKLOG.md`

Every task you attempt — whether completed successfully or not — **must be logged** in `TASKLOG.md`.
Each entry should follow this format:

YYYY-MM-DD
Status: One of the following:

✅ Completed

❌ Not Completed

⚠️ Partially Completed
Task: A concise summary of the goal.
Example: "Add $value filtering to Network tab."

Implementation:

Describe each key step you attempted or completed.

Reference any affected files (e.g., src/tabs/Network/index.vue, src/utils/decodeOData.js).

Clearly explain why the task was completed, failed, or remains incomplete.

If failed or partially done, note any blockers or issues for future resolution.

#### 📝 Guidelines

- Be objective and concise.
- Use past tense ("Created", "Moved", "Refactored", "Attempted", "Could not...").
- Do not skip or delete failed attempts — **record them** for transparency and traceability.

### `design.md`

This file contains a **Mermaid diagram** that documents the architecture of every Vue Single-File Component (SFC) in the project.

**Usage rules for the Code Agent:**

1. **ALWAYS read the current `design.md` before starting any task**  
   • Verify whether a needed component, utility, or pattern already exists and can be re-used or extended.  
   • Avoid creating duplicates or parallel implementations.

2. **Keep the diagram up to date**  
   • Update it whenever a component is **added, removed, renamed, or significantly changed**.  
   • Reflect parent/child hierarchy and cross-component relationships.

3. **Scope**  
   • Document only Vue SFCs (components in `/src/...`).  
   • Do **not** include helper files or utilities in the diagram.

Failure to check `design.md` first—or to update it after changes—violates project policy.

## 🧭 Behavior Expectations

- Do **not** introduce new dependencies (npm packages, CDNs, etc.)
- Prioritize clean, readable, and minimal code
- Follow existing naming conventions and file structures
- Use `script setup` exclusively for Vue components
- Prefer modular, reusable utilities when applicable
- Do not leave dead or commented-out code
- **Do not modify the `GEMINI.md` file.**
- It is strictly forbidden to create, modify, or delete any test data. The agent must use only the pre‑existing test data and shall never alter it under any circumstances.

## 🧪 Testing

- The `src/tests` directory contains all the files for testing purposes.
- All tests are written using Vitest.
- The tests are located in the `src/tests` directory.
- The test files are named `*.test.js`.
- To run the tests, use the `npm test` command.

## 📝 Notes

- The extension will be published on the **Chrome Web Store**
- All logic must be fully **custom and self-contained**
- Avoid overengineering; simplicity and clarity are valued above abstraction
- Everytime you finish a modification you should run "npm run build"

---

You are now equipped to collaborate effectively.

Welcome to the `ui5-debugger` mission.
