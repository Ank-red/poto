import type {
  ProgressInfo,
  TextGenerationPipeline,
} from "@huggingface/transformers";

const LOCAL_GEMMA_MODEL_ID = "onnx-community/gemma-4-E2B-it-ONNX";
const LOCAL_GEMMA_MODEL_REVISION = "6f21c99d7e18237f8d2ce92aadfdbfeba877f63a";

type WorkerInboundMessage =
  | {
      type: "prepare";
      requestId: string;
      revision?: string;
      allowDownload?: boolean;
    }
  | {
      type: "evaluate";
      requestId: string;
      systemPrompt: string;
      userPrompt: string;
      revision?: string;
    }
  | { type: "dispose"; requestId: string };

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

let generatorInstance: TextGenerationPipeline | null = null;
let loadingPromise: Promise<TextGenerationPipeline> | null = null;
let localOnnxWasmBufferPromise: Promise<ArrayBuffer> | null = null;

const LOCAL_ORT_MJS_PATH = "/ort/ort-wasm-simd-threaded.asyncify.mjs";
const LOCAL_ORT_WASM_BIN_PATH = "/ort/ort-wasm-simd-threaded.asyncify.wasm.bin";

interface OnnxWasmEnvLike {
  useWasmCache?: boolean;
  backends?: {
    onnx?: {
      wasm?: {
        wasmBinary?: ArrayBuffer;
        wasmPaths?: { mjs?: string; wasm?: string } | string;
      };
    };
  };
}

async function loadLocalDecompressedOnnxWasm(): Promise<ArrayBuffer> {
  if (!localOnnxWasmBufferPromise) {
    localOnnxWasmBufferPromise = (async () => {
      const origin = self.location?.origin ?? "";
      const response = await fetch(`${origin}${LOCAL_ORT_WASM_BIN_PATH}`);
      if (!response.ok || !response.body) {
        throw new Error(
          `ローカル ONNX Runtime WASM の読み込みに失敗しました (HTTP ${response.status})。`,
        );
      }
      const decompressedStream = response.body.pipeThrough(
        new DecompressionStream("gzip"),
      );
      return new Response(decompressedStream).arrayBuffer();
    })().catch((err: unknown) => {
      localOnnxWasmBufferPromise = null;
      throw err;
    });
  }
  return localOnnxWasmBufferPromise;
}

async function configureLocalOnnxWasmRuntime(
  transformersEnv: OnnxWasmEnvLike,
): Promise<void> {
  if (typeof self === "undefined" || !self.location?.origin) {
    return;
  }
  const wasmEnv = transformersEnv.backends?.onnx?.wasm;
  if (!wasmEnv) {
    return;
  }
  transformersEnv.useWasmCache = false;
  wasmEnv.wasmBinary = await loadLocalDecompressedOnnxWasm();
  wasmEnv.wasmPaths = {
    mjs: `${self.location.origin}${LOCAL_ORT_MJS_PATH}`,
  };
}

function postOutbound(message: WorkerOutboundMessage): void {
  self.postMessage(message);
}

function formatProgressMessage(info: ProgressInfo): {
  progress: number;
  statusText: string;
  loaded?: number;
  total?: number;
  file?: string;
} {
  if (info.status === "progress_total") {
    const pct = Math.max(0, Math.min(100, Math.round(info.progress)));
    return {
      progress: pct,
      loaded: info.loaded,
      total: info.total,
      statusText: `Gemma 4 E2B モデルをダウンロード中… (${pct}%)`,
    };
  }
  if (info.status === "progress") {
    const pct = Math.max(0, Math.min(100, Math.round(info.progress)));
    return {
      progress: pct,
      loaded: info.loaded,
      total: info.total,
      file: info.file,
      statusText: `読み込み中: ${info.file} (${pct}%)`,
    };
  }
  if (info.status === "initiate" || info.status === "download") {
    return {
      progress: 0,
      file: info.file,
      statusText: `取得開始: ${info.file}`,
    };
  }
  if (info.status === "done") {
    return {
      progress: 95,
      file: info.file,
      statusText: `ファイル読み込み完了: ${info.file}`,
    };
  }
  return {
    progress: 100,
    statusText: "Gemma 4 E2B の初期化が完了しました。",
  };
}

class ModelCacheMissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelCacheMissingError";
  }
}

async function ensureGenerator(
  requestId: string,
  options: { allowDownload: boolean; revision: string },
): Promise<TextGenerationPipeline> {
  if (generatorInstance) {
    return generatorInstance;
  }

  if (!loadingPromise) {
    loadingPromise = (async () => {
      postOutbound({
        type: "progress",
        requestId,
        progress: 0,
        statusText: "Transformers.js ランタイムを読み込み中…",
      });

      // バンドル肥大化を防ぐため Web Worker 内で動的 import し、同一オリジン同梱の ONNX WASM を適用する
      const { env, pipeline } = await import("@huggingface/transformers");
      await configureLocalOnnxWasmRuntime(env as unknown as OnnxWasmEnvLike);

      try {
        const loaded = await pipeline("text-generation", LOCAL_GEMMA_MODEL_ID, {
          revision: options.revision,
          dtype: "q4f16",
          device: "webgpu",
          // 投稿時の自動評価では local_files_only を強制し、キャッシュ消失時の無断 1.8GB 再ダウンロードを防止する
          local_files_only: !options.allowDownload,
          progress_callback: (info: ProgressInfo) => {
            const formatted = formatProgressMessage(info);
            postOutbound({
              type: "progress",
              requestId,
              ...formatted,
            });
          },
        });

        generatorInstance = loaded;
        return loaded;
      } catch (error: unknown) {
        if (!options.allowDownload) {
          throw new ModelCacheMissingError(
            "ローカル LLM（Gemma 4 E2B）のキャッシュが端末内に見つかりません（ブラウザの自動削除で消去された可能性があります）。意図しない大量通信を防ぐため自動再ダウンロードは行いません。設定画面から明示的にモデルを再ダウンロードしてください。",
          );
        }
        throw error;
      }
    })().catch((error: unknown) => {
      loadingPromise = null;
      throw error;
    });
  }

  return loadingPromise;
}

function extractGeneratedText(output: unknown): string {
  const firstItem = Array.isArray(output) ? output[0] : output;
  if (typeof firstItem !== "object" || firstItem === null) {
    return "";
  }

  const generated = (firstItem as { generated_text?: unknown }).generated_text;
  if (typeof generated === "string") {
    return generated;
  }

  if (Array.isArray(generated)) {
    const lastMessage = generated[generated.length - 1];
    if (
      typeof lastMessage === "object" &&
      lastMessage !== null &&
      typeof (lastMessage as { content?: unknown }).content === "string"
    ) {
      return (lastMessage as { content: string }).content;
    }
  }

  return "";
}

self.addEventListener(
  "message",
  (event: MessageEvent<WorkerInboundMessage>) => {
    const payload = event.data;

    void (async () => {
      try {
        if (payload.type === "prepare") {
          await ensureGenerator(payload.requestId, {
            allowDownload: payload.allowDownload !== false,
            revision: payload.revision || LOCAL_GEMMA_MODEL_REVISION,
          });
          postOutbound({ type: "ready", requestId: payload.requestId });
          return;
        }

        if (payload.type === "evaluate") {
          const generator = await ensureGenerator(payload.requestId, {
            allowDownload: false,
            revision: payload.revision || LOCAL_GEMMA_MODEL_REVISION,
          });
          const messages = [
            { role: "system", content: payload.systemPrompt },
            { role: "user", content: payload.userPrompt },
          ];

          const output = await generator(messages, {
            max_new_tokens: 512,
            do_sample: false,
            return_full_text: false,
          });

          const text = extractGeneratedText(output).trim();
          postOutbound({
            type: "result",
            requestId: payload.requestId,
            text,
          });
          return;
        }

        if (payload.type === "dispose") {
          if (generatorInstance) {
            await generatorInstance.dispose();
            generatorInstance = null;
          }
          loadingPromise = null;
          postOutbound({ type: "disposed", requestId: payload.requestId });
        }
      } catch (error: unknown) {
        postOutbound({
          type: "error",
          requestId: payload.requestId,
          cacheMissing: error instanceof ModelCacheMissingError,
          message:
            error instanceof Error
              ? error.message
              : "ローカル LLM (Gemma 4 E2B) の処理中にエラーが発生しました。",
        });
      }
    })();
  },
);
