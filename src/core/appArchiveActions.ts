import type { ConfirmDialogState, NoticeBanner } from "./appVmTypes.ts";
/** 非公開ログ・投稿履歴のコピー・JSONL インポート/エクスポート・削除・Undo アクションヘルパー */
import { storageService } from "./storageService.ts";
import type { PostHistoryRecord, PrivateLogRecord } from "./types.ts";

/** ログ・履歴操作に必要な `AppState` 側の操作インタフェース */
export interface ArchiveActionsHost {
  getPrivateLogs: () => PrivateLogRecord[];
  getPostHistory: () => PostHistoryRecord[];
  refreshPrivateLogs: () => Promise<void>;
  refreshPostHistory: () => Promise<void>;
  setShowAllHistory: (value: boolean) => void;
  setNotice: (banner: NoticeBanner | null) => void;
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void;
  setCopiedLogId: (id: string | null) => void;
  setCopiedHistoryId: (id: string | null) => void;
}

/** クリップボードコピー時のフィードバック制御ハンドル */
export interface CopyFeedbackHandle {
  onSetId: (next: string | null) => void;
  timerRef: { current: ReturnType<typeof setTimeout> | null };
  getCurrentId: () => string | null;
}

/** 指定テキストをクリップボードへコピーし、一定時間フィードバック状態を維持する。 */
export async function copyTextWithFeedback(
  text: string,
  id: string,
  feedback: CopyFeedbackHandle,
): Promise<void> {
  const { onSetId, timerRef, getCurrentId } = feedback;
  if (!text || typeof navigator === "undefined" || !navigator.clipboard) {
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    onSetId(id);
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      if (getCurrentId() === id) {
        onSetId(null);
      }
      timerRef.current = null;
    }, 1600);
  } catch {
    // クリップボード権限拒否時はUI操作を妨げず無視する
  }
}

/** 投稿履歴の全件削除確認ダイアログを表示する */
export function requestClearPostHistoryAction(host: ArchiveActionsHost): void {
  const count = host.getPostHistory().length;
  host.setConfirmDialog({
    title: "投稿履歴をすべて削除しますか？",
    message: `保存されている ${count} 件の投稿履歴を削除します（SNS上に投稿済みの内容は消えません）。`,
    details: [],
    confirmLabel: "履歴を削除する",
    tone: "danger",
    onConfirm: () => {
      host.setConfirmDialog(null);
      void (async () => {
        try {
          await storageService.clearPostHistory();
          await host.refreshPostHistory();
          host.setShowAllHistory(false);
          host.setNotice({
            tone: "info",
            text: "投稿履歴をすべて削除しました。",
          });
        } catch (error: unknown) {
          host.setNotice({
            tone: "warning",
            text:
              error instanceof Error
                ? `投稿履歴の削除に失敗しました: ${error.message}`
                : "投稿履歴の削除に失敗しました。",
          });
        }
      })();
    },
  });
}

/** JSONL ファイルから非公開ログを重複スキップ付きで取り込む */
export async function importPrivateLogsAction(
  file: File,
  host: ArchiveActionsHost,
): Promise<void> {
  try {
    const content = await file.text();
    const result = await storageService.importPrivateLogsFromJsonl(content);
    await host.refreshPrivateLogs();

    if (result.importedCount === 0 && result.skippedCount === 0) {
      host.setNotice({
        tone: "warning",
        text:
          result.invalidLines > 0
            ? `取り込める有効なログが見つかりませんでした（形式不正 ${result.invalidLines} 行）。`
            : "ファイル内に取り込める非公開ログがありませんでした。",
      });
      return;
    }

    const details: string[] = [`${result.importedCount} 件を取り込み`];
    if (result.skippedCount > 0) {
      details.push(`重複 ${result.skippedCount} 件スキップ`);
    }
    if (result.invalidLines > 0) {
      details.push(`形式不正 ${result.invalidLines} 行無視`);
    }
    host.setNotice({
      tone: "success",
      text: `JSONL インポート完了（${details.join("・")}）。`,
    });
  } catch (error: unknown) {
    host.setNotice({
      tone: "warning",
      text:
        error instanceof Error
          ? `JSONL インポートに失敗しました: ${error.message}`
          : "JSONL ファイルの読み込みに失敗しました。",
    });
  }
}

/** 非公開ログを 1 件削除し、通知バナーから「元に戻す」操作を提供する */
export async function removePrivateLogAction(
  id: string,
  host: ArchiveActionsHost,
): Promise<void> {
  const target = host.getPrivateLogs().find((item) => item.id === id);
  if (!target) {
    return;
  }

  const backup: PrivateLogRecord = {
    ...target,
    fileNames: [...target.fileNames],
  };

  try {
    await storageService.removePrivateLog(id);
    await host.refreshPrivateLogs();
    host.setNotice({
      tone: "info",
      text: "非公開ログを 1 件削除しました。",
      actionLabel: "元に戻す",
      onAction: () => {
        host.setNotice(null);
        void (async () => {
          try {
            await storageService.restorePrivateLog(backup);
            await host.refreshPrivateLogs();
            host.setNotice({
              tone: "success",
              text: "削除した非公開ログを元に戻しました。",
            });
          } catch {
            host.setNotice({
              tone: "warning",
              text: "非公開ログの復元に失敗しました。",
            });
          }
        })();
      },
    });
  } catch (error: unknown) {
    host.setNotice({
      tone: "warning",
      text:
        error instanceof Error
          ? `非公開ログの削除に失敗しました: ${error.message}`
          : "非公開ログの削除に失敗しました。",
    });
  }
}

/** 非公開ログの全件削除確認ダイアログを表示する */
export function requestClearPrivateLogsAction(host: ArchiveActionsHost): void {
  const count = host.getPrivateLogs().length;
  host.setConfirmDialog({
    title: "非公開ログをすべて削除しますか？",
    message: `保存されている ${count} 件の非公開ログを削除します。必要に応じて先に JSONL エクスポートを行ってください。`,
    details: [],
    confirmLabel: "すべて削除する",
    tone: "danger",
    onConfirm: () => {
      host.setConfirmDialog(null);
      void (async () => {
        try {
          await storageService.clearPrivateLogs();
          await host.refreshPrivateLogs();
          host.setNotice({
            tone: "info",
            text: "非公開ログをすべて削除しました。",
          });
        } catch (error: unknown) {
          host.setNotice({
            tone: "warning",
            text:
              error instanceof Error
                ? `非公開ログの削除に失敗しました: ${error.message}`
                : "非公開ログの削除に失敗しました。",
          });
        }
      })();
    },
  });
}
