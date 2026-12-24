import {Component, createMemo} from "solid-js";
import {formatMoney} from "@/shared/finbase/money";
import {isDarkTheme} from "@/shared/theme";
import {EChart, escapeChartHtml, type ChartOption} from "./echart";
import {comparisonAmounts, comparisonPeriods, MONTHS, periodIndex, type ComparisonBucket, type MonthlyAmounts, type MoneyFlow} from "./year-comparison";

export interface ComparisonBar {
    year: string;
    label: string;
    color: string;
    amounts?: MonthlyAmounts;
}

const ZERO_MONTHS = MONTHS.map(() => 0);
const compactAmount = new Intl.NumberFormat("ru-RU", {notation: "compact", maximumFractionDigits: 1});

export const ComparisonBarChart: Component<{
    bars: ComparisonBar[];
    currency: string;
    flow: MoneyFlow;
    month: number | null;
    bucket: ComparisonBucket;
    labels: string[];
    showCategory?: boolean;
    ariaLabel: string;
    onMonth: (month: number) => void;
}> = (props) => {
    const option = createMemo<ChartOption>(() => {
        const dark = isDarkTheme();
        const text = dark ? "#cbd5e1" : "#475569";
        const flow = props.flow;
        const bucket = props.bucket;
        const periods = comparisonPeriods(bucket);
        const chosen = props.month === null ? -1 : periodIndex(props.month, bucket);
        const directions: ("income" | "expense")[] = flow === "both" ? ["income", "expense"] : [flow];
        return {
            animation: false,
            aria: {enabled: true},
            grid: {left: 8, right: 13, top: 12, bottom: 36, containLabel: true},
            legend: {
                type: "scroll", selectedMode: false, data: props.labels,
                bottom: 0, textStyle: {color: text, fontSize: 11}, pageTextStyle: {color: text},
            },
            xAxis: {
                type: "category", data: periods, triggerEvent: true, axisTick: {show: false},
                axisLine: {onZero: false, lineStyle: {color: dark ? "#475569" : "#cbd5e1"}},
                axisLabel: {
                    color: text, margin: 10,
                    formatter: (label: string, index: number) => index === chosen ? `{active|${label}}` : label,
                    rich: {active: {color: dark ? "#93c5fd" : "#1d4ed8", fontWeight: "bold"}},
                },
            },
            yAxis: {
                type: "value", axisLabel: {color: text, formatter: (amount: number) => compactAmount.format(amount)},
                splitLine: {lineStyle: {color: dark ? "#243144" : "#e8eef5", type: "dashed"}},
            },
            tooltip: {
                trigger: "item", confine: true, backgroundColor: dark ? "#0f172a" : "#fff",
                borderColor: dark ? "#334155" : "#dbe3ee", textStyle: {color: text},
                formatter: (params: unknown) => {
                    const {dataIndex, data, seriesName} = params as {
                        dataIndex: number;
                        seriesName: string;
                        data?: {value: number; year: string; direction: "income" | "expense"};
                    };
                    if (!data) return "";
                    return [
                        `${periods[dataIndex]} · ${data.year}`,
                        props.showCategory ? escapeChartHtml(seriesName) : "",
                        `${data.direction === "income" ? "Доходы" : "Расходы"} · ${escapeChartHtml(formatMoney(Math.abs(data.value), props.currency))}`,
                    ].filter(Boolean).join("<br>");
                },
            },
            series: props.bars.flatMap((bar, index) => directions.map(direction => ({
                id: `${index}:${direction}`, name: bar.label, type: "bar", stack: bar.year,
                stackStrategy: "samesign", barMaxWidth: 34,
                itemStyle: {color: bar.color, opacity: 0.72},
                emphasis: {itemStyle: {opacity: 1}},
                data: comparisonAmounts(bar.amounts?.[direction] ?? ZERO_MONTHS, bucket).map((value, index) => ({
                    value: flow === "both" ? value : Math.abs(value),
                    year: bar.year, direction,
                    itemStyle: {opacity: index === chosen ? 0.88 : 0.66},
                })),
            }))),
        };
    });
    return <EChart option={option()} ariaLabel={props.ariaLabel}
        onClick={event => {
            const periods = comparisonPeriods(props.bucket);
            const index = event.componentType === "series" ? event.dataIndex
                : event.componentType === "xAxis" ? periods.indexOf(String(event.value)) : -1;
            if (index >= 0 && index < periods.length) props.onMonth(index * (props.bucket === "quarter" ? 3 : 1) + 1);
        }}/>;
};
