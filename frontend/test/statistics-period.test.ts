import {comparisonFilters, comparisonPatch, statisticsQuery} from "@/pages/statistics/statistics-query";
import {patchQueryParams} from "@/shared/query-params";
import {accountRecordFilter, matchesAccountFilters, WITHOUT_PROVIDER} from "@/shared/finbase/account-filters";
import {afterEach, describe, expect, it, vi} from "vitest";
import {statisticsRangeFromParams} from "@/pages/statistics/statistics-period";
import {balancePeriods, compareMonths, comparisonAmounts, monthlyFlowTotals} from "@/pages/statistics/year-comparison";

afterEach(() => vi.useRealTimers());

describe("период и детализация статистики", () => {
    it("по умолчанию выбирает текущий год", () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 7, 22, 12));

        expect(statisticsRangeFromParams(new URLSearchParams())).toEqual({
            period: "year",
            from: "2026-01-01",
            to: "2026-08-22",
        });
    });

    it("сохраняет явный выбор всего времени", () => {
        expect(statisticsRangeFromParams(new URLSearchParams("period=all"))).toEqual({
            period: "all",
            from: "",
            to: "",
        });
    });
});

describe("общие фильтры счетов в ссылках", () => {
    it("восстанавливает отчёт по ссылке вместе с выбранными датами и детализацией", () => {
        const params = patchQueryParams(new URLSearchParams("currency=USD"), {
            currency: "BYN", accounts: ["account-a"], groups: ["checking"], providers: ["statusbank"],
            owners: ["owner-a"], categories: ["cat-a"], tags: ["tag-a"], bucket: "week",
            period: "custom", from: "", to: "2026-09-17", hideZero: "1", filters: "closed", drill: "cat-child",
            years: ["2026", "2024", "2026", "bad"], categoryLevel: "children", moneyFlow: "expense", comparisonMonth: "10",
        });
        const result = statisticsQuery(new URLSearchParams(params.toString()));
        expect(result).toEqual({
            currency: "BYN", accounts: ["account-a"], groups: ["checking"], providers: ["statusbank"],
            owners: ["owner-a"], categories: ["cat-a"], tags: ["tag-a"], bucket: "week",
            period: "custom", from: "", to: "2026-09-17", hideZero: true, filtersOpen: false, drill: "cat-child",
            years: ["2024", "2026"], categoryLevel: "children", moneyFlow: "expense", comparisonMonth: 10,
            comparisonBucket: "month", comparisonView: false, comparisonCurrency: "BYN",
        });
        expect(statisticsQuery(patchQueryParams(params, {accounts: [], drill: null})).accounts).toEqual([]);
    });

    it("применяет весь фильтр к одному счёту на любой стороне перевода", () => {
        const filters = statisticsQuery(new URLSearchParams(`groups=checking&providers=${WITHOUT_PROVIDER}&currency=USD`));
        expect(matchesAccountFilters({
            id: "a", name: "Карта", type: "checking", currency: "USD", owner: "owner", provider_code: "",
        }, filters)).toBe(true);
        expect(accountRecordFilter(filters, "transfers")).toBe(
            '((inflow_transaction.account.type = "checking" && inflow_transaction.account.provider_code = ""'
            + ' && inflow_transaction.account.currency = "USD") || (outflow_transaction.account.type = "checking"'
            + ' && outflow_transaction.account.provider_code = "" && outflow_transaction.account.currency = "USD"))',
        );
    });
});

describe("сравнение месяцев разных лет", () => {
    const categories = [
        {id: "food", name: "Еда", color: "#d20a0a", parent_category: ""},
        {id: "cafe", name: "Кафе", color: "#d20a0a", parent_category: "food"},
        {id: "shop", name: "Супермаркет", color: "#d20a0a", parent_category: "food"},
    ];
    const split = (day: string, category: string, delta: number) => ({
        id: day + category + delta, account: "card", day, category, tags: [], delta,
    });
    const rows = [
        split("2026-01-12", "cafe", -300),
        split("2026-01-13", "shop", -400),
        split("2026-01-14", "shop", 80),
        split("2025-01-02", "shop", -100),
        split("2025-02-02", "", -20),
        split("2024-01-02", "shop", 5000),
    ];

    it("сопоставляет одинаковые месяцы и хранит доходы и расходы раздельно", () => {
        expect(monthlyFlowTotals(rows, ["2026"]).get("2026")?.income[0]).toBe(80);
        expect(monthlyFlowTotals(rows, ["2026"]).get("2026")?.expense[0]).toBe(-700);
        const [food, unclassified] = compareMonths(rows, categories, ["2025", "2026"], "root");
        expect([food.label, unclassified.label]).toEqual(["Еда", "Без категории"]);
        expect(food.years.get("2025")?.expense.slice(0, 2)).toEqual([-100, 0]);
        expect(food.years.get("2026")?.expense[0]).toBe(-700);
        expect(food.years.get("2026")?.income[0]).toBe(80);
        expect(unclassified.years.get("2025")?.expense[1]).toBe(-20);
    });

    it("отличает переводы с категорией, пустую и недоступную категории", () => {
        const transfer = {id: "transfers", name: "Переводы", color: "#64748b", parent_category: ""};
        const groups = compareMonths([
            split("2026-01-12", transfer.id, -100),
            split("2026-01-12", "unknown-id", -200),
            split("2026-01-12", "", -300),
        ], [...categories, transfer], ["2026"], "root");
        const byId = new Map(groups.map(group => [group.id, group]));
        expect(byId.get(transfer.id)?.label).toBe("Переводы");
        expect(byId.get("unknown-id")?.label).toBe("Категория недоступна");
        expect(byId.get("")?.label).toBe("Без категории");
        expect(byId.get("")?.years.get("2026")?.expense[0]).toBe(-300);
    });

    it("отделяет выбранную валюту и фильтры сравнения от обычного обзора", () => {
        const params = new URLSearchParams("currency=USD&accounts=a&view=comparison&comparisonCurrency=BYN");
        const patch = comparisonPatch({accounts: ["b", "c"], categories: ["cafe"], providers: ["sber"]});
        const result = patchQueryParams(params, patch);
        expect(statisticsQuery(result)).toMatchObject({currency: "USD", accounts: ["a"], comparisonCurrency: "BYN", comparisonView: true});
        expect(comparisonFilters(result)).toMatchObject({currency: "", accounts: ["b", "c"], categories: ["cafe"], providers: ["sber"]});
        expect(statisticsQuery(new URLSearchParams("comparisonFx=1&comparisonBucket=quarter"))).toMatchObject({
            moneyFlow: "both", comparisonView: true, comparisonBucket: "quarter", comparisonMonth: null,
        });
    });

    it("берёт последний остаток квартала и суммирует движения и переоценку отдельно", () => {
        const months = [
            {day: "2025-01-31", opening: 9000, closing: 9500, revaluation: 500, movement: 0, transfers: 0},
            {day: "2025-02-28", opening: 9500, closing: 8800, revaluation: -500, movement: -200, transfers: 0},
            {day: "2025-03-31", opening: 8800, closing: 8900, revaluation: 50, movement: 50, transfers: 30},
            {day: "2025-04-02", opening: 8900, closing: 8850, revaluation: -50, movement: 0, transfers: 0},
        ];
        expect(balancePeriods(months, "quarter")).toEqual([
            {day: "2025-03-31", opening: 9000, closing: 8900, revaluation: 50, movement: -150, transfers: 30},
            months[3],
        ]);
        expect(balancePeriods(months, "month")).toEqual(months);
        expect(comparisonAmounts([1, 2, 3, 4, 5, 6, 0, 0, 1, 0, 0, 2], "quarter")).toEqual([6, 15, 1, 2]);
    });

    it("даёт подкатегориям общий порядок для всех лет и разные цвета", () => {
        const groups = compareMonths(rows, categories, ["2025", "2026"], "children");
        expect(groups.map(group => group.label)).toEqual(["Еда → Кафе", "Еда → Супермаркет", "Без категории"]);
        expect(groups[0].years.has("2025")).toBe(false);
        expect(groups[1].years.get("2026")?.expense[0]).toBe(-400);
        expect(groups[0].color).not.toBe(groups[1].color);
    });
});
