import { mount } from "svelte";
import App from "./app.svelte";
import { disableBrowserBehavior } from "./helpers/browser";
import { localeTag } from "./i18n";
import { startDesktop } from "./services/desktop";
import { runLegacyStorageCleanup } from "./services/storage-cleanup";
import "./styles/globals.css";

runLegacyStorageCleanup();
disableBrowserBehavior();
document.documentElement.lang = localeTag();
mount(App, { target: document.getElementById("app")! });
startDesktop();
