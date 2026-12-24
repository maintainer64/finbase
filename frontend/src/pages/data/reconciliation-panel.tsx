import {Component, createMemo, createResource, createSignal, For, Show} from "solid-js";
import {BalanceCheckpoint, CheckpointChange, CheckpointComparison} from "@/shared/finbase/models";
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

type ComparisonResult = {id: number; data: CheckpointComparison | null; error: string};
type AccountReconciliation = {
    items: BalanceCheckpoint[];
    latest: ComparisonResult | undefined;
    error: string;
};

const loadComparison = async (service: FinbaseService, id: number): Promise<ComparisonResult> => {
    try {
        return {id, data: await service.compareBalanceCheckpoint(id), error: ""};
    } catch (error) {
        return {id, data: null, error: errorMessage(error)};
    }
};

const moneyDelta = (value: number, currency: string) => `${value >= 0.005 ? "+" : ""}${formatMoney(value, currency)}`;

export const ReconciliationPanel: Component<{
    service: FinbaseService;
    accounts: SelectOption[];
}> = (props) => {
    const today = toDateTimeValue(new Date().toISOString()).slice(0, 10);
    const [bankBalance, setBankBalance] = createSignal("");
    const [saving, setSaving] = createSignal(false);
    const [saveError, setSaveError] = createSignal("");
    let accountForm: HTMLFormElement | undefined;
    const selectedAccount = createMemo(() => {
        const id = routeParams().get("reconcileAccount");
        return props.accounts.find(account => account.value === id)?.value ?? props.accounts[0]?.value ?? "";
    });
    const grouping = (): Grouping => {
        const value = routeParams().get("reconcileGroup");
        return value === "day" || value === "week" ? value : "month";
    };
    const accountIds = createMemo(() => props.accounts.map(account => account.value).join(","));
    const [overview, {refetch: refreshOverview}] = createResource(
        () => accountIds() ? {ids: accountIds().split(","), service: props.service} : false,
        async ({ids, service}) => {
            const entries = await Promise.all(ids.map(async (account): Promise<[string, AccountReconciliation]> => {
                try {
                    const items = await service.listBalanceCheckpoints(account);
                    const latest = items[0] ? await loadComparison(service, items[0].id) : undefined;
                    return [account, {items, latest, error: ""}];
                } catch (error) {
                    return [account, {items: [], latest: undefined, error: errorMessage(error)}];
                }
            }));
            return {service, entries: new Map(entries)};
        },
    );
    const accountEntries = createMemo(() => {
        const result = overview.latest;
        return result?.service === props.service ? result.entries : undefined;
    });
    const currentAccount = () => accountEntries()?.get(selectedAccount());
    const accountCheckpoints = () => currentAccount()?.items ?? [];
    const chosenCheckpoint = createMemo(() => {
        const id = Number(routeParams().get("checkpoint"));
        const items = accountCheckpoints();
        return items.find(item => item.id === id) ?? items[0];
    });
    const historicalId = createMemo(() => {
        const id = chosenCheckpoint()?.id;
        return id === currentAccount()?.latest?.id ? undefined : id;
    });
    const [historical, {refetch: refreshHistorical}] = createResource(
        () => {
            const id = historicalId();
            return id ? {id, service: props.service} : false;
        },
        ({id, service}) => loadComparison(service, id),
    );
    const currentComparison = () => {
        const id = historicalId();
        if (!id) return currentAccount()?.latest;
        const result = historical();
        return result?.id === id ? result : undefined;
    };
    const comparisonLoading = () => historicalId() ? historical.loading : overview.loading;
    const visibleDay = () => routeParams().get("reconcileDay") ?? today;
    const currentLoadError = () => currentAccount()?.error;
    const selectAccount = (account: string) => {
        if (account !== selectedAccount()) {
            setSaveError("");
            setBankBalance("");
        }
        updateRouteParams({reconcileAccount: account, checkpoint: null});
    };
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
            }
            await refreshOverview();
            if (selectedAccount() === account) updateRouteParams({reconcileAccount: account, checkpoint: String(saved.id)}, true);
        } catch (error) {
            setSaveError(errorMessage(error));
        } finally {
            setSaving(false);
        }
    };
    return (
        <Show when={selectedAccount()} fallback={<div class="empty-state text-sm">Счета по выбранным фильтрам отсутствуют.</div>}>
            <ReconciliationOverview accounts={props.accounts} entries={accountEntries()} selectedAccount={selectedAccount()}
                loading={overview.loading} saving={saving()} onRefresh={() => void refreshOverview()} onSelect={account => {
                    selectAccount(account);
                    accountForm?.scrollIntoView({block: "center"});
                    accountForm?.focus({preventScroll: true});
                }}/>
            <Space class="grid gap-3">
                <h2 class="font-semibold text-slate-700">Новая сверка</h2>
                <form ref={element => { accountForm = element; }} tabIndex={-1} class="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]" onSubmit={saveCheckpoint}>
                    <div class="grid min-w-0 gap-1.5">
                        <label for="reconciliation-account" class="text-xs font-medium text-slate-600">Счёт</label>
                        <SearchableSelect id="reconciliation-account" value={selectedAccount()} options={props.accounts}
                            searchPlaceholder="Название счёта, владелец или валюта" clearable={false} disabled={saving()}
                            onChange={selectAccount}/>
                    </div>
                    <div class="grid min-w-0 gap-1.5">
                        <label for="reconciliation-date" class="text-xs font-medium text-slate-600">Остаток на конец дня</label>
                        <DatePicker id="reconciliation-date" value={visibleDay()} disabled={saving()}
                            onChange={day => updateRouteParams({reconcileDay: day})}/>
                    </div>
                    <div class="grid min-w-0 gap-1.5">
                        <label for="reconciliation-bank-balance" class="text-xs font-medium text-slate-600">По выписке</label>
                        <Input id="reconciliation-bank-balance"
                            placeholder="Необязательно" inputMode="decimal" value={bankBalance()} disabled={saving()} onChange={setBankBalance}/>
                    </div>
                    <button class="primary-button disabled:opacity-50" type="submit"
                        disabled={!visibleDay() || visibleDay() > today || saving() || overview.loading || Boolean(currentLoadError())}>
                        {saving() ? "Сохранение…" : "Зафиксировать остаток"}
                    </button>
                </form>
                <Show when={visibleDay() > today}><p class="text-xs text-slate-500">Выберите дату не позже сегодняшней.</p></Show>
                <Show when={saveError() || currentLoadError()}>
                    <p role="alert" class="status-message status-message--error">{saveError() || currentLoadError()}</p>
                </Show>
            </Space>
            <Show when={overview.loading && !chosenCheckpoint()}><p role="status" class="text-sm text-slate-500">Загрузка сверок…</p></Show>
            <Show when={chosenCheckpoint()} fallback={
                <Show when={!overview.loading && !currentLoadError()}><div class="empty-state text-sm">По этому счёту пока нет сверок.</div></Show>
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
                            <button class="secondary-button" type="button" disabled={comparisonLoading() || saving()}
                                onClick={() => void (historicalId() ? refreshHistorical() : refreshOverview())}><RefreshCw size={15}/> Обновить</button>
                        </div>
                    </div>
                    <Show when={comparisonLoading()}><p role="status" class="text-sm text-slate-500">Сравнение операций…</p></Show>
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

const ReconciliationOverview: Component<{
    accounts: SelectOption[];
    entries?: Map<string, AccountReconciliation>;
    selectedAccount: string;
    loading: boolean;
    saving: boolean;
    onRefresh: () => void;
    onSelect: (account: string) => void;
}> = (props) => (
    <Space class="grid gap-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-semibold text-slate-700" id="reconciliation-summary">Последние сверки по счетам</h2>
            <button class="secondary-button" type="button" disabled={props.loading || props.saving} onClick={() => props.onRefresh()}>
                <RefreshCw size={15}/> Обновить все
            </button>
        </div>
        <div class="max-h-[24rem] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700" role="region"
            aria-labelledby="reconciliation-summary" aria-busy={props.loading} tabIndex={0}>
            <table class="w-full min-w-[40rem] border-collapse text-sm">
                <thead class="sticky top-0 bg-slate-50 text-left text-xs text-slate-600 dark:bg-slate-900">
                    <tr>
                        <th class="px-3 py-2" scope="col">Счёт</th>
                        <th class="px-3 py-2" scope="col">Дата сверки</th>
                        <th class="px-3 py-2 text-right" scope="col">В Finbase на дату</th>
                        <th class="px-3 py-2 text-right" scope="col">По выписке</th>
                        <th class="px-3 py-2 text-right" scope="col">Разница</th>
                    </tr>
                </thead>
                <tbody>
                    <For each={props.accounts}>{account => {
                        const entry = () => props.entries?.get(account.value);
                        const checkpoint = () => entry()?.items[0];
                        const live = () => entry()?.latest?.data;
                        const statement = () => checkpoint()?.bankBalance ?? null;
                        const difference = () => {
                            const data = live();
                            const bank = statement();
                            return data && data.currency === data.checkpoint.currency && bank !== null
                                ? moneyDelta(data.currentBalance - bank, data.currency) : "—";
                        };
                        return (
                            <tr class="border-t border-slate-200 dark:border-slate-700"
                                classList={{"bg-slate-50 dark:bg-slate-800": props.selectedAccount === account.value}}>
                                <th class="px-3 py-2 text-left font-normal" scope="row">
                                    <button class="text-left font-medium text-blue-700 hover:underline dark:text-blue-300"
                                        type="button" aria-current={props.selectedAccount === account.value ? "true" : undefined}
                                        title="Открыть сверку счёта" disabled={props.saving} onClick={() => props.onSelect(account.value)}>
                                        {account.label}
                                    </button>
                                    <Show when={account.description}>
                                        <div class="text-xs text-slate-500">{account.description}</div>
                                    </Show>
                                </th>
                                <Show when={checkpoint()} fallback={
                                    <td class="px-3 py-2 text-slate-500" colSpan={4} title={entry()?.error}>
                                        {entry()?.error ? "Не удалось загрузить сверки" : entry() ? "Нет сверки" : "Загрузка…"}
                                    </td>
                                }>
                                    {saved => <>
                                        <td class="whitespace-nowrap px-3 py-2">{dayLabel(saved().day)}</td>
                                        <td class="whitespace-nowrap px-3 py-2 text-right tabular-nums"
                                            title={entry()?.latest?.error}>
                                            <Show when={live()} fallback="Недоступно">
                                                {data => formatMoney(data().currentBalance, data().currency)}
                                            </Show>
                                        </td>
                                        <td class="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                                            {statement() === null ? "—" : formatMoney(statement()!, saved().currency)}
                                        </td>
                                        <td class="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">
                                            {difference()}
                                        </td>
                                    </>}
                                </Show>
                            </tr>
                        );
                    }}</For>
                </tbody>
            </table>
        </div>
    </Space>
);

const ComparisonDetails: Component<{data: CheckpointComparison; grouping: Grouping}> = (props) => {
    const checkpoint = () => props.data.checkpoint;
    const money = (value: number) => formatMoney(value, checkpoint().currency);
    const delta = (value: number) => moneyDelta(value, checkpoint().currency);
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
