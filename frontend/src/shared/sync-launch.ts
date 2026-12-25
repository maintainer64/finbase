export interface SyncRequest {
    providerName: string;
    serviceName: string;
    server: string;
    config: Record<string, string>;
}

// The new window gets a one-time reference, never account IDs or tokens in its URL.
export async function launchSyncWindow(request: SyncRequest): Promise<void> {
    const key = "sync-" + crypto.randomUUID();
    await chrome.storage.session.set({[key]: {request, expires: Date.now() + 60000}});
    try {
        await chrome.windows.create({
            url: chrome.runtime.getURL("index.html") + "#/sync?request=" + key,
            type: "popup",
            width: 460,
            height: 640,
        });
    } catch (error) {
        await chrome.storage.session.remove(key);
        throw error;
    }
}

export async function takeSyncRequest(key: string | null): Promise<SyncRequest | null> {
    if (!key || !/^sync-[a-f0-9-]{36}$/.test(key)) return null;
    const pending = (await chrome.storage.session.get(key))[key] as {request: SyncRequest; expires: number} | undefined;
    await chrome.storage.session.remove(key);
    return pending && pending.expires > Date.now() ? pending.request : null;
}
