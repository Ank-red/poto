import { sanitizeExternalHttpUrl } from "@ankred/toolkit-dev/security";
import type {
  CachedNgWordList,
  ImportPrivateLogsResult,
  PostHistoryRecord,
  PrivateLogRecord,
  RestoredDraft,
  StorageUsageEstimate,
  StoredDraftAttachment,
  TargetPostResult,
} from "./types.ts";

function sanitizeTargetPostResult(result: TargetPostResult): TargetPostResult {
  // 共有用の本文・画像はその場限りの操作に使うだけなので、履歴には残さない
  const { share: _share, ...rest } = result;
  return {
    ...rest,
    postUrl: sanitizeExternalHttpUrl(result.postUrl),
  };
}

/** IndexedDB データベース名 */
const DB_NAME = "poto-db";

/** IndexedDB スキーマバージョン（v2: `ng_word_lists` ストア追加） */
export const DB_VERSION = 2;

const STORE_DRAFTS = "drafts";
const STORE_PRIVATE_LOGS = "private_logs";
const STORE_POST_HISTORY = "post_history";
const STORE_NG_WORD_LISTS = "ng_word_lists";
const CURRENT_DRAFT_ID = "current";

interface StoredDraftRecord {
  id: string;
  text: string;
  files: StoredDraftAttachment[];
  updatedAt: string;
}

function resolveStorageFractionDigits(
  unitIndex: number,
  value: number,
): number {
  if (unitIndex === 0 || value >= 100) {
    return 0;
  }
  return value >= 10 ? 1 : 2;
}

/** バイト数を人間が読みやすい単位（B / KB / MB / GB）へ整形する */
export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB", "TB"] as const;
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const digits = resolveStorageFractionDigits(unitIndex, value);
  return `${value.toFixed(digits)} ${units[unitIndex]}`;
}

/**
 * オフライン起動に必要な Workbox プリキャッシュなど、削除から保護すべきキャッシュキーかどうかを判定する。
 *
 * @param key Cache Storage のキー名
 */
export function isProtectedBrowserCacheKey(key: string): boolean {
  return key.toLowerCase().startsWith("workbox-precache");
}

interface StorageManagerLike {
  estimate?: () => Promise<StorageEstimate>;
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
}

interface CacheStorageLike {
  keys(): Promise<string[]>;
  delete(cacheName: string): Promise<boolean>;
}

function generateStorageRecordId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function waitForRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        request.error ?? new Error("IndexedDB リクエストに失敗しました。"),
      );
  });
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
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

/** IndexedDB (`poto-db`) への永続化と非公開ログのJSONLエクスポートを担うサービスクラス。 */
export class StorageService {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly defaultStorageManager?: StorageManagerLike;
  private readonly protectedCachePrefix = "workbox-precache";
  private readonly jsonlLineDelimiter = "\n";
  private readonly idGenerator: () => string = generateStorageRecordId;

  /**
   * ブラウザへ永続ストレージ保護を要求し、スマホPWAでのデータ自動削除を抑制する。
   *
   * @returns 永続化が許可または既に有効であれば `true`
   */
  async requestPersistentStorage(): Promise<boolean> {
    const storageApi =
      this.defaultStorageManager ??
      (typeof navigator !== "undefined" ? navigator.storage : undefined);
    if (!storageApi?.persist) {
      return false;
    }

    try {
      const alreadyPersisted = await storageApi.persisted?.();
      if (alreadyPersisted) {
        return true;
      }
      return await storageApi.persist();
    } catch {
      return false;
    }
  }

  /**
   * `navigator.storage.estimate()` を用いて現在のストレージ使用量・割り当て容量を取得する。 非対応環境またはエラー時は
   * `{ supported: false }` を返す。
   *
   * @param storageApi テスト用ストレージマネージャ差し替え
   */
  async estimateStorageUsage(
    storageApi?: StorageManagerLike,
  ): Promise<StorageUsageEstimate> {
    const resolvedApi =
      storageApi ??
      this.defaultStorageManager ??
      (typeof navigator !== "undefined" ? navigator.storage : undefined);
    if (!resolvedApi || typeof resolvedApi.estimate !== "function") {
      return { supported: false };
    }

    try {
      const estimate = await resolvedApi.estimate();
      const usageBytes =
        typeof estimate.usage === "number" && Number.isFinite(estimate.usage)
          ? estimate.usage
          : undefined;
      const quotaBytes =
        typeof estimate.quota === "number" && Number.isFinite(estimate.quota)
          ? estimate.quota
          : undefined;

      let indexedDbBytes: number | undefined;
      let cachesBytes: number | undefined;
      const rawWithDetails = estimate as StorageEstimate & {
        usageDetails?: unknown;
      };
      if (
        typeof rawWithDetails.usageDetails === "object" &&
        rawWithDetails.usageDetails !== null
      ) {
        const details = rawWithDetails.usageDetails as Record<string, unknown>;
        const rawIdb = details["indexedDB"];
        if (typeof rawIdb === "number" && Number.isFinite(rawIdb)) {
          indexedDbBytes = rawIdb;
        }
        const rawCaches = details["caches"];
        if (typeof rawCaches === "number" && Number.isFinite(rawCaches)) {
          cachesBytes = rawCaches;
        }
      }

      return {
        supported: usageBytes !== undefined || quotaBytes !== undefined,
        usageBytes,
        quotaBytes,
        indexedDbBytes,
        cachesBytes,
      };
    } catch {
      return { supported: false };
    }
  }

  /** `ng_word_lists` ストアにキャッシュされている共有 NG ワード辞書を全削除する。 */
  async clearNgWordLists(): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_NG_WORD_LISTS, "readwrite");
    const store = transaction.objectStore(STORE_NG_WORD_LISTS);
    store.clear();
    await waitForTransaction(transaction);
  }

  /**
   * ブラウザの Cache Storage から再取得可能なキャッシュ（ローカルモデル等）を削除し、削除件数を返す。 PWA
   * のオフライン起動を破壊しないよう `workbox-precache*` は保護して残す。
   *
   * @param cacheApi テスト用 CacheStorage 差し替え
   */
  async clearBrowserCaches(
    cacheApi: CacheStorageLike | undefined = typeof caches !== "undefined"
      ? caches
      : undefined,
  ): Promise<number> {
    if (
      !cacheApi ||
      typeof cacheApi.keys !== "function" ||
      typeof cacheApi.delete !== "function"
    ) {
      return 0;
    }

    try {
      const keys = await cacheApi.keys();
      let deletedCount = 0;
      for (const key of keys) {
        if (
          key.toLowerCase().startsWith(this.protectedCachePrefix) ||
          isProtectedBrowserCacheKey(key)
        ) {
          continue;
        }
        if (await cacheApi.delete(key)) {
          deletedCount += 1;
        }
      }
      return deletedCount;
    } catch {
      return 0;
    }
  }

  /**
   * 入力中の下書き（本文および無変換の添付ファイル）を `drafts` ストアへ保存する。 本文・添付がともに空の場合は既存の下書きを削除する。
   *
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
    await waitForTransaction(transaction);
  }

  /**
   * `drafts` ストアに保存されている下書きを読み込み、`File` 配列へ復元する。
   *
   * @returns 下書きが存在すれば復元結果、存在しなければ `null`
   */
  async loadDraft(): Promise<RestoredDraft | null> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_DRAFTS, "readonly");
    const store = transaction.objectStore(STORE_DRAFTS);

    const raw = await waitForRequest<StoredDraftRecord | undefined>(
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

  /** 保存中の下書きを `drafts` ストアから削除する。 */
  async clearDraft(): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_DRAFTS, "readwrite");
    const store = transaction.objectStore(STORE_DRAFTS);
    store.delete(CURRENT_DRAFT_ID);
    await waitForTransaction(transaction);
  }

  /**
   * `drop` 判定または手動退避された文面を `private_logs` ストアへ保存する。
   *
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
      id: this.idGenerator(),
      text: input.text,
      reason: input.reason,
      status: input.status,
      fileNames: [...input.fileNames],
      createdAt: new Date().toISOString(),
    };

    store.put(record);
    await waitForTransaction(transaction);
    return record;
  }

  /**
   * `private_logs` ストアから非公開ログ全件を新しい順で読み込む。
   *
   * @returns 新しい順に並んだ非公開ログ配列
   */
  async loadPrivateLogs(): Promise<PrivateLogRecord[]> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_PRIVATE_LOGS, "readonly");
    const store = transaction.objectStore(STORE_PRIVATE_LOGS);

    const records = await waitForRequest<PrivateLogRecord[]>(
      store.getAll() as IDBRequest<PrivateLogRecord[]>,
    );

    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * 削除直後の Undo 用に、既存ID・日時を保ったまま非公開ログを再保存する。
   *
   * @param record 復元する非公開ログレコード
   */
  async restorePrivateLog(record: PrivateLogRecord): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_PRIVATE_LOGS, "readwrite");
    const store = transaction.objectStore(STORE_PRIVATE_LOGS);
    store.put({
      ...record,
      fileNames: [...record.fileNames],
    });
    await waitForTransaction(transaction);
  }

  /**
   * 指定IDの非公開ログを1件削除する。
   *
   * @param id 削除対象のログID
   */
  async removePrivateLog(id: string): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_PRIVATE_LOGS, "readwrite");
    const store = transaction.objectStore(STORE_PRIVATE_LOGS);
    store.delete(id);
    await waitForTransaction(transaction);
  }

  /** `private_logs` ストア内の非公開ログを全件削除する。 */
  async clearPrivateLogs(): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_PRIVATE_LOGS, "readwrite");
    const store = transaction.objectStore(STORE_PRIVATE_LOGS);
    store.clear();
    await waitForTransaction(transaction);
  }

  /**
   * 非公開ログ配列を1行1JSONの JSONL 文字列へ変換する。
   *
   * @param logs 変換対象の非公開ログ配列
   * @returns 改行区切りの JSONL 文字列
   */
  formatPrivateLogsAsJsonl(logs: PrivateLogRecord[]): string {
    return logs
      .map((record) => JSON.stringify(record))
      .join(this.jsonlLineDelimiter);
  }

  /**
   * JSONL 文字列から有効な非公開ログレコード一覧を解析する。 不正な行は無視して件数をカウントする。
   *
   * @param jsonlText 読み込んだ JSONL テキスト
   */
  parsePrivateLogsFromJsonl(jsonlText: string): {
    records: PrivateLogRecord[];
    invalidLines: number;
  } {
    const lines = jsonlText.split(/\r?\n/);
    const records: PrivateLogRecord[] = [];
    let invalidLines = 0;

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        continue;
      }

      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (typeof parsed !== "object" || parsed === null) {
          invalidLines += 1;
          continue;
        }

        const item = parsed as Record<string, unknown>;
        const rawText = item["text"];
        if (typeof rawText !== "string" || rawText.trim().length === 0) {
          invalidLines += 1;
          continue;
        }

        const rawId = item["id"];
        const id =
          typeof rawId === "string" && rawId.trim().length > 0
            ? rawId.trim()
            : this.idGenerator();
        const rawReason = item["reason"];
        const reason = typeof rawReason === "string" ? rawReason : "";
        const status: "drop" | "manual" =
          item["status"] === "drop" ? "drop" : "manual";
        const rawFileNames = item["fileNames"];
        const fileNames = Array.isArray(rawFileNames)
          ? rawFileNames.filter(
              (name): name is string => typeof name === "string",
            )
          : [];
        const rawCreatedAt = item["createdAt"];
        const createdAt =
          typeof rawCreatedAt === "string" &&
          !Number.isNaN(Date.parse(rawCreatedAt))
            ? rawCreatedAt
            : new Date().toISOString();

        records.push({
          id,
          text: rawText,
          reason,
          status,
          fileNames,
          createdAt,
        });
      } catch {
        invalidLines += 1;
      }
    }

    return { records, invalidLines };
  }

  /**
   * JSONL 文字列を解析し、重複IDを除外して `private_logs` ストアへ取り込む。
   *
   * @param jsonlText 読み込んだ JSONL テキスト
   */
  async importPrivateLogsFromJsonl(
    jsonlText: string,
  ): Promise<ImportPrivateLogsResult> {
    const { records, invalidLines } = this.parsePrivateLogsFromJsonl(jsonlText);
    if (records.length === 0) {
      return {
        importedCount: 0,
        skippedCount: 0,
        invalidLines,
      };
    }

    const existing = await this.loadPrivateLogs();
    const existingIds = new Set(existing.map((item) => item.id));

    const toInsert: PrivateLogRecord[] = [];
    let skippedCount = 0;

    for (const record of records) {
      if (existingIds.has(record.id)) {
        skippedCount += 1;
        continue;
      }
      existingIds.add(record.id);
      toInsert.push(record);
    }

    if (toInsert.length > 0) {
      const db = await this.openDatabase();
      const transaction = db.transaction(STORE_PRIVATE_LOGS, "readwrite");
      const store = transaction.objectStore(STORE_PRIVATE_LOGS);
      for (const record of toInsert) {
        store.put(record);
      }
      await waitForTransaction(transaction);
    }

    return {
      importedCount: toInsert.length,
      skippedCount,
      invalidLines,
    };
  }

  /**
   * 非公開ログ一覧を JSONL ファイルとしてブラウザからダウンロードする。
   *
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
   *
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
      id: this.idGenerator(),
      text: input.text,
      fileNames: [...input.fileNames],
      filterStatus: input.filterStatus,
      filterReason: input.filterReason,
      results: input.results.map(sanitizeTargetPostResult),
      createdAt: new Date().toISOString(),
    };

    store.put(record);
    await waitForTransaction(transaction);
    return record;
  }

  /**
   * `post_history` ストアから投稿履歴を新しい順で読み込む。
   *
   * @param limit 最大取得件数（デフォルト: 50）
   * @returns 投稿履歴レコード配列
   */
  async loadPostHistory(limit = 50): Promise<PostHistoryRecord[]> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_POST_HISTORY, "readonly");
    const store = transaction.objectStore(STORE_POST_HISTORY);

    const records = await waitForRequest<PostHistoryRecord[]>(
      store.getAll() as IDBRequest<PostHistoryRecord[]>,
    );

    return records
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((record) => ({
        ...record,
        results: Array.isArray(record.results)
          ? record.results.map(sanitizeTargetPostResult)
          : [],
      }));
  }

  /** `post_history` ストア内の投稿履歴を全件削除する。 */
  async clearPostHistory(): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_POST_HISTORY, "readwrite");
    const store = transaction.objectStore(STORE_POST_HISTORY);
    store.clear();
    await waitForTransaction(transaction);
  }

  /**
   * 取得した公開NGワード辞書キャッシュを `ng_word_lists` ストアへ保存する。
   *
   * @param record 保存する辞書キャッシュレコード
   */
  async saveNgWordList(record: CachedNgWordList): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_NG_WORD_LISTS, "readwrite");
    const store = transaction.objectStore(STORE_NG_WORD_LISTS);
    store.put({
      id: record.id,
      url: record.url,
      words: [...record.words],
      fetchedAt: record.fetchedAt,
      etag: record.etag,
    });
    await waitForTransaction(transaction);
  }

  /** `ng_word_lists` ストアからキャッシュ済みNGワード辞書を全件読み込む。 */
  async loadNgWordLists(): Promise<CachedNgWordList[]> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_NG_WORD_LISTS, "readonly");
    const store = transaction.objectStore(STORE_NG_WORD_LISTS);
    return waitForRequest<CachedNgWordList[]>(
      store.getAll() as IDBRequest<CachedNgWordList[]>,
    );
  }

  /**
   * 指定IDのNGワード辞書キャッシュを1件読み込む。
   *
   * @param id 購読エントリID
   */
  async loadNgWordList(id: string): Promise<CachedNgWordList | null> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_NG_WORD_LISTS, "readonly");
    const store = transaction.objectStore(STORE_NG_WORD_LISTS);
    const raw = await waitForRequest<CachedNgWordList | undefined>(
      store.get(id) as IDBRequest<CachedNgWordList | undefined>,
    );
    return raw ?? null;
  }

  /**
   * 指定IDのNGワード辞書キャッシュを `ng_word_lists` ストアから削除する。
   *
   * @param id 削除対象の購読エントリID
   */
  async removeNgWordList(id: string): Promise<void> {
    const db = await this.openDatabase();
    const transaction = db.transaction(STORE_NG_WORD_LISTS, "readwrite");
    const store = transaction.objectStore(STORE_NG_WORD_LISTS);
    store.delete(id);
    await waitForTransaction(transaction);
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

        if (!db.objectStoreNames.contains(STORE_NG_WORD_LISTS)) {
          db.createObjectStore(STORE_NG_WORD_LISTS, { keyPath: "id" });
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
}

/** アプリ全体で共有する `StorageService` インスタンス */
export const storageService = new StorageService();
