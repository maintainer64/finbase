import {afterEach, describe, expect, it, vi} from "vitest";
import manifest from "../public/manifest.json";
import {sourceProviders} from "@/shared/providers/registry";
import {canReadCookie, revokeSourceAccess, sourceAccess, sourceForRequest} from "@/shared/source-access";
import {swFetch} from "@/shared/sw-fetch";
import {serverUrl} from "@/shared/finbase/server";
import {FinbaseService} from "@/shared/providers/services/finbase/finbase-service";
import {initializeSession, sessionSetting} from "@/shared/finbase/browser-session";

afterEach(() => vi.unstubAllGlobals());

describe("Chrome Web Store boundaries", () => {
    it("requires no site, tab or cookie access on install and accounts for every optional site", () => {
        expect(manifest.permissions.sort()).toEqual(["declarativeNetRequestWithHostAccess", "storage"]);
        expect(manifest).not.toHaveProperty("host_permissions");
        expect(manifest.optional_permissions).toEqual(["cookies"]);
        const access = sourceProviders.map(p => sourceAccess(p.getUrl()));
        expect(access.flatMap(item => item.origins).sort()).toEqual([...manifest.optional_host_permissions].sort());
        expect(access.filter(item => item.permissions).map(item => item.origins?.[0]).sort()).toEqual(
            ["https://bank.yandex.ru/*", "https://lifemart.ru/*", "https://www.tbank.ru/*"]);
    });

    it("limits cookies to specific sites and names", () => {
        expect(canReadCookie("https://bank.yandex.ru", "yandex_login")).toBe(true);
        expect(canReadCookie("https://bank.yandex.ru", "other")).toBe(false);
        expect(canReadCookie("https://bank.yandex.ru.example.com", "yandex_login")).toBe(false);
        expect(canReadCookie("https://finbase.example", "auth")).toBe(false);
        expect(canReadCookie("http://lifemart.ru", "auth")).toBe(false);
    });

    it("keeps the shared permission only while a source still needs it", async () => {
        const remove = vi.fn().mockResolvedValue(true);
        const getAll = vi.fn().mockResolvedValueOnce({origins: ["https://lifemart.ru/*"]}).mockResolvedValueOnce({origins: []});
        vi.stubGlobal("chrome", {permissions: {getAll, remove}});
        await revokeSourceAccess("https://bank.yandex.ru");
        expect(remove).toHaveBeenCalledTimes(1);
        await revokeSourceAccess("https://lifemart.ru");
        expect(remove).toHaveBeenLastCalledWith({permissions: ["cookies"]});
    });

    it("limits requests by HTTPS host, method, route and credential mode", () => {
        const test = (url: string, method: string, credentials?: RequestCredentials) => sourceForRequest(new URL(url), method, credentials);
        const cdn = "https://ourcdn-ext.prod.yb.yandex.net/build/site.js";
        expect(test(cdn, "GET", "omit")).toBe("bank.yandex.ru");
        expect(test(cdn, "GET", "include")).toBeNull();
        expect(test("https://bank.yandex.ru/web-home-bff/api/graphql", "POST")).toBe("bank.yandex.ru");
        expect(test("https://bank.yandex.ru/other", "POST")).toBeNull();
        expect(test("https://www.tbank.ru/api/common/v1/operations", "GET")).toBe("www.tbank.ru");
        expect(test("https://web-node4.online.sberbank.ru/main-screen/rest/v2/m1/web/section/meta", "POST")).toBe("online.sberbank.ru");
        expect(test("https://api.lifemart.ru/api/orders/list", "GET")).toBe("lifemart.ru");
        expect(test("https://lavka.yandex.ru/api/v1/orders/v1/history/list", "GET")).toBe("lavka.yandex.ru");
        for (const base of ["http://bank.yandex.ru", "https://bank.yandex.ru.evil.test", "https://bank.yandex.ru:8001", "https://other.yb.yandex.net"]) {
            expect(test(base + "/my", "GET")).toBeNull();
            expect(test(base + "/build/site.js", "GET", "omit")).toBeNull();
        }
    });

    it("stops before network access without consent and keeps secrets out of errors", async () => {
        const contains = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
        const fetch = vi.fn().mockResolvedValue(new Response("private response", {status: 400}));
        vi.stubGlobal("chrome", {permissions: {contains}});
        vi.stubGlobal("fetch", fetch);
        const url = "https://www.tbank.ru/api/common/v1/operations?sessionid=private";
        await expect(swFetch(url)).rejects.toThrow("Нет доступа");
        expect(fetch).not.toHaveBeenCalled();
        await expect(swFetch(url)).rejects.toThrow(/^www\.tbank\.ru — HTTP 400\. Проверьте вход на сайте и повторите загрузку\.$/);
        expect(fetch.mock.calls[0][1]).toMatchObject({redirect: "error", cache: "no-store", referrerPolicy: "no-referrer"});
    });

    it("keeps account numbers local and skips unknown Sber resources", async () => {
        vi.stubGlobal("chrome", {permissions: {contains: async () => true}});
        const productData = {ctaccounts: {data: [{id: "one", number: "private-number"}]}};
        const operation = {state: {category: "executed"}, operationAmount: {amount: "12"}};
        vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
            if (url.pathname === "/app/main") return new Response("", {status: 403});
            if (url.pathname.endsWith("/meta")) return Response.json({body: {sections: {technicalSection: {sectionProductData: productData}}}});
            return Response.json({body: {operations: [
                {...operation, externalId: "unresolved", fromResource: {id: "unknown"}},
                {...operation, externalId: "match", fromResource: {id: "ct-account:one"}},
            ]}});
        }));
        const sber = sourceProviders.find(p => p.getName() === "Сбер")!;
        const params = {config: {accounts: "sber_ct-account:one", "general-max-transactions": "2"}};
        const [accounts] = await sber.getAccounts!(params);
        expect(accounts).toHaveLength(1);
        expect(JSON.stringify(accounts)).not.toContain("private-number");
        const [transactions] = await sber.getTransactions!(params);
        expect(transactions).toMatchObject([{account: params.config.accounts, external_id: "match"}]);
    });

    it("sends API credentials only to HTTPS or local servers, without redirects", async () => {
        expect(serverUrl(" https://My.Example/finbase/ ")).toBe("https://my.example/finbase");
        expect(serverUrl("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
        expect(serverUrl("http://localhost:8080")).toBe("http://localhost:8080");
        for (const url of ["http://example.org", "http://localhost.evil.test", "https://me@example.org", "file:///tmp",
            "https://host.example/?key=test", "https://example.com/#fragment", "javascript:void(0)"]) expect(() => serverUrl(url)).toThrow();
        const fetch = vi.fn().mockResolvedValue(Response.json({items: [], totalPages: 1}));
        vi.stubGlobal("fetch", fetch);
        await expect(new FinbaseService("http://example.org", "demo").getAccountsList()).rejects.toThrow("HTTPS");
        expect(fetch).not.toHaveBeenCalled();
        await new FinbaseService("https://finbase.example", "demo").getAccountsList();
        expect(fetch.mock.calls[0][1]).toMatchObject({redirect: "error", credentials: "omit", cache: "no-store"});
    });

    it("uses only trusted session storage and isolates an existing token from a new server", async () => {
        const session = {get: async () => ({}), set: vi.fn(), remove: vi.fn(), onChanged: {addListener: vi.fn()}};
        const storage = new Map([["finbase-url", '"https://original.example/"'], ["pocketbase_auth", "legacy"], ["finbase-token", "legacy"]]);
        vi.stubGlobal("window", {chrome: {storage: {session}}});
        vi.stubGlobal("localStorage", {getItem: (k: string) => storage.get(k), setItem: (k: string, value: string) => storage.set(k, value), removeItem: (k: string) => storage.delete(k)});
        await initializeSession();
        let address = "https://original.example";
        const [read, set] = sessionSetting("token", () => address);
        set("test-session");
        expect(read()).toBe("test-session");
        expect(session.set).toHaveBeenCalledOnce();
        expect(JSON.parse(storage.get("finbase-url")!)).toBe(address);
        expect([...storage.keys()]).toEqual(["finbase-url"]);
        address = "https://new.example";
        expect(read()).toBe("");
        set("");
        expect(session.remove).toHaveBeenCalledOnce();
    });
});
