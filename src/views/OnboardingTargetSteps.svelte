<!-- 初回セットアップウィザードの Misskey / Mastodon 連携ステップ部品 -->
<script lang="ts">
  import {
    Badge,
    Button,
    Callout,
    Card,
    NumberInput,
    SegmentedButton,
    Switch,
    TextInput,
  } from "aquarim/svelte";
  import type { SegmentedItem } from "aquarim/svelte";
  import type { OnboardingState } from "../states/onboardingState.svelte.ts";

  interface Props {
    onboarding: OnboardingState;
  }

  let { onboarding }: Props = $props();

  const mastodonVisibilityOptions: readonly SegmentedItem[] = [
    { value: "public", label: "パブリック" },
    { value: "unlisted", label: "未収載" },
    { value: "private", label: "フォロワー" },
    { value: "direct", label: "ダイレクト" },
  ];
</script>

{#if onboarding.step === "misskey" && onboarding.misskeyTarget}
  <Card as="article" variant="outlined">
    <div class="aq-stack aq-gap-4">
      <div class="aq-stack aq-gap-2">
        <div>
          <Badge value={onboarding.stepBadgeLabel} tone="primary" />
        </div>
        <h2 class="step-heading">Misskey の連携（AVIF画像そのまま投稿対応）</h2>
        <p class="aq-muted guide-text">
          利用中の Misskey インスタンスURLを入力し、<strong
            >MiAuth ボタン</strong
          >を押すだけで必要な権限（ドライブ操作・ノート作成・アカウント確認）付きで自動連携できます。
        </p>
      </div>

      <Switch
        bind:checked={onboarding.misskeyTarget.enabled}
        label="Misskey を投稿先として有効にする"
      />

      <div class="input-action-row">
        <div class="input-grow">
          <TextInput
            type="url"
            bind:value={onboarding.misskeyTarget.endpoint}
            label="Misskey インスタンスURL"
            placeholder="https://misskey.io"
          />
        </div>
        <Button
          variant="outlined"
          size="sm"
          icon="refresh"
          loading={onboarding.misskeyCheck.loading}
          onClick={() => void onboarding.verifyMisskeyConnection()}
        >
          接続確認 / 上限取得
        </Button>
      </div>

      {#if onboarding.misskeyTarget.accountHandle || onboarding.misskeyTarget.token?.trim()}
        <Callout tone="success" icon="verified">
          連携済み:
          <strong>
            {onboarding.misskeyTarget.accountHandle
              ? `@${onboarding.misskeyTarget.accountHandle}`
              : "トークン設定済み"}
          </strong>
          （上限 {onboarding.misskeyTarget.maxTextLength} 文字 / 最大 {onboarding
            .misskeyTarget.maxFiles} 枚）
        </Callout>
      {/if}

      <div class="aq-cluster aq-gap-2">
        <Button
          variant="filled"
          size="sm"
          icon="login"
          onClick={onboarding.startMisskeyMiAuth}
        >
          Misskeyでログインして連携（MiAuth・おすすめ）
        </Button>
        <Button
          variant="text"
          size="sm"
          onClick={onboarding.toggleMisskeyManualToken}
        >
          {onboarding.showMisskeyManualToken
            ? "手動トークン入力を閉じる"
            : "手動でAPIトークンを入力する"}
        </Button>
      </div>

      {#if onboarding.showMisskeyManualToken}
        <div class="aq-stack aq-gap-2">
          <Callout tone="info">
            Misskey の「設定 → API → アクセストークンの発行」で、<strong
              >ドライブを操作する</strong
            >・<strong>ノートを作成・削除する</strong>（任意で<strong
              >ドライブを見る</strong
            >・<strong>アカウントの情報を見る</strong
            >）を許可して発行したトークンを貼り付けてください。
          </Callout>

          <div class="input-action-row">
            <div class="input-grow">
              <TextInput
                type={onboarding.showMisskeyToken ? "text" : "password"}
                autocomplete="off"
                bind:value={onboarding.misskeyTarget.token}
                label="Misskey APIトークン"
                placeholder="Misskey APIトークン"
              />
            </div>
            <Button
              variant="outlined"
              size="sm"
              icon={onboarding.showMisskeyToken
                ? "visibility_off"
                : "visibility"}
              onClick={onboarding.toggleMisskeyTokenVisibility}
            >
              {onboarding.showMisskeyToken ? "隠す" : "表示"}
            </Button>
          </div>
        </div>
      {/if}

      {#if onboarding.misskeyCheck.message}
        <Callout tone={onboarding.misskeyCheck.isError ? "error" : "success"}>
          {onboarding.misskeyCheck.message}
        </Callout>
      {/if}

      <div class="numeric-inline">
        <NumberInput
          bind:value={onboarding.misskeyTarget.maxFiles}
          min={1}
          max={20}
          unit="枚"
          label="最大添付枚数（既定 16）"
        />
      </div>

      <nav class="aq-cluster step-footer" aria-label="ステップ移動">
        <Button
          variant="text"
          size="sm"
          icon="arrow_back"
          onClick={onboarding.prevStep}
        >
          戻る
        </Button>
        <div class="aq-cluster aq-gap-2">
          <Button variant="text" size="sm" onClick={onboarding.skipMisskeyStep}>
            Misskeyをスキップ
          </Button>
          <Button
            variant="filled"
            size="sm"
            trailingIcon="arrow_forward"
            onClick={onboarding.nextStep}
          >
            次へ（{onboarding.nextStepDef?.shortLabel}）
          </Button>
        </div>
      </nav>
    </div>
  </Card>
{:else if onboarding.step === "mastodon" && onboarding.mastodonTarget}
  <Card as="article" variant="outlined">
    <div class="aq-stack aq-gap-4">
      <div class="aq-stack aq-gap-2">
        <div>
          <Badge value={onboarding.stepBadgeLabel} tone="primary" />
        </div>
        <h2 class="step-heading">
          Mastodon の連携（ブラウザ完結 OAuth 2.0 PKCE）
        </h2>
        <p class="aq-muted guide-text">
          利用中の Mastodon インスタンスURLを入力し、<strong
            >OAuth 2.0 ログインボタン</strong
          >を押すと動的アプリ登録によりブラウザ単体で安全に連携できます。使わない場合はスキップできます。
        </p>
      </div>

      <Switch
        bind:checked={onboarding.mastodonTarget.enabled}
        label="Mastodon を投稿先として有効にする"
      />

      <div class="input-action-row">
        <div class="input-grow">
          <TextInput
            type="url"
            bind:value={onboarding.mastodonTarget.endpoint}
            label="Mastodon インスタンスURL"
            placeholder="https://mastodon.social"
          />
        </div>
        <Button
          variant="outlined"
          size="sm"
          icon="refresh"
          loading={onboarding.mastodonCheck.loading}
          onClick={() => void onboarding.verifyMastodonConnection()}
        >
          接続確認 / 上限取得
        </Button>
      </div>

      {#if onboarding.mastodonTarget.accountHandle || onboarding.mastodonTarget.token?.trim()}
        <Callout tone="success" icon="verified">
          連携済み:
          <strong>
            {onboarding.mastodonTarget.accountHandle
              ? `@${onboarding.mastodonTarget.accountHandle}`
              : "トークン設定済み"}
          </strong>
          （上限 {onboarding.mastodonTarget.maxTextLength} 文字 / 最大 {onboarding
            .mastodonTarget.maxFiles} 枚）
        </Callout>
      {/if}

      <div class="aq-cluster aq-gap-2">
        <Button
          variant="filled"
          size="sm"
          icon="login"
          loading={onboarding.mastodonOAuthLoading}
          onClick={() => void onboarding.startMastodonOAuth()}
        >
          Mastodonでログインして連携（PKCE・おすすめ）
        </Button>
        <Button
          variant="text"
          size="sm"
          onClick={onboarding.toggleMastodonManualToken}
        >
          {onboarding.showMastodonManualToken
            ? "手動トークン入力を閉じる"
            : "手動でアクセストークンを入力する"}
        </Button>
      </div>

      {#if onboarding.showMastodonManualToken}
        <div class="aq-stack aq-gap-2">
          <Callout tone="info">
            Mastodon の「ユーザー設定 → 開発 → 新規アプリ」で
            <code>write:statuses</code>・<code>write:media</code>（任意で
            <code>read:accounts</code
            >）を付与して発行したアクセストークンを入力してください。
          </Callout>

          <div class="input-action-row">
            <div class="input-grow">
              <TextInput
                type={onboarding.showMastodonToken ? "text" : "password"}
                autocomplete="off"
                bind:value={onboarding.mastodonTarget.token}
                label="Mastodon アクセストークン"
                placeholder="Mastodon アクセストークン"
              />
            </div>
            <Button
              variant="outlined"
              size="sm"
              icon={onboarding.showMastodonToken
                ? "visibility_off"
                : "visibility"}
              onClick={onboarding.toggleMastodonTokenVisibility}
            >
              {onboarding.showMastodonToken ? "隠す" : "表示"}
            </Button>
          </div>
        </div>
      {/if}

      {#if onboarding.mastodonCheck.message}
        <Callout tone={onboarding.mastodonCheck.isError ? "error" : "success"}>
          {onboarding.mastodonCheck.message}
        </Callout>
      {/if}

      <SegmentedButton
        value={onboarding.mastodonTarget.mastodonVisibility ?? "public"}
        options={mastodonVisibilityOptions}
        size="sm"
        label="既定の公開範囲"
        onChange={(v) => {
          if (
            v === "public" ||
            v === "unlisted" ||
            v === "private" ||
            v === "direct"
          ) {
            onboarding.setMastodonVisibility(v);
          }
        }}
      />

      <nav class="aq-cluster step-footer" aria-label="ステップ移動">
        <Button
          variant="text"
          size="sm"
          icon="arrow_back"
          onClick={onboarding.prevStep}
        >
          戻る
        </Button>
        <div class="aq-cluster aq-gap-2">
          <Button
            variant="text"
            size="sm"
            onClick={onboarding.skipMastodonStep}
          >
            Mastodonをスキップ
          </Button>
          <Button
            variant="filled"
            size="sm"
            trailingIcon="arrow_forward"
            onClick={onboarding.nextStep}
          >
            次へ（{onboarding.nextStepDef?.shortLabel}）
          </Button>
        </div>
      </nav>
    </div>
  </Card>
{/if}

<style>
  .step-heading {
    margin: 0;
    font-size: 1.05rem;
    font-weight: 700;
  }

  .guide-text {
    margin: 0;
    font-size: 0.88rem;
    line-height: 1.6;
  }

  .input-action-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--aq-space-2);
  }

  .input-grow {
    flex: 1 1 15rem;
    min-inline-size: 0;
  }

  .numeric-inline {
    max-inline-size: 15rem;
  }

  .step-footer {
    justify-content: space-between;
    align-items: center;
    padding-block-start: var(--aq-space-3);
    border-block-start: 1px solid var(--outline-variant);
  }
</style>
