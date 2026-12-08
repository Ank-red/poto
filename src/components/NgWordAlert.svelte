<script lang="ts">
  import type { NgWordCheckResult } from "../core/types";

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

<!-- 前段ローカル NG ワード辞書ヒット時のハイライト確認パネル -->
{#if result && result.hit}
  <article
    class="border ng-alert-panel poto-stack"
    role="alert"
    aria-live="assertive"
  >
    <div class="row tiny-space wrap ng-header">
      <span class="ng-pill">NG WORD</span>
      <strong class="max">
        ローカル NG ワード辞書に {result.matchedWords.length} 語ヒットしました
      </strong>
    </div>

    <p class="ng-description">
      送信前に端末内のローカル辞書（オフライン照合）で注意が必要な語句を検出しました。内容を確認してから続行先を選んでください。
    </p>

    <!-- ヒット語タグ一覧 -->
    <div class="row wrap tiny-space ng-tags" aria-label="検出されたNGワード">
      {#each result.matchedWords as word (word)}
        <span class="ng-word-chip">{word}</span>
      {/each}
    </div>

    <!-- 該当箇所をハイライトした原文プレビュー -->
    <div class="highlight-box poto-stack">
      <span class="highlight-label">該当箇所のハイライト</span>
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

    <!-- 操作アクション -->
    <nav class="wrap tiny-space">
      <button
        type="button"
        class="small tuck-btn"
        {disabled}
        onclick={onTuckOff}
      >
        <i aria-hidden="true">inventory_2</i>
        <span>非公開ログへ退避</span>
      </button>
      <button
        type="button"
        class="border small"
        {disabled}
        onclick={onBackToEdit}
      >
        <i aria-hidden="true">edit</i>
        <span>編集に戻る</span>
      </button>
      <button
        type="button"
        class="transparent small"
        {disabled}
        onclick={onContinue}
      >
        <i aria-hidden="true">arrow_forward</i>
        <span>
          {hasAiStepNext ? "このまま続行（AI判定へ）" : "このまま続行して送信"}
        </span>
      </button>
    </nav>
  </article>
{/if}

<style>
  .ng-alert-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 1rem 1.1rem;
    border-radius: 1rem;
    border-color: var(--error);
    background: color-mix(
      in srgb,
      var(--error-container) 34%,
      var(--surface-container-low)
    );
  }

  .ng-header {
    font-size: 0.94rem;
    align-items: center;
  }

  .ng-header strong {
    min-width: 0;
  }

  .ng-pill {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    background: var(--error);
    color: var(--on-error);
  }

  .ng-description {
    font-size: 0.86rem;
    line-height: 1.55;
    color: var(--on-surface-variant);
  }

  .ng-tags {
    gap: 0.35rem;
  }

  .ng-word-chip {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    font-weight: 600;
    padding: 0.14rem 0.52rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--error) 18%, transparent);
    border: 1px solid color-mix(in srgb, var(--error) 50%, transparent);
    color: var(--error);
  }

  .highlight-box {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.75rem;
    border-radius: 0.75rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
  }

  .highlight-label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--on-surface-variant);
  }

  .highlight-preview {
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 0.92rem;
    line-height: 1.65;
  }

  .ng-mark {
    padding: 0.05rem 0.22rem;
    border-radius: 0.28rem;
    background: color-mix(in srgb, var(--error) 28%, transparent);
    color: var(--on-surface);
    font-weight: 700;
    text-decoration: underline wavy var(--error);
  }

  .tuck-btn {
    background: var(--poto-plum);
    color: var(--poto-on-plum);
  }
</style>
