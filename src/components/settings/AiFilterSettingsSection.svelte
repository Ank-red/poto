<script lang="ts">
  import { STRICTNESS_LABELS } from "../../core/ai/promptBuilder";
  import { aiProviderRegistry } from "../../core/ai/providerRegistry";
  import { GOOGLE_AI_STUDIO_API_KEY_URL } from "../../core/ai/providers/geminiProvider";
  import type {
    AiFilterStrictness,
    AiProviderId,
    AiThinkingLevel,
    AppSettings,
  } from "../../core/types";
  import type { AiConfigController } from "../../states/featureConfigState.svelte.ts";
  import type { CheckStatus } from "../../states/onboardingState.svelte.ts";

  interface AiFilterSettingsSectionProps {
    draft: AppSettings;
    aiConfig: AiConfigController;
    showGeminiKey: boolean;
    geminiCheck: CheckStatus;
    idPrefix?: string;
    onSelectProvider: (provider: AiProviderId) => void;
    onSelectStrictness: (strictness: AiFilterStrictness) => void;
    onSelectThinkingLevel: (level: AiThinkingLevel) => void;
    onToggleGeminiKeyVisibility: () => void;
    onVerifyGeminiKey: () => void;
  }

  let {
    draft,
    aiConfig,
    showGeminiKey,
    geminiCheck,
    idPrefix = "ai",
    onSelectProvider,
    onSelectStrictness,
    onSelectThinkingLevel,
    onToggleGeminiKeyVisibility,
    onVerifyGeminiKey,
  }: AiFilterSettingsSectionProps = $props();

  const providers = aiProviderRegistry.list();
  const strictnessList: readonly AiFilterStrictness[] = [
    "relaxed",
    "standard",
    "strict",
  ];

  function handleGeminiKeyPaste(event: ClipboardEvent): void {
    const pasted = event.clipboardData?.getData("text");
    if (!pasted) {
      return;
    }
    const trimmed = pasted.trim();
    if (trimmed !== pasted) {
      event.preventDefault();
      draft.geminiApiKey = trimmed;
    }
  }

  function handleGeminiKeyBlur(): void {
    const trimmed = draft.geminiApiKey.trim();
    if (trimmed !== draft.geminiApiKey) {
      draft.geminiApiKey = trimmed;
    }
  }
</script>

<!-- AI プロバイダ選択（トークン入力前に方式を選ぶ設計） -->
<div class="ai-settings poto-stack">
  <div class="row wrap tiny-space provider-head">
    <span class="mini-label max">AI プロバイダの選択</span>
    <button
      type="button"
      class="transparent small"
      disabled={aiConfig.checking}
      onclick={() => void aiConfig.refreshAvailability()}
    >
      <i aria-hidden="true">refresh</i>
      <span>{aiConfig.checking ? "確認中…" : "対応状況を再確認"}</span>
    </button>
  </div>

  <div class="provider-cards" role="radiogroup" aria-label="AI プロバイダ選択">
    {#each providers as provider (provider.id)}
      {@const avail = aiConfig.availabilities[provider.id]}
      {@const isUnavailable = avail.status === "unavailable"}
      {@const isSelected = draft.aiProvider === provider.id}
      {@const isRecommended =
        aiConfig.recommendedProvider === provider.id && !isUnavailable}

      <div
        class="provider-card poto-stack"
        class:is-selected={isSelected}
        class:is-disabled={isUnavailable}
      >
        <button
          type="button"
          role="radio"
          aria-checked={isSelected}
          disabled={isUnavailable}
          class="provider-select-btn poto-stack"
          onclick={() => onSelectProvider(provider.id)}
        >
          <div class="row wrap tiny-space card-title-row">
            <i class="radio-icon" aria-hidden="true">
              {isSelected ? "radio_button_checked" : "radio_button_unchecked"}
            </i>
            <strong class="max">{provider.label}</strong>
            {#if isRecommended}
              <span class="pill-badge is-recommended">推奨</span>
            {:else if isUnavailable}
              <span class="pill-badge is-unavailable">非対応</span>
            {:else if avail.status === "downloadable"}
              <span class="pill-badge is-download">要ダウンロード</span>
            {:else if avail.status === "available" && provider.id !== "none"}
              <span class="pill-badge is-ready">利用可</span>
            {/if}
          </div>
          <p class="provider-desc">{provider.description}</p>
          {#if avail.reason}
            <p
              class="provider-status"
              class:is-unavailable-reason={isUnavailable}
            >
              {avail.reason}
            </p>
          {/if}
        </button>

        <!-- ブラウザ組み込み AI: User Gesture ダウンロードボタン＆進捗 -->
        {#if provider.id === "browser-builtin" && !isUnavailable}
          {@const prep = aiConfig.prepareStatus["browser-builtin"]}
          {#if avail.status === "downloadable" || prep.loading || prep.error}
            <div class="prepare-box poto-stack">
              <div class="row wrap tiny-space">
                <button
                  type="button"
                  class="small"
                  disabled={prep.loading}
                  onclick={() => void aiConfig.startPrepare("browser-builtin")}
                >
                  <i aria-hidden="true">download</i>
                  <span>
                    {prep.loading
                      ? "ダウンロード中…"
                      : "ブラウザ内蔵モデルをダウンロード"}
                  </span>
                </button>
                {#if prep.loading}
                  <button
                    type="button"
                    class="border small"
                    onclick={() => aiConfig.cancelPrepare("browser-builtin")}
                  >
                    キャンセル
                  </button>
                {/if}
              </div>
              {#if prep.loading}
                <progress value={prep.progress} max={100}></progress>
                <span class="field-hint">{prep.statusText}</span>
              {:else if prep.error}
                <span class="field-hint is-error">{prep.error}</span>
              {:else if prep.statusText}
                <span class="field-hint is-ok">{prep.statusText}</span>
              {/if}
            </div>
          {/if}
        {/if}

        <!-- ローカル LLM (Gemma 4 E2B WebGPU): オプション明示ダウンロード＆進捗＆キャンセル -->
        {#if provider.id === "local-gemma" && !isUnavailable}
          {@const prep = aiConfig.prepareStatus["local-gemma"]}
          <div class="prepare-box poto-stack">
            <div class="row wrap tiny-space">
              <button
                type="button"
                class={avail.status === "available" ? "border small" : "small"}
                disabled={prep.loading}
                onclick={() => void aiConfig.startPrepare("local-gemma")}
              >
                <i aria-hidden="true">download</i>
                <span>
                  {prep.loading
                    ? "ダウンロード中…"
                    : avail.status === "available"
                      ? "Gemma 4 E2B を再初期化"
                      : "Gemma 4 E2B モデルをダウンロード（約1.8GB）"}
                </span>
              </button>
              {#if prep.loading}
                <button
                  type="button"
                  class="border small"
                  onclick={() => aiConfig.cancelPrepare("local-gemma")}
                >
                  キャンセル
                </button>
              {/if}
            </div>
            {#if prep.loading}
              <progress value={prep.progress} max={100}></progress>
              <span class="field-hint">{prep.statusText}</span>
            {:else if prep.error}
              <span class="field-hint is-error">{prep.error}</span>
            {:else if prep.statusText}
              <span class="field-hint is-ok">{prep.statusText}</span>
            {/if}
          </div>
        {/if}
      </div>
    {/each}
  </div>

  <!-- Gemini API 固有設定（Gemini 選択時のみ展開） -->
  {#if draft.aiProvider === "gemini"}
    <div class="provider-detail-box poto-stack">
      <div class="guide-box">
        <strong>API キー発行先:</strong>
        <a
          href={GOOGLE_AI_STUDIO_API_KEY_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          Google AI Studio（API キー作成ページ） ↗
        </a>
        で発行した <code>AIza...</code>
        キーを貼り付けてください（前後の空白・改行は自動トリムされます）。
      </div>

      <div class="row wrap tiny-space secret-row">
        <div class="field label border input-grow">
          <input
            id={`${idPrefix}-gemini-key`}
            class="active"
            type={showGeminiKey ? "text" : "password"}
            autocomplete="off"
            placeholder="AIza..."
            bind:value={draft.geminiApiKey}
            onpaste={handleGeminiKeyPaste}
            onblur={handleGeminiKeyBlur}
          />
          <label class="active" for={`${idPrefix}-gemini-key`}>
            Gemini APIキー
          </label>
        </div>
        <div class="row tiny-space inline-actions">
          <button
            type="button"
            class="border small"
            onclick={onToggleGeminiKeyVisibility}
          >
            <i aria-hidden="true"
              >{showGeminiKey ? "visibility_off" : "visibility"}</i
            >
            <span>{showGeminiKey ? "隠す" : "表示"}</span>
          </button>
          <button
            type="button"
            class="border small"
            disabled={geminiCheck.loading}
            onclick={onVerifyGeminiKey}
          >
            <i aria-hidden="true">check_circle</i>
            <span>{geminiCheck.loading ? "確認中…" : "接続テスト"}</span>
          </button>
        </div>
      </div>

      {#if geminiCheck.message}
        <p
          class="field-hint"
          class:is-error={geminiCheck.isError}
          class:is-ok={!geminiCheck.isError}
        >
          {geminiCheck.message}
        </p>
      {/if}

      <div class="field-block poto-stack">
        <span class="mini-label">
          Gemini 推論レベル（応答速度と精度のバランス）
        </span>
        <nav class="group connected mode-nav" aria-label="AI 推論レベル">
          <button
            type="button"
            class="small"
            class:active={draft.aiThinkingLevel === "low"}
            aria-pressed={draft.aiThinkingLevel === "low"}
            onclick={() => onSelectThinkingLevel("low")}
          >
            高速（推奨）
          </button>
          <button
            type="button"
            class="small"
            class:active={draft.aiThinkingLevel === "medium"}
            aria-pressed={draft.aiThinkingLevel === "medium"}
            onclick={() => onSelectThinkingLevel("medium")}
          >
            標準
          </button>
          <button
            type="button"
            class="small"
            class:active={draft.aiThinkingLevel === "high"}
            aria-pressed={draft.aiThinkingLevel === "high"}
            onclick={() => onSelectThinkingLevel("high")}
          >
            精密
          </button>
        </nav>
      </div>
    </div>
  {/if}

  <!-- 厳格度プリセット ＆ カスタム方針（AI 有効プロバイダ選択時） -->
  {#if draft.aiProvider !== "none"}
    <div class="field-block poto-stack">
      <span class="mini-label">判定厳格度プリセット（原則 pass ベース）</span>
      <nav class="group connected mode-nav" aria-label="AI 判定厳格度">
        {#each strictnessList as level (level)}
          <button
            type="button"
            class="small"
            class:active={draft.aiFilterStrictness === level}
            aria-pressed={draft.aiFilterStrictness === level}
            onclick={() => onSelectStrictness(level)}
          >
            {STRICTNESS_LABELS[level].label}
          </button>
        {/each}
      </nav>
      <p class="field-hint">
        {STRICTNESS_LABELS[draft.aiFilterStrictness].summary}
      </p>
    </div>

    <div class="field textarea label border">
      <textarea
        id={`${idPrefix}-custom-prompt`}
        class="active"
        rows={2}
        placeholder="例: 仕事の強い愚痴は drop 寄り、制作進捗・技術メモ・日常の感想は pass でOK"
        bind:value={draft.customPrompt}></textarea>
      <label class="active" for={`${idPrefix}-custom-prompt`}>
        カスタム判定方針（任意）
      </label>
    </div>
  {/if}
</div>

<style>
  .ai-settings {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    min-width: 0;
  }

  .provider-head {
    align-items: center;
  }

  .mini-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--on-surface-variant);
  }

  .provider-cards {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .provider-card {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border-radius: 0.85rem;
    border: 1px solid var(--outline-variant);
    background: var(--surface-container);
    overflow: hidden;
  }

  .provider-card.is-selected {
    border-color: var(--primary);
    background: color-mix(
      in srgb,
      var(--primary-container) 28%,
      var(--surface-container)
    );
  }

  .provider-card.is-disabled {
    opacity: 0.68;
    background: var(--surface-container-low);
  }

  .provider-select-btn {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.28rem;
    padding: 0.75rem 0.9rem;
    margin: 0;
    inline-size: 100%;
    block-size: auto;
    min-block-size: 0;
    border: none;
    border-radius: 0;
    background: transparent;
    color: var(--on-surface);
    text-align: left;
    white-space: normal;
  }

  .provider-select-btn:active {
    border-radius: 0 !important;
  }

  .card-title-row {
    align-items: center;
    font-size: 0.9rem;
  }

  .radio-icon {
    font-size: 1.15rem;
    color: var(--primary);
  }

  .provider-card.is-disabled .radio-icon {
    color: var(--on-surface-variant);
  }

  .pill-badge {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    padding: 0.12rem 0.48rem;
    border-radius: 999px;
  }

  .pill-badge.is-recommended {
    background: var(--primary-container);
    color: var(--on-primary-container);
  }

  .pill-badge.is-ready {
    background: color-mix(in srgb, var(--primary) 16%, transparent);
    color: var(--primary);
  }

  .pill-badge.is-download {
    background: color-mix(in srgb, var(--poto-amber) 20%, transparent);
    color: var(--poto-amber);
  }

  .pill-badge.is-unavailable {
    background: var(--surface-container-highest);
    color: var(--on-surface-variant);
  }

  .provider-desc {
    font-size: 0.8rem;
    line-height: 1.5;
    color: var(--on-surface-variant);
  }

  .provider-status {
    font-size: 0.74rem;
    line-height: 1.45;
    color: var(--primary);
  }

  .provider-status.is-unavailable-reason {
    color: var(--error);
  }

  .prepare-box {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding: 0 0.9rem 0.75rem;
  }

  .prepare-box progress {
    inline-size: 100%;
  }

  .provider-detail-box {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    padding: 0.8rem 0.9rem;
    border-radius: 0.85rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
  }

  .guide-box {
    padding: 0.65rem 0.8rem;
    border-radius: 0.7rem;
    background: var(--surface-container-high);
    border: 1px solid var(--outline-variant);
    font-size: 0.79rem;
    line-height: 1.55;
    color: var(--on-surface-variant);
  }

  .guide-box a {
    color: var(--primary);
    text-decoration: underline;
    font-weight: 600;
  }

  .secret-row {
    align-items: center;
    gap: 0.5rem;
  }

  .input-grow {
    flex: 1 1 220px;
    min-width: 0;
    inline-size: 100%;
  }

  .inline-actions {
    flex-shrink: 0;
  }

  .field-block {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    min-width: 0;
  }

  .mode-nav {
    display: flex;
    flex-wrap: wrap;
  }

  .field-hint {
    font-size: 0.76rem;
    line-height: 1.5;
    color: var(--on-surface-variant);
    white-space: normal;
  }

  .field-hint.is-ok {
    color: var(--primary);
  }

  .field-hint.is-error {
    color: var(--error);
  }
</style>
