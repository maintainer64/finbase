import {Component, createMemo, createResource, For, Show} from "solid-js";
import {LoaderCircle} from "lucide-solid";
import {Space} from "@/components/ui/card";
import {MultiSelect} from "@/components/ui/multi-select";
import type {AccountRecord, CategoryRecord, FlowSplitRecord} from "@/shared/finbase/models";
import {formatMoney, isZeroMoney} from "@/shared/finbase/money";
import type {FinbaseService} from "@/shared/providers/services/finbase/finbase-service";
import {accountCurrency} from "@/shared/finbase/account-filters";
import {ComparisonBarChart, type ComparisonBar} from "./comparison-bar-chart";
import {convertComparisonSplits, getComparisonRates} from "./comparison-rates";
import {compareMonths, excludeComparisonTransfers, monthlyFlowTotals, periodIndex, comparisonAmounts, QUARTERS, type CategoryLevel, type ComparisonBucket, type MoneyFlow} from "./year-comparison";

import {excludedReportCategoryIds} from "./category-reporting";

const YEAR_COLORS = ["#94a3b8", "#2563eb", "#059669", "#d97706", "#9333ea", "#0891b2"];
const FLOWS: {value: MoneyFlow; label: string}[] = [
    {value: "both", label: "Доходы и расходы"}, {value: "income", label: "Доходы"}, {value: "expense", label: "Расходы"},
];
const LEVELS: {value: CategoryLevel; label: string}[] = [
    {value: "root", label: "Категории"}, {value: "children", label: "Подкатегории"},
];
const monthName = new Intl.DateTimeFormat("ru-RU", {month: "long", timeZone: "UTC"});
const BUCKETS: {value: ComparisonBucket; label: string}[] = [
    {value: "month", label: "Месяцы"}, {value: "quarter", label: "Кварталы"},
];
const percent = new Intl.NumberFormat("ru-RU", {style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 1});

const difference = (before: number, after: number, currency: string): string => {
    const delta = after - before;
    if (isZeroMoney(delta)) return formatMoney(0, currency);
    const amount = `${delta > 0 ? "+" : "−"}${formatMoney(Math.abs(delta), currency)}`;
    return isZeroMoney(before) ? amount : `${amount} · ${percent.format(delta / before)}`;
};

export const YearComparisonWidget: Component<{
    service: FinbaseService | null;
    accountIds: string[];
    accounts: AccountRecord[];
    categories: CategoryRecord[];
    years: string[];
    anchorYear: string;
    month: number | null;
    bucket: ComparisonBucket;
    categoryLevel: CategoryLevel;
    flow: MoneyFlow;
    currency: string;
    filterSplits: (splits: FlowSplitRecord[], accountIds?: string[]) => FlowSplitRecord[];
    convertCurrency: boolean;
    onYears: (years: string[]) => void;
    onMonth: (month: number | null) => void;
    onBucket: (bucket: ComparisonBucket) => void;
    onCategoryLevel: (level: CategoryLevel) => void;
    onFlow: (flow: MoneyFlow) => void;
    onConversion: (enabled: boolean) => void;
}> = (props) => {
    let breakdown: HTMLDivElement | undefined;
    const openBreakdown = (month: number) => {
        props.onMonth(month);
        requestAnimationFrame(() => breakdown?.scrollIntoView({block: "nearest"}));
    };
    const yearKey = createMemo(() => props.years.length ? props.years.join(",") : `${Number(props.anchorYear) - 1},${props.anchorYear}`);
    const years = createMemo(() => yearKey().split(","));
    const selectedPeriod = () => periodIndex(props.month ?? 1, props.bucket);
    const labelFor = (index: number) => props.bucket === "quarter"
        ? QUARTERS[index] : monthName.format(new Date(Date.UTC(2020, index, 1)));
    const periodLabel = () => labelFor(selectedPeriod());
    const selectedAmount = (amounts: readonly number[] | undefined, index: number): number =>
        Math.abs(comparisonAmounts(amounts ?? [], props.bucket)[index] ?? 0);
    const otherAccountIds = createMemo(() => props.accounts
        .filter(account => accountCurrency(account) !== props.currency).map(account => account.id));
    const readSplits = async (service: FinbaseService, ids: string[], selected: string[]) =>
        (await Promise.all(selected.map(year => service.getFlowSplits(ids, `${year}-01-01`, `${year}-12-31`)))).flat();

    const [firstYear] = createResource(
        () => {
            const ids = props.convertCurrency ? [...props.accountIds, ...otherAccountIds()] : props.accountIds;
            return props.service && ids.length ? {service: props.service, ids} : false;
        },
        async ({service, ids}) => service.getFirstFlowYear(ids).catch(() => ""),
    );
    const yearChoices = createMemo(() => {
        const anchor = Number(props.anchorYear);
        const latest = Math.max(anchor, new Date().getFullYear());
        const first = Number(firstYear()) || latest - 1;
        const available = Array.from({length: Math.max(0, latest - first + 1)}, (_, index) => String(latest - index));
        return [...new Set([...available, ...years(), String(anchor)])]
            .sort((a, b) => b.localeCompare(a)).map(id => ({id, label: id}));
    });

    const [result, {refetch}] = createResource(
        () => props.service && props.accountIds.length > 0 ? {service: props.service, ids: props.accountIds, years: years()} : false,
        async ({service, ids, years: selected}) => {
            try {
                return {records: await readSplits(service, ids, selected), error: ""};
            } catch (error) {
                return {records: [], error: error instanceof Error ? error.message : String(error)};
            }
        },
    );

    const [foreign, {refetch: refetchForeign}] = createResource(
        () => props.convertCurrency && props.service && otherAccountIds().length
            ? {service: props.service, ids: otherAccountIds(), years: years()} : false,
        async ({service, ids, years: selected}) => {
            try {
                const [records, rates] = await Promise.all([readSplits(service, ids, selected), getComparisonRates()]);
                return {records, rates, error: ""};
            } catch (error) {
                return {records: [], rates: null, error: error instanceof Error ? error.message : String(error)};
            }
        },
    );

    const include = (records: FlowSplitRecord[], ids: string[]) =>
        excludeComparisonTransfers(props.filterSplits(records, ids), props.categories);
    const needsConversion = () => props.convertCurrency && otherAccountIds().length > 0;
    const report = createMemo(() => {
        const native = include(result()?.records ?? [], props.accountIds);
        if (!needsConversion()) return {records: native, rateDate: "", error: ""};
        const data = foreign();
        if (!data || foreign.loading) return null;
        if (!data.rates) return {records: [], rateDate: "", error: data.error};
        try {
            const currencies = new Map(props.accounts.map(account => [account.id, accountCurrency(account)]));
            const converted = convertComparisonSplits(include(data.records, otherAccountIds()), currencies, props.currency, data.rates);
            return {records: [...native, ...converted], rateDate: data.rates.date, error: ""};
        } catch (error) {
            return {records: [], rateDate: "", error: error instanceof Error ? error.message : String(error)};
        }
    });
    const reportSplits = () => report()?.records ?? [];
    const chartSplits = createMemo(() => {
        const hidden = excludedReportCategoryIds(props.categories);
        return reportSplits().filter(split => !hidden.has(split.category));
    });
    const directions = (): ("income" | "expense")[] => props.flow === "both" ? ["income", "expense"] : [props.flow];
    const hasVisibleFlows = (records: readonly FlowSplitRecord[]) => records.some(row =>
        !isZeroMoney(row.delta) && (props.flow === "both" || (props.flow === "income" ? row.delta > 0 : row.delta < 0)),
    );

    const yearly = createMemo(() => years().map((year, index) => ({
        year, color: YEAR_COLORS[index % YEAR_COLORS.length],
    })));
    const categories = createMemo(() => compareMonths(reportSplits(), props.categories, years(), props.categoryLevel));
    const visibleCategories = createMemo(() => compareMonths(chartSplits(), props.categories, years(), props.categoryLevel));
    const categoryColors = createMemo(() => new Map(categories().map(category => [category.id, category.color])));
    const categoryBars = createMemo<ComparisonBar[]>(() => yearly().flatMap(({year}) =>
        visibleCategories().map(category => ({
            year, label: category.label, color: categoryColors().get(category.id) ?? category.color,
            amounts: category.years.get(year),
        })),
    ));
    const summaryAmounts = createMemo(() => monthlyFlowTotals(reportSplits(), years()));
    const summaryBars = createMemo<ComparisonBar[]>(() => yearly().map(year => ({
        ...year, label: year.year, amounts: summaryAmounts()?.get(year.year),
    })));

    const tablePeriods = createMemo(() => {
        const index = selectedPeriod();
        const visible = yearly();
        if (visible.length !== 1) return visible.map(year => ({...year, index, label: year.year}));
        const year = visible[0];
        const periods = index > 0 ? [index - 1, index] : [index];
        return periods.map(period => ({...year, index: period, label: labelFor(period)}));
    });
    const tableTotals = createMemo(() => directions().map(direction => ({
        label: direction === "income" ? "Всего доходов" : "Всего расходов",
        amounts: tablePeriods().map(period => selectedAmount(summaryAmounts()?.get(period.year)?.[direction], period.index)),
    })));
    const rows = createMemo(() => directions().flatMap(direction => categories().map(category => ({
        id: `${category.id}:${direction}`,
        label: props.flow === "both" ? `${direction === "income" ? "↑" : "↓"} ${category.label}` : category.label,
        color: category.color,
        amounts: tablePeriods().map(period => selectedAmount(category.years.get(period.year)?.[direction], period.index)),
    })).filter(row => row.amounts.some(amount => !isZeroMoney(amount)))
        .sort((left, right) => Math.max(...right.amounts) - Math.max(...left.amounts))));
    const deltaHeading = () => {
        const [before, after] = tablePeriods().slice(-2);
        return before && after ? `Δ ${before.label} → ${after.label}` : "";
    };
    const delta = (amounts: number[]) => {
        const [before, after] = amounts.slice(-2);
        return difference(before, after, props.currency);
    };

    return (
        <Space class="min-w-0">
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-sm font-semibold">Сравнение по месяцам</h2>
                <div class="flex flex-wrap items-center gap-2">
                    <MultiSelect items={yearChoices()} selected={years()} onChange={props.onYears} placeholder="Годы…"/>
                    <div class="segmented-control" role="group" aria-label="Виды операций">
                        <For each={FLOWS}>{item => (
                            <button type="button" class="segmented-control__item"
                                classList={{"segmented-control__item--active": props.flow === item.value}}
                                aria-pressed={props.flow === item.value}
                                onClick={() => props.onFlow(item.value)}>{item.label}</button>
                        )}</For>
                    </div>
                    <div class="segmented-control" role="group" aria-label="Период сравнения">
                        <For each={BUCKETS}>{item => (
                            <button type="button" class="segmented-control__item"
                                classList={{"segmented-control__item--active": props.bucket === item.value}}
                                aria-pressed={props.bucket === item.value}
                                onClick={() => props.onBucket(item.value)}>{item.label}</button>
                        )}</For>
                    </div>
                    <label class="filter-checkbox">
                        <input type="checkbox" checked={props.convertCurrency}
                            onChange={event => props.onConversion(event.currentTarget.checked)}/>
                        Пересчитать другие валюты по текущему курсу
                    </label>
                </div>
            </div>
            <Show when={result.loading || (needsConversion() && foreign.loading)}>
                <div class="status-message flex items-center gap-2" role="status">
                    <LoaderCircle class="size-4 animate-spin"/>
                    {needsConversion() ? "Загружаем операции и курсы валют…" : "Загружаем данные по годам…"}
                </div>
            </Show>
            <Show when={!result.loading && result()?.error}>
                {message => <div class="status-message status-message--error flex flex-wrap items-center gap-2" role="alert">
                    <span>{message()}</span>
                    <button type="button" class="secondary-button" onClick={() => void refetch()}>Повторить</button>
                </div>}
            </Show>
            <Show when={report()?.error}>
                <div class="status-message status-message--error mt-2 flex flex-wrap items-center gap-2" role="alert">
                    <span>{report()?.error}</span>
                    <button type="button" class="secondary-button" onClick={() => void refetchForeign()}>Повторить</button>
                </div>
            </Show>
            <Show when={!result.loading && !result()?.error && report() && !report()?.error}>
                <Show when={report()?.rateDate}>
                    <p class="mb-3 text-xs text-slate-500 dark:text-slate-400">
                        Курс Банка России на {report()?.rateDate} для всех периодов
                    </p>
                </Show>
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h3 class="text-sm font-semibold">По категориям · {props.currency}</h3>
                    <div class="segmented-control" role="group" aria-label="Уровень категорий">
                        <For each={LEVELS}>{item => (
                            <button type="button" class="segmented-control__item"
                                classList={{"segmented-control__item--active": props.categoryLevel === item.value}}
                                aria-pressed={props.categoryLevel === item.value}
                                onClick={() => props.onCategoryLevel(item.value)}>{item.label}</button>
                        )}</For>
                    </div>
                </div>
                <Show when={hasVisibleFlows(chartSplits())} fallback={
                    <div class="status-message mt-2">По выбранным годам и фильтрам нет видимых операций.</div>
                }>
                    <div class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Столбцы слева направо · {years().join(" · ")}
                    </div>
                    <div class="h-72">
                        <ComparisonBarChart bars={categoryBars()} labels={visibleCategories().map(category => category.label)} showCategory
                            flow={props.flow} currency={props.currency} month={props.month} bucket={props.bucket} onMonth={openBreakdown}
                            ariaLabel="Доходы и расходы по категориям"/>
                    </div>
                </Show>
                <Show when={hasVisibleFlows(reportSplits())}>
                    <div class="my-3 border-t border-slate-200 pt-3 dark:border-slate-700">
                        <h3 class="text-sm font-semibold">Сводка по периодам · {props.currency}</h3>
                        <div class="h-64">
                            <ComparisonBarChart bars={summaryBars()} labels={years()} flow={props.flow}
                                currency={props.currency} month={props.month} bucket={props.bucket} onMonth={openBreakdown}
                                ariaLabel="Общие доходы и расходы по периодам"/>
                        </div>
                    </div>
                </Show>
            </Show>

            <Show when={!result.loading && !result()?.error && report() && !report()?.error && hasVisibleFlows(reportSplits()) && props.month !== null}>
                <div ref={element => { breakdown = element; }} class="mt-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <h3 class="text-sm font-semibold">Разбивка · {periodLabel()}</h3>
                        <div class="flex flex-wrap items-center gap-2">
                            <button type="button" class="secondary-button" onClick={() => props.onMonth(null)}>Закрыть разбивку</button>
                        </div>
                    </div>
                    <div class="max-h-64 overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
                        <table class="w-full text-xs">
                            <thead class="sticky top-0 bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                <tr>
                                    <th scope="col" class="px-3 py-2 text-left font-medium">Категория</th>
                                    <For each={tablePeriods()}>{period => (
                                        <th scope="col" class="whitespace-nowrap px-3 py-2 text-right font-medium">
                                            <span class="mr-1.5 inline-block size-2 rounded-sm" style={{background: period.color}}/>
                                            {period.label}
                                        </th>
                                    )}</For>
                                    <Show when={deltaHeading()}>
                                        <th scope="col" class="whitespace-nowrap px-3 py-2 text-right font-medium">{deltaHeading()}</th>
                                    </Show>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                                <For each={tableTotals()}>{total => (
                                    <tr class="font-semibold">
                                        <th scope="row" class="px-3 py-2 text-left">{total.label}</th>
                                        <For each={total.amounts}>{amount => (
                                            <td class="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(amount, props.currency)}</td>
                                        )}</For>
                                        <Show when={deltaHeading()}>
                                            <td class="whitespace-nowrap px-3 py-2 text-right tabular-nums">{delta(total.amounts)}</td>
                                        </Show>
                                    </tr>
                                )}</For>
                                <For each={rows()}>{row => (
                                    <tr>
                                        <th scope="row" class="px-3 py-2 text-left font-medium">
                                            <span class="mr-1.5 inline-block size-2 rounded-full" style={{background: row.color}}/>
                                            {row.label}
                                        </th>
                                        <For each={row.amounts}>{amount => (
                                            <td class="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(amount, props.currency)}</td>
                                        )}</For>
                                        <Show when={deltaHeading()}>
                                            <td class="whitespace-nowrap px-3 py-2 text-right tabular-nums">{delta(row.amounts)}</td>
                                        </Show>
                                    </tr>
                                )}</For>
                            </tbody>
                        </table>
                    </div>
                </div>
            </Show>
        </Space>
    );
};
