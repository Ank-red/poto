/** 下書き永続化バックエンドの最小インターフェース（テスト容易性確保） */
export interface DraftPersistenceStore {
  saveDraft(text: string, files: File[]): Promise<void>;
  clearDraft(): Promise<void>;
}

/** 保持中の下書きスナップショット */
export interface DraftSnapshot {
  text: string;
  files: File[];
}

/**
 * 投稿下書きのメモリ状態同期・デバウンス保存・送信完了/明示クリア時のキャンセルと
 * 永続化トランザクションの直列化を担うコントローラ。
 *
 * - タブ切替（`ComposeView` ⇄ `PrivateLogsView`）でコンポーザが再マウントされても、
 *   最新の `text` / `files` スナップショットを失わずに復元できる。
 * - 投稿完了やクリア時に保留中のデバウンス保存タイマーを確実にキャンセルし、
 *   世代管理＋直列化キューで古い下書きが後から上書き復活するレースを防止する。
 */
export class DraftSyncController {
  private text = "";
  private files: File[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPayload: DraftSnapshot | null = null;
  private revision = 0;
  private persistChain: Promise<void> = Promise.resolve();
  private readonly store: DraftPersistenceStore;
  private readonly debounceMs: number;

  constructor(store: DraftPersistenceStore, debounceMs = 250) {
    this.store = store;
    this.debounceMs = debounceMs;
  }

  /** 現在メモリ上に保持している最新の下書きスナップショットを返す */
  getSnapshot(): DraftSnapshot {
    return {
      text: this.text,
      files: [...this.files],
    };
  }

  /** デバウンス保存タイマーが保留中かどうかを返す */
  hasPendingSave(): boolean {
    return this.saveTimer !== null || this.pendingPayload !== null;
  }

  /** 起動時の IndexedDB 復元内容でメモリ状態を初期化する（保存は発火しない） */
  hydrate(text: string, files: readonly File[]): DraftSnapshot {
    this.cancelPendingSave();
    this.text = text;
    this.files = [...files];
    return this.getSnapshot();
  }

  /**
   * 入力変更を受けて最新下書き状態を即時更新し、デバウンス保存を予約する。
   */
  scheduleSave(text: string, files: readonly File[]): DraftSnapshot {
    const nextFiles = [...files];
    this.text = text;
    this.files = nextFiles;
    const targetRevision = ++this.revision;
    const payload: DraftSnapshot = { text, files: nextFiles };
    this.pendingPayload = payload;

    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
    }

    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      const queued = this.pendingPayload;
      this.pendingPayload = null;
      if (!queued || targetRevision !== this.revision) {
        return;
      }
      void this.enqueuePersist(targetRevision, () =>
        this.store.saveDraft(queued.text, queued.files),
      );
    }, this.debounceMs);

    return this.getSnapshot();
  }

  /**
   * 保留中のデバウンス保存タイマーを確実にキャンセルし、予約済みペイロードを破棄する。
   */
  cancelPendingSave(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.pendingPayload = null;
    this.revision += 1;
  }

  /**
   * 保留中のデバウンス保存があれば即座に永続化キューへ流す（タブ切替・`pagehide`・破棄時用）。
   */
  flush(): Promise<void> {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const payload = this.pendingPayload;
    this.pendingPayload = null;
    if (!payload) {
      return this.persistChain;
    }
    const targetRevision = this.revision;
    return this.enqueuePersist(targetRevision, () =>
      this.store.saveDraft(payload.text, payload.files),
    );
  }

  /**
   * 保留中のデバウンス保存をキャンセルし、指定テキスト・添付で下書きを即時置き換えて永続化する。
   */
  replace(text: string, files: readonly File[]): Promise<void> {
    this.cancelPendingSave();
    const nextFiles = [...files];
    this.text = text;
    this.files = nextFiles;
    const targetRevision = this.revision;
    return this.enqueuePersist(targetRevision, () =>
      this.store.saveDraft(text, nextFiles),
    );
  }

  /**
   * 保留中のデバウンス保存を確実にキャンセルした上で、メモリ状態と IndexedDB 下書きをクリアする。
   */
  clear(): Promise<void> {
    this.cancelPendingSave();
    this.text = "";
    this.files = [];
    const targetRevision = this.revision;
    return this.enqueuePersist(targetRevision, () => this.store.clearDraft());
  }

  /** 進行中の全永続化タスク完了を待機する */
  waitForIdle(): Promise<void> {
    return this.persistChain;
  }

  private enqueuePersist(
    targetRevision: number,
    operation: () => Promise<void>,
  ): Promise<void> {
    const task = this.persistChain.then(async () => {
      if (targetRevision !== this.revision) {
        return;
      }
      try {
        await operation();
      } catch {
        // 下書き保存/削除失敗時は入力操作を妨げない
      }
    });
    this.persistChain = task;
    return task;
  }
}
