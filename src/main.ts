import "beercss";
import "material-dynamic-colors";
import "@ankred/toolkit-ui/styles.css";
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { settingsService } from "./core/storageSettings.ts";
import { themeService } from "./core/themeService.ts";

const initialSettings = settingsService.loadSettings();
themeService.initialize(initialSettings.themePreference);

const app = mount(App, {
  target: document.body,
});

export default app;
