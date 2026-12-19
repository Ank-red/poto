/** 送信前の AI 文面フィルタ評価・キャンセル・結果反映フローヘルパー */
import { isFilterAbortError } from "../core/aiPromptBuilder";
import { aiProviderRegistry } from "../core/aiProviderRegistry";
import type { AppSettings, FilterDecision } from "../core/types";
import type { NoticeBanner } from "./appVmTypes";
import type { SendPayload } from "./sendState.svelte.ts";

/** AI フィルタ実行に必要な `AppState` 側の操作インタフェース */
export interface FilterFlowHost {
  getSettings: () => AppSettings;
  isAiFilterEffectivelyEnabled: () => boolean;
  setFiltering: (active: boolean) => void;
  setFilterError: (message: string | null) => void;
  setFilterDecision: (decision: FilterDecision | null) => void;
  setEditableRevisedText: (text: string) => void;
  clearPendingSubmission: () => void;
  setAbortController: (controller: AbortController | null) => void;
  getAbortController: () => AbortController | null;
  setNotice: (banner: NoticeBanner | null) => void;
  dispatchWithLimitCheck: (
    text: string,
    files: File[],
    filterStatus: "pass" | "skipped",
    filterReason?: string,
  ) => void;
}

/**
 * AI フィルタが実効 ON かつ本文ありの場合に判定を実行し、`pass` ならそのまま送信へ進む。
 * OFF または本文空の場合はフィルタをスキップして送信パイプラインへ進む。
 */
export async function runAiFilterOrDispatchFlow(
  payload: SendPayload,
  host: FilterFlowHost,
): Promise<void> {
  if (host.isAiFilterEffectivelyEnabled() && payload.text.trim().length > 0) {
    host.setFiltering(true);
    host.setFilterError(null);
    host.setFilterDecision(null);

    const controller = new AbortController();
    host.setAbortController(controller);

    const settings = host.getSettings();
    try {
      const provider = aiProviderRegistry.get(settings.aiProvider);
      const decision = await provider.evaluate({
        apiKey: settings.geminiApiKey,
        text: payload.text,
        fileCount: payload.files.length,
        customPrompt: settings.customPrompt,
        strictness: settings.aiFilterStrictness,
        thinkingLevel: settings.aiThinkingLevel,
        signal: controller.signal,
      });

      host.setFilterDecision(decision);

      if (decision.status === "revise") {
        host.setEditableRevisedText(decision.revisedText ?? payload.text);
      } else if (decision.status === "pass") {
        host.dispatchWithLimitCheck(
          payload.text,
          payload.files,
          "pass",
          decision.reason,
        );
      }
    } catch (error: unknown) {
      if (isFilterAbortError(error)) {
        host.clearPendingSubmission();
        host.setFilterDecision(null);
        host.setFilterError(null);
        host.setNotice({
          tone: "info",
          text: "AIフィルタの判定をキャンセルしました。",
        });
      } else {
        host.setFilterError(
          error instanceof Error
            ? error.message
            : "AIフィルタの実行に失敗しました。",
        );
      }
    } finally {
      if (host.getAbortController() === controller) {
        host.setAbortController(null);
      }
      host.setFiltering(false);
    }
    return;
  }

  host.setFilterDecision(null);
  host.setFilterError(null);
  host.dispatchWithLimitCheck(payload.text, payload.files, "skipped");
}
