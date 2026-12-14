import "beercss";
import "material-dynamic-colors";
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { settingsService } from "./core/storageSettings";
import { themeService } from "./core/themeService";

const initialSettings = settingsService.loadSettings();
themeService.initialize(initialSettings.themePreference);

const app = mount(App, {
  target: document.body,
});

export default app;
