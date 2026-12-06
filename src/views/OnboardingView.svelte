<script lang="ts">
  import type { AppState } from "../states/appState.svelte.ts";
  import {
    OnboardingState,
    type OnboardingStep,
  } from "../states/onboardingState.svelte.ts";

  interface OnboardingViewProps {
    app: AppState;
    initialStep?: OnboardingStep;
  }

  let { app, initialStep = 1 }: OnboardingViewProps = $props();

  const onboarding = new OnboardingState({
    onPersistDraft: (draft) => app.handlePersistSettingsSilently(draft),
    onComplete: (finalSettings) => app.handleCompleteOnboarding(finalSettings),
    onRefreshXOAuth: () => app.refreshXOAuthSession(),
  });

  // svelte-ignore state_referenced_locally
  onboarding.loadFrom(app.settings, app.xOAuthSession, initialStep);
</script>

<!-- 初回セットアップ（3ステップオンボーディング）画面 -->
<section class="onboarding-shell" aria-label="初回セットアップガイド">
  <!-- 導入ヘッダー -->
  <article class="border round intro-card">
    <div class="row wrap intro-head">
      <div class="max header-text">
        <h5>poto へようこそ</h5>
        <p class="intro-sub">
          使い始める前に、AI文面フィルタと投稿先（Misskey /
          X）を設定しましょう。任意項目はすべてスキップして後から設定できます。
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

    <!-- ステップインジケータ -->
    <nav class="group connected step-nav" aria-label="セットアップ手順">
      <button
        type="button"
        class="small"
        class:active={onboarding.step === 1}
        onclick={() => onboarding.goToStep(1)}
      >
        <span>1. AIフィルタ</span>
      </button>
      <button
        type="button"
        class="small"
        class:active={onboarding.step === 2}
        onclick={() => onboarding.goToStep(2)}
      >
        <span>2. Misskey</span>
      </button>
      <button
        type="button"
        class="small"
        class:active={onboarding.step === 3}
        onclick={() => onboarding.goToStep(3)}
      >
        <span>3. X & 完了</span>
      </button>
    </nav>
  </article>

  <!-- Step 1: Gemini AIフィルタ設定 -->
  {#if onboarding.step === 1}
    <article class="border round step-card">
      <div class="step-title-block">
        <span class="step-badge">STEP 1 / 3</span>
        <h6>AI文面フィルタ（Gemini APIキー）</h6>
        <p class="guide-text">
          投稿前に <code>gemini-4-hydrogen</code> が文面を確認し、<strong
            >pass（そのまま投稿）</strong
          >・<strong>revise（表現を和らげる提案）</strong>・<strong
            >drop（非公開ログへ退避）</strong
          >を判定します。APIキーはブラウザの LocalStorage にのみ保存されます。
        </p>
      </div>

      <div class="row tiny-space">
        <label class="switch">
          <input
            type="checkbox"
            aria-label="送信前AIフィルタを有効にする"
            bind:checked={onboarding.draft.enableAiFilter}
          />
          <span></span>
        </label>
        <span class="switch-caption">送信前AIフィルタを有効にする</span>
      </div>

      {#if onboarding.draft.enableAiFilter}
        <div class="guide-box">
          <strong>取得先:</strong>
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
          >
            Google AI Studio（APIキー作成画面） ↗
          </a>
          で「Create API key」をクリックし、<code>AIza...</code> から始まるキーをコピーして貼り付けます。
        </div>

        <div class="row wrap tiny-space input-action-row">
          <div class="field label border input-grow">
            <input
              id="onb-gemini-key"
              class="active"
              type={onboarding.showGeminiKey ? "text" : "password"}
              autocomplete="off"
              placeholder="AIza..."
              bind:value={onboarding.draft.geminiApiKey}
            />
            <label class="active" for="onb-gemini-key">Gemini APIキー</label>
          </div>
          <div class="row tiny-space inline-actions">
            <button
              type="button"
              class="border small"
              onclick={onboarding.toggleGeminiKeyVisibility}
            >
              <i>{onboarding.showGeminiKey ? "visibility_off" : "visibility"}</i
              >
              <span>{onboarding.showGeminiKey ? "隠す" : "表示"}</span>
            </button>
            <button
              type="button"
              class="border small"
              disabled={onboarding.geminiCheck.loading}
              onclick={() => void onboarding.verifyGeminiKey()}
            >
              <i>check_circle</i>
              <span>
                {onboarding.geminiCheck.loading ? "確認中…" : "接続テスト"}
              </span>
            </button>
          </div>
        </div>

        {#if onboarding.geminiCheck.message}
          <p
            class="status-msg"
            class:is-error={onboarding.geminiCheck.isError}
            class:is-ok={!onboarding.geminiCheck.isError}
          >
            {onboarding.geminiCheck.message}
          </p>
        {/if}

        <div class="field textarea label border">
          <textarea
            id="onb-custom-prompt"
            class="active"
            rows={2}
            placeholder="例: 仕事の愚痴は drop 寄り、制作進捗や技術メモは pass でOK"
            bind:value={onboarding.draft.customPrompt}></textarea>
          <label class="active" for="onb-custom-prompt">
            カスタム判定方針（任意・空欄でも動作します）
          </label>
        </div>
      {/if}

      <nav class="wrap step-footer">
        <button
          type="button"
          class="transparent small"
          onclick={onboarding.nextStep}
        >
          スキップして次へ
        </button>
        <button type="button" class="small" onclick={onboarding.nextStep}>
          <span>次へ（Misskey設定）</span>
          <i>arrow_forward</i>
        </button>
      </nav>
    </article>
  {/if}

  <!-- Step 2: Misskey 連携設定（MiAuth ワンクリック + 手動フォールバック） -->
  {#if onboarding.step === 2 && onboarding.misskeyTarget}
    {@const mk = onboarding.misskeyTarget}
    <article class="border round step-card">
      <div class="step-title-block">
        <span class="step-badge">STEP 2 / 3</span>
        <h6>Misskey の連携（AVIF画像そのまま投稿対応）</h6>
        <p class="guide-text">
          利用中の Misskey インスタンスURLを入力し、<strong
            >MiAuth ボタン</strong
          >を押すだけで必要な権限（ドライブ操作・ノート作成・アカウント確認）付きで自動連携できます。
        </p>
      </div>

      <div class="row tiny-space">
        <label class="switch">
          <input
            type="checkbox"
            aria-label="Misskey への投稿を有効にする"
            bind:checked={mk.enabled}
          />
          <span></span>
        </label>
        <span class="switch-caption">Misskey を投稿先として有効にする</span>
      </div>

      <div class="row wrap tiny-space input-action-row">
        <div class="field label border input-grow">
          <input
            id="onb-mk-url"
            class="active"
            type="url"
            placeholder="https://misskey.io"
            bind:value={mk.endpoint}
          />
          <label class="active" for="onb-mk-url">Misskey インスタンスURL</label>
        </div>
        <button
          type="button"
          class="border small"
          disabled={onboarding.misskeyCheck.loading}
          onclick={() => void onboarding.verifyMisskeyConnection()}
        >
          <i>refresh</i>
          <span>
            {onboarding.misskeyCheck.loading
              ? "確認中…"
              : "接続確認 / 上限取得"}
          </span>
        </button>
      </div>

      {#if mk.accountHandle || mk.token?.trim()}
        <div class="linked-banner">
          <i>verified</i>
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
          <i>login</i>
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
            <label class="active" for="onb-mk-token">Misskey APIトークン</label>
          </div>
          <button
            type="button"
            class="border small"
            onclick={onboarding.toggleMisskeyTokenVisibility}
          >
            <i
              >{onboarding.showMisskeyToken
                ? "visibility_off"
                : "visibility"}</i
            >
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
            最大添付枚数（デフォルト 16）
          </label>
        </div>
      </div>

      <nav class="wrap step-footer">
        <button
          type="button"
          class="transparent small"
          onclick={onboarding.prevStep}
        >
          <i>arrow_back</i>
          <span>戻る</span>
        </button>
        <div class="row tiny-space">
          <button
            type="button"
            class="transparent small"
            onclick={onboarding.skipMisskeyStep}
          >
            Misskeyはあとで設定
          </button>
          <button type="button" class="small" onclick={onboarding.nextStep}>
            <span>次へ（X連携＆完了）</span>
            <i>arrow_forward</i>
          </button>
        </div>
      </nav>
    </article>
  {/if}

  <!-- Step 3: X連携（任意・3モード選択）と完了確認 -->
  {#if onboarding.step === 3 && onboarding.xTarget}
    {@const xt = onboarding.xTarget}
    <article class="border round step-card">
      <div class="step-title-block">
        <span class="step-badge">STEP 3 / 3</span>
        <h6>X（旧Twitter）の連携（任意・後回しOK）</h6>
        <p class="guide-text">
          X API は従量課金・CORS制約があるため、用途に合わせて 3
          つの方式から選べます。Misskey だけで使う場合は OFF
          のまま完了して問題ありません。
        </p>
      </div>

      <div class="row tiny-space">
        <label class="switch">
          <input
            type="checkbox"
            aria-label="X への投稿を有効にする"
            bind:checked={xt.enabled}
          />
          <span></span>
        </label>
        <span class="switch-caption">X を投稿先として有効にする</span>
      </div>

      {#if xt.enabled}
        <nav class="group connected mode-nav" aria-label="X 連携方式の選択">
          <button
            type="button"
            class="small"
            class:active={onboarding.currentXMode === "intent"}
            onclick={() => onboarding.selectXMode("intent")}
          >
            無料 Web Intent
          </button>
          <button
            type="button"
            class="small"
            class:active={onboarding.currentXMode === "oauth"}
            onclick={() => onboarding.selectXMode("oauth")}
          >
            OAuth 自動投稿
          </button>
          <button
            type="button"
            class="small"
            class:active={onboarding.currentXMode === "relay"}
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
            <code>poto.ank.red</code> の Worker 経由で完全自動投稿します（X API の従量課金クレジットが必要・X宛てのAVIF画像のみ自動でJPEG変換して送信します）。
          </div>

          {#if onboarding.xOAuthSession.connected}
            <div class="linked-banner">
              <i>verified</i>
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
                <i>login</i>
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

      <!-- 設定サマリー -->
      <div class="summary-box">
        <strong>現在のセットアップ内容</strong>
        <ul>
          <li>
            AI文面フィルタ:
            {#if !onboarding.draft.enableAiFilter}
              OFF（フィルタなしで投稿）
            {:else if onboarding.draft.geminiApiKey.trim()}
              ON（Gemini APIキー入力済み）
            {:else}
              ON（APIキー未入力・後から設定可能）
            {/if}
          </li>
          <li>
            有効な投稿先:
            {onboarding.enabledTargetSummaries.length > 0
              ? onboarding.enabledTargetSummaries.join(" / ")
              : "なし（後からターゲットバーや設定でONにできます）"}
          </li>
        </ul>
      </div>

      <nav class="wrap step-footer">
        <button
          type="button"
          class="transparent small"
          onclick={onboarding.prevStep}
        >
          <i>arrow_back</i>
          <span>戻る</span>
        </button>
        <button type="button" onclick={onboarding.finishSetup}>
          <i>check</i>
          <span>セットアップを完了して使い始める</span>
        </button>
      </nav>
    </article>
  {/if}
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
    min-width: 0;
  }

  .header-text h5 {
    font-size: 1.18rem;
    font-weight: 700;
  }

  .intro-sub {
    margin-top: 0.25rem;
    font-size: 0.86rem;
    line-height: 1.55;
    color: var(--on-surface-variant);
  }

  .step-nav {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.2rem;
    inline-size: 100%;
  }

  .step-nav > button {
    padding-inline: 0.4rem;
    min-width: 0;
  }

  .step-nav > button > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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

  .guide-box a {
    color: var(--primary);
    text-decoration: underline;
  }

  .switch-caption {
    font-size: 0.86rem;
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

  .inline-actions {
    flex-shrink: 0;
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

    .input-grow {
      flex-basis: 100%;
    }
  }
</style>
