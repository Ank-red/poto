import type { FilterDecision } from "../../types";
import {
  buildFilterSystemPrompt,
  buildFilterUserPrompt,
  parseFilterDecisionJson,
} from "../promptBuilder";
import type {
  AiEvaluateRequest,
  AiFilterProvider,
  AiPrepareProgress,
  AiProviderAvailability,
} from "../types";

/** ローカル LLM で使用する Gemma 4 E2B ONNX モデルID */
export const LOCAL_GEMMA_MODEL_ID = "onnx-community/gemma-4-E2B-it-ONNX";

/** サプライチェーン保護のためピン留めする Hugging Face コミットリビジョン */
export const LOCAL_GEMMA_MODEL_REVISION =
  "6f21c99d7e18237f8d2ce92aadfdbfeba877f63a";

/** Gemma 4 E2B (q4f16) の WebGPU 実行に必要な最小バッファ上限（256 MiB） */
export const MIN_LOCAL_GEMMA_BUFFER_BYTES = 256 * 1024 * 1024;

/** ローカル LLM 実行に必要な最小端末メモリ（GB） */
export const MIN_LOCAL_GEMMA_DEVICE_MEMORY_GB = 4;

/** 推定ダウンロードサイズ（MB・UI案内用） */
export const LOCAL_GEMMA_ESTIMATED_SIZE_MB = 1800;

const LOCAL_GEMMA_READY_STORAGE_KEY = "poto:ai:local-gemma:downloaded:v1";

/** WebGPU アダプタの最小インターフェース（テスト用モック注入互換） */
export interface WebGpuAdapterLike {
  limits?: {
    maxBufferSize?: number;
  };
}

/** 端末スペック・WebGPU 機能検出の入力環境（テスト用モック注入互換） */
export interface LocalGemmaCapabilityEnv {
  hasGpu: boolean;
  requestAdapter?: () => Promise<WebGpuAdapterLike | null>;
  deviceMemory?: number;
  userAgent: string;
  isMobileHint?: boolean;
  hasWorker: boolean;
}

/** WebGPU / 端末スペック機能検出の結果 */
export interface LocalGemmaCapabilityResult {
  /** 実行要件を満たしているか */
  supported: boolean;
  /** 非対応時の明確な理由（対応時は undefined） */
  reason?: string;
}

const MOBILE_UA_PATTERN = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry/i;

function readRuntimeCapabilityEnv(): LocalGemmaCapabilityEnv {
  if (typeof navigator === "undefined") {
    return {
      hasGpu: false,
      userAgent: "",
      hasWorker: typeof Worker !== "undefined",
    };
  }

  const nav = navigator as Navigator & {
    gpu?: { requestAdapter?: () => Promise<WebGpuAdapterLike | null> };
    deviceMemory?: number;
    userAgentData?: { mobile?: boolean };
  };

  const gpu = nav.gpu;
  return {
    hasGpu: "gpu" in nav && Boolean(gpu),
    requestAdapter:
      gpu && typeof gpu.requestAdapter === "function"
        ? () => gpu.requestAdapter!()
        : undefined,
    deviceMemory:
      typeof nav.deviceMemory === "number" ? nav.deviceMemory : undefined,
    userAgent: nav.userAgent ?? "",
    isMobileHint:
      typeof nav.userAgentData?.mobile === "boolean"
        ? nav.userAgentData.mobile
        : undefined,
    hasWorker: typeof Worker !== "undefined",
  };
}

/**
 * 現在の端末がローカル LLM (Gemma 4 E2B WebGPU) の実行要件を満たしているか厳格に判定する。
 * 非対応端末（モバイル・WebGPU非対応・アダプタ取得不可・VRAM/バッファ不足・メモリ4GB未満）を
 * 明確に切り捨てて非対応理由を返す。
 * @param env 検査対象環境（省略時はブラウザランタイムから取得）
 */
export async function checkLocalGemmaCapability(
  env: LocalGemmaCapabilityEnv = readRuntimeCapabilityEnv(),
): Promise<LocalGemmaCapabilityResult> {
  if (env.isMobileHint === true || MOBILE_UA_PATTERN.test(env.userAgent)) {
    return {
      supported: false,
      reason:
        "モバイル端末ではローカル LLM（Gemma 4 E2B / 約1.8GB）のメモリ要件を満たせないため非対応です。",
    };
  }

  if (!env.hasWorker) {
    return {
      supported: false,
      reason: "この環境では Web Worker が利用できないため非対応です。",
    };
  }

  if (
    typeof env.deviceMemory === "number" &&
    env.deviceMemory < MIN_LOCAL_GEMMA_DEVICE_MEMORY_GB
  ) {
    return {
      supported: false,
      reason: `端末メモリが不足しています（検出: ${env.deviceMemory}GB / 必要: ${MIN_LOCAL_GEMMA_DEVICE_MEMORY_GB}GB以上）。`,
    };
  }

  if (!env.hasGpu || typeof env.requestAdapter !== "function") {
    return {
      supported: false,
      reason:
        "このブラウザは WebGPU に対応していないため、ローカル LLM を実行できません。",
    };
  }

  let adapter: WebGpuAdapterLike | null;
  try {
    adapter = await env.requestAdapter();
  } catch {
    return {
      supported: false,
      reason: "WebGPU アダプタの初期化に失敗しました。",
    };
  }

  if (!adapter) {
    return {
      supported: false,
      reason:
        "利用可能な WebGPU GPU アダプタが見つかりませんでした（ハードウェアアクセラレーション無効等）。",
    };
  }

  const maxBufferSize = adapter.limits?.maxBufferSize;
  if (
    typeof maxBufferSize === "number" &&
    maxBufferSize < MIN_LOCAL_GEMMA_BUFFER_BYTES
  ) {
    const detectedMb = Math.floor(maxBufferSize / (1024 * 1024));
    const requiredMb = Math.floor(MIN_LOCAL_GEMMA_BUFFER_BYTES / (1024 * 1024));
    return {
      supported: false,
      reason: `GPU の最大バッファ容量が不足しています（検出: ${detectedMb}MB / 必要: ${requiredMb}MB以上）。`,
    };
  }

  return { supported: true };
}

type WorkerOutboundMessage =
  | {
      type: "progress";
      requestId: string;
      progress: number;
      statusText: string;
      loaded?: number;
      total?: number;
      file?: string;
    }
  | { type: "ready"; requestId: string }
  | { type: "result"; requestId: string; text: string }
  | { type: "disposed"; requestId: string }
  | {
      type: "error";
      requestId: string;
      message: string;
      cacheMissing?: boolean;
    };

function readDownloadedFlag(): boolean {
  if (typeof localStorage === "undefined") {
    return false;
  }
  try {
    return localStorage.getItem(LOCAL_GEMMA_READY_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeDownloadedFlag(ready: boolean): void {
  if (typeof localStorage === "undefined") {
    return;
  }
  try {
    if (ready) {
      localStorage.setItem(LOCAL_GEMMA_READY_STORAGE_KEY, "1");
    } else {
      localStorage.removeItem(LOCAL_GEMMA_READY_STORAGE_KEY);
    }
  } catch {
    // Private Browsing / QuotaExceeded 時はメモリ上の状態のみで継続する
  }
}

/**
 * `@huggingface/transformers` + WebGPU を Web Worker 内で動的ロードし、
 * `onnx-community/gemma-4-E2B-it-ONNX` (`q4f16`) で完全ローカル判定するオプションプロバイダ。
 * デフォルトではモデルをダウンロードせず、ユーザーの明示操作で取得する。
 */
export class LocalGemmaFilterProvider implements AiFilterProvider {
  readonly id = "local-gemma" as const;
  readonly label = "ローカル LLM（Gemma 4 E2B・WebGPU オプション）";
  readonly description =
    "完全オフラインで端末の GPU（WebGPU）上で推論します。約1.8GBのモデルを手動ダウンロードする上級者向けオプションです。";

  private worker: Worker | null = null;
  private isLoadedInWorker = false;
  private isPreparing = false;
  private readonly pendingRejectors = new Set<(error: Error) => void>();
  private readonly capabilityChecker: () => Promise<LocalGemmaCapabilityResult>;
  private readonly workerFactory?: () => Worker;

  constructor(
    capabilityChecker?: () => Promise<LocalGemmaCapabilityResult>,
    workerFactory?: () => Worker,
  ) {
    this.capabilityChecker =
      capabilityChecker ?? (() => checkLocalGemmaCapability());
    this.workerFactory = workerFactory;
  }

  /** モデルが一度ダウンロード完了済みか（または現セッションでロード済みか）を返す */
  isModelDownloaded(): boolean {
    return this.isLoadedInWorker || readDownloadedFlag();
  }

  async checkAvailability(): Promise<AiProviderAvailability> {
    const capability = await this.capabilityChecker();
    if (!capability.supported) {
      return {
        status: "unavailable",
        ready: false,
        modelLabel: "Gemma 4 E2B (WebGPU)",
        estimatedSizeMb: LOCAL_GEMMA_ESTIMATED_SIZE_MB,
        reason: capability.reason,
      };
    }

    if (this.isPreparing) {
      return {
        status: "downloading",
        ready: false,
        modelLabel: "Gemma 4 E2B (q4f16 / WebGPU)",
        estimatedSizeMb: LOCAL_GEMMA_ESTIMATED_SIZE_MB,
        reason: "Gemma 4 E2B モデルをダウンロード・初期化中です…",
      };
    }

    if (this.isModelDownloaded()) {
      return {
        status: "available",
        ready: true,
        modelLabel: "Gemma 4 E2B (q4f16 / WebGPU)",
        estimatedSizeMb: LOCAL_GEMMA_ESTIMATED_SIZE_MB,
        reason: "WebGPU 対応端末・モデル取得済みです（オフライン推論が可能）。",
      };
    }

    return {
      status: "downloadable",
      ready: false,
      requiresUserGesture: true,
      modelLabel: "Gemma 4 E2B (q4f16 / WebGPU)",
      estimatedSizeMb: LOCAL_GEMMA_ESTIMATED_SIZE_MB,
      reason:
        "WebGPU 対応端末です。既定ではダウンロードされません。利用する場合は下のボタンからモデル（約1.8GB）を取得してください。",
    };
  }

  /**
   * ユーザーの明示操作で Gemma 4 E2B モデルをダウンロード・初期化する（進捗通知・キャンセル対応）。
   */
  async prepare(
    onProgress?: (progress: AiPrepareProgress) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const capability = await this.capabilityChecker();
    if (!capability.supported) {
      throw new Error(
        capability.reason ?? "この端末はローカル LLM (WebGPU) に非対応です。",
      );
    }

    if (signal?.aborted) {
      throw new DOMException(
        "モデルのダウンロードがキャンセルされました。",
        "AbortError",
      );
    }

    this.isPreparing = true;
    const worker = this.ensureWorker();
    const requestId = this.createRequestId();

    try {
      await new Promise<void>((resolve, reject) => {
        const rejectPending = (err: Error): void => {
          cleanup();
          reject(err);
        };

        const cleanup = (): void => {
          this.pendingRejectors.delete(rejectPending);
          worker.removeEventListener("message", onMessage);
          worker.removeEventListener("error", onError);
          signal?.removeEventListener("abort", onAbort);
        };

        const onAbort = (): void => {
          cleanup();
          // ダウンロード中の巨大フェッチ・ONNX 初期化を確実に止めるため Worker ごと破棄する
          this.terminateWorker();
          reject(
            new DOMException(
              "モデルのダウンロードをキャンセルしました。",
              "AbortError",
            ),
          );
        };

        const onError = (event: ErrorEvent): void => {
          cleanup();
          this.terminateWorker();
          reject(
            new Error(
              event.message || "ローカル LLM Worker の起動に失敗しました。",
            ),
          );
        };

        const onMessage = (
          event: MessageEvent<WorkerOutboundMessage>,
        ): void => {
          const data = event.data;
          if (!data || data.requestId !== requestId) {
            return;
          }
          if (data.type === "progress") {
            onProgress?.({
              progress: data.progress,
              statusText: data.statusText,
              loaded: data.loaded,
              total: data.total,
              file: data.file,
            });
            return;
          }
          if (data.type === "ready") {
            cleanup();
            this.isLoadedInWorker = true;
            writeDownloadedFlag(true);
            onProgress?.({
              progress: 100,
              statusText: "Gemma 4 E2B の準備が完了しました。",
            });
            resolve();
            return;
          }
          if (data.type === "error") {
            cleanup();
            reject(new Error(data.message));
          }
        };

        this.pendingRejectors.add(rejectPending);
        worker.addEventListener("message", onMessage);
        worker.addEventListener("error", onError);
        signal?.addEventListener("abort", onAbort, { once: true });

        worker.postMessage({
          type: "prepare",
          requestId,
          revision: LOCAL_GEMMA_MODEL_REVISION,
          allowDownload: true,
        });
      });
    } finally {
      this.isPreparing = false;
    }
  }

  async evaluate(request: AiEvaluateRequest): Promise<FilterDecision> {
    const capability = await this.capabilityChecker();
    if (!capability.supported) {
      throw new Error(
        capability.reason ?? "この端末はローカル LLM (WebGPU) に非対応です。",
      );
    }

    if (!this.isModelDownloaded()) {
      throw new Error(
        "ローカル LLM（Gemma 4 E2B）のモデルが未ダウンロードです。設定画面からモデルをダウンロードしてください。",
      );
    }

    if (request.signal?.aborted) {
      throw new DOMException(
        "AIフィルタ判定がキャンセルされました。",
        "AbortError",
      );
    }

    const systemPrompt = buildFilterSystemPrompt({
      strictness: request.strictness,
      customPrompt: request.customPrompt,
    });
    const userPrompt = buildFilterUserPrompt(request.text, request.fileCount);

    const worker = this.ensureWorker();
    const requestId = this.createRequestId();

    const rawText = await new Promise<string>((resolve, reject) => {
      const rejectPending = (err: Error): void => {
        cleanup();
        reject(err);
      };

      const cleanup = (): void => {
        this.pendingRejectors.delete(rejectPending);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        request.signal?.removeEventListener("abort", onAbort);
      };

      const onAbort = (): void => {
        cleanup();
        this.terminateWorker();
        reject(
          new DOMException(
            "ローカル LLM の判定をキャンセルしました。",
            "AbortError",
          ),
        );
      };

      const onError = (event: ErrorEvent): void => {
        cleanup();
        this.terminateWorker();
        reject(
          new Error(
            event.message || "ローカル LLM Worker でエラーが発生しました。",
          ),
        );
      };

      const onMessage = (event: MessageEvent<WorkerOutboundMessage>): void => {
        const data = event.data;
        if (!data || data.requestId !== requestId) {
          return;
        }
        if (data.type === "result") {
          cleanup();
          this.isLoadedInWorker = true;
          resolve(data.text);
          return;
        }
        if (data.type === "error") {
          cleanup();
          if (data.cacheMissing) {
            this.isLoadedInWorker = false;
            writeDownloadedFlag(false);
          }
          reject(new Error(data.message));
        }
      };

      this.pendingRejectors.add(rejectPending);
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      request.signal?.addEventListener("abort", onAbort, { once: true });

      worker.postMessage({
        type: "evaluate",
        requestId,
        revision: LOCAL_GEMMA_MODEL_REVISION,
        systemPrompt,
        userPrompt,
      });
    });

    if (!rawText.trim()) {
      throw new Error("ローカル LLM から空のレスポンスが返却されました。");
    }

    return parseFilterDecisionJson(rawText, request.text);
  }

  /** Worker と確保済み GPU リソースを解放する */
  dispose(): void {
    this.terminateWorker();
  }

  /** ダウンロード済みフラグをリセットし Worker を破棄する */
  resetDownloadedState(): void {
    writeDownloadedFlag(false);
    this.terminateWorker();
  }

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = this.workerFactory
        ? this.workerFactory()
        : new Worker(new URL("./localGemma.worker.ts", import.meta.url), {
            type: "module",
          });
    }
    return this.worker;
  }

  private terminateWorker(): void {
    const abortError = new DOMException(
      "ローカル LLM Worker が破棄されました。",
      "AbortError",
    );
    for (const rejectPending of Array.from(this.pendingRejectors)) {
      rejectPending(abortError);
    }
    this.pendingRejectors.clear();

    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.isLoadedInWorker = false;
  }

  private createRequestId(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

/** アプリ全体で共有するローカル Gemma 4 E2B プロバイダインスタンス */
export const localGemmaFilterProvider = new LocalGemmaFilterProvider();
