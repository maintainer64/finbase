import {openFinbaseTab} from "@/shared/open-finbase";

declare const __APP_VERSION__: string;
declare const __APP_REPO__: string;

export const VersionApp = () => (
    <div class="flex flex-wrap items-center gap-3 px-2 py-3 text-xs text-slate-500">
        <span>Finbase {__APP_VERSION__}</span>
        <button class="secondary-button" type="button" onClick={() => openFinbaseTab("demo")}>Демоотчёт</button>
        <a class="text-blue-600" href={`https://github.com/${__APP_REPO__}/blob/main/docs/privacy.md`}
            target="_blank" rel="noopener noreferrer">Конфиденциальность</a>
    </div>
);
