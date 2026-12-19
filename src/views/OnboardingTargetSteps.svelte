<!-- 初回セットアップウィザードの Misskey / Mastodon 連携ステップ部品 -->
<script lang="ts">
  import type { OnboardingState } from "../states/onboardingState.svelte.ts";

  interface Props {
    onboarding: OnboardingState;
  }

  let { onboarding }: Props = $props();
</script>

{#if onboarding.step === "misskey" && onboarding.misskeyTarget}
  {@const mk = onboarding.misskeyTarget}
  <article class="border step-card poto-stack">
    <div class="step-title-block poto-stack">
      <span class="step-badge">{onboarding.stepBadgeLabel}</span>
      <h6>Misskey の連携（AVIF画像そのまま投稿対応）</h6>
      <p class="guide-text">
        利用中の Misskey インスタンスURLを入力し、<strong>MiAuth ボタン</strong
        >を押すだけで必要な権限（ドライブ操作・ノート作成・アカウント確認）付きで自動連携できます。
      </p>
    </div>

    <label class="switch poto-switch">
      <input type="checkbox" bind:checked={mk.enabled} />
      <span>Misskey を投稿先として有効にする</span>
    </label>

    <div class="row wrap tiny-space input-action-row">
      <div class="field label border input-grow">
        <input
          id="onb-mk-url"
          class="active"
          type="url"
          placeholder="https://misskey.io"
          bind:value={mk.endpoint}
        />
        <label class="active" for="onb-mk-url"> Misskey インスタンスURL </label>
      </div>
      <button
        type="button"
        class="border small"
        disabled={onboarding.misskeyCheck.loading}
        onclick={() => void onboarding.verifyMisskeyConnection()}
      >
        <i aria-hidden="true">refresh</i>
        <span>
          {onboarding.misskeyCheck.loading ? "確認中…" : "接続確認 / 上限取得"}
        </span>
      </button>
    </div>

    {#if mk.accountHandle || mk.token?.trim()}
      <div class="linked-banner">
        <i aria-hidden="true">verified</i>
        <span>
          連携済み:
          <strong>
            {mk.accountHandle ? `@${mk.accountHandle}` : "トークン設定済み"}
          </strong>
          （上限 {mk.maxTextLength} 文字 / 最大 {mk.maxFiles} 枚）
        </span>
      </div>
    {/if}

    <div class="row wrap tiny-space">
      <button
        type="button"
        class="small"
        onclick={onboarding.startMisskeyMiAuth}
      >
        <i aria-hidden="true">login</i>
        <span>Misskeyでログインして連携（MiAuth・おすすめ）</span>
      </button>
      <button
        type="button"
        class="transparent small"
        onclick={onboarding.toggleMisskeyManualToken}
      >
        <span>
          {onboarding.showMisskeyManualToken
            ? "手動トークン入力を閉じる"
            : "手動でAPIトークンを入力する"}
        </span>
      </button>
    </div>

    {#if onboarding.showMisskeyManualToken}
      <div class="guide-box">
        Misskey の「設定 → API → アクセストークンの発行」で、<strong
          >ドライブを操作する</strong
        >・<strong>ノートを作成・削除する</strong>（確認表示用に任意で<strong
          >アカウントの情報を見る</strong
        >）を許可して発行したトークンを貼り付けてください。
      </div>

      <div class="row wrap tiny-space input-action-row">
        <div class="field label border input-grow">
          <input
            id="onb-mk-token"
            class="active"
            type={onboarding.showMisskeyToken ? "text" : "password"}
            autocomplete="off"
            placeholder="Misskey APIトークン"
            bind:value={mk.token}
          />
          <label class="active" for="onb-mk-token"> Misskey APIトークン </label>
        </div>
        <button
          type="button"
          class="border small"
          onclick={onboarding.toggleMisskeyTokenVisibility}
        >
          <i aria-hidden="true">
            {onboarding.showMisskeyToken ? "visibility_off" : "visibility"}
          </i>
          <span>{onboarding.showMisskeyToken ? "隠す" : "表示"}</span>
        </button>
      </div>
    {/if}

    {#if onboarding.misskeyCheck.message}
      <p
        class="status-msg"
        class:is-error={onboarding.misskeyCheck.isError}
        class:is-ok={!onboarding.misskeyCheck.isError}
      >
        {onboarding.misskeyCheck.message}
      </p>
    {/if}

    <div class="numeric-inline">
      <div class="field label border">
        <input
          id="onb-mk-maxfiles"
          class="active"
          type="number"
          min={1}
          max={20}
          bind:value={mk.maxFiles}
        />
        <label class="active" for="onb-mk-maxfiles">
          最大添付枚数（既定 16）
        </label>
      </div>
    </div>

    <nav class="wrap step-footer">
      <button
        type="button"
        class="transparent small"
        onclick={onboarding.prevStep}
      >
        <i aria-hidden="true">arrow_back</i>
        <span>戻る</span>
      </button>
      <div class="row wrap tiny-space">
        <button
          type="button"
          class="transparent small"
          onclick={onboarding.skipMisskeyStep}
        >
          Misskeyをスキップ
        </button>
        <button type="button" class="small" onclick={onboarding.nextStep}>
          <span>次へ（{onboarding.nextStepDef?.shortLabel}）</span>
          <i aria-hidden="true">arrow_forward</i>
        </button>
      </div>
    </nav>
  </article>
{:else if onboarding.step === "mastodon" && onboarding.mastodonTarget}
  {@const md = onboarding.mastodonTarget}
  <article class="border step-card poto-stack">
    <div class="step-title-block poto-stack">
      <span class="step-badge">{onboarding.stepBadgeLabel}</span>
      <h6>Mastodon の連携（ブラウザ完結 OAuth 2.0 PKCE）</h6>
      <p class="guide-text">
        利用中の Mastodon インスタンスURLを入力し、<strong
          >OAuth 2.0 ログインボタン</strong
        >を押すと動的アプリ登録によりブラウザ単体で安全に連携できます。使わない場合はスキップできます。
      </p>
    </div>

    <label class="switch poto-switch">
      <input type="checkbox" bind:checked={md.enabled} />
      <span>Mastodon を投稿先として有効にする</span>
    </label>

    <div class="row wrap tiny-space input-action-row">
      <div class="field label border input-grow">
        <input
          id="onb-md-url"
          class="active"
          type="url"
          placeholder="https://mastodon.social"
          bind:value={md.endpoint}
        />
        <label class="active" for="onb-md-url">
          Mastodon インスタンスURL
        </label>
      </div>
      <button
        type="button"
        class="border small"
        disabled={onboarding.mastodonCheck.loading}
        onclick={() => void onboarding.verifyMastodonConnection()}
      >
        <i aria-hidden="true">refresh</i>
        <span>
          {onboarding.mastodonCheck.loading ? "確認中…" : "接続確認 / 上限取得"}
        </span>
      </button>
    </div>

    {#if md.accountHandle || md.token?.trim()}
      <div class="linked-banner">
        <i aria-hidden="true">verified</i>
        <span>
          連携済み:
          <strong>
            {md.accountHandle ? `@${md.accountHandle}` : "トークン設定済み"}
          </strong>
          （上限 {md.maxTextLength} 文字 / 最大 {md.maxFiles} 枚）
        </span>
      </div>
    {/if}

    <div class="row wrap tiny-space">
      <button
        type="button"
        class="small"
        disabled={onboarding.mastodonOAuthLoading}
        onclick={() => void onboarding.startMastodonOAuth()}
      >
        <i aria-hidden="true">login</i>
        <span>
          {onboarding.mastodonOAuthLoading
            ? "OAuth 準備中…"
            : "Mastodonでログインして連携（PKCE・おすすめ）"}
        </span>
      </button>
      <button
        type="button"
        class="transparent small"
        onclick={onboarding.toggleMastodonManualToken}
      >
        <span>
          {onboarding.showMastodonManualToken
            ? "手動トークン入力を閉じる"
            : "手動でアクセストークンを入力する"}
        </span>
      </button>
    </div>

    {#if onboarding.showMastodonManualToken}
      <div class="guide-box">
        Mastodon の「ユーザー設定 → 開発 → 新規アプリ」で
        <code>write:statuses</code>・<code>write:media</code
        >（確認表示用に任意で
        <code>read:accounts</code
        >）を付与して発行したアクセストークンを入力してください。
      </div>

      <div class="row wrap tiny-space input-action-row">
        <div class="field label border input-grow">
          <input
            id="onb-md-token"
            class="active"
            type={onboarding.showMastodonToken ? "text" : "password"}
            autocomplete="off"
            placeholder="Mastodon アクセストークン"
            bind:value={md.token}
          />
          <label class="active" for="onb-md-token">
            Mastodon アクセストークン
          </label>
        </div>
        <button
          type="button"
          class="border small"
          onclick={onboarding.toggleMastodonTokenVisibility}
        >
          <i aria-hidden="true">
            {onboarding.showMastodonToken ? "visibility_off" : "visibility"}
          </i>
          <span>{onboarding.showMastodonToken ? "隠す" : "表示"}</span>
        </button>
      </div>
    {/if}

    {#if onboarding.mastodonCheck.message}
      <p
        class="status-msg"
        class:is-error={onboarding.mastodonCheck.isError}
        class:is-ok={!onboarding.mastodonCheck.isError}
      >
        {onboarding.mastodonCheck.message}
      </p>
    {/if}

    <div class="visibility-block poto-stack">
      <span class="mini-label">既定の公開範囲</span>
      <nav class="group connected mode-nav" aria-label="Mastodon公開範囲">
        <button
          type="button"
          class="small"
          class:active={(md.mastodonVisibility ?? "public") === "public"}
          aria-pressed={(md.mastodonVisibility ?? "public") === "public"}
          onclick={() => onboarding.setMastodonVisibility("public")}
        >
          パブリック
        </button>
        <button
          type="button"
          class="small"
          class:active={md.mastodonVisibility === "unlisted"}
          aria-pressed={md.mastodonVisibility === "unlisted"}
          onclick={() => onboarding.setMastodonVisibility("unlisted")}
        >
          未収載
        </button>
        <button
          type="button"
          class="small"
          class:active={md.mastodonVisibility === "private"}
          aria-pressed={md.mastodonVisibility === "private"}
          onclick={() => onboarding.setMastodonVisibility("private")}
        >
          フォロワー
        </button>
        <button
          type="button"
          class="small"
          class:active={md.mastodonVisibility === "direct"}
          aria-pressed={md.mastodonVisibility === "direct"}
          onclick={() => onboarding.setMastodonVisibility("direct")}
        >
          ダイレクト
        </button>
      </nav>
    </div>

    <nav class="wrap step-footer">
      <button
        type="button"
        class="transparent small"
        onclick={onboarding.prevStep}
      >
        <i aria-hidden="true">arrow_back</i>
        <span>戻る</span>
      </button>
      <div class="row wrap tiny-space">
        <button
          type="button"
          class="transparent small"
          onclick={onboarding.skipMastodonStep}
        >
          Mastodonをスキップ
        </button>
        <button type="button" class="small" onclick={onboarding.nextStep}>
          <span>次へ（{onboarding.nextStepDef?.shortLabel}）</span>
          <i aria-hidden="true">arrow_forward</i>
        </button>
      </div>
    </nav>
  </article>
{/if}

<style>
  .step-card {
    display: flex;
    flex-direction: column;
    gap: 0.95rem;
    padding: 1.15rem 1.25rem;
    border-radius: 1rem;
  }

  .step-title-block {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .step-badge {
    align-self: flex-start;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    padding: 0.16rem 0.55rem;
    border-radius: 999px;
    background: var(--primary-container);
    color: var(--on-primary-container);
  }

  .step-title-block h6 {
    font-size: 1.02rem;
    font-weight: 700;
  }

  .guide-text {
    font-size: 0.88rem;
    line-height: 1.6;
    color: var(--on-surface-variant);
  }

  .guide-box {
    padding: 0.75rem 0.9rem;
    border-radius: 0.75rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
    font-size: 0.83rem;
    line-height: 1.55;
    color: var(--on-surface-variant);
  }

  .visibility-block {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .mini-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--on-surface-variant);
  }

  .mode-nav {
    display: flex;
    flex-wrap: wrap;
  }

  .input-action-row {
    align-items: center;
    gap: 0.5rem;
  }

  .input-grow {
    flex: 1 1 240px;
    min-width: 0;
    inline-size: 100%;
  }

  .linked-banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0.65rem 0.85rem;
    border-radius: 0.75rem;
    background: color-mix(
      in srgb,
      var(--primary-container) 40%,
      var(--surface-container)
    );
    border: 1px solid var(--primary);
    font-size: 0.85rem;
  }

  .status-msg {
    font-size: 0.8rem;
    line-height: 1.5;
  }

  .status-msg.is-ok {
    color: var(--primary);
  }

  .status-msg.is-error {
    color: var(--error);
  }

  .numeric-inline {
    max-inline-size: 240px;
  }

  .step-footer {
    justify-content: space-between;
    padding-top: 0.75rem;
    border-radius: 0;
    border-top: 1px solid var(--outline-variant);
    gap: 0.5rem;
  }

  @media (max-width: 600px) {
    .step-card {
      padding: 0.95rem;
    }

    .input-grow {
      flex-basis: 100%;
    }
  }
</style>
