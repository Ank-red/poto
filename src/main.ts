import "beercss";
import "material-dynamic-colors";
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { settingsService } from "./core/storage/settingsService";
import { themeService } from "./core/theme/themeService";

const initialSettings = settingsService.loadSettings();
themeService.initialize(initialSettings.themePreference);

const app = mount(App, {
  target: document.body,
});

export default app;
