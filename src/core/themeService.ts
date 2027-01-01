/**
 * `aquarim` の `ThemeController` を用いたカラーモード・シードカラー同期、 PWA
 * ステータスバー色（`meta[name="theme-color"]`）連動、およびアプリ専用 SVG アイコン登録モジュール
 */
import {
  normalizeThemeMode,
  registerAquarimIcons,
  ThemeController,
} from "aquarim";
import type { ResolvedColorMode, ThemeMode } from "aquarim";
import type { ThemePreference } from "./types.ts";

const POTO_THEME_SEED = "#3f7f5f";

const DARK_THEME_COLOR = "#14161a";
const LIGHT_THEME_COLOR = "#f5fbf6";

const POTO_CUSTOM_ICONS: Readonly<Record<string, string>> = {
  add_link:
    "M8 11h8v2H8zm12.1 1H22c0-2.76-2.24-5-5-5h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1M19 12h-2v3h-3v2h3v3h2v-3h3v-2h-3z",
  arrow_downward: "m20 12-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8z",
  arrow_upward: "m4 12 1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8z",
  assistant_direction:
    "M14 10H9c-.6 0-1 .4-1 1v4h2v-3h4v2.5l3.5-3.5L14 7.5zm-2-8C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2m0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8",
  auto_awesome:
    "m19 9 1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25z",
  auto_fix_high:
    "m20 7 .94-2.06L23 4l-2.06-.94L20 1l-.94 2.06L17 4l2.06.94zM8.5 7 .94 4.94 3 4 .94 3.06 8.5 1l.94 2.06L11.5 4l-2.06.94zM20 12.5l-.94 2.06L17 15.5l2.06.94L20 18.5l.94-2.06L23 15.5l-2.06-.94zm-2.29-1.29-2.92-2.92c-.39-.39-1.02-.39-1.41 0L2.29 19.38c-.39.39-.39 1.02 0 1.41l2.92 2.92c.39.39 1.02.39 1.41 0L17.71 12.62c.39-.39.39-1.02 0-1.41m-3.92.7L12.09 10.2l1.99-1.99 1.7 1.7z",
  block:
    "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2M4 12c0-4.42 3.58-8 8-8 1.85 0 3.55.63 4.9 1.69L5.69 16.9A7.9 7.9 0 0 1 4 12m8 8c-1.85 0-3.55-.63-4.9-1.69L18.31 7.1A7.9 7.9 0 0 1 20 12c0 4.42-3.58 8-8 8",
  cleaning_services:
    "M16 11h-1V3c0-1.1-.9-2-2-2h-2c-1.1 0-2 .9-2 2v8H8c-2.76 0-5 2.24-5 5v7h18v-7c0-2.76-2.24-5-5-5m3 10h-2v-3c0-.55-.45-1-1-1s-1 .45-1 1v3h-2v-3c0-.55-.45-1-1-1s-1 .45-1 1v3H9v-3c0-.55-.45-1-1-1s-1 .45-1 1v3H5v-5c0-1.65 1.35-3 3-3h8c1.65 0 3 1.35 3 3z",
  delete_sweep:
    "M15 16h4v2h-4zm0-8h7v2h-7zm0 4h6v2h-6zM3 18c0 1.1.9 2 2 2h6c1.1 0 2-.9 2-2V8H3zM14 5h-3l-1-1H6L5 5H2v2h12z",
  edit_note:
    "M3 10h11v2H3zm0-4h11v2H3zm0 8h7v2H3zm13.01-3.13.71-.71a.996.996 0 0 1 1.41 0l.71.71c.39.39.39 1.02 0 1.41l-.71.71zm-.71.71L10 17.88V20h2.12l5.3-5.3z",
  expand_less: "m12 8-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z",
  folder:
    "M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8z",
  image:
    "M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2M8.5 13.5l2.5 3.01L14.5 12l4.5 6H5z",
  inventory_2:
    "M20 2H4c-1 0-2 .9-2 2v3.01c0 .72.43 1.34 1 1.69V20c0 1.1 1.1 2 2 2h14c.9 0 2-.9 2-2V8.7c.57-.35 1-.97 1-1.69V4c0-1.1-1-2-2-2m-5 12H9v-2h6zm5-7H4V4h16z",
  login:
    "M11 7 9.6 8.4l2.6 2.6H2v2h10.2l-2.6 2.6L11 17l5-5zm9 12h-8v2h8c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-8v2h8z",
  menu_book:
    "M21 5c-1.11-.35-2.33-.5-3.5-.5-1.95 0-4.05.4-5.5 1.5-1.45-1.1-3.55-1.5-5.5-1.5S2.45 4.9 1 6v14.65c0 .25.25.5.5.5.1 0 .15-.05.25-.05C3.1 20.45 5.05 20 6.5 20c1.95 0 4.05.4 5.5 1.5 1.35-.85 3.8-1.5 5.5-1.5 1.65 0 3.35.3 4.75 1.05.1.05.15.05.25.05.25 0 .5-.25.5-.5V6c-.6-.45-1.25-.75-2-1m0 13.5c-1.1-.35-2.3-.5-3.5-.5-1.7 0-4.15.65-5.5 1.5V8c1.35-.85 3.8-1.5 5.5-1.5 1.2 0 2.4.15 3.5.5z",
  playlist_add:
    "M14 10H3v2h11zm0-4H3v2h11zm4 8v-4h-2v4h-4v2h4v4h2v-4h4v-2zM3 16h7v-2H3z",
  search_off:
    "M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14m2.62-6.29L9.5 10.33 6.88 7.71 5.82 8.77 8.44 11.4l-2.62 2.62 1.06 1.06L9.5 12.46l2.62 2.62 1.06-1.06-2.62-2.62 2.62-2.62z",
  share:
    "M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92",
  tips_and_updates:
    "M7 20h4c0 1.1-.9 2-2 2s-2-.9-2-2m-2-1h8v-2H5zm11.5-9.5c0 3.82-2.66 5.86-3.77 6.5H5.27c-1.11-.64-3.77-2.68-3.77-6.5C1.5 5.36 4.86 2 9 2s7.5 3.36 7.5 7.5m-2 0C14.5 6.47 12.03 4 9 4S3.5 6.47 3.5 9.5c0 2.47 1.49 3.89 2.35 4.5h6.3c.86-.61 2.35-2.03 2.35-4.5m6.87-2.13L20 8l1.37.63L22 10l.63-1.37L24 8l-1.37-.63L22 6zM19 6l.94-2.06L22 3l-2.06-.94L19 0l-.94 2.06L16 3l2.06.94z",
  undo: "M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8",
  upload: "M5 20h14v-2H5zm0-10h4v6h6v-6h4l-7-7z",
  verified:
    "m23 12-2.44-2.79.34-3.69-3.61-.82-1.89-3.2L12 2.96 8.6 1.5 6.71 4.69 3.1 5.5l.34 3.7L1 12l2.44 2.79-.34 3.7 3.61.82L8.6 22.5l3.4-1.47 3.4 1.46 1.89-3.19 3.61-.82-.34-3.69zm-12.91 4.72-3.8-3.81 1.48-1.48 2.32 2.33 5.85-5.87 1.48 1.48z",
};

function registerPotoIcons(): void {
  registerAquarimIcons(POTO_CUSTOM_ICONS);
}

/** `AppSettings.themePreference` を `aquarim` の `ThemeMode` へ変換する */
export function preferenceToThemeMode(preference: ThemePreference): ThemeMode {
  return normalizeThemeMode(preference, "system");
}

function syncThemeColorMeta(resolved: ResolvedColorMode): void {
  if (typeof document === "undefined") {
    return;
  }
  const themeColorMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (themeColorMeta) {
    themeColorMeta.content =
      resolved === "dark" ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
  }
}

class ThemeService {
  private readonly controller = new ThemeController({
    defaultMode: "system",
    defaultSeedColor: POTO_THEME_SEED,
  });
  private unobserveSystem: (() => void) | null = null;

  /**
   * テーマ機能とカスタムアイコンを初期化し、OS カラースキーム変更の監視を開始する。
   *
   * @param initialPreference 保存済みの初期テーマ設定
   */
  initialize(initialPreference: ThemePreference): void {
    registerPotoIcons();
    this.controller.restore();
    const resolved = this.controller.setMode(
      preferenceToThemeMode(initialPreference),
    );
    syncThemeColorMeta(resolved);

    if (!this.unobserveSystem) {
      this.unobserveSystem = this.controller.observeSystemTheme(
        (_mode, nextResolved) => {
          syncThemeColorMeta(nextResolved);
        },
      );
    }
  }

  /**
   * ユーザーのテーマ設定（`auto` / `light` / `dark`）を即時反映する。
   *
   * @param preference 適用するテーマ設定
   */
  applyPreference(preference: ThemePreference): void {
    const resolved = this.controller.setMode(preferenceToThemeMode(preference));
    syncThemeColorMeta(resolved);
  }

  /** OS カラースキーム監視を解除する */
  dispose(): void {
    this.unobserveSystem?.();
    this.unobserveSystem = null;
  }
}

/** 次のテーマ設定を循環返却する（`auto` → `dark` → `light` → `auto`） */
export function getNextThemePreference(
  current: ThemePreference,
): ThemePreference {
  const order: Readonly<Record<ThemePreference, ThemePreference>> = {
    auto: "dark",
    dark: "light",
    light: "auto",
  };
  return order[current];
}

/** アプリ全体で共有する `ThemeService` インスタンス */
export const themeService = new ThemeService();
