import ui from "beercss";
import type { ThemePreference } from "./types.ts";

const POTO_THEME_SEED = "#3f7f5f";
const DARK_THEME_COLOR = "#14161a";
const LIGHT_THEME_COLOR = "#f7f2f7";

/**
 * BeerCSS のライト／ダーク切替、Material Dynamic Colors テーマ初期化、 および PWA
 * ステータスバー色（`meta[name="theme-color"]`）の同期を担うサービスクラス。
 */
class ThemeService {
  private currentPreference: ThemePreference = "auto";
  private mediaQuery: MediaQueryList | null = null;
  private initialized = false;
  private readonly cycleOrder: Record<ThemePreference, ThemePreference> = {
    auto: "dark",
    dark: "light",
    light: "auto",
  };

  /**
   * テーマ機能を初期化する。OSカラースキーム変更の監視も登録する。
   *
   * @param initialPreference 保存済みの初期テーマ設定
   */
  initialize(initialPreference: ThemePreference): void {
    this.currentPreference = initialPreference;

    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    if (!this.initialized) {
      this.mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      this.mediaQuery.addEventListener("change", this.handleSystemChange);
      void Promise.resolve(ui("theme", POTO_THEME_SEED)).catch(() => {
        // 動的テーマ生成が利用できない環境ではBeerCSSの標準テーマを使用する
      });
      this.initialized = true;
    }

    this.applyCurrentMode();
  }

  /**
   * ユーザーのテーマ設定（`auto` / `light` / `dark`）を即時反映する。
   *
   * @param preference 適用するテーマ設定
   */
  applyPreference(preference: ThemePreference): void {
    this.currentPreference = preference;
    this.applyCurrentMode();
  }

  /** 次のテーマ設定を循環返却する（`auto` → `dark` → `light` → `auto`）。 */
  getNextPreference(current: ThemePreference): ThemePreference {
    return this.cycleOrder[current];
  }

  private handleSystemChange = (): void => {
    if (this.currentPreference === "auto") {
      this.applyCurrentMode();
    }
  };

  private resolveIsDark(): boolean {
    if (this.currentPreference === "dark") {
      return true;
    }
    if (this.currentPreference === "light") {
      return false;
    }
    return Boolean(this.mediaQuery?.matches);
  }

  private applyCurrentMode(): void {
    if (typeof window === "undefined") {
      return;
    }

    const isDark = this.resolveIsDark();
    void ui("mode", isDark ? "dark" : "light");

    const themeColorMeta = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    if (themeColorMeta) {
      themeColorMeta.content = isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
    }
  }
}

/** アプリ全体で共有する `ThemeService` インスタンス */
export const themeService = new ThemeService();
