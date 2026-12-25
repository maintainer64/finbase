import {Component, For, Show} from "solid-js";
import {ExternalLink, ChevronRight, ArrowLeft, Landmark, ShoppingBag} from "lucide-solid";
import {ServiceDetailsPage} from "./service-details-page";
import type {ProviderKind} from "@/shared/providers/base";
import {providersByKind} from "@/shared/providers/registry";
import {routeParams, updateRouteParams} from "@/shared/routing";
import {openFinbaseTab} from "@/shared/open-finbase";

export const ServicesPage: Component<{kind: ProviderKind}> = props => {
    const providers = () => providersByKind(props.kind);
    const selected = () => providers().find(service => new URL(service.getUrl()).hostname === routeParams().get("source"));
    return (
        <div class="mx-auto w-full max-w-2xl">
            <Show when={selected()} keyed fallback={
                <div class="flex flex-col gap-3 py-3">
                    <h1 class="text-lg font-semibold">{props.kind === "bank" ? "Импорт из банка" : "Покупки в магазинах"}</h1>
                    <p class="text-sm text-slate-500">Войдите на сайт в этом профиле Chrome. Затем выберите источник и разрешите загрузку. Finbase — независимое расширение.</p>
                    <For each={providers()}>{service => (
                        <div class="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                            <button type="button" class="flex flex-1 items-center gap-3 rounded-lg p-2 text-left font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                                onClick={() => updateRouteParams({source: new URL(service.getUrl()).hostname})}>
                                {props.kind === "bank" ? <Landmark size={22}/> : <ShoppingBag size={22}/>}
                                {service.getName()}<ChevronRight size={16} class="ml-auto text-slate-400"/>
                            </button>
                            <a href={service.getUrl()} target="_blank" rel="noopener noreferrer" class="secondary-button">
                                На сайт <ExternalLink size={14}/>
                            </a>
                        </div>
                    )}</For>
                    <button type="button" class="secondary-button self-start" onClick={() => openFinbaseTab("demo")}>
                        Посмотреть демоотчёт
                    </button>
                </div>
            }>{provider => <>
                <button type="button" class="secondary-button mt-2" onClick={() => updateRouteParams({source: null})}>
                    <ArrowLeft size={14}/> Все источники
                </button>
                <ServiceDetailsPage provider={provider}/>
            </>}</Show>
        </div>
    );
};
