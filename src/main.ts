import "beercss";
import "material-dynamic-colors";
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { settingsService } from "./core/storage/settingsService";
import { themeService } from "./core/theme/themeService";

const initialSettings = settingsService.loadSettings();
themeService.initialize(initialSettings.themePreference);

const target = document.getElementById("app");
if (!target) {
  throw new Error("マウント先の #app 要素が見つかりませんでした。");
}

const app = mount(App, {
  target,
});

export default app;
