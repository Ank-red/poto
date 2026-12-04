import ui from "beercss";
import "material-dynamic-colors";
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";

const POTO_THEME_SEED = "#3f7f5f";

/** OSのカラースキームに合わせて BeerCSS の light/dark モードと動的カラーを初期化する */
function initializeTheme(): void {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return;
  }

  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const applyMode = (isDark: boolean): void => {
    ui("mode", isDark ? "dark" : "light");
  };

  applyMode(mediaQuery.matches);
  void Promise.resolve(ui("theme", POTO_THEME_SEED)).catch(() => {
    // 動的テーマ生成が利用できない環境ではBeerCSSの標準テーマを使用する
  });

  mediaQuery.addEventListener("change", (event) => {
    applyMode(event.matches);
  });
}

initializeTheme();

const target = document.getElementById("app");
if (!target) {
  throw new Error("マウント先の #app 要素が見つかりませんでした。");
}

const app = mount(App, {
  target,
});

export default app;
