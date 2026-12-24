import {readAccountFilters} from "@/shared/finbase/account-filters";
import {queryList, type QueryPatch} from "@/shared/query-params";
import type {DynamicsBucket} from "./account-dynamics-table";
import {statisticsRangeFromParams} from "./statistics-period";
import {readComparisonYears, type CategoryLevel, type ComparisonBucket, type MoneyFlow} from "./year-comparison";

export const statisticsQuery = (params: URLSearchParams) => {
    const accounts = readAccountFilters(params);
    const detail = params.get("bucket");
    const bucket: DynamicsBucket = detail === "week" || detail === "year" ? detail : "month";
    const categoryLevel: CategoryLevel = params.get("categoryLevel") === "children" ? "children" : "root";
    const flow = params.get("moneyFlow");
    const moneyFlow: MoneyFlow = flow === "income" || flow === "expense" ? flow : "both";
    const comparisonBucket: ComparisonBucket = params.get("comparisonBucket") === "quarter" ? "quarter" : "month";
    const month = Number(params.get("comparisonMonth"));
    const comparisonMonth = Number.isInteger(month) && month >= 1 && month <= 12 ? month : null;
    return {
        ...accounts,
        currency: accounts.currency || "RUB",
        ...statisticsRangeFromParams(params),
        categories: queryList(params, "categories"),
        tags: queryList(params, "tags"),
        bucket,
        hideZero: params.get("hideZero") === "1",
        filtersOpen: params.get("filters") !== "closed",
        drill: params.get("drill") || null,
        years: readComparisonYears(queryList(params, "years")),
        categoryLevel,
        moneyFlow,
        comparisonMonth,
        comparisonBucket,
        comparisonView: params.get("view") === "comparison" || (!params.has("view") && params.get("comparisonFx") === "1"),
        comparisonCurrency: params.get("comparisonCurrency")?.trim().toUpperCase() || accounts.currency || "RUB",
    };
};

// Keep cross-currency selections out of the single-currency overview and Data links.
export const comparisonFilters = (params: URLSearchParams) => {
    const filters = new URLSearchParams();
    for (const [key, value] of params) {
        if (key.startsWith("compare.")) filters.set(key.slice("compare.".length), value);
    }
    return {
        ...readAccountFilters(filters), currency: "",
        categories: queryList(filters, "categories"), tags: queryList(filters, "tags"),
    };
};

export const comparisonPatch = (patch: QueryPatch): QueryPatch =>
    Object.fromEntries(Object.entries(patch).map(([key, value]) => ["compare." + key, value]));
