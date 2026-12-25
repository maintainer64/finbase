import {createSignal} from "solid-js";
import {ArrowLeft, Wallet} from "lucide-solid";
import {ThemeToggle} from "@/components/theme-toggle";
import {navigateTo} from "@/shared/routing";
import type {CategoryRecord, YearComparison} from "@/shared/finbase/models";
import type {CategoryLevel, ComparisonBucket, MoneyFlow} from "./year-comparison";
import {YearComparisonWidget} from "./year-comparison-widget";

const categories: CategoryRecord[] = [
    ["salary", "Зарплата", "#059669"], ["projects", "Проекты", "#14b8a6"],
    ["home", "Жильё", "#4f46e5"], ["food", "Продукты", "#3b82f6"], ["travel", "Поездки", "#f59e0b"],
    ["cafe", "Кафе", "#f472b6"], ["train", "Транспорт", "#8b5cf6"],
].map(([id, name, color]) => ({id, name, color, parent_category: "", lucide_icon: "", excluded_from_reports: false}));

// Local synthetic records for everyone, with no server, session, bank, or account lookup.
function sample(year: number, opening: number): YearComparison {
    const report: YearComparison = {months: [], splits: []};
    for (let i = 0; i < 12; i++) {
        const day = new Date(Date.UTC(year, i + 1, 0)).toISOString().slice(0, 10);
        const season = (i + year) % 4;
        const amounts = [year === 2024 ? 74000 : 82500, season * 4800, -35500, -17100 - 1260 * season,
            i === 6 || i === 2 ? -48000 : -4200, -3400 - 1450 * season, -5300];
        const movement = amounts.reduce((total, amount) => total + amount, 0);
        const revaluation = [3150, -1750, 4580, -2800][season];
        const closing = opening + movement + revaluation;
        report.months.push({day, opening, closing, movement, revaluation, transfers: 0});
        amounts.forEach((delta, index) => report.splits.push({
            id: day + index, day, category: categories[index].id, account: "main", delta, tags: [],
        }));
        opening = closing;
    }
    return report;
}

const first = sample(2024, 125000);
const second = sample(2025, first.months[11].closing);
const demo = {
    getFirstFlowYear: async () => "2024",
    getYearComparison: async (_ids: string[], year: string) => year === "2024" ? first : second,
};

export const DemoPage = () => {
    const [years, setYears] = createSignal(["2024", "2025"]);
    const [month, setMonth] = createSignal<number | null>(null);
    const [bucket, setBucket] = createSignal<ComparisonBucket>("month");
    const [level, setLevel] = createSignal<CategoryLevel>("root");
    const [flow, setFlow] = createSignal<MoneyFlow>("both");
    const exit = () => navigateTo(localStorage.getItem("onboarding-completed") === "true" ? "banks" : "onboarding");
    return <>
        <nav class="app-navigation">
            <div class="app-navigation__inner">
                <div class="app-brand"><span class="app-brand__mark"><Wallet size={20}/></span>Finbase</div>
                <button type="button" class="secondary-button ml-auto" onClick={exit}><ArrowLeft size={14}/> Выйти из демо</button>
                <ThemeToggle/>
            </div>
        </nav>
        <main class="app-main">
            <div class="page-shell">
                <div class="flex flex-wrap items-center gap-3">
                    <h1 class="text-lg font-semibold">Сравнение с курсом</h1>
                    <span class="rounded-full bg-indigo-100 px-3 py-1 text-xs font-medium text-indigo-800">Демо · вымышленные данные</span>
                </div>
                <YearComparisonWidget service={demo} accountIds={["main", "savings"]} categories={categories}
                    latestYear={2025} anchorYear="2025" years={years()} onYears={setYears}
                    currency="RUB" currencyControl={<strong class="mr-3 text-sm">Карта и накопления · RUB</strong>}
                    accountControls={null} flowControls={null} filterSplits={rows => rows}
                    month={month()} onMonth={setMonth} bucket={bucket()} onBucket={value => {setBucket(value); setMonth(null);}}
                    categoryLevel={level()} onCategoryLevel={setLevel} flow={flow()} onFlow={setFlow}/>
            </div>
        </main>
    </>;
};
