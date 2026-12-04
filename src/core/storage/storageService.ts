import type {
  PostHistoryRecord,
  PrivateLogRecord,
  RestoredDraft,
  StoredDraftAttachment,
} from "../types";

/** IndexedDB データベース名 */
export const DB_NAME = "poto-db";

/** IndexedDB スキーマバージョン */
export const DB_VERSION = 1;

const STORE_DRAFTS = "drafts";
const STORE_PRIVATE_LOGS = "private_logs";
const STORE_POST_HISTORY = "post_history";
const CURRENT_DRAFT_ID = "current";

interface StoredDraftRecord {
  id: string;
  text: string;
  files: StoredDraftAttachment[];
  updatedAt: string;
}

/**
 * IndexedDB (`poto-db`) への永続化と非公開ログのJSONLエクスポートを担うサービスクラス。
 */
export class StorageService {
  private dbPromise: Promise<IDBDatabase> | null = null;

  /**
   * ブラウザへ永続ストレージ保護を要求し、スマホPWAでのデータ自動削除を抑制する。
   * @returns 永続化が許可または既に有効であれば `true`
   */
  async requestPersistentStorage(): Promise<boolean> {
    if (typeof navigator === "undefined" || !navigator.storage?.persist) {
      return false;
    }

    try {
      const alreadyPersisted = await navigator.storage.persisted?.();
      if (alreadyPersisted) {
        return true;
      }
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }

  /**
   * 入力中の下書き（本文および無変換の添付ファイル）を `drafts` ストアへ保存する。
   * 本文・添付がともに空の場合は既存の下書きを削除する。
   * @param text 入力中の本文
   * @param files 添付中のファイル一覧
   */
  async saveDraft(text: string, files: File[]): Promise<void> {
    if (text.length === 0 && files.length === 0) {
      await this.clearDraft();
      return;
    }

    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_DRAFTS, "readwrite");
    const store = transaction.objectStore(STORE_DRAFTS);

    // AVIF等の原本バイナリを維持するため、Canvas変換等を行わず File(Blob) をそのまま保持する
    const attachments: StoredDraftAttachment[] = files.map((file) => ({
      name: file.name,
      type: file.type,
      lastModified: file.lastModified,
      blob: file,
    }));

    const record: StoredDraftRecord = {
      id: CURRENT_DRAFT_ID,
      text,
      files: attachments,
      updatedAt: new Date().toISOString(),
    };

    store.put(record);
    await this.waitForTransaction(transaction);
  }

  /**
   * `drafts` ストアに保存されている下書きを読み込み、`File` 配列へ復元する。
   * @returns 下書きが存在すれば復元結果、存在しなければ `null`
   */
  async loadDraft(): Promise<RestoredDraft | null> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_DRAFTS, "readonly");
    const store = transaction.objectStore(STORE_DRAFTS);

    const raw = await this.waitForRequest<StoredDraftRecord | undefined>(
      store.get(CURRENT_DRAFT_ID) as IDBRequest<StoredDraftRecord | undefined>,
    );

    if (!raw) {
      return null;
    }

    const files = (raw.files ?? []).map(
      (item) =>
        new File([item.blob], item.name, {
          type: item.type || item.blob.type,
          lastModified: item.lastModified || Date.now(),
        }),
    );

    return {
      text: raw.text ?? "",
      files,
      updatedAt: raw.updatedAt,
    };
  }

  /**
   * 保存中の下書きを `drafts` ストアから削除する。
   */
  async clearDraft(): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_DRAFTS, "readwrite");
    const store = transaction.objectStore(STORE_DRAFTS);
    store.delete(CURRENT_DRAFT_ID);
    await this.waitForTransaction(transaction);
  }

  /**
   * `drop` 判定または手動退避された文面を `private_logs` ストアへ保存する。
   * @param input 保存する非公開ログ本体
   * @returns ID・タイムスタンプを付与して保存したレコード
   */
  async savePrivateLog(
    input: Omit<PrivateLogRecord, "id" | "createdAt">,
  ): Promise<PrivateLogRecord> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_PRIVATE_LOGS, "readwrite");
    const store = transaction.objectStore(STORE_PRIVATE_LOGS);

    const record: PrivateLogRecord = {
      id: this.generateId(),
      text: input.text,
      reason: input.reason,
      status: input.status,
      fileNames: [...input.fileNames],
      createdAt: new Date().toISOString(),
    };

    store.put(record);
    await this.waitForTransaction(transaction);
    return record;
  }

  /**
   * `private_logs` ストアから非公開ログ全件を新しい順で読み込む。
   * @returns 新しい順に並んだ非公開ログ配列
   */
  async loadPrivateLogs(): Promise<PrivateLogRecord[]> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_PRIVATE_LOGS, "readonly");
    const store = transaction.objectStore(STORE_PRIVATE_LOGS);

    const records = await this.waitForRequest<PrivateLogRecord[]>(
      store.getAll() as IDBRequest<PrivateLogRecord[]>,
    );

    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * 指定IDの非公開ログを1件削除する。
   * @param id 削除対象のログID
   */
  async removePrivateLog(id: string): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_PRIVATE_LOGS, "readwrite");
    const store = transaction.objectStore(STORE_PRIVATE_LOGS);
    store.delete(id);
    await this.waitForTransaction(transaction);
  }

  /**
   * `private_logs` ストア内の非公開ログを全件削除する。
   */
  async clearPrivateLogs(): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_PRIVATE_LOGS, "readwrite");
    const store = transaction.objectStore(STORE_PRIVATE_LOGS);
    store.clear();
    await this.waitForTransaction(transaction);
  }

  /**
   * 非公開ログ配列を1行1JSONの JSONL 文字列へ変換する。
   * @param logs 変換対象の非公開ログ配列
   * @returns 改行区切りの JSONL 文字列
   */
  formatPrivateLogsAsJsonl(logs: PrivateLogRecord[]): string {
    return logs.map((record) => JSON.stringify(record)).join("\n");
  }

  /**
   * 非公開ログ一覧を JSONL ファイルとしてブラウザからダウンロードする。
   * @param logs エクスポート対象の非公開ログ配列
   */
  exportPrivateLogsAsJsonl(logs: PrivateLogRecord[]): void {
    const content = this.formatPrivateLogsAsJsonl(logs);
    const blob = new Blob([content ? `${content}\n` : ""], {
      type: "application/x-ndjson;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);

    const now = new Date();
    const pad = (value: number): string => String(value).padStart(2, "0");
    const stamp = [
      now.getFullYear(),
      pad(now.getMonth() + 1),
      pad(now.getDate()),
      "-",
      pad(now.getHours()),
      pad(now.getMinutes()),
      pad(now.getSeconds()),
    ].join("");

    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `poto-private-logs-${stamp}.jsonl`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    // ダウンロード処理開始前に Object URL が破棄されないよう遅延解放する
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /**
   * SNS送信結果の履歴を `post_history` ストアへ保存する。
   * @param input 保存する投稿履歴データ
   * @returns ID・タイムスタンプを付与して保存した履歴レコード
   */
  async savePostHistory(
    input: Omit<PostHistoryRecord, "id" | "createdAt">,
  ): Promise<PostHistoryRecord> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_POST_HISTORY, "readwrite");
    const store = transaction.objectStore(STORE_POST_HISTORY);

    const record: PostHistoryRecord = {
      id: this.generateId(),
      text: input.text,
      fileNames: [...input.fileNames],
      filterStatus: input.filterStatus,
      filterReason: input.filterReason,
      results: input.results.map((item) => ({ ...item })),
      createdAt: new Date().toISOString(),
    };

    store.put(record);
    await this.waitForTransaction(transaction);
    return record;
  }

  /**
   * `post_history` ストアから投稿履歴を新しい順で読み込む。
   * @param limit 最大取得件数（デフォルト: 50）
   * @returns 投稿履歴レコード配列
   */
  async loadPostHistory(limit = 50): Promise<PostHistoryRecord[]> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_POST_HISTORY, "readonly");
    const store = transaction.objectStore(STORE_POST_HISTORY);

    const records = await this.waitForRequest<PostHistoryRecord[]>(
      store.getAll() as IDBRequest<PostHistoryRecord[]>,
    );

    return records
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  /**
   * `post_history` ストア内の投稿履歴を全件削除する。
   */
  async clearPostHistory(): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_POST_HISTORY, "readwrite");
    const store = transaction.objectStore(STORE_POST_HISTORY);
    store.clear();
    await this.waitForTransaction(transaction);
  }

  private generateId(): string {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
    ) {
      return crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("このブラウザ環境では IndexedDB が利用できません。"));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          db.createObjectStore(STORE_DRAFTS, { keyPath: "id" });
        }

        if (!db.objectStoreNames.contains(STORE_PRIVATE_LOGS)) {
          const privateStore = db.createObjectStore(STORE_PRIVATE_LOGS, {
            keyPath: "id",
          });
          privateStore.createIndex("by-createdAt", "createdAt");
        }

        if (!db.objectStoreNames.contains(STORE_POST_HISTORY)) {
          const historyStore = db.createObjectStore(STORE_POST_HISTORY, {
            keyPath: "id",
          });
          historyStore.createIndex("by-createdAt", "createdAt");
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        // 別タブでスキーマ更新が発生した際に接続を閉じてロックを防ぐ
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        this.dbPromise = null;
        reject(
          request.error ?? new Error("IndexedDB のオープンに失敗しました。"),
        );
      };
    });

    return this.dbPromise;
  }

  private waitForRequest<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(
          request.error ?? new Error("IndexedDB リクエストに失敗しました。"),
        );
    });
  }

  private waitForTransaction(transaction: IDBTransaction): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(
          transaction.error ??
            new Error("IndexedDB トランザクションに失敗しました。"),
        );
      transaction.onabort = () =>
        reject(
          transaction.error ??
            new Error("IndexedDB トランザクションが中断されました。"),
        );
    });
  }
}

/** アプリ全体で共有する `StorageService` インスタンス */
export const storageService = new StorageService();
