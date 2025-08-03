/**
 * Este script prepara os dados dos componentes e os anexa a um objeto
 * global na janela da página, em vez de enviar uma mensagem diretamente.
 * Isso evita erros de "timing" com o painel do DevTools.
 */
(() => {
    try {
        // Função que será executada quando o UI5 estiver pronto.
        function runAnalysis() {
            // 1. Pega a lista "crua" de todos os controles.
            const allControls = window.sap.ui.getCore().byFieldGroupId("");

            // 2. Transforma a lista em dados simples.
            const serializableControls = allControls.map(control => ({
                id: control.getId(),
                name: control.getMetadata().getName(),
                parentId: control.getParent() ? control.getParent().getId() : null
            }));

            // 3. Deixa o resultado em um "local combinado" na janela.
            window.__UI5_DEVTOOLS_DATA__ = {
                status: 'success',
                payload: serializableControls
            };
        }

        // Garante que a análise só rode quando o UI5 estiver 100% pronto.
        if (window.sap && window.sap.ui && window.sap.ui.getCore) {
            const core = window.sap.ui.getCore();
            if (core.isInitialized()) {
                runAnalysis();
            } else {
                core.attachInit(runAnalysis);
            }
        } else {
            window.__UI5_DEVTOOLS_DATA__ = { status: 'error', payload: 'Framework UI5 não encontrado.' };
        }
    } catch (e) {
        // Em caso de erro, também deixa a mensagem de erro no local combinado.
        window.__UI5_DEVTOOLS_DATA__ = { status: 'error', payload: `Erro ao analisar componentes: ${e.message}` };
    }
})();
