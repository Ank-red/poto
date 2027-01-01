<script lang="ts">
  import { Badge, Button, Card } from "aquarim/svelte";
  import type { NgWordCheckResult } from "../core/types.ts";

  interface NgWordAlertProps {
    result: NgWordCheckResult | null;
    disabled?: boolean;
    hasAiStepNext?: boolean;
    onTuckOff: () => void;
    onContinue: () => void;
    onBackToEdit: () => void;
  }

  let {
    result,
    disabled = false,
    hasAiStepNext = false,
    onTuckOff,
    onContinue,
    onBackToEdit,
  }: NgWordAlertProps = $props();
</script>

{#if result && result.hit}
  <div class="ng-alert-wrap" role="alert" aria-live="assertive">
    <Card variant="outlined">
      <div class="aq-stack aq-gap-3">
        <div class="aq-cluster aq-gap-2">
          <Badge value="NG WORD" tone="error" />
          <strong>
            ローカル NG ワード辞書に {result.matchedWords.length} 語ヒットしました
          </strong>
        </div>

        <p class="aq-muted desc-text">
          送信前に端末内のローカル辞書（オフライン照合）で注意が必要な語句を検出しました。内容を確認してから続行先を選んでください。
        </p>

        <div class="aq-cluster aq-gap-2" aria-label="検出されたNGワード">
          {#each result.matchedWords as word (word)}
            <Badge value={word} tone="error" />
          {/each}
        </div>

        <div class="highlight-box aq-stack aq-gap-1">
          <span class="aq-muted highlight-label">該当箇所のハイライト</span>
          <p class="highlight-preview">
            {#each result.segments as segment, idx (idx)}
              {#if segment.matched}
                <mark class="ng-mark">{segment.text}</mark>
              {:else}
                {segment.text}
              {/if}
            {/each}
          </p>
        </div>

        <nav class="aq-cluster aq-gap-2" aria-label="NGワード検出時の操作">
          <Button
            variant="filled"
            tone="warning"
            size="sm"
            icon="inventory_2"
            {disabled}
            onClick={onTuckOff}
          >
            非公開ログへ退避
          </Button>
          <Button
            variant="outlined"
            size="sm"
            icon="edit"
            {disabled}
            onClick={onBackToEdit}
          >
            編集に戻る
          </Button>
          <Button
            variant="text"
            size="sm"
            icon="arrow_forward"
            {disabled}
            onClick={onContinue}
          >
            {hasAiStepNext
              ? "このまま続行（AI判定へ）"
              : "このまま続行して送信"}
          </Button>
        </nav>
      </div>
    </Card>
  </div>
{/if}

<style>
  .ng-alert-wrap :global(.aq-card) {
    background-color: color-mix(
      in srgb,
      var(--error-container) 30%,
      var(--surface-container-low)
    );
    border-color: var(--error);
  }

  .desc-text {
    margin: 0;
    font-size: 0.86rem;
    line-height: 1.55;
  }

  .highlight-box {
    padding: var(--aq-space-3);
    background-color: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-sm);
  }

  .highlight-label {
    font-size: 0.75rem;
    font-weight: 600;
  }

  .highlight-preview {
    margin: 0;
    font-size: 0.92rem;
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .ng-mark {
    padding: 0.05rem 0.22rem;
    font-weight: 700;
    text-decoration: underline wavy var(--error);
    color: var(--on-surface);
    background-color: color-mix(in srgb, var(--error) 28%, transparent);
    border-radius: var(--aq-radius-xs);
  }
</style>
