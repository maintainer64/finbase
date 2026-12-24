import {textMatcher} from "@/shared/search";
import {createMemo, createSignal, For, onCleanup, onMount, Show} from "solid-js";
import {CategoryIcon} from "@/components/ui/category-icon";
import {ChevronDown, Search, X} from "lucide-solid";

/**
 * Выпадающий мультиселект (счета, категории, теги).
 * Показывается как кнопка с чипами выбранных значений; попап — список с чекбоксами.
 * Закрытие по клику вне (глобальный listener).
 */

interface Item {
    id: string;
    label: string;
    color?: string;
    icon?: string;
}

export const MultiSelect = (props: {
    items: Item[];
    selected: string[];
    onChange: (ids: string[]) => void;
    placeholder: string;
    selectedLabel?: string;
    badgeClass?: string;
}) => {
    const [open, setOpen] = createSignal(false);
    const [query, setQuery] = createSignal("");

    const filteredItems = createMemo(() => {
        if (!query().trim()) return props.items;
        const matches = textMatcher(query());
        return props.items.filter(item => matches(item.label));
    });

    const toggle = (id: string) => {
        const next = props.selected.includes(id)
            ? props.selected.filter(x => x !== id)
            : [...props.selected, id];
        props.onChange(next);
    };

    const onLocalClick = (e: MouseEvent) => e.stopPropagation();

    onMount(() => {
        const onGlobalClick = () => setOpen(false);
        window.addEventListener("click", onGlobalClick);
        onCleanup(() => window.removeEventListener("click", onGlobalClick));
    });

    return (
        <div class="relative" onClick={onLocalClick}>
            <button
                type="button"
                class="form-control inline-flex max-w-64 items-center gap-2 text-left"
                aria-expanded={open()}
                onClick={() => {
                    setQuery("");
                    setOpen(!open());
                }}
            >
                <Show when={props.selected.length === 0} fallback={<span class="truncate">{props.selectedLabel ?? `${props.placeholder.replace(/…$/, "")} (${props.selected.length})`}</span>}>
                    <span class="truncate text-slate-400">{props.placeholder}</span>
                </Show>
                <Show when={props.selected.length > 0}>
                    <span
                        role="button"
                        aria-label="Сбросить"
                        class="rounded-md p-0.5 text-slate-300 hover:bg-slate-100 hover:text-slate-600"
                        onClick={(e) => {
                            e.stopPropagation();
                            props.onChange([]);
                        }}
                    ><X size={14}/></span>
                </Show>
                <ChevronDown size={16} class={`shrink-0 text-slate-400 transition-transform ${open() ? "rotate-180" : ""}`}/>
            </button>

            <Show when={open()}>
                <div
                    class="absolute z-50 mt-1 w-64 overflow-hidden rounded-xl border border-gray-200 bg-white p-1.5 shadow-xl"
                    onClick={onLocalClick}
                >
                    <label class="relative mb-1 block">
                        <Search size={14} class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
                        <input
                            type="search"
                            class="form-control w-full pl-9"
                            value={query()}
                            placeholder="Найти…"
                            onInput={(event) => setQuery(event.currentTarget.value)}
                        />
                    </label>
                    <div class="max-h-64 overflow-y-auto">
                    <Show when={filteredItems().length === 0} fallback={
                        <For each={filteredItems()}>
                            {(item) => (
                                <label class="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-gray-50 cursor-pointer text-sm select-none">
                                    <input
                                        type="checkbox"
                                        class="accent-blue-500"
                                        checked={props.selected.includes(item.id)}
                                        onChange={() => toggle(item.id)}
                                    />
                                    <Show when={item.color}>
                                        <span class="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{background: item.color}}/>
                                    </Show>
                                    <Show when={item.icon}>
                                        <CategoryIcon name={item.icon} class="text-slate-500"/>
                                    </Show>
                                    <span class="truncate text-gray-700">{item.label}</span>
                                </label>
                            )}
                        </For>
                    }>
                        <div class="px-2 py-5 text-center text-xs text-gray-400">Ничего не найдено</div>
                    </Show>
                    </div>
                </div>
            </Show>
        </div>
    );
};
