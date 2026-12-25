import type {OnProgress} from "../base";
import {swFetch} from "@/shared/sw-fetch";

export const YANDEX_BANK = "https://bank.yandex.ru";
const NAMES = ["HomeProductsV2", "SavingsAccountsList", "GetTransactionFeedView", "TransactionsFeedView"] as const;
type QueryName = typeof NAMES[number];
export type BankQuery = {name: QueryName; hash: string; path: string};
type BankQueries = Partial<Record<QueryName, BankQuery>>;

function readQueries(source: string, path: string, queries: BankQueries) {
    // webpack хранит словарь, а сгенерированные документы GraphQL — __meta__.hash.
    const add = (key: string, hash: string) => {
        const name = NAMES.find(name => name === key);
        if (name) queries[name] ??= {name, hash, path};
    };
    const pairs = /(?:^|[{,])\s*["']?(\w+)["']?\s*:\s*["']([a-f0-9]{64})["']/g;
    for (const [, key, hash] of source.matchAll(pairs)) add(key, hash);
    const documents = /__meta__:\{hash:"([a-f0-9]{64})"\},kind:"Document",definitions:\[\{kind:"OperationDefinition",operation:"query",name:\{kind:"Name",value:"(\w+)"/g;
    for (const [, hash, key] of source.matchAll(documents)) add(key, hash);
}

function webpackChunks(source: string, script: string): string[] {
    const map = source.match(/["']defaults-["']\s*\+\s*\w+\s*\+\s*["']\.["']\s*\+\s*\(?\{([^{}]*)\}\)?\s*\[\s*\w+\s*\]/);
    if (!map) return [];
    const entries = map[1].matchAll(/["']?([\w-]+)["']?\s*:\s*["']([\w-]+)["']/g);
    return Array.from(entries, ([, id, hash]) => new URL("defaults-" + id + "." + hash + ".js", script).href);
}

function pageScripts(doc: Document, page: string): Set<string> {
    const urls = new Set<string>();
    for (const tag of doc.querySelectorAll('script[src],link[rel="preload"][as="script"][href],link[rel="modulepreload"][href]')) {
        const ref = tag.getAttribute("src") || tag.getAttribute("href");
        if (!ref || !URL.canParse(ref, page)) continue;
        const url = new URL(ref, page);
        if (url.protocol !== "https:" || !url.pathname.endsWith(".js")) continue;
        if (url.origin !== YANDEX_BANK && url.origin !== "https://ourcdn-ext.prod.yb.yandex.net") continue;
        urls.add(url.href);
    }
    return urls;
}

async function bankPage(path: string) {
    const page = YANDEX_BANK + path;
    const response = await swFetch(page, {method: "GET", credentials: "include"}).catch(() => null);
    if (!response?.ok) return null;
    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    if (doc.querySelector("#checkbox-captcha-form") || /вы не робот/i.test(doc.title)) {
        throw new Error("Яндекс-Банк запрашивает проверку. Откройте банк, пройдите проверку и повторите синхронизацию.");
    }
    // У разделов Next.js разные адреса Apollo. Разрешены только пути на самом bank.yandex.ru.
    const endpoint = html.replaceAll('\\"', '"').match(/"path"\s*:\s*"(\/web-[\w-]+-bff\/api\/graphql)"/)?.[1] ?? "/graphql";
    return {scripts: pageScripts(doc, page), endpoint};
}

export async function fetchBankQueries(onProgress?: OnProgress) {
    const queries: BankQueries = {};
    const visited = new Set<string>();
    let failed = 0;
    // После перехода /my на Next.js полный словарь остался в приложении «Сейвы».
    // У нового раздела «История» своё имя операции и свой адрес GraphQL.
    for (const route of ["/my/savings", "/my", "/my/transactions-history"]) {
        if (route === "/my" && queries.HomeProductsV2 && queries.SavingsAccountsList) continue;
        const page = await bankPage(route);
        if (!page) {
            failed++;
            continue;
        }
        const {scripts, endpoint} = page;
        let current = 0;
        for (const url of scripts) {
            if (visited.has(url)) continue;
            visited.add(url);
            onProgress?.({stage: "Поиск запросов Яндекс-Банка…", current: ++current, total: scripts.size});
            let source: string;
            try {
                source = await (await swFetch(url, {method: "GET", credentials: "omit"})).text();
            } catch {
                failed++;
                continue;
            }
            readQueries(source, endpoint, queries);
            const feed = queries.GetTransactionFeedView ?? queries.TransactionsFeedView;
            if (feed && queries.SavingsAccountsList && queries.HomeProductsV2) {
                return {feed, savings: queries.SavingsAccountsList, home: queries.HomeProductsV2};
            }
            for (const chunk of webpackChunks(source, url)) scripts.add(chunk);
        }
    }
    const missing = [];
    if (!queries.HomeProductsV2) missing.push("HomeProductsV2");
    if (!queries.SavingsAccountsList) missing.push("SavingsAccountsList");
    if (!queries.GetTransactionFeedView && !queries.TransactionsFeedView) missing.push("TransactionsFeedView");
    const details = failed ? " Не загрузилось файлов: " + failed + "." : "";
    throw new Error("Яндекс-Банк — не найдены запросы " + missing.join(", ") + "." + details + " Проверьте вход в банк и повторите синхронизацию.");
}
