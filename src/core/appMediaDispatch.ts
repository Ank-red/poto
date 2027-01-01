/** 送信・再送信パイプライン共通の画像変換および Exif ファイル名準備バッチ実行モジュール */
import type { NoticeBanner } from "./appVmTypes.ts";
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
 * 添付ファイルの WASM 変換または Exif ファイル名テンプレート展開を実行する。 無変換かつ元ファイル名維持モード（既定）の場合は
 * `prepared: null` を返して原本 `File` をそのまま送信する。
 */
export async function prepareMediaBatchForDispatch(
  files: File[],
  convertSettings: ImageConvertSettings,
  cancelMessage: string,
  host: MediaPrepareHost,
): Promise<{ ok: true; prepared: PreparedMediaItem[] | null } | { ok: false }> {
  const firstFile = files[0];
  if (!firstFile) {
    return { ok: true, prepared: null };
  }

  const showConvertingOverlay = convertSettings.format !== "none";
  if (showConvertingOverlay) {
    host.setConverting(true);
    host.setProgress({
      currentIndex: 1,
      totalCount: files.length,
      fileName: firstFile.name,
      percent: 0,
    });
  }
  const controller = new AbortController();
  host.setAbortController(controller);

  try {
    const prepared = await imageConverterService.prepareBatch(
      files,
      convertSettings,
      {
        onProgress: showConvertingOverlay
          ? (progress) => {
              host.setProgress(progress);
            }
          : undefined,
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
            ? `メディア準備に失敗しました: ${error.message}`
            : "メディア準備中にエラーが発生しました。",
      });
    }
    return { ok: false };
  } finally {
    host.setAbortController(null);
    if (showConvertingOverlay) {
      host.setConverting(false);
      host.setProgress(null);
    }
  }
}
