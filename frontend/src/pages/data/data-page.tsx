import {Component, createEffect, createMemo, createSignal, For, onCleanup, Show, untrack} from "solid-js";
import {FaSolidDatabase, FaSolidPen, FaSolidPlus, FaSolidSpinner, FaSolidTrash, FaSolidXmark} from "solid-icons/fa";
import {toast} from "solid-toast";
import {useSetting} from "@/shared/settings";
import {FinbaseService} from "@/shared/providers/services/finbase/finbase-service";
import {PocketBaseRecord, TransactionRecord, WritableRecord} from "@/shared/finbase/models";
import {COLLECTIONS, CollectionSpec, FieldSpec} from "./finbase-schema";
import {MultiSelect} from "@/components/ui/multi-select";
import {AccountCurrencyFilter, AccountFilterControls} from "@/components/ui/account-filters";
import {ACCOUNT_FILTER_KEYS, accountRecordFilter, matchesAccountFilters, readAccountFilters} from "@/shared/finbase/account-filters";
import {routeParams, updateRouteParams} from "@/shared/routing";
import {CategoryIcon, CategoryIconPicker} from "@/components/ui/category-icon";
import {Download, FileUp, Maximize2, RefreshCw, RotateCcw, Search} from "lucide-solid";
import {openFinbaseTab, useFullAppWindow} from "@/shared/open-finbase";
import {buildDataFilter, EMPTY_RELATION_FILTER} from "./data-filter";
import {parseTransactionCsv, type TransactionCsvIssue, type TransactionCsvPreview} from "./transaction-csv";
import {downloadTransactionCsvExample, TransactionCsvDialog} from "./transaction-csv-dialog";
import {DatePicker} from "@/components/ui/date-picker";
import {SearchableSelect} from "@/components/ui/searchable-select";
import {formatDateOnly, toDateTimeValue, toDateValue} from "@/shared/date";
import {DateTimePicker} from "@/components/ui/date-time-picker";
import {formatMoneyAmount, isZeroMoney} from "@/shared/finbase/money";
import {manualTransactionExternalId} from "@/shared/finbase/manual-transaction";
import {RelationOption, TransactionRelationInput} from "./transaction-relation-input";
import {SimpleTable, type ColumnType, type SolidColumnDef} from "@simple-table/solid";
import {compactTableTheme, simpleTableIcons} from "@/components/ui/simple-table";
import {ReconciliationPanel} from "./reconciliation-panel";

type UiRecord = PocketBaseRecord & Record<string, unknown>;
type DataTableRow = UiRecord & {__actions: string};

type RelOptions = Map<string, RelationOption[]>;

interface FieldInputProps {
    field: FieldSpec;
    value: unknown;
    options: RelationOption[];
    onChange: (value: unknown) => void;
    actionLabel?: string;
    onAction?: () => void;
    hint?: string;
}

const FieldInput: Component<FieldInputProps> = (props) => {
    const baseClass =
        "w-full rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-800 outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-200";

    const render = () => {
        switch (props.field.kind) {
            case "textarea":
                return (
                    <textarea
                        class={baseClass}
                        rows={3}
                        value={String(props.value ?? "")}
                        onInput={(e) => props.onChange(e.currentTarget.value)}
                    />
                );
            case "number":
                return (
                    <input
                        type="number"
                        step="any"
                        class={baseClass}
                        disabled={props.field.readonly}
                        value={String(props.value ?? "")}
                        onInput={(e) => props.onChange(e.currentTarget.value)}
                    />
                );
            case "boolean": {
                const enabled = Boolean(props.value);
                return (
                    <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        class={`flex min-h-10 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm transition ${
                            enabled
                                ? "border-amber-200 bg-amber-50 text-amber-800"
                                : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"
                        }`}
                        onClick={() => props.onChange(!enabled)}
                    >
                        <span class={`relative h-5 w-9 shrink-0 rounded-full transition ${enabled ? "bg-amber-500" : "bg-slate-200"}`}>
                            <span class={`absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition ${enabled ? "left-[18px]" : "left-0.5"}`}/>
                        </span>
                        <span>{enabled ? "Исключена из отчётов" : "Учитывается в отчётах"}</span>
                    </button>
                );
            }
            case "color":
                return (
                    <div class="flex items-center gap-2">
                        <input
                            type="color"
                            class="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
                            value={String(props.value || "#3b82f6")}
                            onInput={(e) => props.onChange(e.currentTarget.value)}
                        />
                        <input
                            type="text"
                            class={baseClass}
                            value={String(props.value ?? "")}
                            placeholder="#3b82f6"
                            onInput={(e) => props.onChange(e.currentTarget.value)}
                        />
                    </div>
                );
            case "icon":
                return (
                    <CategoryIconPicker
                        value={String(props.value ?? "")}
                        onChange={props.onChange}
                    />
                );
            case "date":
                if (props.field.readonly) return <span class="text-sm text-slate-700">{formatDateOnly(String(props.value ?? ""))}</span>;
                return props.field.includeTime ? (
                    <DateTimePicker
                        value={String(props.value ?? "")}
                        onChange={props.onChange}
                    />
                ) : (
                    <DatePicker
                        value={String(props.value ?? "")}
                        onChange={props.onChange}
                    />
                );
            case "select":
                return (
                    <SearchableSelect
                        value={String(props.value ?? "")}
                        options={(props.field.options ?? []).map((option) => ({value: option, label: option}))}
                        onChange={props.onChange}
                        placeholder="Выберите…"
                        emptyLabel="Не выбрано"
                    />
                );
            case "relation":
                return (
                    <SearchableSelect
                        value={String(props.value ?? "")}
                        options={props.options.map((item) => ({value: item.id, ...item}))}
                        onChange={props.onChange}
                        placeholder="Выберите…"
                        emptyLabel={props.field.required ? undefined : "Не выбрано"}
                    />
                );
            case "relation-many":
                return (
                    <MultiSelect
                        items={props.options}
                        selected={(props.value as string[]) ?? []}
                        onChange={(ids) => props.onChange(ids)}
                        placeholder="Выберите…"
                    />
                );
            default:
                return (
                    <input
                        type="text"
                        class={baseClass}
                        value={String(props.value ?? "")}
                        onInput={(e) => props.onChange(e.currentTarget.value)}
                    />
                );
        }
    };

    return (
        <label class="flex flex-col gap-1">
            <span class="text-xs text-gray-500">
                {props.field.label}
                <Show when={props.field.required}>
                    <span class="text-red-500"> *</span>
                </Show>
            </span>
            <div class="flex items-start gap-2">
                <div class="min-w-0 flex-1">{render()}</div>
                <Show when={props.actionLabel && props.onAction}>
                    <button
                        type="button"
                        class="flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
                        onClick={() => props.onAction?.()}
                    >
                        <RefreshCw size={14}/>{props.actionLabel}
                    </button>
                </Show>
            </div>
            <Show when={props.hint}><span class="text-[11px] leading-4 text-slate-400">{props.hint}</span></Show>
        </label>
    );
};

interface FormModalProps {
    spec: CollectionSpec;
    record: UiRecord | null;
    relationOptions: RelOptions;
    saving: boolean;
    service: FinbaseService;
    defaults?: Record<string, unknown>;
    onSave: (payload: Record<string, unknown>) => void;
    onDelete: () => void;
    onClose: () => void;
}

const RecordFormModal: Component<FormModalProps> = (props) => {
    let manualUuid = crypto.randomUUID();
    let autoExternalId = untrack(() => !props.record && props.spec.collection === "transactions");
    let autoCurrency = autoExternalId;
    let lastGeneratedExternalId = "";
    const [values, setValues] = createSignal<Record<string, unknown>>(untrack(() => {
        const record = props.record;
        if (record) {
            return Object.fromEntries(props.spec.fields.map((field) => {
                const raw = record[field.name];
                if (field.kind === "date" && !field.readonly) {
                    return [field.name, field.includeTime
                        ? toDateTimeValue(String(raw ?? ""))
                        : toDateValue(String(raw ?? ""))];
                }
                if (field.kind === "relation-many") return [field.name, Array.isArray(raw) ? raw : []];
                if (field.name === "original_amount" && !record.original_currency) return [field.name, ""];
                return [field.name, raw ?? ""];
            }));
        }
        const defaults: Record<string, unknown> = props.spec.collection === "transactions"
            ? {date: toDateTimeValue(new Date().toISOString()), amount: "", currency: "RUB", tags: []}
            : props.spec.collection === "transfers"
                ? {status: "pending"}
                : props.spec.collection === "accounts"
                    ? {type: "checking", currency: "RUB"}
                    : {};
        Object.assign(defaults, props.defaults ?? {});
        if (props.spec.collection === "transactions") {
            const account = props.relationOptions.get("accounts")?.find(item => item.id === String(defaults.account ?? ""));
            lastGeneratedExternalId = manualTransactionExternalId({provider_code: account?.providerCode ?? ""}, manualUuid);
            defaults.external_id = lastGeneratedExternalId;
        }
        return defaults;
    }));
    const [quickCreate, setQuickCreate] = createSignal<{field: string; nature: "income" | "expense"} | null>(null);
    const [quickSaving, setQuickSaving] = createSignal(false);
    const [createdTransactions, setCreatedTransactions] = createSignal<RelationOption[]>([]);

    const setValue = (name: string, value: unknown) => {
        setValues((prev) => ({...prev, [name]: value}));
    };

    const transactionOptions = createMemo(() => {
        const byId = new Map((props.relationOptions.get("transactions") ?? []).map(item => [item.id, item]));
        for (const item of createdTransactions()) byId.set(item.id, item);
        return [...byId.values()];
    });

    createEffect(() => {
        if (props.record || props.spec.collection !== "transactions") return;
        const accountId = String(values().account ?? "");
        const account = props.relationOptions.get("accounts")?.find(item => item.id === accountId);
        const nextExternalId = manualTransactionExternalId({provider_code: account?.providerCode ?? ""}, manualUuid);
        const current = values();
        const patch: Record<string, unknown> = {};
        if (autoExternalId && current.external_id !== nextExternalId) {
            lastGeneratedExternalId = nextExternalId;
            patch.external_id = nextExternalId;
        }
        if (autoCurrency && account?.currency && current.currency !== account.currency) {
            patch.currency = account.currency;
        }
        if (Object.keys(patch).length) setValues(previous => ({...previous, ...patch}));
    });

    const regenerateExternalId = () => {
        manualUuid = crypto.randomUUID();
        autoExternalId = true;
        const accountId = String(values().account ?? "");
        const account = props.relationOptions.get("accounts")?.find(item => item.id === accountId);
        lastGeneratedExternalId = manualTransactionExternalId({provider_code: account?.providerCode ?? ""}, manualUuid);
        setValue("external_id", lastGeneratedExternalId);
    };

    const quickDefaults = createMemo<Record<string, unknown>>(() => {
        const current = quickCreate();
        if (!current) return {};
        const counterpartField = current.nature === "income" ? "outflow_transaction" : "inflow_transaction";
        const counterpart = transactionOptions().find(item => item.id === String(values()[counterpartField] ?? ""));
        return {
            date: counterpart?.date ? toDateTimeValue(counterpart.date) : toDateTimeValue(new Date().toISOString()),
            amount: counterpart?.amount === undefined ? "" : Math.abs(counterpart.amount),
            currency: counterpart?.currency || "RUB",
            note: "Перевод",
        };
    });

    const createQuickTransaction = async (payload: Record<string, unknown>) => {
        const current = quickCreate();
        if (!current) return;
        const amount = Math.abs(Number(payload.amount));
        if (!Number.isFinite(amount) || amount <= 0) {
            toast.error("Для перевода укажите сумму больше нуля");
            return;
        }
        setQuickSaving(true);
        try {
            const transaction = await props.service.createRecord("transactions", {
                ...payload,
                amount: current.nature === "income" ? amount : -amount,
            } as Partial<TransactionRecord>);
            setCreatedTransactions(items => [...items, {
                id: transaction.id,
                label: transaction.note || "Без описания",
                account: transaction.account,
                amount: transaction.amount,
                currency: transaction.currency,
                date: transaction.date,
                externalId: transaction.external_id,
            }]);
            setValue(current.field, transaction.id);
            setQuickCreate(null);
            toast.success(current.nature === "income" ? "Поступление создано" : "Расход создан");
        } catch (cause) {
            toast.error(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setQuickSaving(false);
        }
    };

    const submit = () => {
        const payload: Record<string, unknown> = {};
        for (const field of props.spec.fields) {
            if (field.readonly) continue;
            const value = values()[field.name];
            const empty = value === "" || value === null || value === undefined || (Array.isArray(value) && value.length === 0);
            if (empty) {
                if (field.required) {
                    toast.error(`Поле «${field.label}» обязательно`);
                    return;
                }
                continue;
            }
            if (field.kind === "number") {
                const num = Number(value);
                payload[field.name] = Number.isNaN(num) ? 0 : num;
            } else if (field.kind === "date") {
                if (field.includeTime) {
                    const parsed = new Date(String(value));
                    if (Number.isNaN(parsed.getTime())) {
                        toast.error(`Поле «${field.label}» содержит некорректные дату или время`);
                        return;
                    }
                    payload[field.name] = parsed.toISOString();
                } else {
                    payload[field.name] = `${String(value)}T00:00:00.000Z`;
                }
            } else if (field.kind === "relation-many") {
                payload[field.name] = value as string[];
            } else {
                payload[field.name] = value;
            }
        }
        if (props.spec.collection === "transactions") {
            const originalAmount = values().original_amount;
            const originalCurrency = String(values().original_currency ?? "").trim().toUpperCase();
            const hasOriginalAmount = originalAmount !== "" && originalAmount != null;
            if (hasOriginalAmount !== Boolean(originalCurrency)) {
                toast.error("Укажите вместе исходную сумму и валюту");
                return;
            }
            if (originalCurrency && !/^[A-Z]{3}$/.test(originalCurrency)) {
                toast.error("Исходная валюта должна быть трёхбуквенным кодом");
                return;
            }
            if (originalCurrency || props.record?.original_currency) {
                payload.original_currency = originalCurrency;
                payload.original_amount = originalCurrency ? Number(originalAmount) : 0;
            }
        }
        props.onSave(payload);
    };

    return (
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm" onClick={(event) => {
            event.stopPropagation();
            props.onClose();
        }}>
            <div
                class="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-white/70 bg-white p-6 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div class="flex items-center justify-between mb-4">
                    <h3 class="text-sm font-semibold">
                        {props.record ? `Изменить ${props.spec.label.toLowerCase()}` : `Новый ${props.spec.label.toLowerCase()}`}
                    </h3>
                    <button class="flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => props.onClose()}>
                        <FaSolidXmark/>
                    </button>
                </div>

                <div class="flex flex-col gap-3">
                    <For each={props.spec.fields}>
                        {(field) => {
                            const transferNature = field.name === "inflow_transaction"
                                ? "income"
                                : field.name === "outflow_transaction" ? "expense" : null;
                            return (
                                <Show when={props.spec.collection === "transfers" && transferNature} fallback={
                                    <FieldInput
                                        field={field}
                                        value={values()[field.name]}
                                        options={field.relation
                                            ? field.relation === "transactions" ? transactionOptions() : props.relationOptions.get(field.relation) ?? []
                                            : []}
                                        onChange={(value) => {
                                            if (field.name === "external_id") autoExternalId = String(value) === lastGeneratedExternalId;
                                            if (field.name === "currency") autoCurrency = false;
                                            setValue(field.name, value);
                                        }}
                                        actionLabel={!props.record && field.name === "external_id" && props.spec.collection === "transactions" ? "Новый UUID" : undefined}
                                        onAction={!props.record && field.name === "external_id" && props.spec.collection === "transactions" ? regenerateExternalId : undefined}
                                        hint={!props.record && field.name === "external_id" && props.spec.collection === "transactions"
                                            ? "Для ручной операции: provider_manual_uuid. Значение можно изменить."
                                            : undefined}
                                    />
                                }>
                                    <label class="flex flex-col gap-1">
                                        <span class="text-xs text-gray-500">{field.label}<span class="text-red-500"> *</span></span>
                                        <TransactionRelationInput
                                            service={props.service}
                                            value={String(values()[field.name] ?? "")}
                                            nature={transferNature!}
                                            transactions={transactionOptions()}
                                            accounts={props.relationOptions.get("accounts") ?? []}
                                            onChange={(value) => setValue(field.name, value)}
                                            onCreate={() => setQuickCreate({field: field.name, nature: transferNature!})}
                                        />
                                    </label>
                                </Show>
                            );
                        }}
                    </For>
                </div>

                <div class="flex items-center gap-2 mt-5">
                    <button
                            class="primary-button flex-1 disabled:opacity-50"
                        disabled={props.saving}
                        onClick={submit}
                    >
                        <Show when={props.saving}>
                            <FaSolidSpinner class="animate-spin"/>
                        </Show>
                        Сохранить
                    </button>
                    <Show when={props.record}>
                        <button
                            class="px-4 py-2 rounded-xl bg-red-50 text-red-600 text-sm hover:bg-red-100"
                            onClick={() => props.onDelete()}
                        >
                            Удалить
                        </button>
                    </Show>
                </div>
            </div>
            <Show when={quickCreate()}>
                <RecordFormModal
                    spec={COLLECTIONS.find(item => item.collection === "transactions")!}
                    record={null}
                    relationOptions={props.relationOptions}
                    saving={quickSaving()}
                    service={props.service}
                    defaults={quickDefaults()}
                    onSave={(payload) => void createQuickTransaction(payload)}
                    onDelete={() => undefined}
                    onClose={() => { if (!quickSaving()) setQuickCreate(null); }}
                />
            </Show>
        </div>
    );
};

interface CellValueProps {
    field: FieldSpec;
    record: UiRecord;
    relLabels: RelOptions;
}

const CellValue: Component<CellValueProps> = (props) => {
    const raw = () => props.record[props.field.name];

    const isMoney = () => props.field.kind === "number" && ["amount", "balance", "original_amount"].includes(props.field.name);
    const moneyClass = (): string => {
        const value = Number(raw() ?? 0);
        if (isZeroMoney(value)) return "text-slate-400";
        return value > 0 ? "font-semibold text-emerald-700" : "font-semibold text-rose-600";
    };

    const text = createMemo<string>(() => {
        const value = raw();
        if (props.field.name === "original_amount" && !props.record.original_currency) return "";
        if (value === null || value === undefined || value === "") return "";
        if (props.field.kind === "relation") {
            return props.relLabels.get(props.field.relation!)?.find((o) => o.id === String(value))?.label ?? "—";
        }
        if (props.field.kind === "relation-many") return String((value as unknown[]).length);
        if (props.field.kind === "date") return formatDateOnly(String(value));
        return isMoney() ? formatMoneyAmount(Number(value)) : String(value);
    });

    return (
        <div class="flex items-center gap-1.5">
            <Show when={props.field.name === "owner" && text()}>
                <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[10px] font-bold uppercase text-blue-700">
                    {text().slice(0, 1)}
                </span>
            </Show>
            <Show when={props.field.name === "color" && raw()}>
                <span class="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{background: String(raw())}}/>
            </Show>
            <Show when={props.field.kind === "icon" && raw()}>
                <span class="flex size-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                    <CategoryIcon name={String(raw())}/>
                </span>
            </Show>
            <Show when={props.field.kind === "icon" && !raw()}>
                <span class="text-slate-300">—</span>
            </Show>
            <Show when={props.field.kind === "boolean"}>
                <span class={`rounded-full px-2 py-0.5 text-[11px] font-medium ${raw() ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
                    {raw() ? "Не учитывается" : "Учитывается"}
                </span>
            </Show>
            <Show when={props.field.kind !== "icon" && props.field.kind !== "boolean"}>
                <span class={`truncate max-w-48 tabular-nums ${isMoney() ? moneyClass() : ""}`}>{text() || "—"}</span>
            </Show>
        </div>
    );
};

const DATA_PAGE_SIZE = 50;
const TRANSACTION_RELATION_LIMIT = 100;

const tableColumnType = (field: FieldSpec): ColumnType => {
    if (field.kind === "number") return "number";
    if (field.kind === "boolean") return "boolean";
    if (field.kind === "date") return "date";
    if (field.kind === "select") return "enum";
    return "string";
};

const tableColumnMaxWidth = (field: FieldSpec): number => {
    if (field.kind === "textarea") return 320;
    if (field.kind === "relation-many") return 180;
    if (field.kind === "date") return 180;
    if (field.kind === "icon" || field.kind === "color" || field.kind === "boolean") return 190;
    return 240;
};

export const DataPage: Component = () => {
    const fullApp = useFullAppWindow();
    const [finbaseUrl] = useSetting("finbase-url");
    const [finbaseToken] = useSetting("finbase-token");
    const finbase = createMemo<FinbaseService | null>(
        () => (finbaseUrl() ? new FinbaseService(finbaseUrl(), finbaseToken()) : null),
    );

    const reconciliationOpen = () => routeParams().get("collection") === "reconciliation";
    const tabs = [...COLLECTIONS.map(({collection, plural}) => ({collection, plural})),
        {collection: "reconciliation", plural: "Сверка остатков"}];
    const collectionName = createMemo(() => {
        const collection = routeParams().get("collection");
        return COLLECTIONS.find(item => item.collection === collection)?.collection ?? "categories";
    });
    const setCollectionName = (collection: string) => updateRouteParams({
        collection, q: null, from: null, to: null, direction: null, hideZero: null, sort: null,
        ...Object.fromEntries([...routeParams().keys()].filter(key => key.startsWith("f_")).map(key => [key, null])),
    });
    const spec = createMemo<CollectionSpec>(
        () => COLLECTIONS.find((c) => c.collection === collectionName()) ?? COLLECTIONS[0],
    );

    const dateField = createMemo(() => spec().fields.find((field) => field.kind === "date" && field.listable && !field.readonly));
    const [lastDateAvailable, setLastDateAvailable] = createSignal(false);
    const [records, setRecords] = createSignal<UiRecord[]>([]);
    const [relationOptions, setRelationOptions] = createSignal<RelOptions>(new Map());
    const [loading, setLoading] = createSignal(true);
    const [loadingMore, setLoadingMore] = createSignal(false);
    const [page, setPage] = createSignal(0);
    const [totalPages, setTotalPages] = createSignal(1);
    const [totalItems, setTotalItems] = createSignal(0);
    const [error, setError] = createSignal("");
    const [modal, setModal] = createSignal<{record: UiRecord | null} | null>(null);
    const [saving, setSaving] = createSignal(false);
    const [csvDialog, setCsvDialog] = createSignal<{filename: string; preview: TransactionCsvPreview} | null>(null);
    const [csvImporting, setCsvImporting] = createSignal(false);
    const [csvProgress, setCsvProgress] = createSignal({completed: 0, total: 0});
    const [csvImportIssues, setCsvImportIssues] = createSignal<TransactionCsvIssue[]>([]);
    const search = () => routeParams().get("q") ?? "";
    const setSearch = (q: string) => updateRouteParams({q: q || null}, true);
    const [debouncedSearch, setDebouncedSearch] = createSignal(untrack(() => ({collection: collectionName(), value: search().trim()})));
    const fieldFilters = createMemo(() => Object.fromEntries(
        [...routeParams()].filter(([key]) => key.startsWith("f_")).map(([key, value]) => [key.slice(2), value]),
    ));
    const parseDay = (key: "from" | "to") => {
        const value = routeParams().get(key) ?? "";
        return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) ? value : "";
    };
    const fromDate = () => parseDay("from");
    const toDate = () => parseDay("to");
    const amountKind = () => {
        const value = routeParams().get("direction");
        return value === "income" || value === "expense" ? value : "";
    };
    const hideZeroBalances = () => routeParams().get("hideZero") === "1";
    const accountFilters = createMemo(() => readAccountFilters(routeParams()));
    const appliesAccountFilters = () => collectionName() === "accounts" || collectionName() === "transactions" || collectionName() === "transfers";
    const accountOptions = createMemo(() => (relationOptions().get("accounts") ?? []).map(item => ({
        id: item.id, name: item.label, type: item.accountType ?? "", provider_code: item.providerCode ?? "",
        owner: item.owner ?? "", currency: item.currency ?? "", disabled_at: item.disabledAt,
    })));
    const ownerOptions = createMemo(() => (relationOptions().get("users") ?? []).map(item => ({id: item.id, name: item.label})));
    const reconciliationAccounts = createMemo(() => {
        const owners = new Map(ownerOptions().map(owner => [owner.id, owner.name]));
        return accountOptions()
            .filter(account => matchesAccountFilters(account, accountFilters()))
            .sort((a, b) => a.name.localeCompare(b.name, "ru"))
            .map(account => ({
                value: account.id,
                label: account.name,
                description: [owners.get(account.owner), account.provider_code, account.currency].filter(Boolean).join(" · "),
            }));
    });
    const sort = createMemo<{field: string; direction: "asc" | "desc"}>(() => {
        const value = routeParams().get("sort") ?? "";
        const field = value.replace(/^-/, "");
        if ((field !== "last_transaction_at" || lastDateAvailable()) && spec().fields.some(item => item.listable && item.name === field)) {
            return {field, direction: value.startsWith("-") ? "desc" : "asc"};
        }
        const date = dateField();
        return {field: date?.name ?? spec().displayField, direction: date ? "desc" : "asc"};
    });
    const setSort = (value: {field: string; direction: "asc" | "desc"}) =>
        updateRouteParams({sort: `${value.direction === "desc" ? "-" : ""}${value.field}`});
    const [reloadVersion, setReloadVersion] = createSignal(0);
    let listRequestId = 0;
    let optionsRequestId = 0;

    createEffect(() => {
        const value = search().trim();
        const collection = collectionName();
        const timer = window.setTimeout(() => setDebouncedSearch({collection, value}), 250);
        onCleanup(() => window.clearTimeout(timer));
    });

    const loadRelationOptions = async (service: FinbaseService, coll: CollectionSpec) => {
        const requestId = ++optionsRequestId;
        const needsOptions = reconciliationOpen() ? ["accounts", "users"] : [...new Set(coll.fields
            .filter((f) => f.relation)
            .map((f) => f.relation!)
            .concat(coll.collection === "transfers" ? ["categories", "tags"] : [])
            .concat(["accounts", "transactions", "transfers"].includes(coll.collection) ? ["accounts", "users"] : []))];
        try {
            const optionGroups = await Promise.all(needsOptions.map((rel) => {
                if (rel === "users") {
                    return service.getUsers().then((items) => ({
                        rel,
                        items: items.map((record) => ({
                            id: record.id,
                            label: record.name || record.email || record.id,
                        })),
                    }));
                }
                const relSpec = COLLECTIONS.find((c) => c.collection === rel);
                if (!relSpec) return Promise.resolve({rel, items: []});
                const records = rel === "transactions"
                    ? service.listPage("transactions", 1, TRANSACTION_RELATION_LIMIT, {sort: "-date"}).then(result => result.items)
                    : service.listAll(relSpec.collection);
                return records.then((items) => ({
                    rel,
                    lastDateAvailable: rel === "accounts" && items.some(item => "last_transaction_at" in item),
                    items: items.map((record) => {
                        const item = record as unknown as UiRecord;
                        const relationOption: RelationOption = {
                            id: item.id,
                            label: String(item[relSpec.displayField] ?? item.id),
                            color: typeof item.color === "string" ? item.color : undefined,
                            icon: typeof (item.lucide_icon ?? item.icon) === "string"
                                ? String(item.lucide_icon ?? item.icon)
                                : undefined,
                        };
                        if (rel === "accounts") {
                            relationOption.providerCode = String(item.provider_code ?? "");
                            relationOption.currency = String(item.currency ?? "");
                            relationOption.accountType = String(item.type ?? "");
                            relationOption.owner = String(item.owner ?? "");
                            relationOption.disabledAt = String(item.disabled_at ?? "");
                        }
                        if (rel === "transactions") {
                            relationOption.account = String(item.account ?? "");
                            relationOption.amount = Number(item.amount ?? 0);
                            relationOption.currency = String(item.currency ?? "");
                            relationOption.date = String(item.date ?? "");
                            relationOption.externalId = String(item.external_id ?? "");
                            relationOption.originalCurrency = String(item.original_currency ?? "");
                            if (relationOption.originalCurrency) relationOption.originalAmount = Number(item.original_amount);
                        }
                        return relationOption;
                    }),
                }));
            }));
            if (requestId !== optionsRequestId) return;
            const options = new Map<string, RelationOption[]>();
            for (const group of optionGroups) options.set(group.rel, group.items);
            setLastDateAvailable(optionGroups.some(group => "lastDateAvailable" in group && group.lastDateAvailable));
            setRelationOptions(options);
        } catch (cause) {
            if (requestId === optionsRequestId) setError(cause instanceof Error ? cause.message : String(cause));
        }
    };

    const serverFilter = createMemo(() => {
        const collection = collectionName();
        const accountScope = collection === "accounts" || collection === "transactions" || collection === "transfers"
            ? accountRecordFilter(accountFilters(), collection) : "";
        const pendingSearch = debouncedSearch();
        const operationFilters = buildDataFilter(
            spec(), pendingSearch.collection === collection ? pendingSearch.value : search().trim(),
            fieldFilters(), fromDate(), toDate(), amountKind(),
            {hideZeroBalances: hideZeroBalances(), relationOptions: relationOptions()},
        );
        return [accountScope, operationFilters].filter(Boolean).join(" && ");
    });
    const serverSort = createMemo(() => `${sort().direction === "desc" ? "-" : ""}${sort().field}`);
    const hasMore = createMemo(() => page() < totalPages());

    const loadPage = async (
        service: FinbaseService,
        coll: CollectionSpec,
        targetPage: number,
        reset: boolean,
        filter: string,
        sortValue: string,
    ) => {
        if (!reset && (loadingMore() || !hasMore())) return;
        const requestId = reset ? ++listRequestId : listRequestId;
        if (reset) {
            setLoading(true);
            setRecords([]);
            setPage(0);
            setTotalPages(1);
            setTotalItems(0);
            setError("");
        } else {
            setLoadingMore(true);
        }
        try {
            const result = await service.listPage(coll.collection, targetPage, DATA_PAGE_SIZE, {
                filter,
                sort: sortValue,
            });
            if (requestId !== listRequestId) return;
            setRecords(current => {
                const items = result.items.map(record => record as unknown as UiRecord);
                if (reset) return items;
                const byId = new Map(current.map(record => [record.id, record]));
                for (const item of items) byId.set(item.id, item);
                return [...byId.values()];
            });
            setPage(result.page);
            setTotalPages(result.totalPages || 1);
            setTotalItems(result.totalItems);
        } catch (cause) {
            if (requestId === listRequestId) setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            if (requestId === listRequestId) {
                setLoading(false);
                setLoadingMore(false);
            }
        }
    };

    createEffect(() => {
        const service = finbase();
        const coll = spec();
        reloadVersion();
        if (service && fullApp()) {
            if (reconciliationOpen()) setError("");
            void loadRelationOptions(service, coll);
        }
    });

    createEffect(() => {
        const service = finbase();
        if (reconciliationOpen()) {
            listRequestId++;
            return;
        }
        const coll = spec();
        const filter = serverFilter();
        const sortValue = serverSort();
        reloadVersion();
        if (service && fullApp()) {
            void loadPage(service, coll, 1, true, filter, sortValue);
        } else if (!service && fullApp()) {
            setLoading(false);
            setError("Подключите Finbase в настройках, чтобы управлять данными");
        } else {
            setLoading(false);
            setError("");
        }
    });

    const reload = () => setReloadVersion(value => value + 1);

    const loadNextPage = () => {
        const service = finbase();
        if (!service || !fullApp() || !hasMore()) return;
        void loadPage(service, spec(), page() + 1, false, serverFilter(), serverSort());
    };

    const save = (payload: Record<string, unknown>) => {
        const service = finbase();
        const coll = spec();
        if (!service) return;
        const editing = modal()?.record;
        setSaving(true);
        const operation = editing
            ? service.updateRecord(coll.collection, editing.id, payload as Partial<WritableRecord>)
            : coll.collection === "transfers"
                ? service.saveTransfer(payload)
                : service.createRecord(coll.collection, payload as Partial<WritableRecord>);
        operation
            .then(() => {
                toast.success(editing ? "Запись обновлена" : "Запись создана");
                setModal(null);
                reload();
            })
            .catch((e) => toast.error(e instanceof Error ? e.message : String(e)))
            .finally(() => setSaving(false));
    };

    const remove = () => {
        const service = finbase();
        const coll = spec();
        const editing = modal()?.record;
        if (!service || !editing) return;
        if (!confirm(`Удалить ${coll.label.toLowerCase()} «${String(editing[coll.displayField] ?? editing.id)}»?`)) return;
        setSaving(true);
        service.deleteRecord(coll.collection, editing.id)
            .then(() => {
                toast.success("Запись удалена");
                setModal(null);
                reload();
            })
            .catch((e) => toast.error(e instanceof Error ? e.message : String(e)))
            .finally(() => setSaving(false));
    };

    const removeRecord = (record: UiRecord) => {
        const service = finbase();
        const collection = spec();
        if (!service || !confirm(`Удалить ${collection.label.toLowerCase()} «${String(record[collection.displayField] ?? record.id)}»?`)) return;
        service.deleteRecord(collection.collection, record.id)
            .then(() => reload())
            .catch((cause) => toast.error(cause instanceof Error ? cause.message : String(cause)));
    };

    const listableFields = createMemo(() => spec().fields.filter((f) => f.listable));
    const tableRows = createMemo<DataTableRow[]>(() => records().map(record => ({...record, __actions: ""})));
    const tableColumns = createMemo<SolidColumnDef<DataTableRow>[]>(() => [
        ...listableFields().map((field, index): SolidColumnDef<DataTableRow> => ({
            accessor: field.name,
            label: field.label,
            width: "auto",
            minWidth: field.kind === "icon" ? 100 : 116,
            maxWidth: tableColumnMaxWidth(field),
            type: tableColumnType(field),
            sortable: field.name !== "last_transaction_at" || lastDateAvailable(),
            sortingOrder: ["asc", "desc"],
            pinned: index === 0 ? "left" : undefined,
            essential: index === 0,
            enumOptions: field.kind === "select"
                ? (field.options ?? []).map(value => ({label: value, value}))
                : undefined,
            cellRenderer: ({row}) => (
                <CellValue field={field} record={row} relLabels={relationOptions()}/>
            ),
        })),
        {
            accessor: "__actions",
            label: "Действия",
            width: 92,
            type: "other",
            align: "right",
            pinned: "right",
            essential: true,
            disableReorder: true,
            cellClass: "finbase-st-actions-cell",
            cellRenderer: ({row}) => (
                <div class="finbase-st-actions">
                    <button
                        type="button"
                        aria-label="Редактировать"
                        title="Редактировать"
                        onClick={() => setModal({record: row})}
                    >
                        <FaSolidPen/>
                    </button>
                    <button
                        type="button"
                        class="finbase-st-action-danger"
                        aria-label="Удалить"
                        title="Удалить"
                        onClick={() => removeRecord(row)}
                    >
                        <FaSolidTrash/>
                    </button>
                </div>
            ),
        },
    ]);
    const filterFields = createMemo(() => listableFields().filter((field) =>
        !["account", "owner", "type"].includes(field.name)
        && (field.kind === "select" || field.kind === "relation" || field.kind === "relation-many"),
    ));
    const hasAmount = createMemo(() => spec().fields.some((field) => field.name === "amount"));

    const filterOptions = createMemo(() => {
        const result = new Map<string, {value: string; label: string}[]>();
        for (const field of spec().fields) {
            let options = field.relation
                ? (relationOptions().get(field.relation) ?? []).map((item) => ({value: item.id, label: item.label}))
                : (field.options ?? []).map((value) => ({value, label: value}));
            if (field.relation && !field.required) {
                const emptyLabel = field.name === "category"
                    ? "Без категории"
                    : field.name === "tags"
                        ? "Без тегов"
                        : field.kind === "relation-many" ? "Без значений" : "Без значения";
                options = [{value: EMPTY_RELATION_FILTER, label: emptyLabel}, ...options];
            }
            result.set(field.name, options);
        }
        return result;
    });

    const hasActiveFilters = createMemo(() => Boolean(
        search() || fromDate() || toDate() || amountKind() || hideZeroBalances() || Object.values(fieldFilters()).some(Boolean)
        || (appliesAccountFilters() && ACCOUNT_FILTER_KEYS.some(key => routeParams().get(key))),
    ));

    const resetFilters = () => {
        setDebouncedSearch({collection: collectionName(), value: ""});
        updateRouteParams({
            q: null, from: null, to: null, direction: null, hideZero: null,
            ...Object.fromEntries(Object.keys(fieldFilters()).map(key => [`f_${key}`, null])),
            ...Object.fromEntries(appliesAccountFilters() ? ACCOUNT_FILTER_KEYS.map(key => [key, null]) : []),
        });
    };

    const selectCsvFile = async (event: Event) => {
        const input = event.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        input.value = "";
        if (!file) return;
        const options = relationOptions();
        if (!options.has("accounts") || !options.has("categories") || !options.has("tags")) {
            toast.error("Справочники ещё загружаются — попробуйте через пару секунд");
            return;
        }
        try {
            const named = (relation: string) => (options.get(relation) ?? []).map(item => ({id: item.id, name: item.label}));
            const preview = parseTransactionCsv(await file.text(), {
                accounts: named("accounts"),
                categories: named("categories").filter(item => item.name !== "Переводы"),
                tags: named("tags"),
            });
            if (preview.totalRows === 0) {
                toast.error("CSV не содержит операций");
                return;
            }
            setCsvImportIssues([]);
            setCsvProgress({completed: 0, total: preview.rows.length});
            setCsvDialog({filename: file.name, preview});
        } catch (cause) {
            toast.error(`Не удалось разобрать CSV: ${cause instanceof Error ? cause.message : String(cause)}`);
        }
    };

    const importCsv = async () => {
        const api = finbase();
        const current = csvDialog();
        if (!api || !current || current.preview.rows.length === 0) return;
        setCsvImporting(true);
        setCsvImportIssues([]);
        setCsvProgress({completed: 0, total: current.preview.rows.length});
        const rows = current.preview.rows;
        try {
            const result = await api.importTransactions(
                rows.map(row => row.transaction),
                4,
                (completed, total) => setCsvProgress({completed, total}),
            );
            const failures = result.failures.map(failure => ({
                line: rows[failure.index]?.line ?? failure.index + 2,
                message: failure.message,
            }));
            setCsvImportIssues(failures);
            if (result.created > 0) reload();
            const parts = [`создано ${result.created}`];
            if (result.skipped) parts.push(`уже существовало ${result.skipped}`);
            if (current.preview.issues.length) parts.push(`некорректных строк ${current.preview.issues.length}`);
            if (failures.length) parts.push(`ошибок записи ${failures.length}`);
            if (failures.length) toast.error(`Импорт завершён: ${parts.join(", ")}`);
            else {
                toast.success(`Импорт завершён: ${parts.join(", ")}`);
                setCsvDialog(null);
            }
        } catch (cause) {
            toast.error(`Не удалось импортировать CSV: ${cause instanceof Error ? cause.message : String(cause)}`);
        } finally {
            setCsvImporting(false);
        }
    };

    return (
        <Show when={fullApp()} fallback={
            <div class="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                <Maximize2 size={30} class="text-blue-500"/>
                <h1 class="text-lg font-semibold">Данные доступны на большом экране</h1>
                <p class="max-w-80 text-sm text-slate-500">Откройте Finbase в отдельной вкладке, чтобы искать и редактировать записи.</p>
                <button class="primary-button" onClick={() => openFinbaseTab("data")}>Открыть данные</button>
            </div>
        }>
        <div class="page-shell">
            <div class="segmented-control">
                <For each={tabs}>
                    {(coll) => (
                        <button
                            class={`segmented-control__item ${
                                (reconciliationOpen() ? "reconciliation" : collectionName()) === coll.collection
                                    ? "segmented-control__item--active"
                                    : ""
                            }`}
                            type="button"
                            aria-pressed={(reconciliationOpen() ? "reconciliation" : collectionName()) === coll.collection}
                            onClick={() => setCollectionName(coll.collection)}
                        >
                            {coll.plural}
                        </button>
                    )}
                </For>
            </div>

            <Show when={reconciliationOpen()} fallback={<>
                <div class="flex items-start justify-between gap-4 flex-wrap">
                    <button
                        class="primary-button"
                        onClick={() => setModal({record: null})}
                    >
                        <FaSolidPlus/> Добавить
                    </button>
                    <Show when={collectionName() === "transactions"}>
                        <div class="flex flex-wrap gap-2">
                            <button type="button" class="secondary-button" onClick={downloadTransactionCsvExample}><Download size={15}/> Пример CSV</button>
                            <label class="secondary-button cursor-pointer">
                                <FileUp size={15}/> Импорт CSV
                                <input class="hidden" type="file" accept=".csv,text/csv" onChange={(event) => void selectCsvFile(event)}/>
                            </label>
                        </div>
                    </Show>
                </div>

                <div class="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                    <div class="flex flex-wrap items-center gap-2">
                        <label class="relative min-w-56 flex-1">
                            <Search size={16} class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
                            <input
                                type="search"
                                class="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none transition focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
                                aria-label="Поиск по записям"
                                placeholder={collectionName() === "transactions"
                                    ? "Описание, счёт, категория или сумма…"
                                    : `Искать в «${spec().plural.toLowerCase()}»…`}
                                value={search()}
                                onInput={(event) => setSearch(event.currentTarget.value)}
                            />
                        </label>
                        <Show when={appliesAccountFilters()}>
                            <AccountCurrencyFilter all accounts={accountOptions()} value={accountFilters().currency}
                                onChange={currency => updateRouteParams({currency: currency || null, accounts: []})}/>
                            <AccountFilterControls accounts={accountOptions()} users={ownerOptions()} filters={accountFilters()}
                                onChange={patch => updateRouteParams({...patch})}/>
                        </Show>
                        <For each={filterFields()}>
                            {(field) => (
                                <SearchableSelect
                                    class="min-w-44"
                                    value={fieldFilters()[field.name] ?? ""}
                                    options={filterOptions().get(field.name) ?? []}
                                    onChange={value => updateRouteParams({[`f_${field.name}`]: value || null})}
                                    placeholder={`Все: ${field.label.toLowerCase()}`}
                                    emptyLabel={`Все: ${field.label.toLowerCase()}`}
                                />
                            )}
                        </For>
                        <Show when={dateField()}>
                            <DatePicker class="w-40" value={fromDate()} onChange={value => updateRouteParams({from: value || null})} placeholder="Дата от"/>
                            <DatePicker class="w-40" value={toDate()} onChange={value => updateRouteParams({to: value || null})} placeholder="Дата до"/>
                        </Show>
                        <Show when={hasAmount()}>
                            <SearchableSelect
                                class="min-w-44"
                                value={amountKind()}
                                options={[
                                    {value: "income", label: "Только доходы"},
                                    {value: "expense", label: "Только расходы"},
                                ]}
                                onChange={value => updateRouteParams({direction: value || null})}
                                placeholder="Все движения"
                                emptyLabel="Все движения"
                            />
                        </Show>
                        <Show when={collectionName() === "accounts"}>
                            <label class="filter-checkbox">
                                <input type="checkbox" checked={hideZeroBalances()} onChange={event => updateRouteParams({hideZero: event.currentTarget.checked ? "1" : null})}/>
                                Скрыть нулевые остатки
                            </label>
                        </Show>
                        <Show when={hasActiveFilters()}>
                            <button class="secondary-button" type="button" onClick={resetFilters}><RotateCcw size={15}/> Сбросить</button>
                        </Show>
                    </div>
                </div>

                <Show when={error()}>
                    <div class="status-message status-message--error">{error()}</div>
                </Show>

                <Show when={loading()}>
                    <div class="flex justify-center py-8 text-blue-500 text-2xl">
                        <FaSolidSpinner class="animate-spin"/>
                    </div>
                </Show>

                <Show when={!loading() && records().length === 0 && !hasActiveFilters()}>
                    <div class="empty-state">
                        <div class="empty-state__icon"><FaSolidDatabase/></div>
                        <div class="font-semibold text-slate-700">В коллекции пока пусто</div>
                        <div class="text-sm text-slate-400">Добавьте первую запись, чтобы она появилась здесь.</div>
                    </div>
                </Show>

                <Show when={!loading() && records().length === 0 && hasActiveFilters()}>
                    <div class="empty-state">
                        <Search size={26} class="text-slate-300"/>
                        <div class="font-semibold text-slate-700">Ничего не найдено</div>
                        <button class="text-sm text-blue-600 hover:underline" onClick={resetFilters}>Сбросить фильтры</button>
                    </div>
                </Show>

                <Show when={!loading() && records().length > 0}>
                    <div class="flex items-center justify-between text-xs text-slate-400">
                        <span class="rounded-full bg-slate-100 px-2.5 py-1">Загружено: {records().length} из {totalItems()}</span>
                    </div>
                    <Show when={spec()} keyed>{(_currentSpec) => (
                        <SimpleTable<DataTableRow>
                            columns={tableColumns()}
                            rows={tableRows()}
                            getRowId={({row}) => row.id}
                            maxHeight="min(70vh, 760px)"
                            theme="custom"
                            customTheme={compactTableTheme}
                            icons={simpleTableIcons}
                            autoExpandColumns
                            columnResizing
                            columnReordering
                            enableColumnEditor
                            hoverRowBackground
                            hideFooter
                            externalSortHandling
                            initialSortColumn={sort().field}
                            initialSortDirection={sort().direction}
                            onSortChange={(nextSort) => {
                                if (!nextSort) return;
                                setSort({field: String(nextSort.key.accessor), direction: nextSort.direction});
                            }}
                            isLoading={loadingMore()}
                            infiniteScrollThreshold={280}
                            onLoadMore={loadNextPage}
                        />
                    )}</Show>
                </Show>

                <Show when={modal()}>
                    <Show when={finbase()}>{(service) => (
                        <RecordFormModal
                            spec={spec()}
                            record={modal()?.record ?? null}
                            relationOptions={relationOptions()}
                            saving={saving()}
                            service={service()}
                            onSave={save}
                            onDelete={remove}
                            onClose={() => setModal(null)}
                        />
                    )}</Show>
                </Show>
                <Show when={csvDialog()}>{(current) => (
                    <TransactionCsvDialog
                        filename={current().filename}
                        preview={current().preview}
                        importing={csvImporting()}
                        progress={csvProgress()}
                        importIssues={csvImportIssues()}
                        onImport={() => void importCsv()}
                        onClose={() => { if (!csvImporting()) setCsvDialog(null); }}
                    />
                )}</Show>
            </>}>
                <Show when={finbase()} fallback={<div class="status-message">Подключите Finbase в настройках, чтобы сверять остатки.</div>}>
                    {service => <>
                        <Show when={error()}><div class="status-message status-message--error">{error()}</div></Show>
                        <Show when={relationOptions().has("accounts")} fallback={
                            <Show when={!error()}><p role="status" class="text-sm text-slate-500">Загрузка счетов…</p></Show>
                        }>
                            <div class="filter-panel">
                                <div class="flex flex-wrap items-center gap-2">
                                    <AccountCurrencyFilter all accounts={accountOptions()} value={accountFilters().currency}
                                        onChange={currency => updateRouteParams({currency: currency || null, accounts: []})}/>
                                    <AccountFilterControls accounts={accountOptions()} users={ownerOptions()} filters={accountFilters()}
                                        onChange={patch => updateRouteParams({...patch})}/>
                                </div>
                            </div>
                            <ReconciliationPanel service={service()} accounts={reconciliationAccounts()}/>
                        </Show>
                    </>}
                </Show>
            </Show>
        </div>
        </Show>
    );
};
