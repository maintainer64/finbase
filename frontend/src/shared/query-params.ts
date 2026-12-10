export type QueryPatch = Record<string, string | readonly string[] | null | undefined>;

export const queryList = (params: URLSearchParams, key: string): string[] =>
    [...new Set((params.get(key) ?? "").split(",").map(value => value.trim()).filter(Boolean))];

export const patchQueryParams = (current: URLSearchParams, patch: QueryPatch): URLSearchParams => {
    const params = new URLSearchParams(current);
    for (const [key, value] of Object.entries(patch)) {
        if (value == null || (typeof value !== "string" && value.length === 0)) {
            params.delete(key);
        } else {
            params.set(key, typeof value === "string" ? value : value.join(","));
        }
    }
    return params;
};
