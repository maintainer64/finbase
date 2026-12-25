import {createSignal} from "solid-js";
import {serverUrl} from "./server";

const key = "finbase-session";
type Session = {url: string; token: string; name: string};
const [session, setSession] = createSignal<Session | undefined>();

function storedUrl() {
    try {return serverUrl(JSON.parse(localStorage.getItem("finbase-url") ?? '""'));}
    catch {return "";}
}

export async function initializeSession() {
    // Remove duplicate credentials persisted by pre-1.9 versions and the SDK.
    for (const item of ["pocketbase_auth", "finbase-token", "finbase-auth-name", "pending-sync-request"]) localStorage.removeItem(item);
    // Normalize trailing slashes from pre-1.9 settings before binding a session.
    const previous = localStorage.getItem("finbase-url");
    const canonical = JSON.stringify(storedUrl());
    if (previous && previous !== canonical) localStorage.setItem("finbase-url", canonical);
    const storage = window.chrome?.storage?.session;
    if (!storage) return;
    const data = await storage.get(key);
    setSession(data[key] as Session | undefined);
    storage.onChanged.addListener(changes => {
        if (changes[key]) setSession(changes[key].newValue as Session | undefined);
    });
}

export function sessionSetting(field: "token" | "name", url: () => string) {
    const read = () => {
        const entry = session();
        return entry && entry.url === url() ? entry[field] : "";
    };
    const save = (value: string | ((prev: string) => string)) => {
        const next = typeof value === "function" ? value(read()) : value;
        const address = storedUrl();
        const storage = window.chrome?.storage?.session;
        if (field === "token" && !next) {
            setSession(undefined);
            void storage?.remove(key);
            return;
        }
        if (!address || address !== url()) return;
        const prev = session();
        const updated = {url: address, token: "", name: "", ...(prev?.url === address ? prev : {}), [field]: next};
        if (!updated.token) return;
        setSession(updated);
        void storage?.set({[key]: updated});
    };
    return [read, save, () => false, () => "", () => true] as const;
}
