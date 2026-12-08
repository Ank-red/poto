<script lang="ts">
  import type { NgWordSettings } from "../../core/types";
  import type { NgWordConfigController } from "../../states/featureConfigState.svelte.ts";

  interface NgWordSettingsSectionProps {
    ngWords: NgWordSettings;
    ngConfig: NgWordConfigController;
    idPrefix?: string;
    compact?: boolean;
  }

  let {
    ngWords,
    ngConfig,
    idPrefix = "ng",
    compact = false,
  }: NgWordSettingsSectionProps = $props();

  let advancedExpanded = $state<boolean>(false);
  const showAdvanced = $derived(!compact || advancedExpanded);

  function formatFetchedAt(iso?: string): string {
    if (!iso) {
      return "未取得";
    }
    try {
      return new Intl.DateTimeFormat("ja-JP", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  }
</script>

<!-- 前段ローカル共有 NG ワード辞書設定 -->
<div class="ng-settings poto-stack">
  <div class="row wrap tiny-space ng-top-bar">
    <label class="switch poto-switch max">
      <input type="checkbox" bind:checked={ngWords.enabled} />
      <span
        >送信前にローカル NG ワード辞書でチェックする（推奨・オフライン動作）</span
      >
    </label>
    {#if ngWords.enabled}
      <button
        type="button"
        class="border small"
        disabled={ngConfig.syncing}
        onclick={() => void ngConfig.syncEnabledSubscriptions(ngWords)}
      >
        <i aria-hidden="true">sync</i>
        <span>{ngConfig.syncing ? "最新化中…" : "辞書を最新化"}</span>
      </button>
    {/if}
  </div>

  {#if ngConfig.statusMessage}
    <p
      class="field-hint"
      class:is-error={ngConfig.statusIsError}
      class:is-ok={!ngConfig.statusIsError}
    >
      {ngConfig.statusMessage}
    </p>
  {/if}

  {#if ngWords.enabled}
    <!-- 共有公開辞書リスト購読一覧 -->
    <div class="sub-list poto-stack">
      <span class="mini-label">
        共有公開リスト（IndexedDB にキャッシュしオフラインで即時照合）
      </span>
      {#each ngWords.subscriptions as sub (sub.id)}
        {@const cached = ngConfig.caches[sub.id]}
        <div class="sub-card poto-stack">
          <div class="row wrap tiny-space sub-row">
            <label class="switch poto-switch max">
              <input type="checkbox" bind:checked={sub.enabled} />
              <span class="sub-name">{sub.name}</span>
            </label>
            {#if sub.license}
              <span class="license-pill">{sub.license}</span>
            {/if}
            {#if !sub.isPreset}
              <button
                type="button"
                class="transparent small delete-btn"
                aria-label={`${sub.name} を削除`}
                onclick={() =>
                  void ngConfig.removeSubscription(ngWords, sub.id)}
              >
                <i aria-hidden="true">delete</i>
              </button>
            {/if}
          </div>
          <div class="row wrap tiny-space sub-meta">
            <span class="mono-meta">
              {cached
                ? `${cached.words.length.toLocaleString()} 語キャッシュ済み（更新: ${formatFetchedAt(cached.fetchedAt)}）`
                : "未キャッシュ（「辞書を最新化」で取得）"}
            </span>
          </div>
        </div>
      {/each}
    </div>

    {#if compact}
      <div>
        <button
          type="button"
          class="transparent small"
          onclick={() => (advancedExpanded = !advancedExpanded)}
        >
          <i aria-hidden="true"
            >{showAdvanced ? "expand_less" : "expand_more"}</i
          >
          <span>
            {showAdvanced
              ? "カスタムURL追加・個別ワード編集を閉じる"
              : "カスタム購読URL追加・貼り付けインポート・個別ワード編集"}
          </span>
        </button>
      </div>
    {/if}

    {#if showAdvanced}
      <!-- カスタム購読 URL 追加（ClassroomAdventure/wordguard 等） -->
      <div class="sub-section poto-stack">
        <span class="mini-label">
          任意の公開リスト URL を購読追加（例: ClassroomAdventure/wordguard の
          raw URL 等）
        </span>
        <div class="url-grid">
          <div class="field label border">
            <input
              id={`${idPrefix}-sub-name`}
              class="active"
              type="text"
              placeholder="表示名（任意）"
              bind:value={ngConfig.newSubName}
            />
            <label class="active" for={`${idPrefix}-sub-name`}>リスト名</label>
          </div>
          <div class="field label border">
            <input
              id={`${idPrefix}-sub-url`}
              class="active"
              type="url"
              placeholder="https://raw.githubusercontent.com/.../words.txt"
              bind:value={ngConfig.newSubUrl}
            />
            <label class="active" for={`${idPrefix}-sub-url`}>
              辞書ファイル URL（テキスト / JSON）
            </label>
          </div>
        </div>
        <div>
          <button
            type="button"
            class="border small"
            disabled={ngConfig.syncing || !ngConfig.newSubUrl.trim()}
            onclick={() => void ngConfig.addCustomSubscription(ngWords)}
          >
            <i aria-hidden="true">add_link</i>
            <span>購読 URL を追加して取得</span>
          </button>
        </div>
      </div>

      <!-- テキスト貼り付けインポート -->
      <div class="sub-section poto-stack">
        <div class="field textarea label border">
          <textarea
            id={`${idPrefix}-paste-import`}
            class="active"
            rows={2}
            placeholder="1行1語・カンマ区切り・JSON配列で貼り付けてカスタムワードへ一括取り込み"
            bind:value={ngConfig.pasteImportText}></textarea>
          <label class="active" for={`${idPrefix}-paste-import`}>
            テキスト貼り付けインポート
          </label>
        </div>
        <div>
          <button
            type="button"
            class="border small"
            disabled={!ngConfig.pasteImportText.trim()}
            onclick={() => ngConfig.importPastedWords(ngWords)}
          >
            <i aria-hidden="true">playlist_add</i>
            <span>貼り付けテキストをカスタムワードへ取り込む</span>
          </button>
        </div>
      </div>

      <!-- カスタム NG ワード ＆ 除外ワード（ホワイトリスト） -->
      <div class="words-grid">
        <div class="sub-section poto-stack">
          <span class="mini-label">
            カスタム NG ワード（{ngWords.customWords.length}件）
          </span>
          <div class="row tiny-space inline-add-row">
            <div class="field label border max">
              <input
                id={`${idPrefix}-custom-word`}
                class="active"
                type="text"
                placeholder="追加したいNG語"
                bind:value={ngConfig.newCustomWord}
                onkeydown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.isComposing &&
                    e.keyCode !== 229
                  ) {
                    e.preventDefault();
                    ngConfig.addCustomWord(ngWords);
                  }
                }}
              />
              <label class="active" for={`${idPrefix}-custom-word`}>
                カスタムNGワード
              </label>
            </div>
            <button
              type="button"
              class="border small"
              disabled={!ngConfig.newCustomWord.trim()}
              onclick={() => ngConfig.addCustomWord(ngWords)}
            >
              追加
            </button>
          </div>
          {#if ngWords.customWords.length > 0}
            <div class="row wrap tiny-space word-chips">
              {#each ngWords.customWords as word (word)}
                <button
                  type="button"
                  class="word-chip"
                  title="クリックで削除"
                  onclick={() => ngConfig.removeCustomWord(ngWords, word)}
                >
                  <span>{word}</span>
                  <i aria-hidden="true">close</i>
                </button>
              {/each}
            </div>
          {/if}
        </div>

        <div class="sub-section poto-stack">
          <span class="mini-label">
            除外ワード / ホワイトリスト（{ngWords.excludedWords.length}件）
          </span>
          <div class="row tiny-space inline-add-row">
            <div class="field label border max">
              <input
                id={`${idPrefix}-excluded-word`}
                class="active"
                type="text"
                placeholder="誤検知を避けたい語"
                bind:value={ngConfig.newExcludedWord}
                onkeydown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.isComposing &&
                    e.keyCode !== 229
                  ) {
                    e.preventDefault();
                    ngConfig.addExcludedWord(ngWords);
                  }
                }}
              />
              <label class="active" for={`${idPrefix}-excluded-word`}>
                除外ワード
              </label>
            </div>
            <button
              type="button"
              class="border small"
              disabled={!ngConfig.newExcludedWord.trim()}
              onclick={() => ngConfig.addExcludedWord(ngWords)}
            >
              追加
            </button>
          </div>
          {#if ngWords.excludedWords.length > 0}
            <div class="row wrap tiny-space word-chips">
              {#each ngWords.excludedWords as word (word)}
                <button
                  type="button"
                  class="word-chip is-excluded"
                  title="クリックで削除"
                  onclick={() => ngConfig.removeExcludedWord(ngWords, word)}
                >
                  <span>{word}</span>
                  <i aria-hidden="true">close</i>
                </button>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    {/if}
  {/if}
</div>

<style>
  .ng-settings {
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    min-width: 0;
  }

  .ng-top-bar {
    align-items: center;
  }

  .mini-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--on-surface-variant);
  }

  .sub-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .sub-card {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.65rem 0.8rem;
    border-radius: 0.8rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
  }

  .sub-row {
    align-items: center;
  }

  .sub-name {
    font-size: 0.84rem;
    font-weight: 600;
    color: var(--on-surface);
  }

  .license-pill {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 600;
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    background: var(--surface-container-highest);
    color: var(--on-surface-variant);
  }

  .delete-btn {
    color: var(--error);
    padding-inline: 0.4rem;
  }

  .sub-meta {
    padding-inline-start: 0.15rem;
  }

  .mono-meta {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    color: var(--on-surface-variant);
  }

  .sub-section {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem 0.85rem;
    border-radius: 0.8rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
    min-width: 0;
  }

  .url-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
    gap: 0.55rem;
  }

  .words-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
  }

  .inline-add-row {
    align-items: center;
  }

  .word-chips {
    gap: 0.35rem;
  }

  .word-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    block-size: 1.7rem;
    padding: 0 0.5rem;
    margin: 0;
    font-size: 0.74rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--error) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--error) 40%, transparent);
    color: var(--error);
  }

  .word-chip:active {
    border-radius: 999px !important;
  }

  .word-chip.is-excluded {
    background: var(--primary-container);
    border-color: var(--primary);
    color: var(--on-primary-container);
  }

  .word-chip i {
    font-size: 0.88rem;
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

  @media (max-width: 600px) {
    .url-grid,
    .words-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
