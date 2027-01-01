import { imageConverterService } from "./mediaConverter.ts";
import type { ImageConverterService } from "./mediaConverter.ts";
import type { PreparedMediaItem } from "./mediaTypes.ts";
import { mastodonTargetService } from "./targetMastodon.ts";
import { misskeyTargetService } from "./targetMisskey.ts";
import { xTargetService } from "./targetX.ts";
import type {
  FileLimitConfirmContent,
  ImageConvertSettings,
  PostPayload,
  PostTarget,
  TargetAdapter,
  TargetPostResult,
  TargetType,
} from "./types.ts";

/**
 * 複数SNSターゲットへの枚数上限チェックおよび並列投稿を統括するサービスクラス。 `Promise.allSettled`
 * を使用し、片方の失敗が他方の結果表示を潰さないことを保証する。
 */
export class PostDispatcherService {
  private readonly adapters: Record<TargetType, TargetAdapter>;
  private readonly converter: ImageConverterService;
  private readonly singleLimitTitle = "添付枚数の上限を超えています";
  private readonly multiLimitTitle = "複数の投稿先で添付上限を超えています";

  constructor(
    adapters?: Partial<Record<TargetType, TargetAdapter>>,
    converter?: ImageConverterService,
  ) {
    this.adapters = {
      misskey: adapters?.misskey ?? misskeyTargetService,
      mastodon: adapters?.mastodon ?? mastodonTargetService,
      x: adapters?.x ?? xTargetService,
    };
    this.converter = converter ?? imageConverterService;
  }

  /**
   * 有効（`enabled: true`）な投稿先ターゲットのみを抽出する。
   *
   * @param targets 全投稿先リスト
   */
  getEnabledTargets(targets: PostTarget[]): PostTarget[] {
    return targets.filter(
      (target) => target.enabled && Boolean(this.adapters[target.type]),
    );
  }

  /**
   * 添付ファイル数が上限（`maxFiles`）を超えている有効ターゲット一覧を返す。
   *
   * @param targets 全投稿先リスト
   * @param fileCount 現在の添付ファイル件数
   */
  getOverLimitTargets(targets: PostTarget[], fileCount: number): PostTarget[] {
    return this.getEnabledTargets(targets).filter(
      (target) => fileCount > target.maxFiles,
    );
  }

  /**
   * 枚数上限超過時の確認ダイアログ向け文言とターゲット別内訳を構築する。
   *
   * @param overLimitTargets 上限超過しているターゲット一覧
   * @param attachedCount 現在の添付ファイル件数
   */
  buildFileLimitConfirmContent(
    overLimitTargets: PostTarget[],
    attachedCount: number,
  ): FileLimitConfirmContent {
    if (overLimitTargets.length === 1) {
      const target = overLimitTargets[0]!;
      return {
        title: this.singleLimitTitle,
        message: `「${target.name}」は画像上限（${target.maxFiles}枚）を超えています。先頭 ${target.maxFiles} 枚だけ添付して投稿しますか？`,
        details: [
          `現在の添付数: ${attachedCount}枚 → 送信対象: 先頭 ${target.maxFiles}枚`,
        ],
      };
    }

    return {
      title: this.multiLimitTitle,
      message:
        "選択中の複数ターゲットが画像上限を超えています。それぞれの先頭上限枚数だけ添付して投稿しますか？",
      details: overLimitTargets.map(
        (target) =>
          `${target.name}: ${attachedCount}枚 → 先頭 ${target.maxFiles}枚に制限`,
      ),
    };
  }

  /**
   * 有効な全ターゲットへ上限枚数切り詰め（`files.slice(0, target.maxFiles)`）を適用して並列投稿する。
   *
   * @param targets 全投稿先リスト
   * @param payload 投稿本文および添付ファイル一覧
   * @returns 全有効ターゲット分の成否・URL・エラー詳細配列
   */
  async dispatch(
    targets: PostTarget[],
    payload: PostPayload,
  ): Promise<TargetPostResult[]> {
    const enabledTargets = this.getEnabledTargets(targets);
    return this.dispatchSelected(enabledTargets, payload);
  }

  /**
   * 指定されたターゲット配列（失敗ターゲットの再送信等）へ並列投稿する。
   *
   * @param selectedTargets 送信対象のターゲット一覧
   * @param payload 投稿本文および添付ファイル一覧
   * @returns 指定ターゲット分の成否・URL・エラー詳細配列
   */
  async dispatchSelected(
    selectedTargets: PostTarget[],
    payload: PostPayload,
  ): Promise<TargetPostResult[]> {
    if (selectedTargets.length === 0) {
      return [];
    }

    const settled = await Promise.allSettled(
      selectedTargets.map(async (target) => {
        const adapter = this.adapters[target.type];
        const filesForTarget = payload.files.slice(0, target.maxFiles);
        const result = await adapter.post(target, {
          text: payload.text,
          files: filesForTarget,
        });

        if (payload.files.length > target.maxFiles) {
          return {
            ...result,
            truncatedFromCount: payload.files.length,
          };
        }

        return result;
      }),
    );

    return settled.map((entry, index): TargetPostResult => {
      const target = selectedTargets[index]!;

      if (entry.status === "fulfilled") {
        return entry.value;
      }

      return {
        targetId: target.id,
        targetName: target.name,
        targetType: target.type,
        ok: false,
        uploadedFileCount: 0,
        truncatedFromCount:
          payload.files.length > target.maxFiles
            ? payload.files.length
            : undefined,
        error:
          entry.reason instanceof Error
            ? entry.reason.message
            : "投稿処理中に予期しないエラーが発生しました。",
      };
    });
  }

  /**
   * 事前エンコード済みメディア（`PreparedMediaItem[]`）を複数 SNS ターゲット間で再利用し、
   * 送信直前にターゲット別の出力ファイル名 `{sns}_{YYYYMMDD_HHmmss}.{ext}` のみ差し替えて並列投稿する。
   *
   * @param selectedTargets 送信対象のターゲット一覧
   * @param text 投稿本文
   * @param preparedItems 1回だけ WASM エンコード済みのメディア配列
   * @param convertSettings 画像変換設定
   * @param timestamp ファイル名に付与する基準日時
   */
  async dispatchSelectedPrepared(
    selectedTargets: PostTarget[],
    payload: {
      text: string;
      preparedItems: readonly PreparedMediaItem[];
      convertSettings: ImageConvertSettings;
      timestamp?: Date;
    },
  ): Promise<TargetPostResult[]> {
    const { text, preparedItems, convertSettings } = payload;
    const timestamp = payload.timestamp ?? new Date();
    if (selectedTargets.length === 0) {
      return [];
    }

    const fallbackCache = new Map<
      PreparedMediaItem,
      { blob: Blob; mimeType: string; extension: string }
    >();

    const settled = await Promise.allSettled(
      selectedTargets.map(async (target) => {
        const adapter = this.adapters[target.type];
        const filesForTarget = await this.converter.materializeFilesForTarget(
          preparedItems,
          target,
          convertSettings,
          { timestamp, fallbackCache },
        );
        const result = await adapter.post(target, {
          text,
          files: filesForTarget,
        });

        if (preparedItems.length > target.maxFiles) {
          return {
            ...result,
            truncatedFromCount: preparedItems.length,
          };
        }

        return result;
      }),
    );

    return settled.map((entry, index): TargetPostResult => {
      const target = selectedTargets[index]!;

      if (entry.status === "fulfilled") {
        return entry.value;
      }

      return {
        targetId: target.id,
        targetName: target.name,
        targetType: target.type,
        ok: false,
        uploadedFileCount: 0,
        truncatedFromCount:
          preparedItems.length > target.maxFiles
            ? preparedItems.length
            : undefined,
        error:
          entry.reason instanceof Error
            ? entry.reason.message
            : "投稿処理中に予期しないエラーが発生しました。",
      };
    });
  }

  /** 有効な全ターゲットへ事前エンコード済みメディアを共有して並列投稿する。 */
  async dispatchPrepared(
    targets: PostTarget[],
    payload: {
      text: string;
      preparedItems: readonly PreparedMediaItem[];
      convertSettings: ImageConvertSettings;
      timestamp?: Date;
    },
  ): Promise<TargetPostResult[]> {
    const enabledTargets = this.getEnabledTargets(targets);
    return this.dispatchSelectedPrepared(enabledTargets, payload);
  }
}

/** アプリ全体で共有する `PostDispatcherService` インスタンス */
export const postDispatcherService = new PostDispatcherService();
