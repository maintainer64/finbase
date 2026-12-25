export const serverUrl = (input: string) => {
    const raw = input.trim();
    if (!raw || !URL.canParse(raw)) throw new Error("Укажите полный адрес сервера Finbase.");
    const url = new URL(raw);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
        throw new Error("Используйте HTTPS. HTTP доступен только на localhost и 127.0.0.1.");
    }
    if (url.username || url.password || raw.includes("?") || raw.includes("#") || raw.includes("\\")) {
        throw new Error("Укажите адрес сервера без логина, пароля, параметров и фрагмента.");
    }
    return url.href.replace(/\/+$/, "");
};

export const serverRequest = {
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
} as const;
