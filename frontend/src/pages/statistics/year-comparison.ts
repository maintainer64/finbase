import type {CategoryRecord, ComparisonMonth, FlowSplitRecord} from "@/shared/finbase/models";

export type ComparisonBucket = "month" | "quarter";
export type CategoryLevel = "root" | "children";
export type MoneyFlow = "both" | "income" | "expense";

export const MONTHS = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];

export const QUARTERS = ["I квартал", "II квартал", "III квартал", "IV квартал"];

export const comparisonPeriods = (bucket: ComparisonBucket) => bucket === "quarter" ? QUARTERS : MONTHS;

export const periodIndex = (month: number, bucket: ComparisonBucket) =>
    Math.floor((month - 1) / (bucket === "quarter" ? 3 : 1));

export function balancePeriods(months: readonly ComparisonMonth[], bucket: ComparisonBucket) {
    if (bucket === "month") return months;
    const periods: ComparisonMonth[] = [];
    for (let index = 0; index < months.length; index += 3) {
        const group = months.slice(index, index + 3);
        periods.push({
            ...group[group.length - 1],
            opening: group[0].opening,
            movement: group.reduce((sum, row) => sum + row.movement, 0),
            transfers: group.reduce((sum, row) => sum + row.transfers, 0),
            revaluation: group.reduce((sum, row) => sum + row.revaluation, 0),
        });
    }
    return periods;
}

export const comparisonAmounts = (amounts: readonly number[], bucket: ComparisonBucket): readonly number[] =>
    bucket === "month" ? amounts : QUARTERS.map((_, index) =>
        amounts.slice(index * 3, index * 3 + 3).reduce((sum, amount) => sum + amount, 0),
    );

const FALLBACK_COLORS = ["#3b82f6", "#0f766e", "#a855f7", "#ea580c", "#db2777", "#0891b2", "#84cc16", "#6366f1"];
const collator = new Intl.Collator("ru", {sensitivity: "base"});

type Category = Pick<CategoryRecord, "id" | "name" | "color" | "parent_category">;

export interface MonthlyAmounts {
    income: number[];
    expense: number[];
}

export interface MonthlyCategory {
    id: string;
    label: string;
    color: string;
    years: Map<string, MonthlyAmounts>;
}

export const readComparisonYears = (years: readonly string[]): string[] =>
    [...new Set(years.filter(year => /^\d{4}$/.test(year) && year !== "0000"))].sort();

const addMonthlyAmount = (years: Map<string, MonthlyAmounts>, year: string, month: number, amount: number) => {
    const amounts = years.get(year) ?? {
        income: Array<number>(MONTHS.length).fill(0),
        expense: Array<number>(MONTHS.length).fill(0),
    };
    amounts[amount > 0 ? "income" : "expense"][month] += amount;
    years.set(year, amounts);
};

export const monthlyFlowTotals = (splits: readonly FlowSplitRecord[], years: readonly string[]) => {
    const allowedYears = new Set(years);
    const totals = new Map<string, MonthlyAmounts>();
    for (const split of splits) {
        const year = split.day.slice(0, 4);
        const month = Number(split.day.slice(5, 7)) - 1;
        if (!split.delta || !allowedYears.has(year) || !Number.isInteger(month) || month < 0 || month >= MONTHS.length) continue;
        addMonthlyAmount(totals, year, month, split.delta);
    }
    return totals;
};

export const compareMonths = (
    splits: readonly FlowSplitRecord[],
    categories: readonly Category[],
    years: readonly string[],
    level: CategoryLevel,
): MonthlyCategory[] => {
    const byId = new Map(categories.map(category => [category.id, category]));
    const hierarchy = new Map<string, Category[]>();
    for (const category of categories) {
        const path: Category[] = [];
        const visited = new Set<string>();
        for (let parent: Category | undefined = category; parent && !visited.has(parent.id); parent = byId.get(parent.parent_category)) {
            visited.add(parent.id);
            path.unshift(parent);
        }
        hierarchy.set(category.id, path);
    }

    const allowedYears = new Set(years);
    const groups = new Map<string, MonthlyCategory>();
    for (const split of splits) {
        if (split.delta === 0) continue;
        const year = split.day.slice(0, 4);
        const month = Number(split.day.slice(5, 7)) - 1;
        if (!allowedYears.has(year) || month < 0 || month >= MONTHS.length || !Number.isInteger(month)) continue;

        const path = hierarchy.get(split.category) ?? [];
        const category = level === "root" ? path[0] : path[path.length - 1];
        const id = category?.id ?? split.category;
        let group = groups.get(id);
        if (!group) {
            const label = level === "root" ? category?.name : path.map(item => item.name).join(" → ");
            const fallback = split.category ? "Категория недоступна" : "Без категории";
            group = {id, label: label || fallback, color: category?.color || "", years: new Map()};
            groups.set(id, group);
        }

        addMonthlyAmount(group.years, year, month, split.delta);
    }

    const usedColors = new Set<string>();
    return [...groups.values()]
        .sort((a, b) => Number(!a.id) - Number(!b.id) || collator.compare(a.label, b.label) || a.id.localeCompare(b.id))
        .map((group, index) => {
            const color = /^#[a-f\d]{6}$/i.test(group.color) ? group.color : FALLBACK_COLORS[index % FALLBACK_COLORS.length];
            // A category family may use the same saved color for all its children.
            const distinct = usedColors.has(color) ? `hsl(${Math.round(index * 137.5) % 360}, 69%, 49%)` : color;
            usedColors.add(color);
            return {...group, color: distinct};
        });
};
