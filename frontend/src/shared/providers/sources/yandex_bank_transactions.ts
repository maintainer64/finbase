import type {Account, OnProgress, ProviderAny, ProviderParams, Transaction} from "../base";
import {getCookieByName, getMaxTransactions} from "@/shared/utils";
import {swFetch} from "@/shared/sw-fetch";
import {getAccountName, getCurrencyCodeMap, getFullNotice, logItems, filterByConfig, originalMoney} from "@/shared/providers/utils";
import {isYandexServiceOnlyOperation} from "./yandex-operation-id";
import {type BankQuery, fetchBankQueries, YANDEX_BANK as BASE_URL} from "./yandex-bank-queries";

const PREFIX_BANK = "yandex_";

let queries: ReturnType<typeof fetchBankQueries> | undefined;

// Окно синхронизации вызывает prepare, экспорт и настройки сразу запрашивают счета.
function getQueries(onProgress?: OnProgress) {
    queries ??= fetchBankQueries(onProgress).catch(error => {
        queries = undefined;
        throw error;
    });
    return queries;
}

async function queryBank(query: BankQuery, variables: Record<string, unknown>) {
    const {name: operationName, hash: operationId, path} = query;
    if (!/^[a-f0-9]{64}$/.test(operationId)) throw new Error(`Яндекс-Банк — не найден идентификатор ${operationName}.`);
    try {
        const response = await swFetch(`${BASE_URL}${path}?operationId=${operationId}`, {
            method: "POST",
            credentials: "include",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                operationName, variables,
                extensions: {persistedQuery: {version: 1, sha256Hash: operationId}},
            }),
        });
        const result = await response.json();
        if (result?.errors?.length || !result?.data) {
            throw new Error(`Яндекс-Банк не выполнил запрос ${operationName}. Проверьте вход в банк и повторите синхронизацию.`);
        }
        return result;
    } catch (error) {
        queries = undefined;
        throw error;
    }
}

// Стабильный идентификатор карточного счёта в Finbase.
async function generateHashAccount(yandexLogin: string, id: string) {
    const encoder = new TextEncoder();
    const data = encoder.encode(`${yandexLogin};${id}`);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

export const yandexBankTransactions: ProviderAny = {
    getName: () => 'Яндекс-Банк',
    getUrl: () => BASE_URL,

    prepare: async (_params, onProgress) => {
        queries = undefined;
        await getQueries(onProgress);
    },

    getTransactions: async (params: ProviderParams): Promise<[Transaction[], any?]> => {
        // Resolve against every account before filtering. An unselected savings
        // operation must never be attributed to the default card.
        const [accounts] = await yandexBankTransactions.getAccounts?.({config: {...params.config, accounts: ""}}) || [[], undefined];
        const rows: Transaction[] = [];
        const maxLimit = getMaxTransactions(params.config['general-max-transactions']);
        const yandexLogin = await getCookieByName('yandex_login', BASE_URL);
        if (!yandexLogin) throw new Error("Войдите в Яндекс-Банк и повторите синхронизацию.");
        const {feed: feedQuery} = await getQueries();
        let operations = [];
        let cursor;

        while (true) {
            const page = await queryBank(feedQuery, {size: 100, cursor});
            const feed = page.data.getTransactionsFeedView;
            if (!Array.isArray(feed?.items)) throw new Error("Яндекс-Банк не вернул историю операций.");
            if (cursor && feed.cursor === cursor) throw new Error("Яндекс-Банк повторно вернул ту же страницу.");
            cursor = feed.cursor;
            operations.push(...feed.items);
            if (operations.length >= maxLimit || feed.isEmptyByFilter || !feed.items.length || !cursor) {
                break;
            }
        }
        operations = operations.slice(0, maxLimit)
        for (const operation of operations) {
            if (operation?.statusCode !== "CLEAR" || isYandexServiceOnlyOperation(operation.id)) continue;
            const plain = operation?.title?.plain;
            const compound = operation?.title?.compound?.firstPart && operation?.title?.compound?.secondPart ? `${operation?.title?.compound?.firstPart}->${operation?.title?.compound?.secondPart}` : '';
            const account = accounts.find((account) => operation?.id?.includes(account.external_id.replace(PREFIX_BANK, '')))
            const posted = operation?.accountAmount;
            const execution = operation?.amount?.money;
            const hasPostedAmount = posted?.amount != null && String(posted.amount).trim() !== ""
                && Number.isFinite(Number(posted.amount));
            const absoluteAmount = Math.abs(Number(hasPostedAmount ? posted.amount : execution?.amount ?? 0));
            const amount = operation?.direction === "CREDIT" ? absoluteAmount : -absoluteAmount;
            const originalCurrency = typeof execution?.currency === "string" ? execution.currency : execution?.currency?.name;
            const postedCurrency = typeof posted?.currency === "string" ? posted.currency : posted?.currency?.name;
            rows.push({
                account: account?.external_id || `${PREFIX_BANK}${await generateHashAccount(yandexLogin, "CARD")}`,
                category: "",
                tags: [],
                date: (new Date(operation?.date)).toISOString(),
                amount,
                currency: getCurrencyCodeMap(hasPostedAmount ? postedCurrency : originalCurrency),
                ...(hasPostedAmount ? originalMoney(execution?.amount, originalCurrency, amount) : {}),
                note: getFullNotice(
                    compound || plain || operation?.description || "",
                    operation?.comment,
                    operation?.description,
                    compound,
                    plain,
                    operation?.rightSubTitle,
                ),
                external_id: operation?.id,
            })
        }
        const filtered = filterByConfig(rows, params.config);
        logItems("Яндекс-Банк", `операций разобрано (отфильтровано ${filtered.length} из ${rows.length})`, filtered);
        return [filtered, operations];
    },

    getConfigKeys: () => ['general-max-transactions', 'user-name', 'accounts', 'date-start', 'date-end'],

    getAccounts: async (params: ProviderParams): Promise<[Account[], any?]> => {
        const rows: Account[] = [];
        const yandexLogin = await getCookieByName('yandex_login', BASE_URL);
        if (!yandexLogin) throw new Error("Войдите в Яндекс-Банк и повторите синхронизацию.");
        const {home, savings} = await getQueries();
        const homeData = await queryBank(home, {homeProductsInput: {}});
        const products = homeData.data.homeProducts?.products;
        if (!Array.isArray(products)) throw new Error("Яндекс-Банк не вернул список продуктов.");
        const card = products.find(product => product.id === "CARD");
        if (card) {
            rows.push({
                name: getAccountName("Карта Пэй", params.config['user-name'], 'Яндекс-Банк'),
                type: "checking",
                balance: 0,
                owner: "",
                currency: getCurrencyCodeMap(card.value?.currency),
                external_id: `${PREFIX_BANK}${await generateHashAccount(yandexLogin, "CARD")}`,
                provider_code: 'yandex',
                accountable_id: await generateHashAccount(yandexLogin, "CARD"),
                accountable_type: "Depository",
                notes: `Баланс: ${card.value?.amount} ${card.value?.currency}`,
                disabled_at: "",
                excluded_report_at: "",
            });
        }
        const savingAccounts = await queryBank(savings, {});
        const items = savingAccounts.data.bankUser?.savingsAccounts?.items;
        if (!Array.isArray(items)) throw new Error("Яндекс-Банк не вернул список накопительных счетов.");
        for (const item of items) {
            const isDeposit = item.productCode === "Deposit";
            const name = item.name || (isDeposit ? "Вклад" : "Накопительный счёт");
            const parts: string[] = [];
            if (item.interestRate) parts.push(`Ставка: ${item.interestRate}%`);
            if (item.accumulated?.amount) parts.push(`Начислено: ${item.accumulated.amount} ${item.accumulated.currency}`);
            if (item.expiresAt) parts.push(`До: ${item.expiresAt}`);
            const notes = parts.join(', ');
            rows.push({
                name: getAccountName(name, params.config['user-name'], 'Яндекс-Банк'),
                type: "savings",
                balance: 0,
                owner: "",
                currency: getCurrencyCodeMap(item.balance?.currency),
                external_id: `${PREFIX_BANK}${item.id}`,
                provider_code: 'yandex',
                accountable_id: item.id || '',
                accountable_type: "Depository",
                notes,
                disabled_at: "",
                excluded_report_at: "",
            });
        }
        const accountsFilter = params.config.accounts;
        const selectedSet = accountsFilter ? new Set(accountsFilter.split(',')) : null;
        const filtered = selectedSet ? rows.filter(r => selectedSet.has(r.external_id)) : rows;
        logItems("Яндекс-Банк", `счетов разобрано (отфильтровано ${filtered.length} из ${rows.length})`, filtered, undefined);
        return [filtered, {homeData, savingAccounts}];
    }
}
