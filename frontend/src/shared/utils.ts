import {canReadCookie, hasSourceAccess} from "./source-access";

export function downloadFile(filename: string, content: string | Blob | object, options: {
    type?: string;
    charset?: string;
    addBOM?: boolean;
} = {}) {
    const {
        type = 'application/octet-stream',
        charset = 'utf-8',
        addBOM = false
    } = options;

    let blobContent: BlobPart[];
    let finalType = type;

    // Обрабатываем разные типы контента
    if (content instanceof Blob) {
        // Если уже Blob, используем как есть
        return downloadBlob(content, filename);
    } else if (typeof content === 'object') {
        // Если объект - преобразуем в JSON
        blobContent = [JSON.stringify(content, null, 2)];
        finalType = 'application/json; charset=utf-8';
    } else {
        // Если строка
        blobContent = [content];

        // Автоматически определяем тип по расширению файла
        if (!type || type === 'application/octet-stream') {
            finalType = getMimeType(filename);
        }

        // Добавляем BOM для CSV/Excel если нужно
        if (addBOM && (finalType.includes('csv') || filename.toLowerCase().endsWith('.csv'))) {
            blobContent.unshift('\uFEFF');
        }

        // Добавляем charset если не указан
        if (charset && !finalType.includes('charset')) {
            finalType = `${finalType}; charset=${charset}`;
        }
    }

    const blob = new Blob(blobContent, {type: finalType});
    downloadBlob(blob, filename);
}

// Вспомогательная функция для скачивания Blob
function downloadBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const link = document.getElementById('documentDownload') as HTMLAnchorElement;
    if (!link) return
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 100);
}

// Определение MIME типа по расширению файла
function getMimeType(filename: string): string {
    const extension = filename.toLowerCase().split('.').pop();

    const mimeTypes: { [key: string]: string } = {
        'csv': 'text/csv',
        'json': 'application/json',
        'txt': 'text/plain',
        'html': 'text/html',
        'xml': 'application/xml',
        'pdf': 'application/pdf',
        'zip': 'application/zip',
        'png': 'image/png',
        'jpg': 'image/jpeg',
        'jpeg': 'image/jpeg',
        'gif': 'image/gif',
        'svg': 'image/svg+xml'
    };

    return mimeTypes[extension || ''] || 'application/octet-stream';
}

export async function getCookieByName(cookieName: string, url: string) {
    if (!canReadCookie(url, cookieName) || !await hasSourceAccess(url)) {
        throw new Error("Нет разрешения на доступ к выбранному источнику.");
    }
    const cookie = await chrome.cookies.get({url, name: cookieName});
    if (!cookie?.value) throw new Error("Войдите на сайт источника и повторите загрузку.");
    return cookie.value;
}

export function getMaxTransactions(param: string): number {
    const limit = Number.parseInt(param, 10);
    return Number.isSafeInteger(limit) ? Math.max(1, limit) : 1000;
}
