/**
 * Analisa o payload de uma requisição multipart/mixed ($batch) e extrai
 * as sub-requisições individuais.
 * @param {string} payloadText - O corpo bruto do payload.
 * @param {string} contentType - O valor do header 'Content-Type' da requisição principal.
 * @returns {Array|null} Uma lista de objetos representando cada sub-requisição, ou null se não for um batch.
 */
export function parseBatchPayload(payloadText, contentType) {
    // Verifica se é um batch request válido
    if (!payloadText || !contentType || !contentType.includes('multipart/mixed')) {
        return null;
    }

    // 1. Extrai o 'boundary' do header Content-Type
    const boundaryMatch = contentType.match(/boundary=(.+)/);
    if (!boundaryMatch) {
        return null;
    }
    // O boundary no payload vem com "--" no início
    const boundary = `--${boundaryMatch[1]}`;

    // 2. Divide o payload pelas boundaries, removendo partes vazias
    const parts = payloadText.split(boundary).filter(part => part.trim() !== '' && part.trim() !== '--');

    const subRequests = [];

    // 3. Itera sobre cada parte do batch
    for (const part of parts) {
        // Encontra a separação entre headers e o corpo da sub-requisição (uma linha em branco)
        const headerEndIndex = part.indexOf('\r\n\r\n');
        if (headerEndIndex === -1) continue;

        const headerBlock = part.substring(0, headerEndIndex).trim();
        const headerLines = headerBlock.split('\r\n');

        // A primeira linha útil geralmente contém a requisição (ex: GET ... HTTP/1.1)
        const requestLine = headerLines.find(line => line.startsWith('GET') || line.startsWith('POST'));

        if (!requestLine) continue;

        const [method, url] = requestLine.split(' ');

        subRequests.push({
            method: method || 'N/A',
            url: url || 'N/A',
        });
    }

    return subRequests.length > 0 ? subRequests : null;
}
