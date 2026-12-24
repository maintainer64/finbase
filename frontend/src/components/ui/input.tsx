import {Component} from "solid-js";

interface InputProps {
    id?: string;
    value: string;
    placeholder?: string;
    inputMode?: "decimal";
    disabled?: boolean;
    type?: "text" | "password" | "email" | "date" | "number";
    onChange: (value: string) => void;
    class?: string;
}

export const Input: Component<InputProps> = (props) => {
    return (
        <input
            id={props.id}
            type={props.type || "text"}
            inputmode={props.inputMode}
            disabled={props.disabled}
            value={props.value}
            placeholder={props.placeholder}
            onInput={(e) => props.onChange(e.currentTarget.value)}
            class={`form-control w-full ${props.class ?? ""}`}
        />
    );
};