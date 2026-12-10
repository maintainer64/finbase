import {MONEY_ZERO_THRESHOLD} from "@/shared/finbase/money";
import {textMatcher} from "@/shared/search";
import type {CollectionSpec} from "./finbase-schema";

export const EMPTY_RELATION_FILTER = "__empty_relation__";

const filterValue = (value: string): string => JSON.stringify(value);

const nextDay = (day: string): string => {
    const date = new Date(`${day}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString();
};

type FilterOptions = {
    hideZeroBalances?: boolean;
    relationOptions?: ReadonlyMap<string, ReadonlyArray<{id: string; label: string}>>;
};

// PocketBase's SQLite LIKE folds ASCII case only.
const caseVariants = (term: string): string[] => {
    if (!/[а-яё]/iu.test(term)) return [term];
    const lower = term.toLocaleLowerCase("ru-RU");
    return [...new Set([term, lower, lower[0].toLocaleUpperCase("ru-RU") + lower.slice(1), lower.toLocaleUpperCase("ru-RU")])];
};

const amountConditions = (field: string, term: string): string[] => {
    const numeric = term.replaceAll(/\s|₽/g, "").replace("−", "-").replace(",", ".");
    if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(numeric)) return [];
    const value = Number(numeric);
    if (!Number.isFinite(value)) return [];

    const condition = (amount: number): string => {
        const lower = (amount - MONEY_ZERO_THRESHOLD).toFixed(3);
        const upper = (amount + MONEY_ZERO_THRESHOLD).toFixed(3);
        return `(${field} ${amount > 0 ? ">=" : ">"} ${lower} && ${field} ${amount < 0 ? "<=" : "<"} ${upper})`;
    };
    return value > 0 && !numeric.startsWith("+") ? [condition(value), condition(-value)] : [condition(value)];
};

const searchFilter = (coll: CollectionSpec, search: string, relationOptions: FilterOptions["relationOptions"]): string[] => {
    const terms = search.match(/[+−-]?\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?(?=\s|₽|$)|[^\s₽]+/g) ?? [];
    const textFields = coll.fields.filter(field => ["text", "textarea", "select"].includes(field.kind));
    const relationFields = coll.fields.filter(field => field.listable && field.relation);
    const moneyFields = coll.fields.filter(field => ["amount", "balance", "original_amount"].includes(field.name));

    return [...new Set(terms)].map(term => {
        const variants = caseVariants(term);
        const matches = textMatcher(term);
        const alternatives = [
            `id ~ ${filterValue(term)}`,
            ...textFields.flatMap(field => variants.map(variant => `${field.name} ~ ${filterValue(variant)}`)),
            ...relationFields.flatMap(field => (relationOptions?.get(field.relation!) ?? [])
                .filter(option => matches(option.label))
                .map(option => `${field.name} ${field.kind === "relation-many" ? "?=" : "="} ${filterValue(option.id)}`)),
            ...moneyFields.flatMap(field => amountConditions(field.name, term).map(condition =>
                field.name === "original_amount" ? `(original_currency != "" && ${condition})` : condition,
            )),
        ];
        return `(${alternatives.join(" || ")})`;
    });
};

export const buildDataFilter = (
    coll: CollectionSpec,
    search: string,
    fieldFilters: Record<string, string>,
    from: string,
    to: string,
    amountKind: "" | "income" | "expense",
    options: FilterOptions = {},
): string => {
    const filters = searchFilter(coll, search, options.relationOptions);

    if (options.hideZeroBalances && coll.collection === "accounts") {
        filters.push(`(balance <= -${MONEY_ZERO_THRESHOLD} || balance >= ${MONEY_ZERO_THRESHOLD})`);
    }

    for (const [fieldName, expected] of Object.entries(fieldFilters)) {
        if (!expected) continue;
        const field = coll.fields.find(item => item.name === fieldName);
        if (!field) continue;
        if (expected === EMPTY_RELATION_FILTER) {
            filters.push(field.kind === "relation-many" ? `${field.name}:length = 0` : `${field.name} = ""`);
        } else if (field.kind === "relation-many") {
            filters.push(`${field.name} ?= ${filterValue(expected)}`);
        } else {
            filters.push(`${field.name} = ${filterValue(expected)}`);
        }
    }

    const date = coll.fields.find(field => field.kind === "date" && field.listable && !field.readonly);
    if (date && from) filters.push(`${date.name} >= ${filterValue(`${from}T00:00:00.000Z`)}`);
    if (date && to) filters.push(`${date.name} < ${filterValue(nextDay(to))}`);
    if (coll.fields.some(field => field.name === "amount")) {
        if (amountKind === "income") filters.push("amount > 0");
        if (amountKind === "expense") filters.push("amount < 0");
    }
    return filters.join(" && ");
};
