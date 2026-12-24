import {Component, createMemo, createSignal, For, Show} from "solid-js";
import type {ComparisonMonth} from "@/shared/finbase/models";
import {formatMoney, isZeroMoney} from "@/shared/finbase/money";
import {isDarkTheme} from "@/shared/theme";
import {Space} from "@/components/ui/card";
import {EChart, escapeChartHtml, type ChartOption} from "./echart";
import {balancePeriods, comparisonPeriods, periodIndex, type ComparisonBucket} from "./year-comparison";

const metrics = [
    {key: "closing", label: "Остаток"},
    {key: "change", label: "Изменение"},
    {key: "movement", label: "Движение"},
    {key: "revaluation", label: "Влияние курса"},
] as const;
type Metric = typeof metrics[number]["key"];
const valueOf = (row: ComparisonMonth, metric: Metric) =>
    metric === "change" ? row.closing - row.opening : row[metric];
const compact = new Intl.NumberFormat("ru-RU", {notation: "compact", maximumFractionDigits: 1});
const dateLabel = (day: string) => day.split("-").reverse().join(".");

export const ComparisonBalances: Component<{
    years: {year: string; color: string; months: ComparisonMonth[]}[];
    currency: string;
    bucket: ComparisonBucket;
    month: number | null;
    onMonth: (month: number) => void;
}> = props => {
    const [metric, setMetric] = createSignal<Metric>("closing");
    const periods = () => comparisonPeriods(props.bucket);
    const rows = createMemo(() => props.years.map(year => ({
        ...year, periods: balancePeriods(year.months, props.bucket),
    })));
    const selected = () => props.month === null
        ? Math.max(0, (rows().at(-1)?.periods.length ?? 1) - 1)
        : periodIndex(props.month, props.bucket);
    const select = (index: number) => {
        if (index >= 0 && index < periods().length) props.onMonth(index * (props.bucket === "quarter" ? 3 : 1) + 1);
    };
    const money = (amount: number, signed = false) =>
        (signed && !isZeroMoney(amount) && amount > 0 ? "+" : "") + formatMoney(amount, props.currency);
    const tone = (value: number) => isZeroMoney(value) ? "text-slate-500"
        : value < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400";
    const option = createMemo<ChartOption>(() => {
        const dark = isDarkTheme();
        const text = dark ? "#cbd5e1" : "#475569";
        const current = metric();
        const line = current === "closing";
        const data = rows();
        const labels = periods();
        const chosen = selected();
        return {
            animation: false,
            aria: {enabled: true},
            grid: {left: 8, right: 16, top: 13, bottom: 34, containLabel: true},
            legend: {type: "scroll", bottom: 0, textStyle: {color: text}, selectedMode: false},
            xAxis: {
                type: "category", data: labels, triggerEvent: true, axisTick: {show: false}, axisLine: {onZero: false},
                axisLabel: {
                    color: text, formatter: (label: string, index: number) => index === chosen ? `{active|${label}}` : label,
                    rich: {active: {color: dark ? "#93c5fd" : "#1d4ed8", fontWeight: "bold"}},
                },
            },
            yAxis: {
                type: "value", scale: line, axisLabel: {color: text, formatter: (amount: number) => compact.format(amount)},
                splitLine: {lineStyle: {type: "dashed", color: dark ? "#334155" : "#e2e8f0"}},
            },
            tooltip: {
                trigger: "axis", confine: true, backgroundColor: dark ? "#0f172a" : "#fff",
                borderColor: dark ? "#334155" : "#e2e8f0", textStyle: {color: text, fontSize: 12},
                formatter: (params: unknown) => {
                    const index = (params as {dataIndex: number}[])[0]?.dataIndex;
                    return data.map(year => {
                        const row = year.periods[index];
                        if (!row) return "";
                        return [dateLabel(row.day), ...metrics.map(item =>
                            item.label + " · " + escapeChartHtml(money(valueOf(row, item.key), item.key !== "closing")),
                        )].join("<br>");
                    }).filter(Boolean).join("<br><br>");
                },
            },
            series: data.map(year => ({
                name: year.year, type: line ? "line" : "bar", symbol: "circle", barMaxWidth: 36,
                itemStyle: {color: year.color}, lineStyle: {width: 2.5},
                data: labels.map((_, i) => year.periods[i] ? {
                    value: valueOf(year.periods[i], current), symbolSize: i === chosen ? 10 : 6,
                    itemStyle: {opacity: line || i === chosen ? 1 : 0.68},
                } : null),
            })),
        };
    });

    return (
        <Space class="min-w-0">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-sm font-semibold">Средства на счетах · {props.currency}</h2>
                <div class="segmented-control" role="group" aria-label="Показатель сравнения">
                    <For each={metrics}>{item => (
                        <button type="button" class="segmented-control__item"
                            classList={{"segmented-control__item--active": metric() === item.key}}
                            aria-pressed={metric() === item.key} onClick={() => setMetric(item.key)}>{item.label}</button>
                    )}</For>
                </div>
            </div>
            <div class="my-3 h-64">
                <EChart option={option()} ariaLabel={"Сравнение по годам · " + metrics.find(m => m.key === metric())?.label}
                    onClick={event => select(event.componentType === "series" ? event.dataIndex
                        : event.componentType === "xAxis" ? periods().indexOf(String(event.value)) : -1)}/>
            </div>
            <div class="mb-2 flex flex-wrap gap-1" role="group" aria-label="Период для разбивки">
                <For each={periods()}>{(period, i) => (
                    <button type="button" aria-pressed={i() === selected()} disabled={!rows().some(year => year.periods[i()])}
                        class="segmented-control__item disabled:cursor-default disabled:opacity-40"
                        classList={{"segmented-control__item--active": i() === selected()}}
                        onClick={() => select(i())}>{period}</button>
                )}</For>
            </div>
            <div class="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                <table class="w-full whitespace-nowrap text-right text-xs tabular-nums">
                    <thead class="bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-300">
                        <tr>
                            <th class="px-3 py-2 text-left font-medium">На дату</th>
                            <For each={["В начале", "Движение", "Влияние курса", "Изменение", "Остаток"]}>{label => (
                                <th class="px-3 py-2 font-medium">{label}</th>
                            )}</For>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                        <For each={rows()}>{year => (
                            <tr>
                                <Show when={year.periods[selected()]} fallback={
                                    <td class="px-3 py-3 text-left text-slate-500" colspan={6}>{year.year} · Период ещё не наступил</td>
                                }>{row => <>
                                    <th class="px-3 py-3 text-left font-medium">
                                        <span class="mr-2 inline-block size-2 rounded-full" style={{background: year.color}}/>
                                        {dateLabel(row().day)}
                                    </th>
                                    <td class="px-3 py-3">{money(row().opening)}</td>
                                    <td class={`px-3 py-3 ${tone(row().movement)}`}>
                                        {money(row().movement, true)}
                                        <Show when={!isZeroMoney(row().transfers)}>
                                            <div class="mt-1 text-[10px] text-slate-500">в т. ч. переводы {money(row().transfers, true)}</div>
                                        </Show>
                                    </td>
                                    <td class={`px-3 py-3 ${tone(row().revaluation)}`}>{money(row().revaluation, true)}</td>
                                    <td class={`px-3 py-3 font-medium ${tone(row().closing - row().opening)}`}>{money(row().closing - row().opening, true)}</td>
                                    <td class="px-3 py-3 font-semibold">{money(row().closing)}</td>
                                </>}</Show>
                            </tr>
                        )}</For>
                    </tbody>
                </table>
            </div>
            <p class="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">
                Движение включает переводы по выбранным счетам. Операции пересчитаны на день проводки, остаток — на конец периода
                или на сегодня. Влияние курса показывает, как изменилась стоимость денег на счетах.
            </p>
        </Space>
    );
};
