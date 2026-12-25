import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {swFetch} from "@/shared/sw-fetch";
import {fetchBankQueries, YANDEX_BANK} from "@/shared/providers/sources/yandex-bank-queries";
import {yandexBankTransactions as bank} from "@/shared/providers/sources/yandex_bank_transactions";

vi.mock("@/shared/sw-fetch", () => ({swFetch: vi.fn()}));
vi.mock("@/shared/utils", () => ({getCookieByName: () => "test", getMaxTransactions: () => 100}));
vi.mock("@/shared/sync-log", () => ({logSync: vi.fn()}));

const cdn = "https://ourcdn-ext.prod.yb.yandex.net/build/";
const savings = YANDEX_BANK + "/my/savings";
const history = YANDEX_BANK + "/my/transactions-history";
const app = cdn + "pudge-bank-web-app-ssr/v1/";
const next = cdn + "web-transactions-ssr/v2/_next/static/chunks/";
const ids = {HomeProductsV2: "a".repeat(64), SavingsAccountsList: "b".repeat(64), GetTransactionFeedView: "c".repeat(64)};
const params = {config: {}};
const files = new Map<string, string>();
const fetchMock = vi.mocked(swFetch);

beforeEach(() => {
    // Vitest запускается в Node. В примерах страниц нужны только src, href и заголовок.
    vi.stubGlobal("DOMParser", class {
        parseFromString(html: string) {
            return {
                title: html.match(/<title>(.*?)<\/title>/)?.[1] ?? "",
                querySelector: () => null,
                querySelectorAll: () => Array.from(html.matchAll(/(src|href)="([^"]+)"/g), ([, attr, url]) => ({
                    getAttribute: (key: string) => key === attr ? url : null,
                })),
            };
        }
    });
    files.clear();
    fetchMock.mockReset().mockImplementation(async url => {
        const content = files.get(url);
        if (content === undefined) throw new Error("Unexpected request " + url);
        return new Response(content);
    });
});

afterEach(() => vi.unstubAllGlobals());

describe("запросы Яндекс-Банка", () => {
    it("находит весь словарь в Сейвах после переезда главной на Next.js", async () => {
        const chunk = app + "defaults-38485.123abc.js";
        files.set(savings, `<link rel="preload" as="script" href="${app}vendor.js">
            <script src="${app}vendor.js"></script><script src="https://example.org/other.js"></script>
            <script src="${chunk}"></script>`);
        files.set(app + "vendor.js", "/* vendor */");
        files.set(chunk, `JSON.parse('${JSON.stringify(ids)}')`);
        const result = await fetchBankQueries();
        expect([result.home.hash, result.savings.hash, result.feed.hash]).toEqual(Object.values(ids));
        expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([savings, app + "vendor.js", chunk]);
        expect(fetchMock.mock.calls[2][1]?.credentials).toBe("omit");
    });

    it("проверяет несколько файлов главной Next.js, даже если preload ведёт только на загрузчик", async () => {
        const home = cdn + "web-pay-home-ssr/v1/_next/static/chunks/";
        files.set(savings, '<script src="/savings.js"></script>');
        files.set(YANDEX_BANK + "/savings.js", JSON.stringify({SavingsAccountsList: ids.SavingsAccountsList}));
        files.set(YANDEX_BANK + "/my", `<link rel="preload" as="script" href="${home}bootstrap.js">
            <script src="${home}products.js"></script><script src="${home}feed.js"></script>
            <script src="${home}bootstrap.js"></script>`);
        files.set(home + "bootstrap.js", "globalThis.TURBOPACK=[]");
        files.set(home + "products.js", JSON.stringify({HomeProductsV2: ids.HomeProductsV2}));
        files.set(home + "feed.js", JSON.stringify({GetTransactionFeedView: ids.GetTransactionFeedView}));
        const result = await fetchBankQueries();
        expect(result.home.hash).toBe(ids.HomeProductsV2);
        expect(result.feed.hash).toBe(ids.GetTransactionFeedView);
        expect(fetchMock.mock.calls.map(([url]) => url).filter(url => url.startsWith(home)))
            .toEqual([home + "bootstrap.js", home + "products.js", home + "feed.js"]);
    });

    it("читает старую карту webpack, пропускает сломанный чанк и прекращает поиск", async () => {
        files.set(savings, '<script src="/bank/main.js"></script>');
        files.set(YANDEX_BANK + "/bank/main.js", 'x.u=i=>"defaults-"+i+"."+({1:"old",2:"beta",3:"other"})[i]+".js"');
        files.set(YANDEX_BANK + "/bank/defaults-2.beta.js", JSON.stringify(ids));
        expect((await fetchBankQueries()).feed.name).toBe("GetTransactionFeedView");
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it("использует новое имя ленты и адрес из раздела История, сохраняя курсор и валюту", async () => {
        const hash = "d".repeat(64);
        files.set(savings, `<script src="${app}queries.js"></script>`);
        files.set(app + "queries.js", JSON.stringify({...ids, GetTransactionFeedView: undefined}));
        files.set(history, `<script src="${next}feed.js"></script>` +
            `<script>self.__next_f.push([1,"{\\"path\\":\\"/web-transactions-bff/api/graphql\\"}"])</script>`);
        files.set(next + "feed.js", `{__meta__:{hash:"${hash}"},kind:"Document",definitions:[{kind:"OperationDefinition",operation:"query",name:{kind:"Name",value:"TransactionsFeedView"}}]}`);
        await bank.prepare!(params);
        fetchMock.mockClear().mockImplementation(async (url, init) => {
            const {operationName, variables, extensions} = JSON.parse(String(init?.body));
            expect(init?.method).toBe("POST");
            const id = extensions.persistedQuery.sha256Hash;
            const isFeed = operationName === "TransactionsFeedView";
            expect(id).toBe(isFeed ? hash : ids[operationName as keyof typeof ids]);
            expect(url).toBe(YANDEX_BANK + (isFeed ? "/web-transactions-bff/api" : "") + "/graphql?operationId=" + id);
            if (operationName === "HomeProductsV2") return Response.json({data: {homeProducts: {products: [{id: "CARD"}]}}});
            if (operationName === "SavingsAccountsList") return Response.json({data: {bankUser: {savingsAccounts: {items: []}}}});
            expect(variables.size).toBe(100);
            const item = {id: "op", date: "2026-11-05", statusCode: "CLEAR", direction: "DEBIT", amount: {money: {amount: "3.25", currency: "BYN"}}};
            const feed = variables.cursor ? {items: []} : {items: [item], cursor: "page2"};
            return Response.json({data: {getTransactionsFeedView: feed}});
        });
        const [rows] = await bank.getTransactions!(params);
        expect(rows).toMatchObject([{external_id: "op", amount: -3.25, currency: "BYN"}]);
        expect(fetchMock).toHaveBeenCalledTimes(4);
        expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body)).variables.cursor).toBe("page2");
    });

    it("не отправляет пустой operationId и не кеширует неудачную подготовку", async () => {
        files.set(savings, `<script src="${app}queries.js"></script>`);
        files.set(app + "queries.js", JSON.stringify({...ids, HomeProductsV2: ""}));
        files.set(YANDEX_BANK + "/my", `<script src="${cdn}web-pay-home-ssr/v1/_next/static/chunks/bootstrap.js"></script>`);
        files.set(history, "");
        await expect(bank.prepare!(params)).rejects.toThrow("HomeProductsV2");
        await expect(bank.getAccounts!(params)).rejects.toThrow("HomeProductsV2");
        expect(fetchMock.mock.calls.every(([, options]) => options?.method === "GET")).toBe(true);
        files.set(app + "queries.js", JSON.stringify(ids));
        files.set(YANDEX_BANK + "/graphql?operationId=" + ids.HomeProductsV2, JSON.stringify({errors: [{message: "failure"}]}));
        await expect(bank.getAccounts!(params)).rejects.toThrow("не выполнил запрос HomeProductsV2");
    });

    it("распознаёт проверку Яндекса до загрузки скриптов", async () => {
        files.set(savings, '<title>Вы не робот?</title><script src="/captcha.js"></script>');
        await expect(fetchBankQueries()).rejects.toThrow("пройдите проверку");
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("после сетевой ошибки заново находит словарь и привязывает проводку к Сейву", async () => {
        files.set(YANDEX_BANK + "/my", '<script src="/old.js"></script>');
        files.set(YANDEX_BANK + "/old.js", JSON.stringify(ids));
        await bank.prepare!(params);
        await expect(bank.getAccounts!(params)).rejects.toThrow("Unexpected request");

        const updated = {...ids, HomeProductsV2: "e".repeat(64)};
        files.set(savings, '<script src="/new.js"></script>');
        files.set(YANDEX_BANK + "/new.js", JSON.stringify(updated));
        const api = YANDEX_BANK + "/graphql?operationId=";
        files.set(api + updated.HomeProductsV2, JSON.stringify({data: {homeProducts: {products: []}}}));
        files.set(api + updated.SavingsAccountsList, JSON.stringify({data: {bankUser: {savingsAccounts: {items: [{id: "save1"}]}}}}));
        const item = {
            id: "FEED_VIEW::save1", date: "2026-11-05", statusCode: "CLEAR", direction: "DEBIT",
            accountAmount: {amount: "100", currency: {name: "RUR"}}, amount: {money: {amount: "1", currency: "USD"}},
        };
        files.set(api + updated.GetTransactionFeedView, JSON.stringify({data: {getTransactionsFeedView: {items: [item]}}}));
        const [rows] = await bank.getTransactions!(params);
        expect(rows).toMatchObject([{account: "yandex_save1", amount: -100, currency: "RUB", original_amount: -1, original_currency: "USD"}]);
    });

    it("не отправляет операции невыбранного Сейва как операции карты", async () => {
        files.set(savings, '<script src="/queries.js"></script>');
        files.set(YANDEX_BANK + "/queries.js", JSON.stringify(ids));
        const api = YANDEX_BANK + "/graphql?operationId=";
        files.set(api + ids.HomeProductsV2, JSON.stringify({data: {homeProducts: {products: [{id: "CARD"}]}}}));
        files.set(api + ids.SavingsAccountsList, JSON.stringify({data: {bankUser: {savingsAccounts: {items: [{id: "save1"}]}}}}));
        const item = {date: "2026-11-05", statusCode: "CLEAR", direction: "DEBIT", accountAmount: {amount: "1", currency: "RUB"}};
        files.set(api + ids.GetTransactionFeedView, JSON.stringify({data: {getTransactionsFeedView: {items: [
            {...item, id: "FEED_VIEW::save1"}, {...item, id: "card-op"},
        ]}}}));
        await bank.prepare!(params);
        const [[card]] = await bank.getAccounts!(params);
        const [rows] = await bank.getTransactions!({config: {accounts: card.external_id}});
        expect(rows).toMatchObject([{account: card.external_id, external_id: "card-op"}]);
    });

    it("не выдаёт отсутствие идентификатора ленты за пустую историю", async () => {
        files.set(savings, '<script src="/queries.js"></script>');
        files.set(YANDEX_BANK + "/queries.js", JSON.stringify({...ids, GetTransactionFeedView: "invalid"}));
        files.set(history, "");
        await expect(bank.prepare!(params)).rejects.toThrow("TransactionsFeedView");
        expect(fetchMock.mock.calls.every(([, options]) => options?.method === "GET")).toBe(true);
    });
});
