const sourceSites: Record<string, chrome.permissions.Permissions> = {
    "www.tbank.ru": {origins: ["https://www.tbank.ru/*"], permissions: ["cookies"]},
    "bank.yandex.ru": {
        origins: ["https://bank.yandex.ru/*", "https://ourcdn-ext.prod.yb.yandex.net/*"],
        permissions: ["cookies"],
    },
    "online.sberbank.ru": {origins: ["https://*.online.sberbank.ru/*"]},
    "lavka.yandex.ru": {origins: ["https://lavka.yandex.ru/*"]},
    "lifemart.ru": {origins: ["https://lifemart.ru/*", "https://api.lifemart.ru/*"], permissions: ["cookies"]},
};

export const sourceAccess = (url: string): chrome.permissions.Permissions => {
    const site = new URL(url);
    if (site.protocol !== "https:" || site.port || site.username || site.password || !Object.hasOwn(sourceSites, site.hostname)) {
        throw new Error("Неизвестный источник");
    }
    return sourceSites[site.hostname];
};

export const hasSourceAccess = (url: string) => chrome.permissions.contains(sourceAccess(url));

export const revokeSourceAccess = async (url: string) => {
    const access = sourceAccess(url);
    if (!await chrome.permissions.remove({origins: access.origins})) throw new Error("Не удалось отозвать доступ");
    // The cookies permission is shared by three sites. Keep it if another site still needs it.
    const {origins = []} = await chrome.permissions.getAll();
    if (!Object.values(sourceSites).some(site => site.permissions && site.origins?.some(origin => origins.includes(origin)))) {
        await chrome.permissions.remove({permissions: ["cookies"]});
    }
};

const cookies = new Map([
    ["www.tbank.ru", "psid"],
    ["bank.yandex.ru", "yandex_login"],
    ["lifemart.ru", "auth"],
]);

export function canReadCookie(url: string, name: string) {
    const site = new URL(url);
    return site.protocol === "https:" && !site.port && !site.username && !site.password && cookies.get(site.hostname) === name;
}

// Requests for source data have a separate allowlist from user-configured Finbase servers.
export function sourceForRequest(url: URL, method: string, credentials?: RequestCredentials): string | null {
    const {hostname, pathname} = url;
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    if (method === "GET") {
        if (hostname === "www.tbank.ru" && /^\/api\/common\/v1\/(operations|accounts_light_ib)$/.test(pathname)) return hostname;
        if (hostname === "api.lifemart.ru" && pathname === "/api/orders/list") return "lifemart.ru";
        if (hostname === "lavka.yandex.ru" && pathname === "/api/v1/orders/v1/history/list") return hostname;
        if (hostname === "bank.yandex.ru" && ["/my", "/my/savings", "/my/transactions-history"].includes(pathname)) return hostname;
        if (credentials === "omit" && pathname.endsWith(".js") && (hostname === "bank.yandex.ru" ||
            (hostname === "ourcdn-ext.prod.yb.yandex.net" && pathname.startsWith("/build/")))) return "bank.yandex.ru";
    }
    if (method === "POST" && hostname === "bank.yandex.ru" && /^\/(web-[\w-]+-bff\/api\/)?graphql$/.test(pathname)) return hostname;
    if (hostname === "online.sberbank.ru" || hostname.endsWith(".online.sberbank.ru")) {
        if (method === "GET" && ["/app/main", "/main"].includes(pathname)) return "online.sberbank.ru";
        if (method === "POST" && /\/(main-screen\/rest\/v2\/m1\/web\/section\/meta|uoh-bh\/v1\/operations\/list)$/.test(pathname)) return "online.sberbank.ru";
    }
    return null;
}
