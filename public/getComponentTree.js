/**
 * Este é o primeiro script, injetado pelo seu painel Vue.
 * Sua única responsabilidade é preparar o ID da extensão e carregar
 * o script principal que fará a análise.
 */
(() => {
    try {
        // 1. Cria o elemento de script principal.
        const script = document.createElement('script');
        script.src = chrome.runtime.getURL('getUi5Version.js'); // ATENÇÃO: Use o nome correto do seu arquivo

        // 2. Anexa o ID da extensão como um atributo de dados.
        // Desta forma, o próximo script poderá lê-lo.
        script.setAttribute('data-extension-id', chrome.runtime.id);

        // 3. Limpa o script da página depois que ele for executado.
        script.onload = () => {
            script.remove();
        };

        document.documentElement.appendChild(script);
    } catch (e) {
        console.error("UI5 DevTools: Falha ao injetar o script principal.", e);
    }
})();
