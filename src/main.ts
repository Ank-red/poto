/** アプリケーションのフォント・aquarim スタイル・テーマ初期化と `document.body` 直下マウント */
import "@fontsource-variable/noto-sans-jp";
import "@fontsource/monaspace-neon";
import "@fontsource/monaspace-neon/700.css";
import "aquarim/styles.css";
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
