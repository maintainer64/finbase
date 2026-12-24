// Записи сервисов Яндекса попадают в общую ленту и при оплате другой картой.
export const isYandexServiceOnlyOperation = (id: unknown): boolean => {
    if (typeof id !== "string") return false;
    if (id.startsWith("FEED_VIEW::UNQ_OHIO::")) return true;

    const [format, , encoded, extra] = id.split("::");
    if (format !== "FV" || !encoded || extra !== undefined) return false;

    try {
        const sources: unknown = JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")));
        // DEPOT вместе с OHIO означает, что у операции сервиса есть проводка по счёту.
        return Array.isArray(sources) && sources.length > 0
            && sources.every(source => source?.type === "OHIO_LINKED_TXNS");
    } catch {
        return false;
    }
};
