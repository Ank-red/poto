<script lang="ts">
  import {
    Badge,
    Button,
    Callout,
    Card,
    Progress,
    SegmentedButton,
    TextArea,
    TextInput,
  } from "aquarim/svelte";
  import type { SegmentedItem } from "aquarim/svelte";
  import { GOOGLE_AI_STUDIO_API_KEY_URL } from "../core/aiGeminiProvider.ts";
  import { STRICTNESS_LABELS } from "../core/aiPromptBuilder.ts";
  import { aiProviderRegistry } from "../core/aiProviderRegistry.ts";
  import type {
    AiFilterStrictness,
    AiProviderId,
    AiThinkingLevel,
    AppSettings,
  } from "../core/types.ts";
  import type { AiConfigController } from "../states/featureConfigState.svelte.ts";
  import type { CheckStatus } from "../states/onboardingState.svelte.ts";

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
    draft = $bindable(),
    aiConfig,
    showGeminiKey,
    geminiCheck,
    idPrefix: _idPrefix = "ai",
    onSelectProvider,
    onSelectStrictness,
    onSelectThinkingLevel,
    onToggleGeminiKeyVisibility,
    onVerifyGeminiKey,
  }: AiFilterSettingsSectionProps = $props();

  const providers = aiProviderRegistry.list();

  const thinkingOptions: readonly SegmentedItem[] = [
    { value: "low", label: "高速（推奨）" },
    { value: "medium", label: "標準" },
    { value: "high", label: "精密" },
  ];

  const strictnessOptions: readonly SegmentedItem[] = [
    { value: "relaxed", label: STRICTNESS_LABELS.relaxed.label },
    { value: "standard", label: STRICTNESS_LABELS.standard.label },
    { value: "strict", label: STRICTNESS_LABELS.strict.label },
  ];

  const browserPrep = $derived(aiConfig.prepareStatus["browser-builtin"]);
  const gemmaPrep = $derived(aiConfig.prepareStatus["local-gemma"]);

  function isProviderUnavailable(id: AiProviderId): boolean {
    return aiConfig.availabilities[id].status === "unavailable";
  }
</script>

<div class="aq-stack aq-gap-3">
  <div class="aq-cluster provider-head">
    <span class="aq-muted section-label">AI プロバイダの選択</span>
    <Button
      variant="text"
      size="sm"
      icon="refresh"
      loading={aiConfig.checking}
      onClick={() => void aiConfig.refreshAvailability()}
    >
      対応状況を再確認
    </Button>
  </div>

  <div
    class="aq-stack aq-gap-2"
    role="radiogroup"
    aria-label="AI プロバイダ選択"
  >
    {#each providers as provider (provider.id)}
      <div
        class={[
          "provider-card aq-stack aq-gap-2",
          draft.aiProvider === provider.id && "is-selected",
          isProviderUnavailable(provider.id) && "is-disabled",
        ]}
      >
        <button
          type="button"
          role="radio"
          aria-checked={draft.aiProvider === provider.id}
          disabled={isProviderUnavailable(provider.id)}
          class="provider-select-btn aq-stack aq-gap-1"
          onclick={() => onSelectProvider(provider.id)}
        >
          <div class="aq-cluster aq-gap-2">
            <strong>{provider.label}</strong>
            {#if provider.id === "none"}
              <Badge value="既定" tone="neutral" />
            {:else if isProviderUnavailable(provider.id)}
              <Badge value="非対応" tone="neutral" />
            {:else if aiConfig.availabilities[provider.id].status === "downloadable"}
              <Badge value="要ダウンロード" tone="warning" />
            {:else if aiConfig.availabilities[provider.id].status === "available"}
              <Badge value="利用可" tone="success" />
            {/if}
          </div>
          <p class="provider-desc aq-muted">{provider.description}</p>
          {#if aiConfig.availabilities[provider.id].reason}
            <p
              class={[
                "provider-reason",
                isProviderUnavailable(provider.id) && "is-error",
              ]}
            >
              {aiConfig.availabilities[provider.id].reason}
            </p>
          {/if}
        </button>

        {#if provider.id === "browser-builtin" && !isProviderUnavailable(provider.id)}
          {#if aiConfig.availabilities[provider.id].status === "downloadable" || browserPrep.loading || browserPrep.error}
            <div class="prepare-box aq-stack aq-gap-2">
              <div class="aq-cluster aq-gap-2">
                <Button
                  variant="tonal"
                  size="sm"
                  icon="download"
                  loading={browserPrep.loading}
                  onClick={() => void aiConfig.startPrepare("browser-builtin")}
                >
                  ブラウザ内蔵モデルをダウンロード
                </Button>
                {#if browserPrep.loading}
                  <Button
                    variant="outlined"
                    size="sm"
                    onClick={() => aiConfig.cancelPrepare("browser-builtin")}
                  >
                    キャンセル
                  </Button>
                {/if}
              </div>
              {#if browserPrep.loading}
                <Progress
                  value={browserPrep.progress}
                  max={100}
                  ariaLabel="モデルダウンロード進捗"
                />
                <span class="aq-muted mini-text">{browserPrep.statusText}</span>
              {:else if browserPrep.error}
                <Callout tone="error">{browserPrep.error}</Callout>
              {:else if browserPrep.statusText}
                <span class="ok-text mini-text">{browserPrep.statusText}</span>
              {/if}
            </div>
          {/if}
        {/if}

        {#if provider.id === "local-gemma" && !isProviderUnavailable(provider.id)}
          <div class="prepare-box aq-stack aq-gap-2">
            <div class="aq-cluster aq-gap-2">
              <Button
                variant={aiConfig.availabilities[provider.id].status ===
                "available"
                  ? "outlined"
                  : "tonal"}
                size="sm"
                icon="download"
                loading={gemmaPrep.loading}
                onClick={() => void aiConfig.startPrepare("local-gemma")}
              >
                {aiConfig.availabilities[provider.id].status === "available"
                  ? "Gemma 4 E2B を再初期化"
                  : "Gemma 4 E2B モデルをダウンロード（約1.8GB）"}
              </Button>
              {#if gemmaPrep.loading}
                <Button
                  variant="outlined"
                  size="sm"
                  onClick={() => aiConfig.cancelPrepare("local-gemma")}
                >
                  キャンセル
                </Button>
              {/if}
            </div>
            {#if gemmaPrep.loading}
              <Progress
                value={gemmaPrep.progress}
                max={100}
                ariaLabel="Gemma モデルダウンロード進捗"
              />
              <span class="aq-muted mini-text">{gemmaPrep.statusText}</span>
            {:else if gemmaPrep.error}
              <Callout tone="error">{gemmaPrep.error}</Callout>
            {:else if gemmaPrep.statusText}
              <span class="ok-text mini-text">{gemmaPrep.statusText}</span>
            {/if}
          </div>
        {/if}
      </div>
    {/each}
  </div>

  {#if draft.aiProvider === "gemini"}
    <Card title="Gemini API 設定" headingLevel={4}>
      <div class="aq-stack aq-gap-3">
        <p class="aq-muted mini-text">
          <strong>API キー発行先:</strong>
          <a
            href={GOOGLE_AI_STUDIO_API_KEY_URL}
            target="_blank"
            rel="noopener noreferrer"
            class="ext-link"
          >
            Google AI Studio（API キー作成ページ）
          </a>
          で発行した <code>AIza...</code> キーを入力してください。
        </p>

        <div class="secret-row">
          <div class="grow-input">
            <TextInput
              type={showGeminiKey ? "text" : "password"}
              autocomplete="off"
              placeholder="AIza..."
              bind:value={draft.geminiApiKey}
              label="Gemini APIキー"
              onChange={(v) => {
                draft.geminiApiKey = v.trim();
              }}
            />
          </div>
          <div class="aq-cluster aq-gap-1">
            <Button
              variant="outlined"
              size="sm"
              icon={showGeminiKey ? "visibility_off" : "visibility"}
              onClick={onToggleGeminiKeyVisibility}
            >
              {showGeminiKey ? "隠す" : "表示"}
            </Button>
            <Button
              variant="outlined"
              size="sm"
              icon="check_circle"
              loading={geminiCheck.loading}
              onClick={onVerifyGeminiKey}
            >
              接続テスト
            </Button>
          </div>
        </div>

        {#if geminiCheck.message}
          <Callout tone={geminiCheck.isError ? "error" : "success"}>
            {geminiCheck.message}
          </Callout>
        {/if}

        <SegmentedButton
          value={draft.aiThinkingLevel}
          options={thinkingOptions}
          size="sm"
          label="Gemini 推論レベル"
          onChange={(v) => {
            if (v === "low" || v === "medium" || v === "high") {
              onSelectThinkingLevel(v);
            }
          }}
        />
      </div>
    </Card>
  {/if}

  {#if draft.aiProvider !== "none"}
    <Card title="判定方針" headingLevel={4}>
      <div class="aq-stack aq-gap-3">
        <SegmentedButton
          value={draft.aiFilterStrictness}
          options={strictnessOptions}
          size="sm"
          label="判定厳格度プリセット（原則 pass ベース）"
          description={STRICTNESS_LABELS[draft.aiFilterStrictness].summary}
          onChange={(v) => {
            if (v === "relaxed" || v === "standard" || v === "strict") {
              onSelectStrictness(v);
            }
          }}
        />

        <TextArea
          bind:value={draft.customPrompt}
          rows={2}
          label="カスタム判定方針（任意）"
          placeholder="例: 仕事の強い愚痴は drop 寄り、制作進捗・技術メモ・日常の感想は pass でOK"
        />
      </div>
    </Card>
  {/if}
</div>

<style>
  .provider-head {
    justify-content: space-between;
    align-items: center;
  }

  .section-label {
    font-size: 0.82rem;
    font-weight: 600;
  }

  .provider-card {
    background-color: var(--surface-container-low);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-md);
  }

  .provider-card.is-selected {
    background-color: color-mix(
      in srgb,
      var(--primary-container) 28%,
      var(--surface-container-low)
    );
    border-color: var(--primary);
  }

  .provider-card.is-disabled {
    opacity: 0.65;
  }

  .provider-select-btn {
    inline-size: 100%;
    padding: var(--aq-space-3);
    font: inherit;
    text-align: left;
    color: var(--on-surface);
    background: transparent;
    border: none;
    cursor: pointer;
  }

  .provider-select-btn:disabled {
    cursor: not-allowed;
  }

  .provider-desc {
    margin: 0;
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .provider-reason {
    margin: 0;
    font-size: 0.76rem;
    color: var(--primary);
  }

  .provider-reason.is-error {
    color: var(--error);
  }

  .prepare-box {
    padding: 0 var(--aq-space-3) var(--aq-space-3);
  }

  .secret-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--aq-space-2);
  }

  .grow-input {
    flex: 1 1 14rem;
    min-inline-size: 0;
  }

  .ext-link {
    text-decoration: underline;
    color: var(--primary);
  }

  .mini-text {
    margin: 0;
    font-size: 0.78rem;
    line-height: 1.5;
  }

  .ok-text {
    color: var(--primary);
  }
</style>
