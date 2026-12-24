import {readAccountFilters} from "@/shared/finbase/account-filters";
import {queryList} from "@/shared/query-params";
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
        comparisonFx: params.get("comparisonFx") === "1",
    };
};
