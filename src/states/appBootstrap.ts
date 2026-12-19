/** 起動時の永続化データ復元・OAuth 復帰・未取得 NG ワード辞書プリセット同期ヘルパー */
import { ngWordService } from "../core/filterNgWordService";
import { settingsService } from "../core/storageSettings";
import { storageService } from "../core/storageService";
import type {
  AppSettings,
  CachedNgWordList,
  PostHistoryRecord,
  PrivateLogRecord,
} from "../core/types";
import { handleOAuthRedirectFlow } from "./appAuthFlow";
import type { NoticeBanner } from "./appVmTypes";
import type { OnboardingStepId } from "./onboardingState.svelte.ts";

/** 起動初期化に必要な `AppState` 側の操作インタフェース */
export interface BootstrapHost {
  getSettings: () => AppSettings;
  saveSettings: (next: AppSettings) => void;
  setStoragePersisted: (persisted: boolean) => void;
  setNgWordCaches: (caches: Record<string, CachedNgWordList>) => void;
  restoreDraft: (text: string, files: File[]) => void;
  setPrivateLogs: (logs: PrivateLogRecord[]) => void;
  setPostHistory: (history: PostHistoryRecord[]) => void;
  setNotice: (banner: NoticeBanner | null) => void;
  navigateToOnboarding: (step: OnboardingStepId) => void;
  openSettingsFromCompose: () => void;
  attachLifecycleListeners: () => void;
  setDraftReady: (ready: boolean) => void;
}

/**
 * 未取得かつ有効な共有 NG ワード辞書プリセットをバックグラウンドで同期する。
 */
export function syncMissingNgWordPresets(
  settings: AppSettings,
  caches: Record<string, CachedNgWordList>,
  onUpdated: (next: Record<string, CachedNgWordList>) => void,
): void {
  if (!settings.ngWords.enabled) return;
  const missingIds = settings.ngWords.subscriptions
    .filter((sub) => sub.enabled && !caches[sub.id])
    .map((sub) => sub.id);
  if (missingIds.length === 0) return;

  void ngWordService
    .syncSubscriptions(settings.ngWords, storageService, missingIds)
    .then(({ caches: nextCaches }) => {
      onUpdated(nextCaches);
    })
    .catch(() => {
      // 初回オフライン時は静かにスキップし、次回または手動最新化時に取得する
    });
}

/**
 * アプリ起動時の永続ストレージ要求・IndexedDB 読み込み・OAuth/MiAuth 復帰を実行する。
 */
export async function initializeAppState(host: BootstrapHost): Promise<void> {
  host.setStoragePersisted(await storageService.requestPersistentStorage());

  const [draftResult, logsResult, historyResult, ngCacheResult] =
    await Promise.allSettled([
      storageService.loadDraft(),
      storageService.loadPrivateLogs(),
      storageService.loadPostHistory(),
      storageService.loadNgWordLists(),
    ]);

  if (ngCacheResult.status === "fulfilled") {
    const map: Record<string, CachedNgWordList> = {};
    for (const item of ngCacheResult.value) {
      map[item.id] = item;
    }
    host.setNgWordCaches(map);
    syncMissingNgWordPresets(host.getSettings(), map, host.setNgWordCaches);
  }

  if (draftResult.status === "fulfilled" && draftResult.value) {
    host.restoreDraft(draftResult.value.text, draftResult.value.files);
    host.setNotice({
      tone: "info",
      text: "前回の入力中下書きを IndexedDB から復元しました。",
    });
  }

  if (logsResult.status === "fulfilled") {
    host.setPrivateLogs(logsResult.value);
  }

  if (historyResult.status === "fulfilled") {
    host.setPostHistory(historyResult.value);
  }

  const handledRedirect = await handleOAuthRedirectFlow({
    getSettings: host.getSettings,
    saveSettings: (next) => {
      host.saveSettings(next);
      settingsService.saveSettings(next);
    },
    setNotice: host.setNotice,
    navigateToOnboarding: host.navigateToOnboarding,
    openSettingsFromCompose: host.openSettingsFromCompose,
  });

  if (!handledRedirect && !host.getSettings().setupCompleted) {
    host.navigateToOnboarding("ai");
  }

  host.attachLifecycleListeners();
  host.setDraftReady(true);
}
