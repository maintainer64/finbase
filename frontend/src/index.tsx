/* @refresh reload */
import { render } from "solid-js/web";

import "@simple-table/solid/styles.css";
import "./index.css";
import { App } from "@/app/app";

import {initializeSession} from "@/shared/finbase/browser-session";

const root = document.getElementById('root');

if (root instanceof HTMLElement) {
  void initializeSession().then(() => render(() => <App />, root)).catch(() => {
    root.textContent = "Не удалось открыть Finbase. Проверьте доступ расширения к хранилищу Chrome и повторите запуск.";
  });
}
