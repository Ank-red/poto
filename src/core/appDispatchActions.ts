import { prepareMediaBatchForDispatch } from "./appMediaDispatch.ts";
import type { MediaPrepareHost } from "./appMediaDispatch.ts";
import type {
  ConfirmDialogState,
  NoticeBanner,
  RetryDispatchContext,
} from "./appVmTypes.ts";
/** 送信・再送信・画像変換・NGワード／AI判定からの非公開ログ退避フローヘルパー */
import { storageService } from "./storageService.ts";
import { postDispatcherService } from "./targetDispatcher.ts";
import type {
  AppSettings,
  FilterDecision,
  PostTarget,
  StoredFilterStatus,
  TargetPostResult,
} from "./types.ts";

/** 送信パイプライン実行に必要な `AppState` 側の操作インタフェース */
export interface DispatchActionsHost {
  getSettings: () => AppSettings;
  isDispatching: () => boolean;
  isConvertingMedia: () => boolean;
  setDispatching: (active: boolean) => void;
  getLatestResults: () => TargetPostResult[] | null;
  setLatestResults: (results: TargetPostResult[] | null) => void;
  getRetryContext: () => RetryDispatchContext | null;
  setRetryContext: (context: RetryDispatchContext | null) => void;
  getFilterDecision: () => FilterDecision | null;
  clearFilterState: () => void;
  clearPendingSubmission: () => void;
  resetComposerAndDraft: () => Promise<void>;
  refreshPostHistory: () => Promise<void>;
  refreshPrivateLogs: () => Promise<void>;
  setNotice: (banner: NoticeBanner | null) => void;
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void;
  mediaHost: MediaPrepareHost;
}

/** 送信リクエストの入力パラメータ */
export interface DispatchRequestInput {
  text: string;
  files: File[];
  filterStatus: StoredFilterStatus;
  filterReason?: string;
}

/** 枚数上限超過を確認した上で並列送信を実行する */
export function startDispatchWithLimitCheckAction(
  host: DispatchActionsHost,
  request: DispatchRequestInput,
): void {
  const settings = host.getSettings();
  const activeTargets = postDispatcherService.getEnabledTargets(
    settings.targets,
  );
  if (activeTargets.length === 0) {
    host.setNotice({
      tone: "warning",
      text: "有効な投稿先がありません。上部のターゲットバーで投稿先をONにしてください。",
    });
    return;
  }

  const overTargets = postDispatcherService.getOverLimitTargets(
    settings.targets,
    request.files.length,
  );
  if (overTargets.length > 0) {
    const content = postDispatcherService.buildFileLimitConfirmContent(
      overTargets,
      request.files.length,
    );
    host.setConfirmDialog({
      title: content.title,
      message: content.message,
      details: content.details,
      confirmLabel: "上限枚数で投稿する",
      tone: "warning",
      onConfirm: () => {
        host.setConfirmDialog(null);
        void executeDispatchAction(host, request);
      },
    });
    return;
  }

  void executeDispatchAction(host, request);
}

/** 全有効ターゲットへ並列送信（必要に応じて画像変換）を実行する */
async function executeDispatchAction(
  host: DispatchActionsHost,
  request: DispatchRequestInput,
): Promise<void> {
  const { text, files, filterStatus, filterReason } = request;
  if (host.isDispatching() || host.isConvertingMedia()) {
    return;
  }

  host.setNotice(null);

  const settings = host.getSettings();
  const convertSettings = settings.imageConvert;
  const mediaResult = await prepareMediaBatchForDispatch(
    files,
    convertSettings,
    "画像変換をキャンセルしました（投稿は送信されていません）。",
    host.mediaHost,
  );
  if (!mediaResult.ok) {
    return;
  }

  host.setDispatching(true);

  try {
    const results = mediaResult.prepared
      ? await postDispatcherService.dispatchPrepared(settings.targets, {
          text,
          preparedItems: mediaResult.prepared,
          convertSettings,
        })
      : await postDispatcherService.dispatch(settings.targets, {
          text,
          files,
        });
    host.setLatestResults(results);

    await storageService.savePostHistory({
      text,
      fileNames: files.map((file) => file.name),
      filterStatus,
      filterReason,
      results,
    });
    await host.refreshPostHistory();

    const succeededCount = results.filter((item) => item.ok).length;
    const failedTargetIds = results
      .filter((item) => !item.ok)
      .map((item) => item.targetId);
    const failedCount = failedTargetIds.length;

    if (failedCount === 0 && succeededCount > 0) {
      host.setRetryContext(null);
      await host.resetComposerAndDraft();
      host.clearPendingSubmission();
      host.clearFilterState();

      host.setNotice({
        tone: "success",
        text: `${succeededCount} 件の投稿先へ送信しました。`,
      });
    } else if (succeededCount > 0 && failedCount > 0) {
      // 一部失敗時は下書きと添付原本を保護し、失敗ターゲットのみ再送信できるようにする
      host.setRetryContext({
        text,
        files: [...files],
        failedTargetIds,
        filterStatus,
        filterReason,
      });
      host.clearPendingSubmission();
      host.clearFilterState();
      host.setNotice({
        tone: "warning",
        text: `${succeededCount} 件成功・${failedCount} 件失敗しました。下書きは保持されており、下の「再送信」から失敗分だけやり直せます。`,
      });
    } else {
      host.setRetryContext({
        text,
        files: [...files],
        failedTargetIds,
        filterStatus,
        filterReason,
      });
      host.setNotice({
        tone: "warning",
        text: "すべての投稿先への送信に失敗しました。下書きはそのまま保持されています。",
      });
    }
  } catch (error: unknown) {
    host.setNotice({
      tone: "warning",
      text:
        error instanceof Error
          ? error.message
          : "投稿ディスパッチ中に予期しないエラーが発生しました。",
    });
  } finally {
    host.setDispatching(false);
  }
}

/** 一部失敗した投稿先のみを対象に再送信を実行する */
export async function retryFailedTargetsAction(
  host: DispatchActionsHost,
): Promise<void> {
  const context = host.getRetryContext();
  if (host.isDispatching() || !context) {
    return;
  }

  const settings = host.getSettings();
  const retryTargets: PostTarget[] = context.failedTargetIds
    .map((id) => settings.targets.find((target) => target.id === id))
    .filter((target): target is PostTarget => Boolean(target));

  if (retryTargets.length === 0) {
    host.setRetryContext(null);
    host.setNotice({
      tone: "warning",
      text: "再送信対象の投稿先が見つかりませんでした（設定から削除された可能性があります）。",
    });
    return;
  }

  host.setNotice(null);

  const convertSettings = settings.imageConvert;
  const mediaResult = await prepareMediaBatchForDispatch(
    context.files,
    convertSettings,
    "画像変換をキャンセルしました（再送信は行われていません）。",
    host.mediaHost,
  );
  if (!mediaResult.ok) {
    return;
  }

  host.setDispatching(true);

  try {
    const retryResults = mediaResult.prepared
      ? await postDispatcherService.dispatchSelectedPrepared(retryTargets, {
          text: context.text,
          preparedItems: mediaResult.prepared,
          convertSettings,
        })
      : await postDispatcherService.dispatchSelected(retryTargets, {
          text: context.text,
          files: context.files,
        });

    const retryMap = new Map(
      retryResults.map((result) => [result.targetId, result]),
    );
    const existingResults = host.getLatestResults();
    const mergedResults = existingResults
      ? existingResults.map((item) => retryMap.get(item.targetId) ?? item)
      : retryResults;
    host.setLatestResults(mergedResults);

    await storageService.savePostHistory({
      text: context.text,
      fileNames: context.files.map((file) => file.name),
      filterStatus: context.filterStatus,
      filterReason: context.filterReason,
      results: retryResults,
    });
    await host.refreshPostHistory();

    const stillFailedIds = mergedResults
      .filter((item) => !item.ok)
      .map((item) => item.targetId);

    if (stillFailedIds.length === 0) {
      host.setRetryContext(null);
      await host.resetComposerAndDraft();
      host.clearPendingSubmission();
      host.clearFilterState();
      host.setNotice({
        tone: "success",
        text: "失敗していた投稿先への再送信がすべて完了しました。",
      });
    } else {
      host.setRetryContext({
        ...context,
        failedTargetIds: stillFailedIds,
      });
      const retriedOkCount = retryResults.filter((item) => item.ok).length;
      host.setNotice({
        tone: "warning",
        text:
          retriedOkCount > 0
            ? `${retriedOkCount} 件の再送信に成功しましたが、残り ${stillFailedIds.length} 件が失敗しています。下書きは保持されています。`
            : `${stillFailedIds.length} 件の再送信に失敗しました。下書きはそのまま保持されています。`,
      });
    }
  } catch (error: unknown) {
    host.setNotice({
      tone: "warning",
      text:
        error instanceof Error
          ? error.message
          : "再送信中に予期しないエラーが発生しました。",
    });
  } finally {
    host.setDispatching(false);
  }
}

/** 退避対象文面を `private_logs` ストアへ保存し、下書きをリセットする */
export async function savePrivateLogAndResetAction(
  host: DispatchActionsHost,
  params: {
    text: string;
    reason: string;
    status: "drop" | "manual";
    fileNames: string[];
    successMessage: string;
    afterSuccess?: () => void;
  },
): Promise<void> {
  try {
    await storageService.savePrivateLog({
      text: params.text,
      reason: params.reason,
      status: params.status,
      fileNames: params.fileNames,
    });

    await host.refreshPrivateLogs();
    await host.resetComposerAndDraft();

    host.clearPendingSubmission();
    host.setRetryContext(null);
    params.afterSuccess?.();
    host.setNotice({
      tone: "info",
      text: params.successMessage,
    });
  } catch (error: unknown) {
    host.setNotice({
      tone: "warning",
      text:
        error instanceof Error
          ? `非公開ログの保存に失敗しました: ${error.message}`
          : "非公開ログの保存に失敗しました。",
    });
  }
}
