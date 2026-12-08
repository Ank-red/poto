<script lang="ts">
  import { IMAGE_FORMAT_OPTIONS } from "../../core/media/types";
  import type {
    ImageConvertFormat,
    ImageConvertQualityMode,
    ImageConvertSettings,
  } from "../../core/types";

  interface ImageConvertSettingsSectionProps {
    imageConvert: ImageConvertSettings;
    idPrefix?: string;
    onSelectFormat: (format: ImageConvertFormat) => void;
    onSelectQualityMode?: (mode: ImageConvertQualityMode) => void;
  }

  let {
    imageConvert,
    idPrefix = "media",
    onSelectFormat,
    onSelectQualityMode,
  }: ImageConvertSettingsSectionProps = $props();

  function selectQualityMode(mode: ImageConvertQualityMode): void {
    if (onSelectQualityMode) {
      onSelectQualityMode(mode);
      return;
    }
    imageConvert.qualityMode = mode;
    if (mode === "auto") {
      imageConvert.webpLossless = false;
    }
  }
</script>

<!-- 画像変換オプション選択（無変換 / WebP / AVIF） -->
<div class="media-settings poto-stack">
  <div class="format-cards" role="radiogroup" aria-label="画像変換形式の選択">
    {#each IMAGE_FORMAT_OPTIONS as opt (opt.format)}
      {@const selected = imageConvert.format === opt.format}
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        class="format-card poto-stack"
        class:is-selected={selected}
        onclick={() => onSelectFormat(opt.format)}
      >
        <div class="row tiny-space card-top">
          <i class="radio-icon" aria-hidden="true">
            {selected ? "radio_button_checked" : "radio_button_unchecked"}
          </i>
          <strong class="max">{opt.label}</strong>
          {#if opt.format === "none"}
            <span class="badge-tag">最速</span>
          {:else if opt.format === "webp"}
            <span class="badge-tag">バランス</span>
          {:else}
            <span class="badge-tag">最小サイズ</span>
          {/if}
        </div>
        <p class="card-desc">{opt.description}</p>
        <span class="card-traits">{opt.traits}</span>
      </button>
    {/each}
  </div>

  <!-- WebP / AVIF 品質決定方式（手動固定 / ab-av1 方式 SSIM 自動探索） -->
  {#if imageConvert.format === "webp" || imageConvert.format === "avif"}
    <div class="param-box poto-stack">
      <div class="slider-block poto-stack">
        <span class="mini-label">品質最適化モード</span>
        <nav class="group connected mode-nav" aria-label="画像品質モード">
          <button
            type="button"
            class="small"
            class:active={imageConvert.qualityMode !== "auto"}
            aria-pressed={imageConvert.qualityMode !== "auto"}
            onclick={() => selectQualityMode("manual")}
          >
            手動品質指定
          </button>
          <button
            type="button"
            class="small"
            class:active={imageConvert.qualityMode === "auto"}
            aria-pressed={imageConvert.qualityMode === "auto"}
            onclick={() => selectQualityMode("auto")}
          >
            自動最適化（SSIM 探索）
          </button>
        </nav>
      </div>

      {#if imageConvert.qualityMode === "auto"}
        <div class="slider-block poto-stack">
          <div class="row slider-head">
            <label for={`${idPrefix}-target-ssim`} class="max mini-label">
              目標 SSIM（YCbCr 重み付き構造類似度・0.75〜0.99）
            </label>
            <span class="mono-val">{imageConvert.targetSsim.toFixed(2)}</span>
          </div>
          <input
            id={`${idPrefix}-target-ssim`}
            type="range"
            min={0.75}
            max={0.99}
            step={0.01}
            bind:value={imageConvert.targetSsim}
          />
          <span class="field-hint">
            推奨: 0.95。縮小プロキシ（長辺 1024px{imageConvert.format === "avif"
              ? "・speed 8 高速探索"
              : ""}）で 3〜4
            段階の二分探索を行い、目標画質を保てる最小品質を自動選定します。
          </span>
        </div>

        <div class="field label border">
          <input
            id={`${idPrefix}-max-size-kb`}
            class="active"
            type="number"
            min={0}
            max={51200}
            step={64}
            bind:value={imageConvert.maxFileSizeKb}
            placeholder="0（無制限）"
          />
          <label class="active" for={`${idPrefix}-max-size-kb`}>
            最大ファイルサイズ上限 (KB・0 で無制限)
          </label>
        </div>
        <span class="field-hint">
          例: 4096 (4MB) や 5120
          (5MB)。本番フル解像度エンコードが上限を超えた場合のみ品質を減衰して再エンコード（最大
          2 回）します。
        </span>

        {#if imageConvert.format === "avif"}
          <div class="slider-block poto-stack">
            <div class="row slider-head">
              <label for={`${idPrefix}-avif-speed`} class="max mini-label">
                本番エンコード速度（0: 高圧縮/低速 〜 10: 最速）
              </label>
              <span class="mono-val">{imageConvert.avifSpeed}</span>
            </div>
            <input
              id={`${idPrefix}-avif-speed`}
              type="range"
              min={0}
              max={10}
              step={1}
              bind:value={imageConvert.avifSpeed}
            />
            <span class="field-hint">
              推奨: 6。品質探索時のみ高速プリセット (speed 8)
              を使い、本番エンコードにはこの速度を適用します。
            </span>
          </div>
        {/if}
      {:else if imageConvert.format === "webp"}
        <label class="switch poto-switch">
          <input type="checkbox" bind:checked={imageConvert.webpLossless} />
          <span>ロスレス圧縮（画質劣化ゼロ・容量はやや大きめ）</span>
        </label>

        <div class="slider-block poto-stack">
          <div class="row slider-head">
            <label for={`${idPrefix}-webp-quality`} class="max mini-label">
              WebP 品質（1〜100）
            </label>
            <span class="mono-val">
              {imageConvert.webpLossless
                ? "ロスレス"
                : `${imageConvert.webpQuality}`}
            </span>
          </div>
          <input
            id={`${idPrefix}-webp-quality`}
            type="range"
            min={1}
            max={100}
            step={1}
            disabled={imageConvert.webpLossless}
            bind:value={imageConvert.webpQuality}
          />
          <span class="field-hint">
            推奨: 80〜85。ロスレス OFF 時は数値を下げるほど軽くなります。
          </span>
        </div>
      {:else}
        <div class="slider-block poto-stack">
          <div class="row slider-head">
            <label for={`${idPrefix}-avif-quality`} class="max mini-label">
              AVIF 品質（1〜100）
            </label>
            <span class="mono-val">{imageConvert.avifQuality}</span>
          </div>
          <input
            id={`${idPrefix}-avif-quality`}
            type="range"
            min={1}
            max={100}
            step={1}
            bind:value={imageConvert.avifQuality}
          />
          <span class="field-hint">
            推奨: 60〜75。AVIF は 65 前後でも高画質かつ大幅に軽量化されます。
          </span>
        </div>

        <div class="slider-block poto-stack">
          <div class="row slider-head">
            <label for={`${idPrefix}-avif-speed`} class="max mini-label">
              エンコード速度（0: 高圧縮/低速 〜 10: 最速）
            </label>
            <span class="mono-val">{imageConvert.avifSpeed}</span>
          </div>
          <input
            id={`${idPrefix}-avif-speed`}
            type="range"
            min={0}
            max={10}
            step={1}
            bind:value={imageConvert.avifSpeed}
          />
          <span class="field-hint">
            推奨:
            6。値を大きくすると変換時間が短くなり、小さくするとさらにファイルサイズを抑えます。
          </span>
        </div>
      {/if}
    </div>
  {/if}

  <p class="field-hint">
    {#if imageConvert.format === "none"}
      添付された元のファイル名とバイナリをそのまま送信します（Misskey では AVIF
      を無変換維持）。
    {:else}
      変換後の出力ファイル名は <code
        >{"{sns}_YYYYMMDD_HHmmss."}{imageConvert.format}</code
      >（複数枚時は連番）になり、複数 SNS 同時投稿でも WASM
      変換は1回だけ実行して共有します。動画・アニメーション GIF・既に
      AVIF（AVIF指定時）は自動で無変換保護されます。
    {/if}
  </p>
</div>

<style>
  .media-settings {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-width: 0;
  }

  .format-cards {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .format-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.32rem;
    padding: 0.75rem 0.9rem;
    margin: 0;
    inline-size: 100%;
    block-size: auto;
    min-block-size: 0;
    border-radius: 0.85rem;
    border: 1px solid var(--outline-variant);
    background: var(--surface-container);
    color: var(--on-surface);
    text-align: left;
    white-space: normal;
  }

  .format-card:active {
    border-radius: 0.85rem !important;
  }

  .format-card.is-selected {
    border-color: var(--primary);
    background: color-mix(
      in srgb,
      var(--primary-container) 32%,
      var(--surface-container)
    );
  }

  .card-top {
    align-items: center;
    font-size: 0.9rem;
  }

  .radio-icon {
    font-size: 1.15rem;
    color: var(--primary);
  }

  .badge-tag {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 600;
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    background: var(--surface-container-highest);
    color: var(--on-surface-variant);
  }

  .card-desc {
    font-size: 0.81rem;
    line-height: 1.5;
    color: var(--on-surface-variant);
  }

  .card-traits {
    font-size: 0.73rem;
    color: var(--on-surface-variant);
    opacity: 0.9;
  }

  .param-box {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.8rem 0.95rem;
    border-radius: 0.85rem;
    background: var(--surface-container);
    border: 1px solid var(--outline-variant);
  }

  .slider-block {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }

  .slider-head {
    align-items: center;
  }

  .mini-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--on-surface-variant);
  }

  .mono-val {
    font-family: var(--font-mono);
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--primary);
  }

  .slider-block input[type="range"] {
    inline-size: 100%;
    accent-color: var(--primary);
  }

  .mode-nav {
    display: flex;
    flex-wrap: wrap;
  }

  .field-hint {
    font-size: 0.76rem;
    line-height: 1.5;
    color: var(--on-surface-variant);
    white-space: normal;
  }
</style>
