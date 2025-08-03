// utils/controls.js

(() => {
    if (window.ui5Devtools) {
        return;
    }

    // --- FUNÇÕES DE AJUDA COM CONTEXTO ---
    const _getCoreById = (id, ownerWindow) => {
        try {
            if (ownerWindow && ownerWindow.sap && ownerWindow.sap.ui && ownerWindow.sap.ui.getCore) {
                return ownerWindow.sap.ui.getCore().byId(id);
            }
            return null;
        } catch (e) {
            return null;
        }
    };

    const _getValueSafely = (ctrl) => {
        try {
            const parts = []; // Array para guardar as propriedades encontradas

            // 1. Verifica cada propriedade possível e adiciona à lista se tiver um valor.

            // Para sap.m.ObjectIdentifier, etc.
            if (typeof ctrl.getTitle === "function") {
                const title = ctrl.getTitle();
                if (title) parts.push(`Title: "${title}"`);
            }

            // Para sap.m.Text, sap.m.Label, etc.
            if (typeof ctrl.getText === "function") {
                const text = ctrl.getText();
                if (text) parts.push(`Text: "${text}"`);
            }

            // Para sap.m.ObjectNumber
            if (typeof ctrl.getNumber === 'function') {
                const number = ctrl.getNumber();
                // Inclui o número mesmo que seja 0
                if (number || number === 0) {
                    const unit = typeof ctrl.getUnit === 'function' ? ctrl.getUnit() : '';
                    parts.push(`Number: "${`${number} ${unit}`.trim()}"`);
                }
            }

            // Para sap.m.Input
            if (typeof ctrl.getValue === "function") {
                const value = ctrl.getValue();
                if (value) parts.push(`Value: "${value}"`);
            }

            // Para sap.m.ProgressIndicator
            if (typeof ctrl.getDisplayValue === 'function') {
                const displayValue = ctrl.getDisplayValue();
                if (displayValue) parts.push(`DisplayValue: "${displayValue}"`);
            }

            // Para sap.m.DatePicker
            if (typeof ctrl.getDateValue === 'function') {
                const oDate = ctrl.getDateValue();
                if (oDate) parts.push(`Date: "${oDate.toLocaleString()}"`);
            }

            // Para sap.m.FormattedText
            if (typeof ctrl.getHtmlText === "function") {
                const htmlText = ctrl.getHtmlText();
                if (htmlText) parts.push(`HtmlText: "${htmlText}"`);
            }

            // Para sap.ui.core.Icon
            if (typeof ctrl.getSrc === "function") {
                const src = ctrl.getSrc();
                if (src) parts.push(`Src: "${src}"`);
            }

            // Para sap.m.Select
            if (typeof ctrl.getSelectedKey === "function") {
                const key = ctrl.getSelectedKey();
                if (key) parts.push(`SelectedKey: "${key}"`);
            }

            // Para sap.m.CheckBox
            if (typeof ctrl.getSelected === 'function') {
                // Adiciona apenas se o método for para um booleano (típico de CheckBox)
                const selected = ctrl.getSelected();
                if (typeof selected === 'boolean') {
                    parts.push(`Selected: ${selected}`);
                }
            }

            // Para sap.m.Switch
            if (typeof ctrl.getState === 'function') {
                const state = ctrl.getState();
                if (typeof state === 'boolean') {
                    parts.push(`State: ${state}`);
                }
            }

            // 2. Junta todas as partes encontradas numa única string.
            return parts.length > 0 ? parts.join(' / ') : null;

        } catch (e) {
            return null;
        }
    };


    const _getBooleanSafely = (ctrl, method) => {
        try {
            if (typeof ctrl[method] === "function") return ctrl[method]();
        } catch (e) { }
        return null;
    };

    // AQUI ESTÁ A NOVA FUNÇÃO PARA OBTER OS BINDINGS
    const _getBindingInfosSafely = (ctrl) => {
        const bindings = [];
        if (!ctrl || !ctrl.mBindingInfos) {
            return bindings;
        }

        // Itera sobre as chaves do objeto mBindingInfos (ex: 'text', 'visible')
        for (const propertyName in ctrl.mBindingInfos) {
            const bindingInfo = ctrl.mBindingInfos[propertyName];
            const binding = bindingInfo.binding;

            if (binding) {
                let path = 'N/A';
                let model = '(Default)'; // Começa com o valor padrão

                // AQUI ESTÁ A CORREÇÃO:
                // Verifica se o binding é composto (tem a propriedade 'parts')
                if (bindingInfo.parts && bindingInfo.parts.length > 0) {
                    // Extrai os paths e os models de cada parte
                    path = bindingInfo.parts.map(p => p.path).join(', ');
                    model = bindingInfo.parts.map(p => p.model || '(Default)').join(', ');
                }
                // Se não for composto, trata como um binding simples
                else if (binding.sPath) {
                    path = binding.sPath;
                    // Tenta obter o nome do model para bindings simples
                    if (binding.oModel && binding.oModel.sName) {
                        model = binding.oModel.sName;
                    }
                }

                let currentValue;
                // Tenta obter o valor atual da forma mais fiável
                if (typeof binding.getExternalValue === 'function') {
                    currentValue = binding.getExternalValue();
                } else {
                    currentValue = binding.oValue;
                }

                // Evita mostrar objetos complexos que quebram o layout
                if (typeof currentValue === 'object' && currentValue !== null) {
                    try {
                        currentValue = JSON.stringify(currentValue, null, 2);
                    } catch (e) {
                        currentValue = '[Objeto Circular]';
                    }
                }

                bindings.push({
                    property: propertyName, // A propriedade que está "ligada" (ex: 'text')
                    model: model, // Nova propriedade para o model
                    path: path,   // Apenas o path
                    mode: binding.sMode || 'N/A',
                    value: currentValue,
                });
            }
        }
        return bindings;
    };


    // --- FUNÇÃO DE CONSTRUÇÃO DA ÁRVORE (ATUALIZADA) ---
    const _createRenderedTreeModel = (nodeElement, resultArray, ownerWindow) => {
        if (!nodeElement || typeof nodeElement.getAttribute !== 'function') return;

        const controlId = nodeElement.getAttribute("data-sap-ui");
        let subResult = resultArray;
        const control = controlId ? _getCoreById(controlId, ownerWindow) : null;

        if (control) {
            const info = {
                id: control.getId(),
                name: control.getMetadata().getName(),
                type: "sap-ui-control",
                value: _getValueSafely(control),
                enabled: _getBooleanSafely(control, "getEnabled"),
                visible: _getBooleanSafely(control, "getVisible"),
                bindings: _getBindingInfosSafely(control), // Adiciona as informações de binding
                content: [],
            };
            resultArray.push(info);
            subResult = info.content;
        } else if (nodeElement.hasAttribute("data-sap-ui-area")) {
            const info = {
                id: nodeElement.id || `ui-area-${Math.random()}`,
                name: "sap-ui-area",
                type: "data-sap-ui",
                content: [],
            };
            resultArray.push(info);
            subResult = info.content;
        }

        for (const child of nodeElement.children) {
            if (child.tagName === 'IFRAME') {
                try {
                    if (child.contentDocument && child.contentDocument.defaultView) {
                        _createRenderedTreeModel(child.contentDocument.body, subResult, child.contentDocument.defaultView);
                    }
                } catch (e) {
                    const iframeInfo = { id: child.id || 'iframe-cross-origin', name: `Iframe (Acesso Bloqueado)`, type: "iframe-blocked", content: [] };
                    subResult.push(iframeInfo);
                }
            } else {
                _createRenderedTreeModel(child, subResult, ownerWindow);
            }
        }
    };

    // --- PONTO DE PARTIDA ---
    const createTree = () => {
        try {
            const root = document.body;
            const arvoreFinal = [];
            _createRenderedTreeModel(root, arvoreFinal, window);
            return { sucesso: true, arvore: arvoreFinal };
        } catch (e) {
            console.error("Erro ao criar a árvore de componentes:", e);
            return { sucesso: false, erro: e.message };
        }
    };

    window.ui5Devtools = {
        createTree: createTree,
    };
})();
