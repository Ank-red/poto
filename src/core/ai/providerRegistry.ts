import type { FilterDecision } from "../types";
import { browserAiFilterProvider } from "./providers/browserAiProvider";
import { geminiFilterProvider } from "./providers/geminiProvider";
import { localGemmaFilterProvider } from "./providers/localGemmaProvider";
import type {
  AiEvaluateRequest,
  AiFilterProvider,
  AiProviderAvailability,
  AiProviderId,
} from "./types";

/** AI フィルタを無効化するダミープロバイダ */
class NoneFilterProvider implements AiFilterProvider {
  readonly id = "none" as const;
  readonly label = "AI フィルタを使わない";
  readonly description =
    "AI による文面チェックをスキップし、そのまま送信します（ローカル NG ワード辞書は独立して動作します）。";

  async checkAvailability(): Promise<AiProviderAvailability> {
    return {
      status: "available",
      ready: true,
      reason: "AI 判定なしで投稿します。",
    };
  }

  async evaluate(_request: AiEvaluateRequest): Promise<FilterDecision> {
    return {
      status: "pass",
      reason: "AI フィルタが無効のためそのまま通過しました。",
    };
  }
}

export const noneFilterProvider = new NoneFilterProvider();

/** UI 表示・推奨順の標準プロバイダ並び順 */
export const AI_PROVIDER_ORDER: readonly AiProviderId[] = [
  "browser-builtin",
  "gemini",
  "local-gemma",
  "none",
];

/**
 * 複数の AI フィルタプロバイダを統一インターフェースで管理するレジストリクラス。
 */
export class AiProviderRegistry {
  private readonly providers: Record<AiProviderId, AiFilterProvider>;

  constructor(overrides?: Partial<Record<AiProviderId, AiFilterProvider>>) {
    this.providers = {
      "browser-builtin":
        overrides?.["browser-builtin"] ?? browserAiFilterProvider,
      gemini: overrides?.gemini ?? geminiFilterProvider,
      "local-gemma": overrides?.["local-gemma"] ?? localGemmaFilterProvider,
      none: overrides?.none ?? noneFilterProvider,
    };
  }

  /** 指定IDのプロバイダを取得する */
  get(id: AiProviderId): AiFilterProvider {
    return this.providers[id] ?? this.providers.gemini;
  }

  /** 標準優先順で全プロバイダ一覧を返す */
  list(): AiFilterProvider[] {
    return AI_PROVIDER_ORDER.map((id) => this.providers[id]);
  }

  /** 全プロバイダの利用可否を並列チェックしてマップで返す（単一プロバイダ例外時は unavailable に隔離） */
  async checkAllAvailability(): Promise<
    Record<AiProviderId, AiProviderAvailability>
  > {
    const entries = await Promise.all(
      AI_PROVIDER_ORDER.map(async (id) => {
        try {
          const availability = await this.providers[id].checkAvailability();
          return [id, availability] as const;
        } catch (error: unknown) {
          const fallback: AiProviderAvailability = {
            status: "unavailable",
            ready: false,
            reason:
              error instanceof Error
                ? `利用可否の確認に失敗しました: ${error.message}`
                : "利用可否の確認中に予期しないエラーが発生しました。",
          };
          return [id, fallback] as const;
        }
      }),
    );

    return Object.fromEntries(entries) as Record<
      AiProviderId,
      AiProviderAvailability
    >;
  }

  /**
   * 現在の端末の可用性マップからデフォルト推奨プロバイダを決定する。
   * ブラウザ組み込み AI が利用可能またはダウンロード可能な環境では最優先推奨とする。
   */
  resolveRecommendedProvider(
    availabilities: Readonly<Record<AiProviderId, AiProviderAvailability>>,
  ): AiProviderId {
    const browserStatus = availabilities["browser-builtin"]?.status;
    if (
      browserStatus === "available" ||
      browserStatus === "downloadable" ||
      browserStatus === "downloading"
    ) {
      return "browser-builtin";
    }
    return "gemini";
  }

  /** 全プロバイダが保持するリソース（Worker 等）を解放する */
  disposeAll(): void {
    for (const id of AI_PROVIDER_ORDER) {
      this.providers[id].dispose?.();
    }
  }
}

/** アプリ全体で共有する `AiProviderRegistry` インスタンス */
export const aiProviderRegistry = new AiProviderRegistry();
