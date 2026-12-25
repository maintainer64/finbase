import type {ProviderAny} from "@/shared/providers/base";
import {Component, createSignal, For, onMount, Show} from "solid-js";
import {Download, RefreshCw, ShieldCheck, Landmark, ShoppingBag} from "lucide-solid";
import {downloadFile} from "@/shared/utils";
import {AsyncButton} from "@/components/ui/button";
import {useSetting, useSettingsSnapshot} from "@/shared/settings";
import {useServices} from "@/shared/hooks/useServices";
import {launchSyncWindow} from "@/shared/sync-launch";
import {SyncSettingsPanel} from "./sync-settings-panel";
import {navigateTo} from "@/shared/routing";
import {hasSourceAccess, revokeSourceAccess, sourceAccess} from "@/shared/source-access";

export const ServiceDetailsPage: Component<{provider: ProviderAny}> = props => {
    const provider = () => props.provider;
    const site = () => provider().getUrl();
    const shop = () => !!provider().getProducts;
    const services = useServices();
    const [server] = useSetting("finbase-url");
    const [token] = useSetting("finbase-token");
    const [debug] = useSetting("fetch-json-provider-data");
    const [active, setActive] = createSignal(false);
    const [granted, setGranted] = createSignal(false);
    const [error, setError] = createSignal("");
    const [selectedAccounts, setSelectedAccounts] = createSignal<string[]>([]);
    const snapshot = useSettingsSnapshot();
    const config = () => ({...snapshot(provider().getConfigKeys?.()), accounts: selectedAccounts().join(",")});
    const load = async () => {
        setError("");
        try {
            if (!await chrome.permissions.request(sourceAccess(site()))) {
                setError("Вы не дали доступ. Загрузка не началась.");
                return;
            }
            setGranted(true);
            setActive(true);
        } catch {
            setError("Не удалось получить разрешение. Откройте Finbase в Chrome и повторите попытку.");
        }
    };
    onMount(() => {
        if (window.chrome?.permissions) void hasSourceAccess(site()).then(setGranted);
    });
    const revoke = async () => {
        await revokeSourceAccess(site());
        setActive(false);
        setGranted(false);
        setSelectedAccounts([]);
    };
    const exportJson = async () => {
        const params = {config: config()};
        const products = provider().getProducts;
        if (products) {
            const rows = await products(params);
            if (!rows.length) throw new Error("Нет завершённых заказов. Проверьте вход в магазин.");
            const items = rows.map(({name, date, quantity, price_per_quantity, import_from}) =>
                ({name, date, quantity, price_per_quantity, import_from}));
            downloadFile("purchases.json", items);
            return;
        }
        const [accounts] = await provider().getAccounts?.(params) ?? [[]];
        const [transactions] = await provider().getTransactions?.(params) ?? [[]];
        downloadFile("finbase-data.json", {accounts, transactions});
    };

    return (
        <div class="flex flex-col gap-3 py-4">
            <h1 class="flex items-center gap-3 text-lg font-semibold">
                {shop() ? <ShoppingBag size={24}/> : <Landmark size={24}/>}
                {provider().getName()}
                <a href={site()} target="_blank" rel="noopener noreferrer" class="secondary-button ml-auto">На сайт</a>
            </h1>
            <div class="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed dark:border-slate-700 dark:bg-slate-900">
                <p>Finbase использует текущий сеанс и cookies этого сайта.
                    {shop() ? " По кнопке скачивания Finbase прочитает историю заказов, которая может содержать адрес доставки. В локальный JSON попадут только магазин, товары, даты, количество и цены."
                        : " Сначала вы увидите список счетов. При синхронизации Finbase прочитает историю операций и отправит на ваш сервер данные по выбранным счетам. Они включают названия, суммы, даты, валюты, примечания и идентификаторы счетов и операций."}
                </p>
                <Show when={!shop()}>
                    <p class="font-medium break-all">{server() ? "Сервер Finbase — " + server() : "Сервер пока не настроен"}</p>
                    <Show when={new URL(site()).hostname === "bank.yandex.ru"}>
                        <p>Для Яндекс Банка Finbase вычислит идентификатор карты из логина и прочитает файлы сайта как текст, чтобы определить номера запросов.</p>
                    </Show>
                    <p class="text-xs text-slate-500">Данные будут доступны пользователям общей базы. Cookies банка остаются в браузере и используются только для работы с банком.</p>
                </Show>
                <p class="text-xs text-slate-500 break-all">Доступ к сайтам · {sourceAccess(site()).origins?.map(origin => origin.slice(8, -2)).join(", ")}</p>
                <Show when={!active()}>
                    <button type="button" class="primary-button" onClick={load}>
                        <ShieldCheck size={16}/>{shop() ? "Разрешить экспорт покупок" : "Разрешить и загрузить счета"}
                    </button>
                </Show>
                <Show when={error()}><p role="alert" class="text-red-600">{error()}</p></Show>
            </div>
            <Show when={active()}>
                <Show when={!shop()}>
                    <SyncSettingsPanel provider={provider()} selectedAccounts={selectedAccounts()} onSelectedAccountsChange={setSelectedAccounts}/>
                    <Show when={server() && token()} fallback={
                        <button type="button" class="secondary-button" onClick={() => navigateTo("settings")}>Настроить сервер и войти</button>
                    }>
                        <For each={services().services}>{service => (
                            <AsyncButton disabled={!selectedAccounts().length} icon={<RefreshCw size={17}/>} label={`Синхронизировать в ${service.getName()}`}
                                onClick={() => launchSyncWindow({providerName: provider().getName(), serviceName: service.getName(), config: config(), server: server()})}/>
                        )}</For>
                    </Show>
                </Show>
                <Show when={shop() || debug()}>
                    <p class="text-xs text-slate-500">Файл содержит личные данные. Храните его в безопасном месте.</p>
                    <AsyncButton disabled={!shop() && !selectedAccounts().length} icon={<Download size={17}/>} label={shop() ? "Скачать покупки в JSON" : "Выгрузить счета и операции в JSON"}
                        loadingLabel="Загружаем…" onClick={exportJson} errorMessage="Не удалось выгрузить данные"/>
                </Show>
            </Show>
            <Show when={granted()}>
                <button type="button" class="secondary-button self-start" onClick={() => revoke().catch(() => setError("Проверьте разрешения в Chrome."))}>
                    Отозвать доступ к источнику
                </button>
            </Show>
        </div>
    );
};
