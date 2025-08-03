/**
 * Este script é executado no contexto da página inspecionada.
 * Sua função é encontrar a árvore de componentes do UI5 e enviá-la para o painel do DevTools.
 */

(function () {
    /**
     * Constrói uma representação simplificada e serializável de um nó de componente UI5.
     * @param {sap.ui.core.Element} element - O elemento UI5 a ser processado.
     * @returns {object|null} - Um objeto com id, nome e filhos, ou nulo se o elemento for inválido.
     */
    function buildComponentNode(element) {
        // Ignora elementos que não têm metadados ou ID, pois não são controles UI5 válidos.
        if (!element || typeof element.getMetadata !== 'function' || typeof element.getId !== 'function') {
            return null;
        }

        const node = {
            id: element.getId(),
            name: element.getMetadata().getName(),
            children: []
        };

        const aggregations = element.getMetadata().getAllAggregations();
        for (const aggregationName in aggregations) {
            const aggregationContent = element.getAggregation(aggregationName);

            if (aggregationContent) {
                if (Array.isArray(aggregationContent)) {
                    // Se a agregação for uma lista (ex: items, content)
                    aggregationContent.forEach(childElement => {
                        const childNode = buildComponentNode(childElement);
                        if (childNode) {
                            node.children.push(childNode);
                        }
                    });
                } else if (typeof aggregationContent.getMetadata === 'function') {
                    // Se a agregação for um único controle
                    const childNode = buildComponentNode(aggregationContent);
                    if (childNode) {
                        node.children.push(childNode);
                    }
                }
            }
        }
        return node;
    }

    /**
     * Ponto de entrada principal. Encontra o Core do UI5 e inicia a construção da árvore.
     * @returns {object[]|null} - Um array com os componentes raiz da página, ou nulo se o UI5 não for encontrado.
     */
    function getUI5ComponentTree() {
        if (window.sap && window.sap.ui && window.sap.ui.getCore) {
            const core = window.sap.ui.getCore();
            const uiAreas = core.mUIAreas;
            const rootNodes = [];

            for (const id in uiAreas) {
                const uiArea = uiAreas[id];
                uiArea.getContent().forEach(rootControl => {
                    const tree = buildComponentNode(rootControl);
                    if (tree) {
                        rootNodes.push(tree);
                    }
                });
            }
            return rootNodes;
        }
        // Retorna nulo se o framework UI5 não estiver presente na página.
        return null;
    }

    // Envia a árvore de componentes construída para o DevTools.
    // O painel Vue estará ouvindo por mensagens com o tipo 'component-tree-data'.
    chrome.runtime.sendMessage({
        type: 'component-tree-data',
        data: getUI5ComponentTree()
    });
})();
