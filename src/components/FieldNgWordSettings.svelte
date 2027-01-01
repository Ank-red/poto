<script lang="ts">
  import {
    Accordion,
    Badge,
    Button,
    Callout,
    Card,
    Chip,
    Switch,
    TextArea,
    TextInput,
  } from "aquarim/svelte";
  import type { NgWordSettings } from "../core/types.ts";
  import type { NgWordConfigController } from "../states/featureConfigState.svelte.ts";

  interface NgWordSettingsSectionProps {
    ngWords: NgWordSettings;
    ngConfig: NgWordConfigController;
    idPrefix?: string;
    compact?: boolean;
  }

  let {
    ngWords = $bindable(),
    ngConfig,
    idPrefix: _idPrefix = "ng",
    compact = false,
  }: NgWordSettingsSectionProps = $props();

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
  function formatCacheSummary(subId: string): string {
    const cached = ngConfig.caches[subId];
    return cached
      ? `${cached.words.length.toLocaleString()} 語キャッシュ済み（更新: ${formatFetchedAt(cached.fetchedAt)}）`
      : "未キャッシュ（「辞書を最新化」で取得）";
  }
</script>

<div class="aq-stack aq-gap-3">
  <div class="aq-cluster top-bar">
    <div class="grow-switch">
      <Switch
        bind:checked={ngWords.enabled}
        label="送信前にローカル NG ワード辞書でチェックする"
        description="推奨・端末内のキャッシュを用いてオフラインで即時照合します"
      />
    </div>
    {#if ngWords.enabled}
      <Button
        variant="outlined"
        size="sm"
        icon="sync"
        loading={ngConfig.syncing}
        onClick={() => void ngConfig.syncEnabledSubscriptions(ngWords)}
      >
        辞書を最新化
      </Button>
    {/if}
  </div>

  {#if ngConfig.statusMessage}
    <Callout tone={ngConfig.statusIsError ? "error" : "success"}>
      {ngConfig.statusMessage}
    </Callout>
  {/if}

  {#if ngWords.enabled}
    <Card
      title="共有公開辞書リスト"
      subtitle="IndexedDB にキャッシュしオフラインで照合します"
      headingLevel={4}
    >
      <div class="aq-stack aq-gap-2">
        {#each ngWords.subscriptions as sub (sub.id)}
          <div class="sub-item aq-stack aq-gap-1">
            <div class="aq-cluster sub-row">
              <div class="grow-switch">
                <Switch bind:checked={sub.enabled} label={sub.name} />
              </div>
              <div class="aq-cluster aq-gap-2">
                {#if sub.license}
                  <Badge value={sub.license} tone="neutral" />
                {/if}
                {#if !sub.isPreset}
                  <Button
                    variant="text"
                    tone="error"
                    size="sm"
                    icon="delete"
                    ariaLabel={`${sub.name} を削除`}
                    onClick={() =>
                      void ngConfig.removeSubscription(ngWords, sub.id)}
                  />
                {/if}
              </div>
            </div>
            <span class="aq-mono aq-muted cache-meta">
              {formatCacheSummary(sub.id)}
            </span>
          </div>
        {/each}
      </div>
    </Card>

    {#snippet advancedContent()}
      <div class="aq-stack aq-gap-3">
        <Card
          title="公開リスト URL を購読追加"
          subtitle="任意のテキスト（1行1語）または JSON 配列の辞書 URL（https のみ）を追加できます"
          headingLevel={4}
        >
          <div class="aq-stack aq-gap-3">
            <div class="url-grid">
              <TextInput
                bind:value={ngConfig.newSubName}
                label="リスト名（任意）"
                placeholder="表示名"
              />
              <TextInput
                type="url"
                bind:value={ngConfig.newSubUrl}
                label="辞書ファイル URL"
                placeholder="https://raw.githubusercontent.com/.../words.txt"
              />
            </div>
            <div>
              <Button
                variant="outlined"
                size="sm"
                icon="add_link"
                loading={ngConfig.syncing}
                disabled={!ngConfig.newSubUrl.trim()}
                onClick={() => void ngConfig.addCustomSubscription(ngWords)}
              >
                購読 URL を追加して取得
              </Button>
            </div>
          </div>
        </Card>

        <Card title="テキスト貼り付け一括インポート" headingLevel={4}>
          <div class="aq-stack aq-gap-2">
            <TextArea
              bind:value={ngConfig.pasteImportText}
              rows={2}
              label="単語リストテキスト"
              placeholder="1行1語・カンマ区切り・JSON配列で貼り付けてカスタムワードへ一括取り込み"
            />
            <div>
              <Button
                variant="outlined"
                size="sm"
                icon="playlist_add"
                disabled={!ngConfig.pasteImportText.trim()}
                onClick={() => ngConfig.importPastedWords(ngWords)}
              >
                カスタムワードへ取り込む
              </Button>
            </div>
          </div>
        </Card>

        <div class="words-grid">
          <Card
            title={`カスタム NG ワード（${ngWords.customWords.length}件）`}
            headingLevel={4}
          >
            <div class="aq-stack aq-gap-2">
              <div class="inline-add">
                <div class="grow-switch">
                  <TextInput
                    bind:value={ngConfig.newCustomWord}
                    ariaLabel="カスタムNGワードを追加"
                    placeholder="追加したいNG語"
                    onEnter={() => ngConfig.addCustomWord(ngWords)}
                  />
                </div>
                <Button
                  variant="outlined"
                  size="sm"
                  icon="add"
                  disabled={!ngConfig.newCustomWord.trim()}
                  onClick={() => ngConfig.addCustomWord(ngWords)}
                >
                  追加
                </Button>
              </div>
              {#if ngWords.customWords.length > 0}
                <div class="aq-cluster aq-gap-1">
                  {#each ngWords.customWords as word (word)}
                    <Chip
                      label={word}
                      tone="error"
                      removeLabel={`${word} を削除`}
                      onRemove={() => ngConfig.removeCustomWord(ngWords, word)}
                    />
                  {/each}
                </div>
              {/if}
            </div>
          </Card>

          <Card
            title={`除外ワード / ホワイトリスト（${ngWords.excludedWords.length}件）`}
            headingLevel={4}
          >
            <div class="aq-stack aq-gap-2">
              <div class="inline-add">
                <div class="grow-switch">
                  <TextInput
                    bind:value={ngConfig.newExcludedWord}
                    ariaLabel="除外ワードを追加"
                    placeholder="誤検知を避けたい語"
                    onEnter={() => ngConfig.addExcludedWord(ngWords)}
                  />
                </div>
                <Button
                  variant="outlined"
                  size="sm"
                  icon="add"
                  disabled={!ngConfig.newExcludedWord.trim()}
                  onClick={() => ngConfig.addExcludedWord(ngWords)}
                >
                  追加
                </Button>
              </div>
              {#if ngWords.excludedWords.length > 0}
                <div class="aq-cluster aq-gap-1">
                  {#each ngWords.excludedWords as word (word)}
                    <Chip
                      label={word}
                      tone="primary"
                      removeLabel={`${word} を削除`}
                      onRemove={() =>
                        ngConfig.removeExcludedWord(ngWords, word)}
                    />
                  {/each}
                </div>
              {/if}
            </div>
          </Card>
        </div>
      </div>
    {/snippet}

    {#if compact}
      <Accordion
        title="カスタム購読URL追加・貼り付けインポート・個別ワード編集"
      >
        {@render advancedContent()}
      </Accordion>
    {:else}
      {@render advancedContent()}
    {/if}
  {/if}
</div>

<style>
  .top-bar {
    justify-content: space-between;
    align-items: center;
  }

  .grow-switch {
    flex: 1 1 14rem;
    min-inline-size: 0;
  }

  .sub-item {
    padding: var(--aq-space-2) var(--aq-space-3);
    background-color: var(--surface-container-low);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-sm);
  }

  .sub-row {
    justify-content: space-between;
    align-items: center;
  }

  .cache-meta {
    font-size: 0.74rem;
  }

  .url-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
    gap: var(--aq-space-2);
  }

  .words-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
    gap: var(--aq-space-3);
  }

  .inline-add {
    display: flex;
    align-items: center;
    gap: var(--aq-space-2);
  }
</style>
