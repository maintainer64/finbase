import {hasSourceAccess, sourceForRequest} from "./source-access";

// Fetch directly from the extension page. There is no background message proxy.
export async function swFetch(url: string, options: RequestInit = {}): Promise<Response> {
    const endpoint = new URL(url);
    const site = sourceForRequest(endpoint, options.method ?? "GET", options.credentials);
    if (!site || !await hasSourceAccess("https://" + site)) {
        throw new Error("Нет доступа к источнику. Откройте его в Finbase и разрешите загрузку.");
    }
    const response = await fetch(endpoint, {
        ...options, redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
    }).catch(() => null);
    // Queries, response bodies and browser errors can contain session IDs and private records.
    if (!response?.ok) {
        const reason = response ? "HTTP " + response.status : "ошибка сети или перенаправление";
        throw new Error(site + " — " + reason + ". Проверьте вход на сайте и повторите загрузку.");
    }
    return response;
}
