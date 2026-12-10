import {queryList} from "../query-params";

export const ACCOUNT_FILTER_KEYS = ["accounts", "groups", "providers", "owners", "currency"] as const;
export const WITHOUT_OWNER = "__without_owner__";
export const WITHOUT_PROVIDER = "__without_provider__";

export const ACCOUNT_GROUPS = [
    {id: "checking", label: "Расчётные"},
    {id: "savings", label: "Сберегательные"},
    {id: "cash", label: "Наличные"},
    {id: "credit", label: "Кредитные"},
];

export interface AccountFilters {
    accounts: string[];
    groups: string[];
    providers: string[];
    owners: string[];
    currency: string;
}

export interface FilterableAccount {
    id: string;
    name: string;
    currency: string;
    type: string;
    provider_code: string;
    owner: string;
}

export const readAccountFilters = (params: URLSearchParams): AccountFilters => ({
    accounts: queryList(params, "accounts"),
    groups: queryList(params, "groups"),
    providers: queryList(params, "providers"),
    owners: queryList(params, "owners"),
    currency: params.get("currency")?.trim().toUpperCase() ?? "",
});

export const accountCurrency = (account: {currency: string}): string => account.currency.trim().toUpperCase() || "RUB";

export const matchesAccountFilters = (account: FilterableAccount, filters: AccountFilters): boolean =>
    (!filters.accounts.length || filters.accounts.includes(account.id))
    && (!filters.groups.length || filters.groups.includes(account.type))
    && (!filters.providers.length || filters.providers.includes(account.provider_code || WITHOUT_PROVIDER))
    && (!filters.owners.length || filters.owners.includes(account.owner || WITHOUT_OWNER))
    && (!filters.currency || accountCurrency(account) === filters.currency);

const matchAny = (field: string, values: string[], emptySentinel?: string): string => {
    const conditions = values.map(value => `${field} = ${JSON.stringify(value === emptySentinel ? "" : value)}`);
    return conditions.length > 1 ? `(${conditions.join(" || ")})` : conditions[0] ?? "";
};

const conditionsForAccount = (filters: AccountFilters, relation = ""): string => {
    const field = (name: string) => relation ? `${relation}.${name}` : name;
    return [
        matchAny(relation || "id", filters.accounts),
        matchAny(field("type"), filters.groups),
        matchAny(field("provider_code"), filters.providers, WITHOUT_PROVIDER),
        matchAny(field("owner"), filters.owners, WITHOUT_OWNER),
        filters.currency && matchAny(field("currency"), [filters.currency]),
    ].filter(Boolean).join(" && ");
};

export const accountRecordFilter = (filters: AccountFilters, collection: "accounts" | "transactions" | "transfers"): string => {
    if (collection === "accounts") return conditionsForAccount(filters);
    if (collection === "transactions") return conditionsForAccount(filters, "account");
    const incoming = conditionsForAccount(filters, "inflow_transaction.account");
    const outgoing = conditionsForAccount(filters, "outflow_transaction.account");
    return incoming ? `((${incoming}) || (${outgoing}))` : "";
};
