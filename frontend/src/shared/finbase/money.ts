const MONEY_FRACTION_DIGITS = 2;
export const MONEY_ZERO_THRESHOLD = 0.5 * 10 ** -MONEY_FRACTION_DIGITS;

const fractionDigits = {
    minimumFractionDigits: MONEY_FRACTION_DIGITS,
    maximumFractionDigits: MONEY_FRACTION_DIGITS,
};

const amountFormatter = new Intl.NumberFormat("ru-RU", fractionDigits);
const currencyFormatters = new Map<string, Intl.NumberFormat>();

export const isZeroMoney = (value: number): boolean => Math.abs(value) < MONEY_ZERO_THRESHOLD;

const displayValue = (value: number): number => isZeroMoney(value) ? 0 : value;

export const formatMoneyAmount = (value: number): string => amountFormatter.format(displayValue(value));

export const formatMoney = (value: number, currency = "RUB"): string => {
    const code = currency.trim().toUpperCase() || "RUB";
    let formatter = currencyFormatters.get(code);
    if (!formatter) {
        try {
            formatter = new Intl.NumberFormat("ru-RU", {style: "currency", currency: code, ...fractionDigits});
        } catch {
            return `${formatMoneyAmount(value)} ${code}`;
        }
        currencyFormatters.set(code, formatter);
    }
    return formatter.format(displayValue(value));
};
