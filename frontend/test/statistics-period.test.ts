import {statisticsQuery} from "@/pages/statistics/statistics-query";
import {patchQueryParams} from "@/shared/query-params";
import {accountRecordFilter, matchesAccountFilters, WITHOUT_PROVIDER} from "@/shared/finbase/account-filters";
import {afterEach, describe, expect, it, vi} from "vitest";
import {statisticsRangeFromParams} from "@/pages/statistics/statistics-period";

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
        });
        const result = statisticsQuery(new URLSearchParams(params.toString()));
        expect(result).toEqual({
            currency: "BYN", accounts: ["account-a"], groups: ["checking"], providers: ["statusbank"],
            owners: ["owner-a"], categories: ["cat-a"], tags: ["tag-a"], bucket: "week",
            period: "custom", from: "", to: "2026-09-17", hideZero: true, filtersOpen: false, drill: "cat-child",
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
