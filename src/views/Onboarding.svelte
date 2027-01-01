<!-- 初回セットアップ（5ステップ・個別スキップ対応オンボーディング）画面 -->
<script lang="ts">
  import { Badge, Button, Card, SegmentedButton, Switch } from "aquarim/svelte";
  import type { SegmentedItem } from "aquarim/svelte";
  import FieldImageConvertSettings from "../components/FieldImageConvertSettings.svelte";
  import FieldNgWordSettings from "../components/FieldNgWordSettings.svelte";
  import type { OnboardingStepId } from "../core/appVmTypes.ts";
  import type { AppState } from "../states/appState.svelte.ts";
  import { OnboardingState } from "../states/onboardingState.svelte.ts";
  import OnboardingTargetSteps from "./OnboardingTargetSteps.svelte";

  interface OnboardingViewProps {
    app: AppState;
    initialStep?: OnboardingStepId;
  }

  let { app, initialStep = "ngwords" }: OnboardingViewProps = $props();

  const onboarding = new OnboardingState({
    onPersistDraft: (draft) => app.handlePersistSettingsSilently(draft),
    onComplete: (finalSettings) => app.handleCompleteOnboarding(finalSettings),
    onNgWordCachesUpdated: (caches) => app.handleNgWordCachesUpdated(caches),
  });

  // svelte-ignore state_referenced_locally
  onboarding.loadFrom(app.settings, initialStep);

  const stepOptions = $derived<readonly SegmentedItem[]>(
    onboarding.steps.map((stepDef, idx) => ({
      value: stepDef.id,
      label: `${idx + 1}. ${stepDef.shortLabel}`,
    })),
  );
</script>

<section class="aq-stack aq-gap-4" aria-label="初回セットアップガイド">
  <Card as="article" variant="outlined">
    <div class="aq-stack aq-gap-3">
      <div class="aq-cluster intro-head">
        <div class="aq-stack aq-gap-1 header-text">
          <h1 class="welcome-heading">poto へようこそ</h1>
          <p class="aq-muted intro-sub">
            使い始める前に、共有NGワード辞書・投稿先（Misskey / Mastodon /
            X）・画像変換とファイル名を設定しましょう。各ステップは個別にスキップして後から設定できます。
          </p>
        </div>
        <Button variant="text" size="sm" onClick={onboarding.skipAllAndStart}>
          あとで設定する
        </Button>
      </div>

      <SegmentedButton
        value={onboarding.step}
        options={stepOptions}
        size="sm"
        ariaLabel="セットアップ手順"
        onChange={(v) => onboarding.goToStep(v as OnboardingStepId)}
      />
    </div>
  </Card>

  <div class="wizard-stage">
    {#key onboarding.step}
      <div
        class={[
          "wizard-step-motion",
          onboarding.transitionDirection === 1 && "is-forward",
          onboarding.transitionDirection === -1 && "is-backward",
          onboarding.draft.reduceMotion && "is-reduced-motion",
        ]}
      >
        {#if onboarding.step === "ngwords"}
          <Card as="article" variant="outlined">
            <div class="aq-stack aq-gap-4">
              <div class="aq-stack aq-gap-2">
                <div>
                  <Badge value={onboarding.stepBadgeLabel} tone="primary" />
                </div>
                <h2 class="step-heading">
                  共有 NG ワード辞書（オフライン即時照合）
                </h2>
                <p class="aq-muted guide-text">
                  送信前に端末内で即時照合し、不適切表現や避けたい語句のうっかり投稿を防ぎます。既定の公開辞書（MIT
                  / Unlicense）はデフォルト ON で IndexedDB
                  にキャッシュされます。
                </p>
              </div>

              <FieldNgWordSettings
                bind:ngWords={onboarding.draft.ngWords}
                ngConfig={onboarding.ngConfig}
                idPrefix="onb-ng"
                compact={true}
              />

              <nav class="aq-cluster step-footer" aria-label="ステップ移動">
                <Button variant="text" size="sm" onClick={onboarding.nextStep}>
                  スキップして次へ
                </Button>
                <Button
                  variant="filled"
                  size="sm"
                  trailingIcon="arrow_forward"
                  onClick={onboarding.nextStep}
                >
                  次へ（{onboarding.nextStepDef?.shortLabel}）
                </Button>
              </nav>
            </div>
          </Card>
        {/if}

        {#if onboarding.step === "misskey" || onboarding.step === "mastodon"}
          <OnboardingTargetSteps {onboarding} />
        {/if}

        {#if onboarding.step === "x" && onboarding.xTarget}
          <Card as="article" variant="outlined">
            <div class="aq-stack aq-gap-4">
              <div class="aq-stack aq-gap-2">
                <div>
                  <Badge value={onboarding.stepBadgeLabel} tone="primary" />
                </div>
                <h2 class="step-heading">
                  X（旧Twitter）への共有（任意・後回しOK）
                </h2>
                <p class="aq-muted guide-text">
                  X へはログインや API 連携をせず、送信後に表示される「X
                  で共有」から端末の共有メニューで本文と画像を渡します。共有メニューで画像を渡せない端末（多くの
                  PC）では X
                  の投稿画面を開き、画像を保存・コピーして添付できます。添付上限は
                  4 枚・日本語は約 140 文字（280
                  ウェイト）です。使わない場合はスキップできます。
                </p>
              </div>

              <Switch
                bind:checked={onboarding.xTarget.enabled}
                label="X を投稿先として有効にする"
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
                    onClick={onboarding.skipXStep}
                  >
                    Xをスキップ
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

        {#if onboarding.step === "media"}
          <Card as="article" variant="outlined">
            <div class="aq-stack aq-gap-4">
              <div class="aq-stack aq-gap-2">
                <div>
                  <Badge value={onboarding.stepBadgeLabel} tone="primary" />
                </div>
                <h2 class="step-heading">
                  画像変換・送信ファイル名 ＆ セットアップ完了
                </h2>
                <p class="aq-muted guide-text">
                  送信前の画像変換（無変換 / WebP /
                  AVIF）と送信ファイル名ルールを選択し、設定内容を確認して poto
                  を開始します。すべて後から「設定」で変更できます。
                </p>
              </div>

              <FieldImageConvertSettings
                bind:imageConvert={onboarding.draft.imageConvert}
                idPrefix="onb-media"
                onSelectFormat={onboarding.selectImageConvertFormat}
                onSelectQualityMode={onboarding.selectImageQualityMode}
                onSelectFileNameMode={onboarding.selectImageFileNameMode}
              />

              <Card
                title="現在のセットアップ内容"
                variant="filled"
                headingLevel={3}
              >
                <ul class="summary-list aq-stack aq-gap-1">
                  <li>共有 NG ワード辞書: {onboarding.ngWordSummaryLabel}</li>
                  <li>
                    画像・ファイル名: {onboarding.imageConvertSummaryLabel}
                  </li>
                  <li>
                    有効な投稿先:
                    {onboarding.enabledTargetSummaries.length > 0
                      ? onboarding.enabledTargetSummaries.join(" / ")
                      : "なし（後からターゲットバーや設定でONにできます）"}
                  </li>
                </ul>
              </Card>

              <Switch
                bind:checked={onboarding.draft.reduceMotion}
                label="画面遷移アニメーションを抑える（設定画面からも変更可）"
              />

              <nav class="aq-cluster step-footer" aria-label="ステップ完了操作">
                <Button
                  variant="text"
                  size="sm"
                  icon="arrow_back"
                  onClick={onboarding.prevStep}
                >
                  戻る
                </Button>
                <Button
                  variant="filled"
                  icon="check"
                  onClick={onboarding.finishSetup}
                >
                  セットアップを完了して使い始める
                </Button>
              </nav>
            </div>
          </Card>
        {/if}
      </div>
    {/key}
  </div>
</section>

<style>
  .intro-head {
    justify-content: space-between;
    align-items: flex-start;
  }

  .header-text {
    flex: 1 1 16rem;
    min-inline-size: 0;
  }

  .welcome-heading {
    margin: 0;
    font-size: 1.2rem;
    font-weight: 700;
  }

  .intro-sub {
    margin: 0;
    font-size: 0.86rem;
    line-height: 1.55;
  }

  .wizard-stage {
    overflow-x: clip;
  }

  .wizard-step-motion.is-forward {
    animation: wizard-slide-forward 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .wizard-step-motion.is-backward {
    animation: wizard-slide-backward 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .wizard-step-motion.is-reduced-motion {
    animation: none !important;
  }

  @keyframes wizard-slide-forward {
    from {
      opacity: 0;
      transform: translateX(18px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @keyframes wizard-slide-backward {
    from {
      opacity: 0;
      transform: translateX(-18px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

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

  .summary-list {
    margin: 0;
    padding-inline-start: 1.2rem;
    font-size: 0.85rem;
    color: var(--on-surface-variant);
  }

  .step-footer {
    justify-content: space-between;
    align-items: center;
    padding-block-start: var(--aq-space-3);
    border-block-start: 1px solid var(--outline-variant);
  }
</style>
