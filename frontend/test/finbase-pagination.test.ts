import {afterEach, describe, expect, it, vi} from "vitest";
import {FinbaseService} from "@/shared/providers/services/finbase/finbase-service";
import {buildDataFilter} from "@/pages/data/data-filter";
import {COLLECTIONS} from "@/pages/data/finbase-schema";
import {formatMoney, formatMoneyAmount, isZeroMoney} from "@/shared/finbase/money";
import {textMatcher} from "@/shared/search";
import {manualTransactionExternalId} from "@/shared/finbase/manual-transaction";

const token = "aaa.bbb.ccc";

afterEach(() => vi.unstubAllGlobals());

describe("пагинация Finbase", () => {
    it("не маскирует недействительный сеанс под пустую базу", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response("Unauthorized", {status: 401})));
        const service = new FinbaseService("https://finbase.example", token);
        await expect(service.getTransfersPage(1, 20, "pending")).rejects.toThrow("сеанс истёк или отозван");
    });

    it("запрашивает только одну страницу переводов с серверным фильтром", async () => {
        const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
            page: 1,
            perPage: 20,
            totalItems: 125,
            totalPages: 7,
            items: [],
        }), {status: 200, headers: {"Content-Type": "application/json"}}));
        vi.stubGlobal("fetch", fetchMock);

        const service = new FinbaseService("https://finbase.example", token);
        const result = await service.getTransfersPage(1, 20, "pending");

        expect(result.totalItems).toBe(125);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const url = new URL(String(fetchMock.mock.calls[0][0]));
        expect(url.searchParams.get("page")).toBe("1");
        expect(url.searchParams.get("perPage")).toBe("20");
        expect(url.searchParams.get("filter")).toBe('status = "pending"');
    });

    it("разбивает запрос деталей операций на ограниченные пачки", async () => {
        const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
            page: 1,
            perPage: 40,
            totalItems: 0,
            totalPages: 0,
            items: [],
        }), {status: 200, headers: {"Content-Type": "application/json"}}));
        vi.stubGlobal("fetch", fetchMock);

        const service = new FinbaseService("https://finbase.example", token);
        await service.getTransactionsByIds(Array.from({length: 85}, (_, index) => `transaction-${index}`));

        expect(fetchMock).toHaveBeenCalledTimes(3);
        const perPages = fetchMock.mock.calls.map(call => new URL(String(call[0])).searchParams.get("perPage"));
        expect(perPages).toEqual(["40", "40", "5"]);
    });

    it("передаёт период и все счета одним фильтром view", async () => {
        const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
            page: 1,
            perPage: 200,
            totalItems: 0,
            totalPages: 0,
            items: [],
        }), {status: 200, headers: {"Content-Type": "application/json"}}));
        vi.stubGlobal("fetch", fetchMock);

        const service = new FinbaseService("https://finbase.example", token);
        await service.getDailyFlows(["account-1", "account-2"], "2026-08-01", "2026-08-31");

        const url = new URL(String(fetchMock.mock.calls[0][0]));
        expect(url.searchParams.get("filter")).toBe(
            '(account = "account-1" || account = "account-2") && day >= "2026-08-01" && day <= "2026-08-31"',
        );
    });

    it("загружает только одну страницу операций выбранной группы", async () => {
        const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
            page: 1,
            perPage: 50,
            totalItems: 84,
            totalPages: 2,
            items: [],
        }), {status: 200, headers: {"Content-Type": "application/json"}}));
        vi.stubGlobal("fetch", fetchMock);

        const service = new FinbaseService("https://finbase.example", token);
        const result = await service.getOperationGroupTransactionsPage({
            id: "group-1",
            group_key: "яндекс лавка:expense",
            name: "Яндекс Лавка",
            transaction_type: "expense",
            transactions_count: 84,
            total: -42000,
            first_date: "2026-01-01",
            last_date: "2026-08-01",
        }, 1, 50);

        expect(result.totalItems).toBe(84);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const url = new URL(String(fetchMock.mock.calls[0][0]));
        expect(url.searchParams.get("perPage")).toBe("50");
        expect(url.searchParams.get("sort")).toBe("-date");
        expect(url.searchParams.get("filter")).toBe(
            'category = "" && account.excluded_report_at = "" && note:lower = "Яндекс Лавка" && amount < 0',
        );
    });

    it("открывает одну группу по offset для интерактивной разметки", async () => {
        const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
            page: 4,
            perPage: 1,
            totalItems: 12,
            totalPages: 12,
            items: [],
        }), {status: 200, headers: {"Content-Type": "application/json"}}));
        vi.stubGlobal("fetch", fetchMock);

        const service = new FinbaseService("https://finbase.example", token);
        await service.getOperationGroupsPage(4, 1);

        const url = new URL(String(fetchMock.mock.calls[0][0]));
        expect(url.searchParams.get("page")).toBe("4");
        expect(url.searchParams.get("perPage")).toBe("1");
        expect(url.searchParams.get("sort")).toBe("-transactions_count");
    });

    it("массово размечает только уникальные выбранные операции", async () => {
        const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({id: "updated"}), {
            status: 200,
            headers: {"Content-Type": "application/json"},
        }));
        vi.stubGlobal("fetch", fetchMock);

        const service = new FinbaseService("https://finbase.example", token);
        await service.categorizeTransactions(["transaction-1", "transaction-2", "transaction-1"], "category-1", 2);

        expect(fetchMock).toHaveBeenCalledTimes(2);
        for (const [input, init] of fetchMock.mock.calls) {
            expect(init?.method).toBe("PATCH");
            expect(new URL(String(input)).pathname).toMatch(/\/collections\/transactions\/records\/transaction-[12]$/);
            expect(JSON.parse(String(init?.body))).toEqual({category: "category-1"});
        }
    });

    it("ищет операции перевода на сервере по направлению, сумме и счёту", async () => {
        const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
            page: 1,
            perPage: 40,
            totalItems: 0,
            totalPages: 0,
            items: [],
        }), {status: 200, headers: {"Content-Type": "application/json"}}));
        vi.stubGlobal("fetch", fetchMock);

        const service = new FinbaseService("https://finbase.example", token);
        await service.searchTransactions("1 500,50", "expense", ["account-1"]);

        const url = new URL(String(fetchMock.mock.calls[0][0]));
        expect(url.searchParams.get("sort")).toBe("-date");
        expect(url.searchParams.get("filter")).toBe(
            'amount < 0 && (note ~ "1 500,50" || external_id ~ "1 500,50" || account = "account-1" || amount = -1500.5)',
        );
    });

    it("обновляет уже найденную автодетектором пару вместо создания дубля", async () => {
        const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
            if (init?.method === "GET") {
                return new Response(JSON.stringify({
                    page: 1,
                    perPage: 200,
                    totalItems: 1,
                    totalPages: 1,
                    items: [{id: "transfer-1", inflow_transaction: "in-1", outflow_transaction: "out-1", status: "pending", notes: ""}],
                }), {status: 200, headers: {"Content-Type": "application/json"}});
            }
            return new Response(JSON.stringify({id: "transfer-1", status: "accepted"}), {
                status: 200,
                headers: {"Content-Type": "application/json"},
            });
        });
        vi.stubGlobal("fetch", fetchMock);

        const service = new FinbaseService("https://finbase.example", token);
        await service.saveTransfer({inflow_transaction: "in-1", outflow_transaction: "out-1", status: "accepted"});

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(fetchMock.mock.calls[1][1]?.method).toBe("PATCH");
        expect(new URL(String(fetchMock.mock.calls[1][0])).pathname).toContain("/transfers/records/transfer-1");
    });
});

describe("ручные external_id", () => {
    it("включает код провайдера, marker manual и UUID", () => {
        expect(manualTransactionExternalId({provider_code: "T Bank"}, "123e4567-e89b-12d3-a456-426614174000"))
            .toBe("t-bank_manual_123e4567-e89b-12d3-a456-426614174000");
        expect(manualTransactionExternalId({provider_code: ""}, "uuid"))
            .toBe("finbase_manual_uuid");
    });
});

describe("отображение денежных сумм", () => {
    it("выводит копейки и нормализует отрицательный ноль", () => {
        expect(formatMoneyAmount(-2.91e-11)).toBe("0,00");
        expect(formatMoneyAmount(5)).toBe("5,00");
        expect(formatMoney(-0, "rub")).toBe("0,00\u00a0₽");
        expect(formatMoneyAmount(-0.005)).toBe("-0,01");
        expect(isZeroMoney(0.0049)).toBe(true);
        expect(isZeroMoney(0.005)).toBe(false);
    });
});

describe("серверные фильтры таблицы данных", () => {
    const transactions = COLLECTIONS.find(item => item.collection === "transactions")!;
    const accounts = COLLECTIONS.find(item => item.collection === "accounts")!;

    it("собирает поиск, пустые связи, период и направление операции", () => {
        const filter = buildDataFilter(
            transactions,
            "кофе",
            {category: "__empty_relation__", tags: "__empty_relation__"},
            "2026-08-01",
            "2026-08-31",
            "expense",
        );
        expect(filter).toContain('note ~ "кофе" || note ~ "Кофе" || note ~ "КОФЕ"');
        expect(filter).toContain('external_id ~ "кофе"');
        expect(filter).toContain(
            '&& category = "" && tags:length = 0 && date >= "2026-08-01T00:00:00.000Z"'
            + ' && date < "2026-09-01T00:00:00.000Z" && amount < 0',
        );
    });

    it("совмещает поиск по счёту и сумме со знаком и разделителями", () => {
        const relationOptions = new Map([["accounts", [{id: "main", label: "Яндекс Банк"}]]]);
        const filter = buildDataFilter(transactions, "яндекс −1\u202f234,56 ₽", {}, "", "", "", {relationOptions});
        expect(filter).toContain('account = "main") && (');
        expect(filter).toContain('(amount > -1234.565 && amount <= -1234.555)');
        expect(filter).not.toContain('amount >= 1234.');
    });

    it("ищет сумму без знака в поступлениях и расходах", () => {
        const filter = buildDataFilter(transactions, "898,00", {}, "", "", "");
        expect(filter).toContain('(amount >= 897.995 && amount < 898.005)');
        expect(filter).toContain('(amount > -898.005 && amount <= -897.995)');
    });

    it("фильтрует нулевые остатки на сервере с точностью отображения", () => {
        expect(buildDataFilter(accounts, "", {}, "", "", "")).toBe("");
        expect(buildDataFilter(accounts, "", {}, "", "", "", {hideZeroBalances: true}))
            .toBe("(balance <= -0.005 || balance >= 0.005)");
    });

    it("находит слова в выпадающих списках независимо от порядка, регистра и ё", () => {
        expect(textMatcher("  Данил   счет  ")("Счёт Данила")).toBe(true);
    });
});

describe("запись операций Finbase", () => {
    it("при повторном CSV-импорте пропускает существующие и повторяющиеся external_id", async () => {
        const created: Record<string, unknown>[] = [];
        const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
            if (init?.method === "POST") {
                created.push(JSON.parse(String(init.body)) as Record<string, unknown>);
                return new Response(JSON.stringify({id: "created"}), {status: 200, headers: {"Content-Type": "application/json"}});
            }
            return new Response(JSON.stringify({
                page: 1,
                perPage: 2,
                totalItems: 1,
                totalPages: 1,
                items: [{id: "existing", external_id: "csv-existing"}],
            }), {status: 200, headers: {"Content-Type": "application/json"}});
        });
        vi.stubGlobal("fetch", fetchMock);

        const service = new FinbaseService("https://finbase.example", token);
        const result = await service.importTransactions([
            {external_id: "csv-existing"},
            {external_id: "csv-new"},
            {external_id: "csv-new"},
        ]);

        expect(result).toEqual({created: 1, skipped: 2, failures: []});
        expect(created).toEqual([{external_id: "csv-new"}]);
    });

    it("добавляет provider_code к external_id и разрешает нулевую сумму", async () => {
        const created: Record<string, unknown>[] = [];
        const accounts = [
            {id: "account-tbank", external_id: "tbank-account", provider_code: "tbank"},
            {id: "account-sber", external_id: "sber-account", provider_code: "sber"},
        ];
        const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
            const url = new URL(String(input));
            if (url.pathname.endsWith("/collections/accounts/records")) {
                return new Response(JSON.stringify({
                    page: 1,
                    perPage: 200,
                    totalItems: accounts.length,
                    totalPages: 1,
                    items: accounts,
                }), {status: 200, headers: {"Content-Type": "application/json"}});
            }
            if (init?.method === "POST") {
                created.push(JSON.parse(String(init.body)) as Record<string, unknown>);
                return new Response(JSON.stringify({id: `transaction-${created.length}`}), {
                    status: 200,
                    headers: {"Content-Type": "application/json"},
                });
            }
            return new Response(JSON.stringify({
                page: 1,
                perPage: 200,
                totalItems: 0,
                totalPages: 0,
                items: [],
            }), {status: 200, headers: {"Content-Type": "application/json"}});
        });
        vi.stubGlobal("fetch", fetchMock);

        const service = new FinbaseService("https://finbase.example", token);
        await service.createTransactionsIfNotExists([
            {
                account: "tbank-account",
                category: "",
                tags: [],
                date: "2026-08-21T12:00:00Z",
                amount: 0,
                currency: "RUB",
                note: "Нулевая операция",
                external_id: "same-id",
            },
            {
                account: "sber-account",
                category: "",
                tags: [],
                date: "2026-08-21T12:00:00Z",
                amount: -100,
                currency: "RUB",
                note: "Расход",
                external_id: "same-id",
            },
        ]);

        expect(created).toHaveLength(2);
        expect(created[0]).toMatchObject({external_id: "tbank_same-id", amount: 0});
        expect(created[1]).toMatchObject({external_id: "sber_same-id", amount: -100});
    });
});
