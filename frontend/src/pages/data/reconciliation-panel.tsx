import {Component, createMemo, createResource, createSignal, For, Show} from "solid-js";
import {CheckpointChange, CheckpointComparison} from "@/shared/finbase/models";
import {formatMoney} from "@/shared/finbase/money";
import {FinbaseService} from "@/shared/providers/services/finbase/finbase-service";
import {routeParams, updateRouteParams} from "@/shared/routing";
import {Space} from "@/components/ui/card";
import {DatePicker} from "@/components/ui/date-picker";
import {Input} from "@/components/ui/input";
import {SearchableSelect, type SelectOption} from "@/components/ui/searchable-select";
import {toDateTimeValue} from "@/shared/date";
import {RefreshCw} from "lucide-solid";

type Grouping = "day" | "week" | "month";
const GROUPS: {value: Grouping; label: string}[] = [
    {value: "day", label: "Дни"},
    {value: "week", label: "Недели"},
    {value: "month", label: "Месяцы"},
];
type PeriodChange = {change: CheckpointChange; delta: number};
const dayLabel = (value: string) => value.split("-").reverse().join(".");
const createdLabel = (value: string) => new Date(value).toLocaleString("ru-RU", {
    dateStyle: "short", timeStyle: "short",
});
const groupDay = (day: string, grouping: Grouping): string => {
    if (grouping === "day") return day;
    if (grouping === "month") return day.slice(0, 7);
    const monday = new Date(`${day}T00:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    return monday.toISOString().slice(0, 10);
};
const groupChanges = (changes: CheckpointChange[], grouping: Grouping) => {
    const periods = new Map<string, PeriodChange[]>();
    for (const change of changes) {
        const before = change.before && groupDay(change.before.day, grouping);
        const after = change.after && groupDay(change.after.day, grouping);
        if (before && before !== after) {
            const rows = periods.get(before) ?? [];
            rows.push({change, delta: -(change.before?.amount ?? 0)});
            periods.set(before, rows);
        }
        if (after) {
            const rows = periods.get(after) ?? [];
            rows.push({change, delta: (change.after?.amount ?? 0) - (before === after ? change.before?.amount ?? 0 : 0)});
            periods.set(after, rows);
        }
    }
    return [...periods.entries()].sort(([a], [b]) => b.localeCompare(a));
};
const changeLabel = ({before, after}: CheckpointChange) => {
    if (!before) return "Добавлена";
    if (!after) return "Удалена из периода";
    return "Изменена";
};
const errorMessage = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    return message.includes("HTTP 404") ? "Сверка доступна после обновления сервера Finbase." : message;
};

export const ReconciliationPanel: Component<{
    service: FinbaseService;
    accounts: SelectOption[];
}> = (props) => {
    const today = toDateTimeValue(new Date().toISOString()).slice(0, 10);
    const [bankBalance, setBankBalance] = createSignal("");
    const [saving, setSaving] = createSignal(false);
    const [saveError, setSaveError] = createSignal("");
    const selectedAccount = createMemo(() => {
        const id = routeParams().get("reconcileAccount");
        return props.accounts.find(account => account.value === id)?.value ?? props.accounts[0]?.value ?? "";
    });
    const grouping = (): Grouping => {
        const value = routeParams().get("reconcileGroup");
        return value === "day" || value === "week" ? value : "month";
    };
    const [checkpoints, {refetch: refreshCheckpoints}] = createResource(
        () => {
            const account = selectedAccount();
            return account ? {account, service: props.service} : false;
        },
        async ({account, service}) => {
            try {
                return {account, items: await service.listBalanceCheckpoints(account), error: ""};
            } catch (error) {
                return {account, items: [], error: errorMessage(error)};
            }
        },
    );
    const accountCheckpoints = () => checkpoints()?.account === selectedAccount() ? checkpoints()?.items ?? [] : [];
    const chosenCheckpoint = createMemo(() => {
        const id = Number(routeParams().get("checkpoint"));
        const items = accountCheckpoints();
        return items.find(item => item.id === id) ?? items[0];
    });
    const [comparison, {refetch: refreshComparison}] = createResource(
        () => {
            const id = chosenCheckpoint()?.id;
            return id ? {id, service: props.service} : false;
        },
        async ({id, service}) => {
            try {
                return {id, data: await service.compareBalanceCheckpoint(id), error: ""};
            } catch (error) {
                return {id, data: null, error: errorMessage(error)};
            }
        },
    );
    const currentComparison = () => comparison()?.id === chosenCheckpoint()?.id ? comparison() : undefined;
    const visibleDay = () => routeParams().get("reconcileDay") ?? today;
    const currentLoadError = () => checkpoints()?.account === selectedAccount() ? checkpoints()?.error : "";
    const comparisonOptions = createMemo(() => accountCheckpoints().map(item => ({
        value: String(item.id),
        label: dayLabel(item.day),
        description: `Сохранено ${createdLabel(item.created)} · ${formatMoney(item.balance, item.currency)}`,
    })));
    const saveCheckpoint = async (event: SubmitEvent) => {
        event.preventDefault();
        const account = selectedAccount();
        const text = bankBalance().trim().replace(/\s/g, "").replace(",", ".");
        const value = text === "" ? null : Number(text);
        if (!account || !visibleDay() || saving()) return;
        if (value !== null && (!/^-?\d+(?:\.\d+)?$/.test(text) || !Number.isFinite(value))) {
            setSaveError("Введите остаток числом.");
            return;
        }
        setSaveError("");
        setSaving(true);
        try {
            const saved = await props.service.createBalanceCheckpoint(account, visibleDay(), value);
            if (selectedAccount() === account) {
                setBankBalance("");
                await refreshCheckpoints();
                if (selectedAccount() === account) updateRouteParams({reconcileAccount: account, checkpoint: String(saved.id)}, true);
            }
        } catch (error) {
            setSaveError(errorMessage(error));
        } finally {
            setSaving(false);
        }
    };
    return (
        <Show when={selectedAccount()} fallback={<div class="empty-state text-sm">Счета по выбранным фильтрам отсутствуют.</div>}>
            <Space class="grid gap-3">
                <h2 class="font-semibold text-slate-700">Новая сверка</h2>
                <form class="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]" onSubmit={saveCheckpoint}>
                    <div class="grid min-w-0 gap-1.5">
                        <label for="reconciliation-account" class="text-xs font-medium text-slate-600">Счёт</label>
                        <SearchableSelect id="reconciliation-account" value={selectedAccount()} options={props.accounts}
                            searchPlaceholder="Название счёта, владелец или валюта" clearable={false} disabled={saving()}
                            onChange={account => {
                                setSaveError("");
                                setBankBalance("");
                                updateRouteParams({reconcileAccount: account, checkpoint: null});
                            }}/>
                    </div>
                    <div class="grid min-w-0 gap-1.5">
                        <label for="reconciliation-date" class="text-xs font-medium text-slate-600">Остаток на конец дня</label>
                        <DatePicker id="reconciliation-date" value={visibleDay()} disabled={saving()}
                            onChange={day => updateRouteParams({reconcileDay: day})}/>
                    </div>
                    <div class="grid min-w-0 gap-1.5">
                        <label for="reconciliation-bank-balance" class="text-xs font-medium text-slate-600">По выписке</label>
                        <Input id="reconciliation-bank-balance" class="!min-h-10 !rounded-xl !border-slate-200 !px-3 !py-2 !text-sm"
                            placeholder="Необязательно" inputMode="decimal" value={bankBalance()} disabled={saving()} onChange={setBankBalance}/>
                    </div>
                    <button class="primary-button min-h-10 disabled:opacity-50" type="submit"
                        disabled={!visibleDay() || visibleDay() > today || saving() || checkpoints.loading || Boolean(currentLoadError())}>
                        {saving() ? "Сохранение…" : "Зафиксировать остаток"}
                    </button>
                </form>
                <Show when={visibleDay() > today}><p class="text-xs text-slate-500">Выберите дату не позже сегодняшней.</p></Show>
                <Show when={saveError() || currentLoadError()}>
                    <p role="alert" class="status-message status-message--error">{saveError() || currentLoadError()}</p>
                </Show>
            </Space>
            <Show when={checkpoints.loading && !chosenCheckpoint()}><p role="status" class="text-sm text-slate-500">Загрузка сверок…</p></Show>
            <Show when={chosenCheckpoint()} fallback={
                <Show when={!checkpoints.loading && !currentLoadError()}><div class="empty-state text-sm">По этому счёту пока нет сверок.</div></Show>
            }>
                <Space class="grid gap-4">
                    <div class="flex flex-wrap items-end justify-between gap-3">
                        <div class="grid w-full max-w-sm gap-1.5">
                            <label for="reconciliation-checkpoint" class="text-xs font-medium text-slate-600">Сохранённая сверка</label>
                            <SearchableSelect id="reconciliation-checkpoint" value={String(chosenCheckpoint()?.id)}
                                options={comparisonOptions()} placeholder="Выберите сверку" searchPlaceholder="Дата или сумма"
                                clearable={false} onChange={checkpoint => updateRouteParams({reconcileAccount: selectedAccount(), checkpoint})}/>
                        </div>
                        <div class="flex flex-wrap items-center gap-2">
                            <div class="segmented-control" role="group" aria-label="Группировка изменений">
                                <For each={GROUPS}>{group => (
                                    <button type="button" aria-pressed={grouping() === group.value}
                                        classList={{"segmented-control__item": true, "segmented-control__item--active": grouping() === group.value}}
                                        onClick={() => updateRouteParams({reconcileGroup: group.value})}>{group.label}</button>
                                )}</For>
                            </div>
                            <button class="secondary-button" type="button" disabled={comparison.loading}
                                onClick={() => void refreshComparison()}><RefreshCw size={15}/> Обновить</button>
                        </div>
                    </div>
                    <Show when={comparison.loading}><p role="status" class="text-sm text-slate-500">Сравнение операций…</p></Show>
                    <Show when={currentComparison()?.error}>
                        <p role="alert" class="status-message status-message--error">{currentComparison()?.error}</p>
                    </Show>
                    <Show when={currentComparison()?.data}>
                        {data => <ComparisonDetails data={data()} grouping={grouping()}/>}
                    </Show>
                </Space>
            </Show>
        </Show>
    );
};

const ComparisonDetails: Component<{data: CheckpointComparison; grouping: Grouping}> = (props) => {
    const checkpoint = () => props.data.checkpoint;
    const money = (value: number) => formatMoney(value, checkpoint().currency);
    const delta = (value: number) => `${value >= 0.005 ? "+" : ""}${money(value)}`;
    const periods = createMemo(() => groupChanges(props.data.changes, props.grouping));
    return (
        <div class="grid gap-3 text-sm">
            <dl class="flex flex-wrap gap-x-6 gap-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 [&_dd]:text-base [&_dd]:tabular-nums [&_dt]:text-xs [&_dt]:text-slate-500">
                <div><dt>Зафиксировано</dt><dd class="font-semibold">{money(checkpoint().balance)}</dd></div>
                <div><dt>Сейчас на ту же дату</dt><dd class="font-semibold">{formatMoney(props.data.currentBalance, props.data.currency)}</dd></div>
                <Show when={props.data.currency === checkpoint().currency} fallback={<p role="status">Валюта счёта изменилась. Суммы показаны в своих валютах.</p>}>
                    <div><dt>Изменение остатка</dt><dd class="font-semibold">{delta(props.data.currentBalance - checkpoint().balance)}</dd></div>
                </Show>
                <Show when={checkpoint().bankBalance !== null}>
                    <div><dt>По выписке</dt><dd class="font-semibold">{money(checkpoint().bankBalance!)}</dd></div>
                    <Show when={props.data.currency === checkpoint().currency}>
                        <div><dt>Разница с выпиской</dt><dd class="font-semibold">{delta(props.data.currentBalance - checkpoint().bankBalance!)}</dd></div>
                    </Show>
                </Show>
            </dl>
            <Show when={periods().length > 0} fallback={<p>Операции, влияющие на остаток на эту дату, совпадают со сверкой.</p>}>
                <div class="grid gap-2">
                    <For each={periods()}>
                        {([period, rows]) => (
                            <details class="rounded-lg border border-slate-300 p-2 dark:border-slate-700">
                                <summary class="cursor-pointer">
                                    {props.grouping === "week" ? "Неделя с " : ""}{dayLabel(period)} · {rows.length} операций
                                    <Show when={props.data.currency === checkpoint().currency}>
                                        {" · "}{delta(rows.reduce((total, row) => total + row.delta, 0))}
                                    </Show>
                                </summary>
                                <ul class="mt-2 grid gap-2">
                                    <For each={rows}>{({change, delta: effect}) => (
                                        <li class="flex flex-wrap gap-x-2 border-t border-slate-200 pt-2 dark:border-slate-700">
                                            <strong>{changeLabel(change)}</strong>
                                            <span>{change.after?.note || change.before?.note || "Без комментария"}</span>
                                            <span>
                                                {change.before ? `${dayLabel(change.before.day)} ${formatMoney(change.before.amount, change.before.currency)}` : "—"}
                                                {" → "}
                                                {change.after ? `${dayLabel(change.after.day)} ${formatMoney(change.after.amount, change.after.currency)}` : "—"}
                                            </span>
                                            <Show when={props.data.currency === checkpoint().currency}><span>{delta(effect)}</span></Show>
                                        </li>
                                    )}</For>
                                </ul>
                            </details>
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );
};
