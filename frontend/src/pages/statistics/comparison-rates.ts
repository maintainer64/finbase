import type {FlowSplitRecord} from "@/shared/finbase/models";

export interface ComparisonRates {
    date: string;
    rubles: ReadonlyMap<string, number>;
}

export const getComparisonRates = async (): Promise<ComparisonRates> => {
    const today = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", year: "numeric",
    }).format(new Date());
    const response = await fetch(`https://www.cbr.ru/scripts/XML_daily.asp?date_req=${encodeURIComponent(today)}`, {
        credentials: "omit",
        signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("Не удалось загрузить курс Банка России.");
    const xml = new DOMParser().parseFromString(new TextDecoder("windows-1251").decode(await response.arrayBuffer()), "application/xml");
    const root = xml.documentElement;
    const date = root.getAttribute("Date") ?? "";
    const rubles = new Map<string, number>([["RUB", 1]]);
    for (const entry of root.querySelectorAll("Valute")) {
        const code = entry.querySelector("CharCode")?.textContent?.trim();
        const units = Number(entry.querySelector("Nominal")?.textContent);
        const value = Number(entry.querySelector("Value")?.textContent?.replace(",", "."));
        if (code && Number.isFinite(units) && units > 0 && Number.isFinite(value) && value > 0) {
            rubles.set(code, value / units);
        }
    }
    if (root.localName !== "ValCurs" || !/^\d{2}\.\d{2}\.\d{4}$/.test(date) || rubles.size < 2) {
        throw new Error("Банк России вернул некорректные данные курса.");
    }
    return {date, rubles};
};

export const convertComparisonSplits = (
    records: readonly FlowSplitRecord[],
    currencies: ReadonlyMap<string, string>,
    target: string,
    rates: ComparisonRates,
): FlowSplitRecord[] => {
    const targetRate = rates.rubles.get(target);
    if (!targetRate) throw new Error(`В курсе Банка России нет валюты ${target}.`);
    const missing = new Set<string>();
    const converted = records.map(split => {
        if (split.delta === 0) return split;
        const source = currencies.get(split.account);
        const sourceRate = source ? rates.rubles.get(source) : undefined;
        if (!sourceRate) {
            missing.add(source ?? "без кода");
            return split;
        }
        return source === target ? split : {...split, delta: split.delta * sourceRate / targetRate};
    });
    if (missing.size) throw new Error(`В курсе Банка России нет валют: ${[...missing].sort().join(", ")}.`);
    return converted;
};
