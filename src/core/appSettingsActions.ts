/** AppState における AI フィルタ・テーマ・ターゲットチップ・設定破棄確認アクションヘルパー */
import type {
  ConfirmDialogState,
  NoticeBanner,
  TargetChipViewModel,
} from "./appVmTypes.ts";
import { settingsService, toggleGroupTargets } from "./storageSettings.ts";
import { getNextThemePreference, themeService } from "./themeService.ts";
import type { AiProviderId, AppSettings } from "./types.ts";

/** 設定変更アクションに必要な最小ホスト */
export interface SettingsActionsHost {
  getSettings: () => AppSettings;
  isAiFilterEffectivelyEnabled: () => boolean;
  setSettings: (next: AppSettings) => void;
  setNotice: (banner: NoticeBanner | null) => void;
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void;
  closeSettings: () => void;
}

/** ヘッダーからの AI 文面フィルタ ON/OFF 切替 */
export function toggleAiFilterAction(host: SettingsActionsHost): void {
  const current = host.getSettings();
  const nextEnabled = !host.isAiFilterEffectivelyEnabled();
  const nextProvider: AiProviderId =
    nextEnabled && current.aiProvider === "none"
      ? "gemini"
      : current.aiProvider;
  const nextSettings: AppSettings = {
    ...current,
    enableAiFilter: nextEnabled,
    aiProvider: nextProvider,
  };
  host.setSettings(nextSettings);
  settingsService.saveSettings(nextSettings);
  host.setNotice({
    tone: "info",
    text: nextEnabled
      ? "AI文面フィルタを ON にしました。"
      : "AI文面フィルタを OFF にしました（AIフィルタなしで送信されます）。",
  });
}

/** ヘッダーからのテーマ循環切替 */
export function cycleThemeAction(host: SettingsActionsHost): void {
  const current = host.getSettings();
  const nextTheme = getNextThemePreference(current.themePreference);
  const nextSettings: AppSettings = {
    ...current,
    themePreference: nextTheme,
  };
  host.setSettings(nextSettings);
  settingsService.saveSettings(nextSettings);
  themeService.applyPreference(nextTheme);
}

/** ターゲットバーのチップ（単体／グループ）ON/OFF 切替 */
export function toggleTargetChipAction(
  host: SettingsActionsHost,
  chip: TargetChipViewModel,
): void {
  const current = host.getSettings();
  const nextTargets =
    chip.kind === "group" && chip.groupName
      ? toggleGroupTargets(current.targets, chip.groupName)
      : current.targets.map((target) =>
          target.id === chip.id
            ? { ...target, enabled: !target.enabled }
            : target,
        );
  const nextSettings: AppSettings = { ...current, targets: nextTargets };
  host.setSettings(nextSettings);
  settingsService.saveSettings(nextSettings);
}

/** 未保存変更がある場合に確認ダイアログを表示して設定モーダルを閉じる */
export function requestCloseSettingsAction(
  host: SettingsActionsHost,
  isDirty: boolean,
): void {
  if (!isDirty) {
    host.closeSettings();
    return;
  }
  host.setConfirmDialog({
    title: "未保存の設定変更を破棄しますか？",
    message:
      "設定ダイアログ内に保存されていない変更があります。このまま閉じると編集内容は失われます。",
    details: [],
    confirmLabel: "変更を破棄して閉じる",
    tone: "warning",
    onConfirm: () => {
      host.setConfirmDialog(null);
      host.closeSettings();
    },
  });
}
