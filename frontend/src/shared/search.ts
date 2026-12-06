const normalize = (value: string): string => value.toLocaleLowerCase("ru-RU").replaceAll("ё", "е");

export const textMatcher = (query: string): ((value: string) => boolean) => {
    const terms = normalize(query).split(/\s+/).filter(Boolean);
    return (value) => {
        const text = normalize(value);
        return terms.every(term => text.includes(term));
    };
};
