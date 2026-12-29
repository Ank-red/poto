import type { NoticeBanner } from "./appVmTypes.ts";
/** 送信・再送信パイプライン共通の画像変換バッチ実行ヘルパー */
import {
  imageConverterService,
  isImageConvertAbortError,
} from "./mediaConverter.ts";
import type { ImageConvertProgress, PreparedMediaItem } from "./mediaTypes.ts";
import type { ImageConvertSettings } from "./types.ts";

/** 画像変換の状態更新コールバック群 */
export interface MediaPrepareHost {
  setConverting: (active: boolean) => void;
  setProgress: (progress: ImageConvertProgress | null) => void;
  setAbortController: (controller: AbortController | null) => void;
  setNotice: (banner: NoticeBanner | null) => void;
}

/**
 * 添付ファイルの変換が必要な場合のみ Web Worker + WASM バッチ変換を実行する。 キャンセルまたは失敗時は通知バナーを表示し `{
 * abortedOrFailed: true }` を返す。
 */
export async function prepareMediaBatchForDispatch(
  files: File[],
  convertSettings: ImageConvertSettings,
  cancelMessage: string,
  host: MediaPrepareHost,
): Promise<{ ok: true; prepared: PreparedMediaItem[] | null } | { ok: false }> {
  const firstFile = files[0];
  if (!firstFile || convertSettings.format === "none") {
    return { ok: true, prepared: null };
  }

  host.setConverting(true);
  host.setProgress({
    currentIndex: 1,
    totalCount: files.length,
    fileName: firstFile.name,
    percent: 0,
  });
  const controller = new AbortController();
  host.setAbortController(controller);

  try {
    const prepared = await imageConverterService.prepareBatch(
      files,
      convertSettings,
      {
        onProgress: (progress) => {
          host.setProgress(progress);
        },
        signal: controller.signal,
      },
    );
    return { ok: true, prepared };
  } catch (error: unknown) {
    if (isImageConvertAbortError(error)) {
      host.setNotice({
        tone: "info",
        text: cancelMessage,
      });
    } else {
      host.setNotice({
        tone: "warning",
        text:
          error instanceof Error
            ? `画像変換に失敗しました: ${error.message}`
            : "画像変換中にエラーが発生しました。",
      });
    }
    return { ok: false };
  } finally {
    host.setAbortController(null);
    host.setConverting(false);
    host.setProgress(null);
  }
}
