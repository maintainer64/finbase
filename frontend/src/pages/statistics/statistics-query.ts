import {readAccountFilters} from "@/shared/finbase/account-filters";
import {queryList} from "@/shared/query-params";
import type {DynamicsBucket} from "./account-dynamics-table";
import {statisticsRangeFromParams} from "./statistics-period";

export const statisticsQuery = (params: URLSearchParams) => {
    const accounts = readAccountFilters(params);
    const detail = params.get("bucket");
    const bucket: DynamicsBucket = detail === "week" || detail === "year" ? detail : "month";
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
    };
};
