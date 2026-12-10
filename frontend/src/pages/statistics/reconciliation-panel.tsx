import {Component, createMemo, createResource, createSignal, For, Show} from "solid-js";
import {BalanceCheckpoint, CheckpointChange, CheckpointComparison} from "@/shared/finbase/models";
import {formatMoney} from "@/shared/finbase/money";
import {FinbaseService} from "@/shared/providers/services/finbase/finbase-service";
import {routeParams, updateRouteParams} from "@/shared/routing";

type Grouping = "day" | "week" | "month";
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
    accounts: {id: string; label: string}[];
    initialDay: string;
}> = (props) => {
    const [day, setDay] = createSignal<string>();
    const [bankBalance, setBankBalance] = createSignal("");
    const [saving, setSaving] = createSignal(false);
    const [saveError, setSaveError] = createSignal("");
    const selectedAccount = createMemo(() => {
        const id = routeParams().get("reconcileAccount");
        return props.accounts.find(account => account.id === id)?.id ?? props.accounts[0]?.id ?? "";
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
    const visibleDay = () => day() ?? props.initialDay;
    const checkpointLabel = (item: BalanceCheckpoint) => `${dayLabel(item.day)} · сохранено ${createdLabel(item.created)}`;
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
        <section class="filter-panel" aria-label="Сверка остатков">
            <Show when={selectedAccount()} fallback={<p class="text-sm">Счета по выбранным фильтрам отсутствуют.</p>}>
                <form class="flex flex-wrap items-end gap-3" onSubmit={saveCheckpoint}>
                    <label class="flex flex-col gap-1 text-xs">
                        Счёт
                        <select class="secondary-button" value={selectedAccount()} disabled={saving()}
                            onChange={event => {
                                setSaveError("");
                                setBankBalance("");
                                updateRouteParams({reconcileAccount: event.currentTarget.value, checkpoint: null});
                            }}>
                            <For each={props.accounts}>{account => <option value={account.id}>{account.label}</option>}</For>
                        </select>
                    </label>
                    <label class="flex flex-col gap-1 text-xs">
                        Остаток на конец дня
                        <input class="secondary-button" type="date" required value={visibleDay()}
                            onInput={event => setDay(event.currentTarget.value)}/>
                    </label>
                    <label class="flex flex-col gap-1 text-xs">
                        Остаток по выписке, если известен
                        <input class="secondary-button w-44" inputmode="decimal" value={bankBalance()}
                            onInput={event => setBankBalance(event.currentTarget.value)}/>
                    </label>
                    <button class="primary-button" type="submit" disabled={saving() || checkpoints.loading || Boolean(checkpoints()?.error)}>
                        {saving() ? "Сохранение…" : "Зафиксировать остаток"}
                    </button>
                </form>
                <Show when={saveError() || checkpoints()?.error}>
                    <p role="alert" class="text-sm text-red-600">{saveError() || checkpoints()?.error}</p>
                </Show>
                <Show when={checkpoints.loading}><p role="status" class="text-sm">Загрузка сверок…</p></Show>
                <Show when={chosenCheckpoint()} fallback={
                    <Show when={!checkpoints.loading && !checkpoints()?.error}><p class="text-sm">По этому счёту пока нет сверок.</p></Show>
                }>
                    <div class="flex flex-wrap items-end gap-3">
                        <label class="flex flex-col gap-1 text-xs">
                            Сохранённая сверка
                            <select class="secondary-button" value={String(chosenCheckpoint()?.id)}
                                onChange={event => updateRouteParams({reconcileAccount: selectedAccount(), checkpoint: event.currentTarget.value})}>
                                <For each={accountCheckpoints()}>{item => <option value={String(item.id)}>{checkpointLabel(item)}</option>}</For>
                            </select>
                        </label>
                        <label class="flex flex-col gap-1 text-xs">
                            Группировка изменений
                            <select class="secondary-button" value={grouping()}
                                onChange={event => updateRouteParams({reconcileGroup: event.currentTarget.value})}>
                                <option value="day">По дням</option>
                                <option value="week">По неделям</option>
                                <option value="month">По месяцам</option>
                            </select>
                        </label>
                        <button class="secondary-button" type="button" disabled={comparison.loading}
                            onClick={() => void refreshComparison()}>Обновить сравнение</button>
                    </div>
                    <Show when={comparison.loading}><p role="status" class="text-sm">Сравнение операций…</p></Show>
                    <Show when={currentComparison()?.error}>
                        <p role="alert" class="text-sm text-red-600">{currentComparison()?.error}</p>
                    </Show>
                    <Show when={currentComparison()?.data}>
                        {data => <ComparisonDetails data={data()} grouping={grouping()}/>}
                    </Show>
                </Show>
            </Show>
        </section>
    );
};

const ComparisonDetails: Component<{data: CheckpointComparison; grouping: Grouping}> = (props) => {
    const checkpoint = () => props.data.checkpoint;
    const money = (value: number) => formatMoney(value, checkpoint().currency);
    const delta = (value: number) => `${value >= 0.005 ? "+" : ""}${money(value)}`;
    const periods = createMemo(() => groupChanges(props.data.changes, props.grouping));
    return (
        <div class="grid gap-3 text-sm">
            <dl class="flex flex-wrap gap-x-6 gap-y-2">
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
