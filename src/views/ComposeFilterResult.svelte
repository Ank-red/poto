<script lang="ts">
  import { Badge, Button, Card, Progress, TextArea } from "aquarim/svelte";
  import type { ToneRole } from "aquarim/svelte";
  import type { FilterViewModel } from "../core/appVmTypes.ts";

  interface FilterResultProps {
    view: FilterViewModel;
    editableRevisedText?: string;
    disabled?: boolean;
    onPostOriginal: () => void;
    onPostRevised: () => void;
    onTuckOff: () => void;
    onPostWithoutFilter: () => void;
    onCancelFilter: () => void;
    onOpenSettings: () => void;
    onDismiss: () => void;
  }

  let {
    view,
    editableRevisedText = $bindable(""),
    disabled = false,
    onPostOriginal,
    onPostRevised,
    onTuckOff,
    onPostWithoutFilter,
    onCancelFilter,
    onOpenSettings,
    onDismiss,
  }: FilterResultProps = $props();

  const MODE_BADGE_TONES: Readonly<Record<FilterViewModel["mode"], ToneRole>> =
    {
      hidden: "info",
      loading: "info",
      pass: "success",
      revise: "warning",
      drop: "info",
      error: "error",
    };

  const badgeTone = $derived<ToneRole>(MODE_BADGE_TONES[view.mode]);
</script>

{#if view.mode !== "hidden"}
  <div
    class={[
      "filter-wrap",
      view.mode === "pass" && "is-pass",
      view.mode === "revise" && "is-revise",
      view.mode === "drop" && "is-drop",
      view.mode === "error" && "is-error",
    ]}
    role={view.mode === "error" ? "alert" : "status"}
    aria-live="polite"
  >
    <Card variant="outlined">
      <div class="aq-stack aq-gap-3">
        <div class="aq-cluster status-header">
          <div class="aq-cluster aq-gap-2">
            {#if view.mode === "loading"}
              <Progress
                variant="ring"
                size="1.25rem"
                ariaLabel="AIフィルタ解析中"
              />
            {:else}
              <Badge value={view.pillLabel} tone={badgeTone} />
            {/if}
            <strong>{view.headline}</strong>
          </div>

          {#if view.mode === "loading"}
            <Button
              variant="outlined"
              size="sm"
              icon="close"
              onClick={onCancelFilter}
            >
              キャンセル
            </Button>
          {:else if view.mode === "pass"}
            <Button
              variant="text"
              size="sm"
              icon="close"
              ariaLabel="判定結果を閉じる"
              onClick={onDismiss}
            />
          {/if}
        </div>

        <p class="reason-text aq-muted">{view.description}</p>

        {#if view.mode === "error"}
          <nav class="aq-cluster aq-gap-2" aria-label="AIエラー時の代替操作">
            <Button
              variant="outlined"
              size="sm"
              icon="settings"
              {disabled}
              onClick={onOpenSettings}
            >
              設定を開く
            </Button>
            <Button
              variant="filled"
              size="sm"
              icon="send"
              {disabled}
              onClick={onPostWithoutFilter}
            >
              フィルタなしで投稿する
            </Button>
            <Button variant="text" size="sm" {disabled} onClick={onDismiss}>
              編集に戻る
            </Button>
          </nav>
        {/if}

        {#if view.mode === "revise"}
          <div class="compare-grid">
            <div class="compare-box aq-stack aq-gap-1">
              <span class="compare-label aq-muted">元の文面</span>
              <p class="original-preview">{view.originalText}</p>
            </div>

            <div class="compare-box aq-stack aq-gap-2">
              <TextArea
                bind:value={editableRevisedText}
                rows={4}
                label="修正案（投稿前に編集可能）"
                {disabled}
              />
              <div class="aq-cluster revised-meta">
                <span class="aq-mono aq-muted">{view.revisedLength} 文字</span>
                {#if view.revisedOverLimitLabel}
                  <span class="revised-warn">{view.revisedOverLimitLabel}</span>
                {/if}
              </div>
            </div>
          </div>

          <nav class="aq-cluster aq-gap-2" aria-label="修正提案の操作">
            <Button
              variant="filled"
              size="sm"
              icon="auto_fix_high"
              disabled={!view.canPostRevised}
              onClick={onPostRevised}
            >
              修正案で投稿する
            </Button>
            <Button
              variant="outlined"
              size="sm"
              {disabled}
              onClick={onPostOriginal}
            >
              元の文面のまま投稿
            </Button>
            <Button variant="text" size="sm" {disabled} onClick={onDismiss}>
              編集に戻る
            </Button>
          </nav>
        {/if}

        {#if view.mode === "drop"}
          <div class="compare-box aq-stack aq-gap-1">
            <span class="compare-label aq-muted">対象テキスト</span>
            <p class="original-preview">{view.originalText}</p>
          </div>

          <nav class="aq-cluster aq-gap-2" aria-label="退避提案の操作">
            <Button
              variant="filled"
              tone="info"
              size="sm"
              icon="inventory_2"
              {disabled}
              onClick={onTuckOff}
            >
              非公開ログへ保存して終了
            </Button>
            <Button
              variant="outlined"
              size="sm"
              {disabled}
              onClick={onPostOriginal}
            >
              そのまま強制投稿
            </Button>
            <Button variant="text" size="sm" {disabled} onClick={onDismiss}>
              編集に戻る
            </Button>
          </nav>
        {/if}
      </div>
    </Card>
  </div>
{/if}

<style>
  .filter-wrap.is-pass :global(.aq-card) {
    border-color: var(--primary);
  }

  .filter-wrap.is-revise :global(.aq-card) {
    border-color: var(--warning);
  }

  .filter-wrap.is-drop :global(.aq-card) {
    border-color: var(--tertiary);
  }

  .filter-wrap.is-error :global(.aq-card) {
    border-color: var(--error);
  }

  .status-header {
    justify-content: space-between;
    align-items: center;
  }

  .reason-text {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.55;
  }

  .compare-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
    gap: var(--aq-space-3);
  }

  .compare-box {
    min-inline-size: 0;
    padding: var(--aq-space-3);
    background-color: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-sm);
  }

  .compare-label {
    font-size: 0.76rem;
    font-weight: 600;
  }

  .original-preview {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .revised-meta {
    justify-content: space-between;
    font-size: 0.75rem;
  }

  .revised-warn {
    font-weight: 600;
    color: var(--warning);
  }
</style>
