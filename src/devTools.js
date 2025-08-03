// devtools.js

// 1. Cria o painel
chrome.devtools.panels.create("UI5 Debugger", "", "../index.html", panel => {
    console.log("Painel UI5 Debugger criado.");
});

// 2. Adiciona o listener para as requisições de rede
chrome.devtools.network.onRequestFinished.addListener(request => {
    request.getContent(body => {
        const message = {
            type: "network-request",
            data: {
                url: request.request.url,
                method: request.request.method,
                status: request.response.status,
                statusText: request.response.statusText,
                requestHeaders: request.request.headers,
                responseHeaders: request.response.headers,
                payload: request.request.postData,
                responseBody: body
            },
        };

        // AQUI ESTÁ A CORREÇÃO:
        // A API sendMessage retorna uma Promise. Se não houver um receptor (porque o painel
        // não está aberto ou a página é protegida), a Promise é rejeitada.
        // Ao adicionar um .catch, nós "apanhamos" essa rejeição, tratando-a
        // de forma controlada e impedindo que seja registada como um erro na página de extensões.
        const promise = chrome.runtime.sendMessage(message);

        // Verificação adicional para garantir que a API retornou uma promise
        if (promise !== undefined) {
            promise.catch(error => {
                // Este erro é benigno e esperado. O if previne que outros erros
                // inesperados sejam suprimidos.
                if (error.message.includes("Receiving end does not exist")) {
                    // Não fazemos nada, suprimindo o erro silenciosamente.
                } else {
                    console.error("Erro inesperado ao enviar mensagem do devtools:", error);
                }
            });
        }
    });
});
