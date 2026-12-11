<script lang="ts">
  import { onDestroy } from "svelte";
  import AiFilterSettingsSection from "../components/settings/AiFilterSettingsSection.svelte";
  import ImageConvertSettingsSection from "../components/settings/ImageConvertSettingsSection.svelte";
  import NgWordSettingsSection from "../components/settings/NgWordSettingsSection.svelte";
  import type { AppState } from "../states/appState.svelte.ts";
  import {
    OnboardingState,
    type OnboardingStepId,
  } from "../states/onboardingState.svelte.ts";

  interface OnboardingViewProps {
    app: AppState;
    initialStep?: OnboardingStepId;
  }

  let { app, initialStep = "ai" }: OnboardingViewProps = $props();

  const onboarding = new OnboardingState({
    onPersistDraft: (draft) => app.handlePersistSettingsSilently(draft),
    onComplete: (finalSettings) => app.handleCompleteOnboarding(finalSettings),
    onRefreshXOAuth: () => app.refreshXOAuthSession(),
    onNgWordCachesUpdated: (caches) => app.handleNgWordCachesUpdated(caches),
  });

  // svelte-ignore state_referenced_locally
  onboarding.loadFrom(app.settings, app.xOAuthSession, initialStep);

  // 起動直後に非同期解決される X OAuth セッション状態をドラフトを壊さず追従同期する
  $effect(() => {
    onboarding.syncXOAuthSession(app.xOAuthSession);
  });

  onDestroy(onboarding.destroy);
</script>

<!-- 初回セットアップ（6ステップ・個別スキップ対応オンボーディング）画面 -->
<section
  class="onboarding-shell poto-stack"
  aria-label="初回セットアップガイド"
>
  <!-- 導入ヘッダー -->
  <article class="border intro-card poto-stack">
    <div class="row wrap intro-head">
      <div class="max header-text poto-stack">
        <h5>poto へようこそ</h5>
        <p class="intro-sub">
          使い始める前に、AI文面フィルタ・共有NGワード辞書・投稿先（Misskey /
          Mastodon /
          X）・画像変換を設定しましょう。各ステップは個別にスキップして後から設定できます。
        </p>
      </div>
      <button
        type="button"
        class="transparent small"
        onclick={onboarding.skipAllAndStart}
      >
        あとで設定する
      </button>
    </div>

    <!-- ステップインジケータ（配列定義から動的生成） -->
    <nav class="group connected step-nav" aria-label="セットアップ手順">
      {#each onboarding.steps as stepDef, idx (stepDef.id)}
        <button
          type="button"
          class="small"
          class:active={onboarding.step === stepDef.id}
          aria-pressed={onboarding.step === stepDef.id}
          aria-current={onboarding.step === stepDef.id ? "step" : undefined}
          onclick={() => onboarding.goToStep(stepDef.id)}
        >
          <span>{idx + 1}. {stepDef.shortLabel}</span>
        </button>
      {/each}
    </nav>
  </article>

  <!-- ステップ遷移アニメーションコンテナ -->
  <div class="wizard-stage">
    {#key onboarding.step}
      <div
        class="wizard-step-motion"
        class:is-forward={onboarding.transitionDirection === 1}
        class:is-backward={onboarding.transitionDirection === -1}
        class:is-reduced-motion={onboarding.draft.reduceMotion}
      >
        <!-- Step 1: AI文面フィルタのプロバイダ選択 -->
        {#if onboarding.step === "ai"}
          <article class="border step-card poto-stack">
            <div class="step-title-block poto-stack">
              <span class="step-badge">{onboarding.stepBadgeLabel}</span>
              <h6>AI文面フィルタの選択</h6>
              <p class="guide-text">
                投稿前に、書いた内容の要点を1〜2文でまとめて表示します。愚痴や不満は止めずにそのまま投稿し、特定の相手への誹謗中傷や個人情報の晒しなど、よほど攻撃的・危険な場合だけ<strong
                  >revise（元の口調のまま攻撃部分を丸めた案）</strong
                >や<strong>drop（非公開ログへ退避）</strong
                >を提案します。まず利用する AI
                方式を選んでください（ブラウザ組み込み AI
                対応端末ではAPIキー不要で利用できます）。
              </p>
            </div>

            <AiFilterSettingsSection
              draft={onboarding.draft}
              aiConfig={onboarding.aiConfig}
              showGeminiKey={onboarding.showGeminiKey}
              geminiCheck={onboarding.geminiCheck}
              idPrefix="onb-ai"
              onSelectProvider={onboarding.selectAiProvider}
              onSelectStrictness={onboarding.setAiStrictness}
              onSelectThinkingLevel={onboarding.setAiThinkingLevel}
              onToggleGeminiKeyVisibility={onboarding.toggleGeminiKeyVisibility}
              onVerifyGeminiKey={() => void onboarding.verifyGeminiKey()}
            />

            <nav class="wrap step-footer">
              <button
                type="button"
                class="transparent small"
                onclick={onboarding.nextStep}
              >
                スキップして次へ
              </button>
              <button type="button" class="small" onclick={onboarding.nextStep}>
                <span>次へ（{onboarding.nextStepDef?.shortLabel}）</span>
                <i aria-hidden="true">arrow_forward</i>
              </button>
            </nav>
          </article>
        {/if}

        <!-- Step 2: 前段ローカル共有 NG ワード辞書 -->
        {#if onboarding.step === "ngwords"}
          <article class="border step-card poto-stack">
            <div class="step-title-block poto-stack">
              <span class="step-badge">{onboarding.stepBadgeLabel}</span>
              <h6>共有 NG ワード辞書（AI判定の前段・オフライン動作）</h6>
              <p class="guide-text">
                AI
                判定より前に端末内で即時照合し、不適切表現や避けたい語句のうっかり投稿を防ぎます。既定の公開辞書（MIT
                / Unlicense）はデフォルト ON で IndexedDB にキャッシュされます。
              </p>
            </div>

            <NgWordSettingsSection
              ngWords={onboarding.draft.ngWords}
              ngConfig={onboarding.ngConfig}
              idPrefix="onb-ng"
              compact={true}
            />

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
                  onclick={onboarding.nextStep}
                >
                  スキップして次へ
                </button>
                <button
                  type="button"
                  class="small"
                  onclick={onboarding.nextStep}
                >
                  <span>次へ（{onboarding.nextStepDef?.shortLabel}）</span>
                  <i aria-hidden="true">arrow_forward</i>
                </button>
              </div>
            </nav>
          </article>
        {/if}

        <!-- Step 2: Misskey 連携設定（MiAuth ワンクリック + 手動フォールバック） -->
        {#if onboarding.step === "misskey" && onboarding.misskeyTarget}
          {@const mk = onboarding.misskeyTarget}
          <article class="border step-card poto-stack">
            <div class="step-title-block poto-stack">
              <span class="step-badge">{onboarding.stepBadgeLabel}</span>
              <h6>Misskey の連携（AVIF画像そのまま投稿対応）</h6>
              <p class="guide-text">
                利用中の Misskey インスタンスURLを入力し、<strong
                  >MiAuth ボタン</strong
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
                <label class="active" for="onb-mk-url">
                  Misskey インスタンスURL
                </label>
              </div>
              <button
                type="button"
                class="border small"
                disabled={onboarding.misskeyCheck.loading}
                onclick={() => void onboarding.verifyMisskeyConnection()}
              >
                <i aria-hidden="true">refresh</i>
                <span>
                  {onboarding.misskeyCheck.loading
                    ? "確認中…"
                    : "接続確認 / 上限取得"}
                </span>
              </button>
            </div>

            {#if mk.accountHandle || mk.token?.trim()}
              <div class="linked-banner">
                <i aria-hidden="true">verified</i>
                <span>
                  連携済み:
                  <strong>
                    {mk.accountHandle
                      ? `@${mk.accountHandle}`
                      : "トークン設定済み"}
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
                >・<strong>ノートを作成・削除する</strong
                >（確認表示用に任意で<strong>アカウントの情報を見る</strong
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
                  <label class="active" for="onb-mk-token">
                    Misskey APIトークン
                  </label>
                </div>
                <button
                  type="button"
                  class="border small"
                  onclick={onboarding.toggleMisskeyTokenVisibility}
                >
                  <i aria-hidden="true">
                    {onboarding.showMisskeyToken
                      ? "visibility_off"
                      : "visibility"}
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
                <button
                  type="button"
                  class="small"
                  onclick={onboarding.nextStep}
                >
                  <span>次へ（{onboarding.nextStepDef?.shortLabel}）</span>
                  <i aria-hidden="true">arrow_forward</i>
                </button>
              </div>
            </nav>
          </article>
        {/if}

        <!-- Step 3: Mastodon 連携設定（OAuth 2.0 PKCE + 手動フォールバック） -->
        {#if onboarding.step === "mastodon" && onboarding.mastodonTarget}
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
                  {onboarding.mastodonCheck.loading
                    ? "確認中…"
                    : "接続確認 / 上限取得"}
                </span>
              </button>
            </div>

            {#if md.accountHandle || md.token?.trim()}
              <div class="linked-banner">
                <i aria-hidden="true">verified</i>
                <span>
                  連携済み:
                  <strong>
                    {md.accountHandle
                      ? `@${md.accountHandle}`
                      : "トークン設定済み"}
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
                    {onboarding.showMastodonToken
                      ? "visibility_off"
                      : "visibility"}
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
              <nav
                class="group connected mode-nav"
                aria-label="Mastodon公開範囲"
              >
                <button
                  type="button"
                  class="small"
                  class:active={(md.mastodonVisibility ?? "public") ===
                    "public"}
                  aria-pressed={(md.mastodonVisibility ?? "public") ===
                    "public"}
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
                <button
                  type="button"
                  class="small"
                  onclick={onboarding.nextStep}
                >
                  <span>次へ（{onboarding.nextStepDef?.shortLabel}）</span>
                  <i aria-hidden="true">arrow_forward</i>
                </button>
              </div>
            </nav>
          </article>
        {/if}

        <!-- Step 4: X連携（任意・3モード選択） -->
        {#if onboarding.step === "x" && onboarding.xTarget}
          {@const xt = onboarding.xTarget}
          <article class="border step-card poto-stack">
            <div class="step-title-block poto-stack">
              <span class="step-badge">{onboarding.stepBadgeLabel}</span>
              <h6>X（旧Twitter）の連携（任意・後回しOK）</h6>
              <p class="guide-text">
                X API は従量課金・CORS制約があるため、用途に合わせて 3
                つの方式から選べます。添付上限は 4 枚・日本語は約 140 文字（280
                ウェイト）です。使わない場合はスキップできます。
              </p>
            </div>

            <label class="switch poto-switch">
              <input type="checkbox" bind:checked={xt.enabled} />
              <span>X を投稿先として有効にする</span>
            </label>

            {#if xt.enabled}
              <nav
                class="group connected mode-nav"
                aria-label="X 連携方式の選択"
              >
                <button
                  type="button"
                  class="small"
                  class:active={onboarding.currentXMode === "intent"}
                  aria-pressed={onboarding.currentXMode === "intent"}
                  onclick={() => onboarding.selectXMode("intent")}
                >
                  無料 Web Intent
                </button>
                <button
                  type="button"
                  class="small"
                  class:active={onboarding.currentXMode === "oauth"}
                  aria-pressed={onboarding.currentXMode === "oauth"}
                  onclick={() => onboarding.selectXMode("oauth")}
                >
                  OAuth 自動投稿
                </button>
                <button
                  type="button"
                  class="small"
                  class:active={onboarding.currentXMode === "relay"}
                  aria-pressed={onboarding.currentXMode === "relay"}
                  onclick={() => onboarding.selectXMode("relay")}
                >
                  外部中継URL
                </button>
              </nav>

              {#if onboarding.currentXMode === "intent"}
                <div class="guide-box">
                  <strong>無料・設定ゼロ（おすすめ）:</strong>
                  AIフィルタを通過した本文を X の公式投稿画面（スマホは公式アプリ）へ自動入力して開きます。API課金は不要です（添付画像のみ
                  X 側画面で手動選択します）。
                </div>
              {:else if onboarding.currentXMode === "oauth"}
                <div class="guide-box">
                  <strong>Cloudflare Workers 同居 OAuth 2.0 PKCE:</strong>
                  <code>poto.ank.red</code> の Worker 経由で完全自動投稿します（X
                  API の従量課金クレジットが必要・X宛てのAVIF画像のみ自動でJPEG変換して送信します）。
                </div>

                {#if onboarding.xOAuthSession.connected}
                  <div class="linked-banner">
                    <i aria-hidden="true">verified</i>
                    <span class="max">
                      X 連携済み:
                      <strong>
                        {onboarding.xOAuthSession.username
                          ? `@${onboarding.xOAuthSession.username}`
                          : "ログイン済み"}
                      </strong>
                    </span>
                    <button
                      type="button"
                      class="transparent small"
                      onclick={() => void onboarding.logoutXOAuth()}
                    >
                      連携解除
                    </button>
                  </div>
                {:else if onboarding.xOAuthSession.configured}
                  <div>
                    <button
                      type="button"
                      class="small"
                      onclick={onboarding.startXOAuth}
                    >
                      <i aria-hidden="true">login</i>
                      <span>X でログインして連携（OAuth 2.0）</span>
                    </button>
                  </div>
                {:else}
                  <p class="status-msg is-error">
                    この環境では <code>X_CLIENT_ID</code> が未設定のため OAuth
                    ログインを利用できません。Cloudflare Workers の Secrets に
                    <code>X_CLIENT_ID</code>（と必要に応じ
                    <code>X_CLIENT_SECRET</code>）を設定するか、「無料 Web
                    Intent」を選んでください。
                  </p>
                {/if}
              {:else}
                <div class="guide-box">
                  自前の Cloudflare Workers 等で構築した中継プロキシ（<code
                    >POST multipart/form-data</code
                  >
                  の <code>text</code>, <code>files</code> を受理）のURLを指定します。
                </div>

                <div class="field label border">
                  <input
                    id="onb-x-endpoint"
                    class="active"
                    type="url"
                    placeholder="https://your-worker.workers.dev/x/post"
                    bind:value={xt.endpoint}
                  />
                  <label class="active" for="onb-x-endpoint">
                    X 中継エンドポイントURL
                  </label>
                </div>
              {/if}
            {/if}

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
                  onclick={onboarding.skipXStep}
                >
                  Xをスキップ
                </button>
                <button
                  type="button"
                  class="small"
                  onclick={onboarding.nextStep}
                >
                  <span>次へ（{onboarding.nextStepDef?.shortLabel}）</span>
                  <i aria-hidden="true">arrow_forward</i>
                </button>
              </div>
            </nav>
          </article>
        {/if}

        <!-- Step 6: 画像変換オプション ＆ 完了サマリー -->
        {#if onboarding.step === "media"}
          <article class="border step-card poto-stack">
            <div class="step-title-block poto-stack">
              <span class="step-badge">{onboarding.stepBadgeLabel}</span>
              <h6>画像変換オプション ＆ セットアップ完了</h6>
              <p class="guide-text">
                送信前の画像変換（無変換 / WebP /
                AVIF）を選択し、設定内容を確認して poto
                を開始します。すべて後から「設定」モーダルで変更できます。
              </p>
            </div>

            <ImageConvertSettingsSection
              imageConvert={onboarding.draft.imageConvert}
              idPrefix="onb-media"
              onSelectFormat={onboarding.selectImageConvertFormat}
              onSelectQualityMode={onboarding.selectImageQualityMode}
            />

            <div class="summary-box poto-stack">
              <strong>現在のセットアップ内容</strong>
              <ul class="poto-stack">
                <li>AI文面フィルタ: {onboarding.aiSummaryLabel}</li>
                <li>共有 NG ワード辞書: {onboarding.ngWordSummaryLabel}</li>
                <li>画像変換: {onboarding.imageConvertSummaryLabel}</li>
                <li>
                  有効な投稿先:
                  {onboarding.enabledTargetSummaries.length > 0
                    ? onboarding.enabledTargetSummaries.join(" / ")
                    : "なし（後からターゲットバーや設定でONにできます）"}
                </li>
              </ul>
            </div>

            <label class="switch poto-switch">
              <input
                type="checkbox"
                bind:checked={onboarding.draft.reduceMotion}
              />
              <span>画面遷移アニメーションを抑える（設定画面からも変更可）</span
              >
            </label>

            <nav class="wrap step-footer">
              <button
                type="button"
                class="transparent small"
                onclick={onboarding.prevStep}
              >
                <i aria-hidden="true">arrow_back</i>
                <span>戻る</span>
              </button>
              <button type="button" onclick={onboarding.finishSetup}>
                <i aria-hidden="true">check</i>
                <span>セットアップを完了して使い始める</span>
              </button>
            </nav>
          </article>
        {/if}
      </div>
    {/key}
  </div>
</section>

<style>
  .onboarding-shell {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }

  .intro-card,
  .step-card {
    display: flex;
    flex-direction: column;
    gap: 0.95rem;
    padding: 1.15rem 1.25rem;
    border-radius: 1rem;
  }

  .intro-head {
    align-items: flex-start;
    gap: 0.65rem;
  }

  .header-text {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }

  .header-text h5 {
    font-size: 1.18rem;
    font-weight: 700;
  }

  .intro-sub {
    font-size: 0.86rem;
    line-height: 1.55;
    color: var(--on-surface-variant);
  }

  .step-nav {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.2rem;
    inline-size: 100%;
  }

  .step-nav > button {
    padding-inline: 0.35rem;
    min-width: 0;
    font-size: 0.8rem;
  }

  .step-nav > button > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .wizard-stage {
    overflow-x: clip;
  }

  .wizard-step-motion.is-forward {
    animation: wizard-slide-forward 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .wizard-step-motion.is-backward {
    animation: wizard-slide-backward 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .wizard-step-motion.is-reduced-motion {
    animation: none !important;
  }

  @keyframes wizard-slide-forward {
    from {
      opacity: 0;
      transform: translateX(20px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @keyframes wizard-slide-backward {
    from {
      opacity: 0;
      transform: translateX(-20px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .wizard-step-motion.is-forward,
    .wizard-step-motion.is-backward {
      animation: none !important;
    }
  }

  .mode-nav {
    display: flex;
    flex-wrap: wrap;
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

  .summary-box {
    padding: 0.85rem 1rem;
    border-radius: 0.75rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
    font-size: 0.85rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .summary-box ul {
    padding-left: 1.2rem;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    color: var(--on-surface-variant);
  }

  .step-footer {
    justify-content: space-between;
    padding-top: 0.75rem;
    border-radius: 0;
    border-top: 1px solid var(--outline-variant);
    gap: 0.5rem;
  }

  @media (max-width: 600px) {
    .intro-card,
    .step-card {
      padding: 0.95rem;
    }

    .step-nav {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
    }

    .step-nav > button {
      flex: 1 1 auto;
      padding-inline: 0.5rem;
    }

    .input-grow {
      flex-basis: 100%;
    }
  }
</style>
