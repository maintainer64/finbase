import {createMemo, createUniqueId} from "solid-js";
import {MultiSelect} from "./multi-select";
import {SearchableSelect} from "./searchable-select";
import {
    ACCOUNT_GROUPS, accountCurrency, type AccountFilters, type FilterableAccount, WITHOUT_OWNER, WITHOUT_PROVIDER,
} from "@/shared/finbase/account-filters";
import {formatDateOnly} from "@/shared/date";

const PROVIDERS: Record<string, string> = {
    tbank: "Т-Банк",
    sber: "Сбер",
    yandex: "Яндекс-Банк",
    statusbank: "СтатусБанк",
};
const providerName = (code: string) => PROVIDERS[code] ? `${PROVIDERS[code]} · ${code}` : code;
type Owner = {id: string; name?: string; email?: string};
type Props = {
    accounts: readonly (FilterableAccount & {disabled_at?: string})[];
    users: readonly Owner[];
    filters: AccountFilters;
    onChange: (patch: Partial<AccountFilters>) => void;
};

export const AccountCurrencyFilter = (props: {
    accounts: readonly FilterableAccount[];
    value: string;
    all?: boolean;
    label?: string;
    onChange: (value: string) => void;
}) => {
    const currencies = createMemo(() => [...new Set([
        ...(!props.all ? ["RUB"] : []),
        props.value,
        ...props.accounts.map(accountCurrency),
    ])].filter(Boolean).sort((left, right) => left === "RUB" ? -1 : right === "RUB" ? 1 : left.localeCompare(right)));
    const id = createUniqueId();
    return (
        <div class="flex items-center gap-2">
            <label for={id} class="text-xs font-medium text-slate-600">{props.label ?? "Валюта"}</label>
            <SearchableSelect id={id} class={props.all ? "w-36" : "w-24"} value={props.value}
                options={currencies().map(code => ({value: code, label: code}))}
                onChange={props.onChange} clearable={Boolean(props.all)} emptyLabel={props.all ? "Все валюты" : undefined}
                placeholder={props.all ? "Все валюты" : "Валюта"} searchPlaceholder="Код валюты"/>
        </div>
    );
};

export const AccountFilterControls = (props: Props) => {
    const accounts = createMemo(() => props.accounts.filter(account =>
        !props.filters.currency || accountCurrency(account) === props.filters.currency,
    ));
    const owners = createMemo(() => new Map(props.users.map(user => [user.id, user.name || user.email || user.id])));
    const providers = createMemo(() => [...new Set(accounts().map(account => account.provider_code).filter(Boolean))]
        .map(id => ({id, label: providerName(id)})).sort((a, b) => a.label.localeCompare(b.label, "ru")));

    return (
        <>
            <MultiSelect
                items={accounts().map(account => ({
                    id: account.id,
                    label: [
                        props.filters.currency ? account.name : `${account.name} · ${accountCurrency(account)}`,
                        owners().get(account.owner),
                        account.disabled_at ? `отключён ${formatDateOnly(account.disabled_at)}` : "",
                    ].filter(Boolean).join(" · "),
                }))}
                selected={props.filters.accounts}
                onChange={accounts => props.onChange({accounts})}
                placeholder="Счета…"
            />
            <MultiSelect
                items={ACCOUNT_GROUPS}
                selected={props.filters.groups}
                onChange={groups => props.onChange({groups})}
                placeholder="Типы счетов…"
            />
            <MultiSelect
                items={[{id: WITHOUT_PROVIDER, label: "Без провайдера"}, ...providers()]}
                selected={props.filters.providers}
                onChange={providers => props.onChange({providers})}
                placeholder="Банки / провайдеры…"
            />
            <MultiSelect
                items={[{id: WITHOUT_OWNER, label: "Без пользователя"}, ...props.users.map(user => ({
                    id: user.id,
                    label: user.name || user.email || user.id,
                }))]}
                selected={props.filters.owners}
                onChange={owners => props.onChange({owners})}
                placeholder="Пользователи…"
            />
        </>
    );
};
