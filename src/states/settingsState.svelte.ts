import { settingsService } from "../core/storage/settingsService";
import { misskeyTargetService } from "../core/targets/misskey";
import type { AppSettings, PostTarget } from "../core/types";

/** Misskey `/api/meta` 取得結果の表示状態 */
export interface MetaFetchStatus {
  /** 通信中かどうか */
  loading: boolean;
  /** 取得結果またはエラーメッセージ */
  message?: string;
  /** エラー表示にするかどうか */
  isError?: boolean;
}

/**
 * 設定モーダル (`SettingsModal.svelte`) 内の編集ドラフト・トークン表示切替・
 * Misskey `/api/meta` 取得処理を管理する Svelte 5 Runes 状態クラス。
 */
export class SettingsState {
  /** 編集中の設定ドラフト */
  draft = $state<AppSettings>(settingsService.createDefaultSettings());

  /** Gemini APIキーを平文表示するかどうか */
  showGeminiKey = $state<boolean>(false);

  /** ターゲットIDごとのトークン平文表示フラグ */
  visibleTokens = $state<Record<string, boolean>>({});

  /** ターゲットIDごとの `/api/meta` 取得状態 */
  metaStatus = $state<Record<string, MetaFetchStatus>>({});

  /** 登録済みターゲットが1件以上存在するか */
  readonly hasTargets = $derived(this.draft.targets.length > 0);

  private readonly onSaveCallback: (nextSettings: AppSettings) => void;
  private readonly onCloseCallback: () => void;

  constructor(options: {
    onSave: (nextSettings: AppSettings) => void;
    onClose: () => void;
  }) {
    this.onSaveCallback = options.onSave;
    this.onCloseCallback = options.onClose;
  }

  /**
   * モーダルを開いた際、現在の設定を `$state.snapshot()` と `structuredClone()` で
   * 安全にディープコピーして編集ドラフトへ読み込む。
   * @param source 現在のアプリ設定
   */
  openFrom(source: AppSettings): void {
    const cloned = structuredClone($state.snapshot(source));
    cloned.targets = cloned.targets.map((target) => ({
      ...target,
      endpoint: target.endpoint ?? "",
      token: target.token ?? "",
    }));
    this.draft = cloned;
    this.metaStatus = {};
  }

  /**
   * Gemini APIキーの表示/非表示を切り替える。
   */
  toggleGeminiKeyVisibility = (): void => {
    this.showGeminiKey = !this.showGeminiKey;
  };

  /**
   * 指定ターゲットのトークン表示/非表示を切り替える。
   * @param targetId 対象ターゲットID
   */
  toggleTokenVisibility = (targetId: string): void => {
    this.visibleTokens = {
      ...this.visibleTokens,
      [targetId]: !this.visibleTokens[targetId],
    };
  };

  /**
   * 新規 Misskey ターゲットをドラフト末尾へ追加する（デフォルト最大16枚）。
   */
  addMisskeyTarget = (): void => {
    this.draft.targets = [
      ...this.draft.targets,
      settingsService.createMisskeyTarget({
        name: "Misskey",
        endpoint: "",
        enabled: true,
      }),
    ];
  };

  /**
   * 新規 X ターゲットをドラフト末尾へ追加する（デフォルト最大20枚）。
   */
  addXTarget = (): void => {
    this.draft.targets = [
      ...this.draft.targets,
      settingsService.createXTarget({
        name: "X",
        enabled: true,
      }),
    ];
  };

  /**
   * 指定IDのターゲットをドラフトから削除する。
   * @param targetId 削除対象のターゲットID
   */
  removeTarget = (targetId: string): void => {
    this.draft.targets = this.draft.targets.filter(
      (target) => target.id !== targetId,
    );
  };

  /**
   * 指定した Misskey ターゲットの `/api/meta` を取得し、`maxTextLength` と名称へ反映する。
   * @param target 取得対象のターゲット
   */
  fetchMisskeyMeta = async (target: PostTarget): Promise<void> => {
    const endpoint = target.endpoint?.trim() ?? "";
    if (!endpoint) {
      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message: "先にインスタンスURLを入力してください。",
          isError: true,
        },
      };
      return;
    }

    this.metaStatus = {
      ...this.metaStatus,
      [target.id]: { loading: true },
    };

    try {
      const meta = await misskeyTargetService.fetchMeta(endpoint);
      this.draft.targets = this.draft.targets.map((item) => {
        if (item.id !== target.id) {
          return item;
        }
        return {
          ...item,
          name:
            item.name.trim() === "" || item.name === "Misskey"
              ? meta.name
              : item.name,
          maxTextLength: meta.maxNoteTextLength,
        };
      });

      const versionLabel = meta.version ? ` (v${meta.version})` : "";
      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message: `取得完了: ${meta.name}${versionLabel} / 上限 ${meta.maxNoteTextLength} 文字`,
          isError: false,
        },
      };
    } catch (error: unknown) {
      this.metaStatus = {
        ...this.metaStatus,
        [target.id]: {
          loading: false,
          message:
            error instanceof Error
              ? error.message
              : "/api/meta の取得に失敗しました。",
          isError: true,
        },
      };
    }
  };

  /**
   * フォーム送信時にドラフトを正規化して保存し、モーダルを閉じる。
   */
  handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    const snapshot = structuredClone($state.snapshot(this.draft));
    const sanitized = settingsService.sanitizeSettings(snapshot);
    this.onSaveCallback(sanitized);
    this.onCloseCallback();
  };
}
