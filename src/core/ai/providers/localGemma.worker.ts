import type {
  ProgressInfo,
  TextGenerationPipeline,
} from "@huggingface/transformers";

const LOCAL_GEMMA_MODEL_ID = "onnx-community/gemma-4-E2B-it-ONNX";

type WorkerInboundMessage =
  | { type: "prepare"; requestId: string }
  | {
      type: "evaluate";
      requestId: string;
      systemPrompt: string;
      userPrompt: string;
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
  | { type: "error"; requestId: string; message: string };

let generatorInstance: TextGenerationPipeline | null = null;
let loadingPromise: Promise<TextGenerationPipeline> | null = null;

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

async function ensureGenerator(
  requestId: string,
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

      // バンドル肥大化を防ぐため Web Worker 内で動的 import する
      const { pipeline } = await import("@huggingface/transformers");

      const loaded = await pipeline("text-generation", LOCAL_GEMMA_MODEL_ID, {
        dtype: "q4f16",
        device: "webgpu",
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
          await ensureGenerator(payload.requestId);
          postOutbound({ type: "ready", requestId: payload.requestId });
          return;
        }

        if (payload.type === "evaluate") {
          const generator = await ensureGenerator(payload.requestId);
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
          message:
            error instanceof Error
              ? error.message
              : "ローカル LLM (Gemma 4 E2B) の処理中にエラーが発生しました。",
        });
      }
    })();
  },
);
