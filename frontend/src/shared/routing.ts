import {batch, createSignal} from "solid-js";
import {TRoute} from "@/shared/types";
import {ACCOUNT_FILTER_KEYS} from "@/shared/finbase/account-filters";
import {patchQueryParams, type QueryPatch} from "@/shared/query-params";

const ROUTES: TRoute[] = ["banks", "shops", "settings", "onboarding", "sync", "statistics", "data", "automation"];

/**
 * Разбирает hash-строку вида "#/statistics?accounts=a,b&period=3m".
 * Путь и query хранятся отдельными сигналами; query обновляется при hashchange.
 */
const parseHash = () => {
    const raw = window.location.hash.replace(/^#\/?/, "");
    const [path, query] = raw.split("?");
    return {
        path,
        params: new URLSearchParams(query ?? ""),
    };
};

const initial = parseHash();

export const [currentRoute, setCurrentRoute] = createSignal<TRoute>(
    ROUTES.includes(initial.path as TRoute) ? (initial.path as TRoute) : "banks"
);
export const [routeParams, setRouteParams] = createSignal<URLSearchParams>(initial.params);

const ACCOUNT_ROUTES = new Set<TRoute>(["statistics", "data", "automation"]);

const routeLocation = (route: TRoute, params: URLSearchParams): string => {
    const query = params.toString();
    return `#/${route}${query ? `?${query}` : ""}`;
};

export const navigateTo = (route: TRoute, params?: Record<string, string>) => {
    if (!params && currentRoute() === route && parseHash().path === route) return;
    const next = new URLSearchParams(params);
    if (!params && ACCOUNT_ROUTES.has(route) && ACCOUNT_ROUTES.has(currentRoute())) {
        for (const key of ACCOUNT_FILTER_KEYS) {
            const value = routeParams().get(key);
            if (value) next.set(key, value);
        }
    }
    window.location.hash = routeLocation(route, next);
    batch(() => {
        setCurrentRoute(route);
        setRouteParams(next);
    });
};

export const updateRouteParams = (patch: QueryPatch, replace = false): void => {
    const next = patchQueryParams(routeParams(), patch);
    if (next.toString() === routeParams().toString()) return;
    const hash = routeLocation(currentRoute(), next);
    if (replace) window.history.replaceState(window.history.state, "", hash);
    else window.location.hash = hash;
    setRouteParams(next);
};

window.addEventListener("hashchange", () => {
    const {path, params} = parseHash();
    batch(() => {
        setCurrentRoute(ROUTES.includes(path as TRoute) ? (path as TRoute) : "banks");
        if (params.toString() !== routeParams().toString()) setRouteParams(params);
    });
});
