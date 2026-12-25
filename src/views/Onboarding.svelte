<!-- 初回セットアップ（6ステップ・個別スキップ対応オンボーディング）画面 -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import AiFilterSettingsSection from "../components/FieldAiFilterSettings.svelte";
  import ImageConvertSettingsSection from "../components/FieldImageConvertSettings.svelte";
  import NgWordSettingsSection from "../components/FieldNgWordSettings.svelte";
  import type { AppState } from "../states/appState.svelte.ts";
  import { OnboardingState } from "../states/onboardingState.svelte.ts";
  import type { OnboardingStepId } from "../states/onboardingState.svelte.ts";
  import OnboardingTargetSteps from "./OnboardingTargetSteps.svelte";

  interface OnboardingViewProps {
    app: AppState;
    initialStep?: OnboardingStepId;
  }

  let { app, initialStep = "ai" }: OnboardingViewProps = $props();

  const onboarding = new OnboardingState({
    onPersistDraft: (draft) => app.handlePersistSettingsSilently(draft),
    onComplete: (finalSettings) => app.handleCompleteOnboarding(finalSettings),
    onNgWordCachesUpdated: (caches) => app.handleNgWordCachesUpdated(caches),
  });

  // svelte-ignore state_referenced_locally
  onboarding.loadFrom(app.settings, initialStep);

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

        <!-- Step 3 & 4: Misskey / Mastodon 連携設定 -->
        {#if onboarding.step === "misskey" || onboarding.step === "mastodon"}
          <OnboardingTargetSteps {onboarding} />
        {/if}

        <!-- Step 4: X連携（任意・3モード選択） -->
        {#if onboarding.step === "x" && onboarding.xTarget}
          {@const xt = onboarding.xTarget}
          <article class="border step-card poto-stack">
            <div class="step-title-block poto-stack">
              <span class="step-badge">{onboarding.stepBadgeLabel}</span>
              <h6>X（旧Twitter）への共有（任意・後回しOK）</h6>
              <p class="guide-text">
                X へはログインや API 連携をせず、送信後に表示される「X
                で共有」から端末の共有メニューで本文と画像を渡します。共有メニューで画像を渡せない端末（多くの
                PC）では X
                の投稿画面を開き、画像を保存・コピーして添付できます。添付上限は
                4 枚・日本語は約 140 文字（280
                ウェイト）です。使わない場合はスキップできます。
              </p>
            </div>

            <label class="switch poto-switch">
              <input type="checkbox" bind:checked={xt.enabled} />
              <span>X を投稿先として有効にする</span>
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
  }
</style>
