import { isFilterAbortError } from "../core/aiPromptBuilder.ts";
import { aiProviderRegistry } from "../core/aiProviderRegistry.ts";
import type { AiProviderAvailability, AiProviderId } from "../core/aiTypes.ts";
import {
  ngWordService,
  parsePastedNgWords,
  sanitizeWordList,
} from "../core/filterNgWordService.ts";
import { storageService } from "../core/storageService.ts";
import type { CachedNgWordList, NgWordSettings } from "../core/types.ts";

/** ダウンロード対応プロバイダの進捗表示状態 */
export interface ProviderPrepareStatus {
  /** ダウンロード・初期化中かどうか */
  loading: boolean;
  /** 進捗率（0〜100） */
  progress: number;
  /** ユーザー向け進捗メッセージ */
  statusText: string;
  /** エラーメッセージ（失敗時） */
  error?: string;
}

type DownloadableProviderId = "browser-builtin" | "local-gemma";

function createInitialAvailabilities(): Record<
  AiProviderId,
  AiProviderAvailability
> {
  return {
    "browser-builtin": {
      status: "unavailable",
      reason: "利用可否を確認中…",
    },
    gemini: {
      status: "available",
      requiresApiKey: true,
      ready: true,
      modelLabel: "gemini-4-helium",
      reason: "Google AI Studio の APIキーを入力するとすぐ利用できます。",
    },
    "local-gemma": {
      status: "unavailable",
      reason: "端末の WebGPU 対応状況を確認中…",
    },
    none: {
      status: "available",
      ready: true,
      reason: "AI 判定なしで投稿します。",
    },
  };
}

function resolvePrepareErrorMessage(
  error: unknown,
  aborted: boolean,
): string | undefined {
  if (aborted) {
    return undefined;
  }
  return error instanceof Error
    ? error.message
    : "モデルの準備に失敗しました。";
}

/** 設定画面およびセットアップウィザードで共通利用する AI プロバイダ可用性診断・モデルダウンロード制御コントローラ。 */
export class AiConfigController {
  /** 各プロバイダの利用可否マップ */
  availabilities = $state<Record<AiProviderId, AiProviderAvailability>>(
    createInitialAvailabilities(),
  );

  /** 可用性チェック実行中フラグ */
  checking = $state<boolean>(false);

  /** ダウンロード対応プロバイダごとの進捗状態 */
  prepareStatus = $state<Record<DownloadableProviderId, ProviderPrepareStatus>>(
    {
      "browser-builtin": { loading: false, progress: 0, statusText: "" },
      "local-gemma": { loading: false, progress: 0, statusText: "" },
    },
  );

  /** 現在環境におけるデフォルト推奨プロバイダ */
  readonly recommendedProvider = $derived.by<AiProviderId>(() =>
    aiProviderRegistry.resolveRecommendedProvider(this.availabilities),
  );

  private abortControllers: Partial<
    Record<DownloadableProviderId, AbortController>
  > = {};

  /** 全プロバイダの利用可否を再チェックする */
  refreshAvailability = async (): Promise<
    Record<AiProviderId, AiProviderAvailability>
  > => {
    this.checking = true;
    try {
      const next = await aiProviderRegistry.checkAllAvailability();
      this.availabilities = next;
      return next;
    } finally {
      this.checking = false;
    }
  };

  /**
   * ユーザー操作（User Gesture）からモデルのダウンロード・初期化を開始する。
   *
   * @param providerId ダウンロード対象プロバイダ
   */
  startPrepare = async (
    providerId: DownloadableProviderId,
  ): Promise<boolean> => {
    if (this.prepareStatus[providerId].loading) {
      return false;
    }

    const provider = aiProviderRegistry.get(providerId);
    if (!provider.prepare) {
      return false;
    }

    const controller = new AbortController();
    this.abortControllers[providerId] = controller;
    this.prepareStatus = {
      ...this.prepareStatus,
      [providerId]: {
        loading: true,
        progress: 0,
        statusText: "準備を開始しています…",
      },
    };

    try {
      await provider.prepare((info) => {
        this.prepareStatus = {
          ...this.prepareStatus,
          [providerId]: {
            loading: true,
            progress: info.progress,
            statusText: info.statusText,
          },
        };
      }, controller.signal);

      this.prepareStatus = {
        ...this.prepareStatus,
        [providerId]: {
          loading: false,
          progress: 100,
          statusText: "モデルの準備が完了しました。",
        },
      };
      await this.refreshAvailability();
      return true;
    } catch (error: unknown) {
      const aborted = isFilterAbortError(error);
      this.prepareStatus = {
        ...this.prepareStatus,
        [providerId]: {
          loading: false,
          progress: 0,
          statusText: aborted ? "ダウンロードをキャンセルしました。" : "",
          error: resolvePrepareErrorMessage(error, aborted),
        },
      };
      await this.refreshAvailability();
      return false;
    } finally {
      if (this.abortControllers[providerId] === controller) {
        delete this.abortControllers[providerId];
      }
    }
  };

  /** 進行中のモデルダウンロードをキャンセルする */
  cancelPrepare = (providerId: DownloadableProviderId): void => {
    this.abortControllers[providerId]?.abort();
  };

  /** 画面破棄時に進行中のダウンロードを安全に中断する */
  dispose = (): void => {
    this.abortControllers["browser-builtin"]?.abort();
    this.abortControllers["local-gemma"]?.abort();
    this.abortControllers = {};
  };
}

/** 設定画面およびセットアップウィザードで共通利用する 共有 NG ワード辞書のキャッシュ表示・最新化・カスタム購読・貼り付けインポート管理コントローラ。 */
export class NgWordConfigController {
  /** IndexedDB から読み込んだ辞書キャッシュマップ（`id -> CachedNgWordList`） */
  caches = $state<Record<string, CachedNgWordList>>({});

  /** リモート辞書リストの同期処理中フラグ */
  syncing = $state<boolean>(false);

  /** 直近の同期／操作フィードバックメッセージ */
  statusMessage = $state<string>("");

  /** 直近メッセージがエラー表示かどうか */
  statusIsError = $state<boolean>(false);

  /** カスタム購読追加フォームの表示名 */
  newSubName = $state<string>("");

  /** カスタム購読追加フォームの URL */
  newSubUrl = $state<string>("");

  /** テキスト貼り付けインポート入力欄 */
  pasteImportText = $state<string>("");

  /** カスタムワード1件追加入力欄 */
  newCustomWord = $state<string>("");

  /** 除外ワード1件追加入力欄 */
  newExcludedWord = $state<string>("");

  private readonly onCachesUpdated?: (
    nextCaches: Record<string, CachedNgWordList>,
  ) => void;
  private readonly wordSanitizer = sanitizeWordList;

  constructor(options?: {
    onCachesUpdated?: (nextCaches: Record<string, CachedNgWordList>) => void;
  }) {
    this.onCachesUpdated = options?.onCachesUpdated;
  }

  /** IndexedDB から現在の NG ワード辞書キャッシュを読み込む */
  loadCaches = async (): Promise<void> => {
    try {
      const list = await storageService.loadNgWordLists();
      const map: Record<string, CachedNgWordList> = {};
      for (const item of list) {
        map[item.id] = item;
      }
      this.caches = map;
      this.onCachesUpdated?.(map);
    } catch {
      // IndexedDB 利用不可時は空マップのまま継続
    }
  };

  /** 有効な全購読リストをリモートから最新化し IndexedDB キャッシュを更新する */
  syncEnabledSubscriptions = async (ngWords: NgWordSettings): Promise<void> => {
    if (this.syncing) {
      return;
    }

    const enabledCount = ngWords.subscriptions.filter((s) => s.enabled).length;
    if (enabledCount === 0) {
      this.statusMessage = "有効な購読リストがありません。";
      this.statusIsError = true;
      return;
    }

    this.syncing = true;
    this.statusMessage = "";
    this.statusIsError = false;

    try {
      const { results, caches } = await ngWordService.syncSubscriptions(
        ngWords,
        storageService,
      );
      this.caches = caches;
      this.onCachesUpdated?.(caches);

      const okList = results.filter((r) => r.ok);
      const failList = results.filter((r) => !r.ok);
      const totalWords = okList.reduce((sum, item) => sum + item.wordCount, 0);

      if (failList.length === 0) {
        this.statusMessage = `${okList.length} 件の辞書を最新化しました（合計 ${totalWords.toLocaleString()} 語キャッシュ済み）。`;
        this.statusIsError = false;
      } else if (okList.length > 0) {
        this.statusMessage = `${okList.length} 件成功・${failList.length} 件失敗（${failList.map((f) => `${f.name}: ${f.error}`).join(" / ")}）`;
        this.statusIsError = true;
      } else {
        this.statusMessage = `辞書の取得に失敗しました（${failList.map((f) => `${f.name}: ${f.error}`).join(" / ")}）`;
        this.statusIsError = true;
      }
    } finally {
      this.syncing = false;
    }
  };

  /** カスタム購読 URL を追加し、続けて初回取得を実行する */
  addCustomSubscription = async (ngWords: NgWordSettings): Promise<void> => {
    try {
      const created = ngWordService.createCustomSubscription(
        this.newSubName,
        this.newSubUrl,
      );
      if (ngWords.subscriptions.some((sub) => sub.url === created.url)) {
        this.statusMessage = "同じ URL の購読リストが既に登録されています。";
        this.statusIsError = true;
        return;
      }

      ngWords.subscriptions = [...ngWords.subscriptions, created];
      this.newSubName = "";
      this.newSubUrl = "";

      this.syncing = true;
      try {
        const { results, caches } = await ngWordService.syncSubscriptions(
          ngWords,
          storageService,
          [created.id],
        );
        this.caches = caches;
        this.onCachesUpdated?.(caches);
        const first = results[0];
        if (first?.ok) {
          this.statusMessage = `「${created.name}」を追加し ${first.wordCount.toLocaleString()} 語をキャッシュしました。`;
          this.statusIsError = false;
        } else {
          this.statusMessage = `「${created.name}」を追加しましたが初回取得に失敗しました: ${first?.error ?? "不明なエラー"}`;
          this.statusIsError = true;
        }
      } finally {
        this.syncing = false;
      }
    } catch (error: unknown) {
      this.statusMessage =
        error instanceof Error
          ? error.message
          : "購読 URL の追加に失敗しました。";
      this.statusIsError = true;
    }
  };

  /** カスタム購読エントリとそのキャッシュを削除する */
  removeSubscription = async (
    ngWords: NgWordSettings,
    id: string,
  ): Promise<void> => {
    ngWords.subscriptions = ngWords.subscriptions.filter(
      (sub) => sub.id !== id,
    );
    const nextCaches = { ...this.caches };
    delete nextCaches[id];
    this.caches = nextCaches;
    this.onCachesUpdated?.(nextCaches);
    await storageService.removeNgWordList(id).catch(() => {
      // キャッシュ削除失敗は無視
    });
  };

  /** テキスト貼り付け欄の文字列を解析し、カスタム NG ワードへ一括インポートする */
  importPastedWords = (ngWords: NgWordSettings): void => {
    const parsed = parsePastedNgWords(this.pasteImportText);
    if (parsed.length === 0) {
      this.statusMessage = "インポートできる単語が見つかりませんでした。";
      this.statusIsError = true;
      return;
    }

    const beforeCount = ngWords.customWords.length;
    ngWords.customWords = sanitizeWordList([...ngWords.customWords, ...parsed]);
    const addedCount = ngWords.customWords.length - beforeCount;
    this.pasteImportText = "";
    this.statusMessage =
      addedCount > 0
        ? `${addedCount} 語をカスタム NG ワードへインポートしました。`
        : "貼り付けられた単語はすべて登録済みでした。";
    this.statusIsError = false;
  };

  /** カスタム NG ワードを1件追加する */
  addCustomWord = (ngWords: NgWordSettings): void => {
    const parsed = parsePastedNgWords(this.newCustomWord);
    if (parsed.length === 0) {
      return;
    }
    ngWords.customWords = sanitizeWordList([...ngWords.customWords, ...parsed]);
    this.newCustomWord = "";
  };

  /** カスタム NG ワードを1件削除する */
  removeCustomWord = (ngWords: NgWordSettings, targetWord: string): void => {
    ngWords.customWords = this.wordSanitizer(
      ngWords.customWords.filter((word) => word !== targetWord),
    );
  };

  /** 除外ワード（ホワイトリスト）を1件追加する */
  addExcludedWord = (ngWords: NgWordSettings): void => {
    const parsed = parsePastedNgWords(this.newExcludedWord);
    if (parsed.length === 0) {
      return;
    }
    ngWords.excludedWords = this.wordSanitizer([
      ...ngWords.excludedWords,
      ...parsed,
    ]);
    this.newExcludedWord = "";
  };

  /** 除外ワードを1件削除する */
  removeExcludedWord = (ngWords: NgWordSettings, targetWord: string): void => {
    ngWords.excludedWords = this.wordSanitizer(
      ngWords.excludedWords.filter((word) => word !== targetWord),
    );
  };
}
