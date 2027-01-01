<script lang="ts">
  import {
    Card,
    Chip,
    NumberInput,
    RadioGroup,
    SegmentedButton,
    Slider,
    Switch,
    TextInput,
  } from "aquarim/svelte";
  import type { RadioOption, SegmentedItem } from "aquarim/svelte";
  import {
    DEFAULT_MEDIA_FILENAME_TEMPLATE,
    formatMediaFileName,
    MEDIA_FILENAME_PRESETS,
  } from "../core/mediaExifDate.ts";
  import type { LocalDateTimeParts } from "../core/mediaExifDate.ts";
  import { IMAGE_FORMAT_OPTIONS } from "../core/mediaTypes.ts";
  import type {
    ImageConvertFormat,
    ImageConvertQualityMode,
    ImageConvertSettings,
    ImageFileNameMode,
  } from "../core/types.ts";

  interface ImageConvertSettingsSectionProps {
    imageConvert: ImageConvertSettings;
    idPrefix?: string;
    onSelectFormat: (format: ImageConvertFormat) => void;
    onSelectQualityMode?: (mode: ImageConvertQualityMode) => void;
    onSelectFileNameMode?: (mode: ImageFileNameMode) => void;
  }

  let {
    imageConvert = $bindable(),
    idPrefix: _idPrefix = "media",
    onSelectFormat,
    onSelectQualityMode,
    onSelectFileNameMode,
  }: ImageConvertSettingsSectionProps = $props();

  const FORMAT_BADGES: Readonly<Record<ImageConvertFormat, string>> = {
    none: "最速",
    webp: "バランス",
    avif: "最小サイズ",
  };

  const formatOptions: readonly RadioOption[] = IMAGE_FORMAT_OPTIONS.map(
    (opt) => ({
      value: opt.format,
      label: opt.label,
      description: `${opt.description}（${opt.traits}）`,
      badge: FORMAT_BADGES[opt.format],
    }),
  );

  const qualityModeOptions: readonly SegmentedItem[] = [
    { value: "manual", label: "手動品質指定" },
    { value: "auto", label: "自動最適化（SSIM 探索）" },
  ];

  const fileNameModeOptions: readonly SegmentedItem[] = [
    { value: "original", label: "元のファイル名通り" },
    { value: "template", label: "Exif日時・任意の形式" },
  ];

  const SAMPLE_DATETIME: LocalDateTimeParts = {
    year: "2027",
    month: "01",
    day: "02",
    hours: "14",
    minutes: "35",
    seconds: "09",
    subSec3: "482",
    source: "exif",
  };

  const previewExt = $derived(
    imageConvert.format === "none" ? "avif" : imageConvert.format,
  );

  const fileNamePreview = $derived(
    formatMediaFileName({
      mode: imageConvert.fileNameMode,
      template: imageConvert.fileNameTemplate,
      targetType: "misskey",
      extension: previewExt,
      originalName: "DSC_0042.avif",
      dateTime: SAMPLE_DATETIME,
      index: 0,
      totalCount: 2,
    }),
  );

  function handleFormatChange(val: string): void {
    if (val === "none" || val === "webp" || val === "avif") {
      onSelectFormat(val);
    }
  }

  function selectQualityMode(val: string): void {
    if (val !== "manual" && val !== "auto") return;
    if (onSelectQualityMode) {
      onSelectQualityMode(val);
      return;
    }
    imageConvert.qualityMode = val;
    if (val === "auto") {
      imageConvert.webpLossless = false;
    }
  }

  function selectFileNameMode(val: string): void {
    if (val !== "original" && val !== "template") return;
    if (onSelectFileNameMode) {
      onSelectFileNameMode(val);
      return;
    }
    imageConvert.fileNameMode = val;
  }
</script>

<div class="aq-stack aq-gap-4">
  <RadioGroup
    value={imageConvert.format}
    options={formatOptions}
    variant="card"
    label="画像変換形式"
    onChange={handleFormatChange}
  />

  {#if imageConvert.format === "webp" || imageConvert.format === "avif"}
    <Card title="画質・圧縮パラメータ" headingLevel={4}>
      <div class="aq-stack aq-gap-4">
        <SegmentedButton
          value={imageConvert.qualityMode === "auto" ? "auto" : "manual"}
          options={qualityModeOptions}
          label="品質最適化モード"
          onChange={selectQualityMode}
        />

        {#if imageConvert.qualityMode === "auto"}
          <Slider
            bind:value={imageConvert.targetSsim}
            min={0.75}
            max={0.99}
            step={0.01}
            label="目標 SSIM（YCbCr 重み付き構造類似度・0.75〜0.99）"
            description="推奨: 0.95。縮小プロキシ（長辺 1024px）で二分探索を行い、目標画質を保てる最小品質を自動選定します。"
          />

          <NumberInput
            bind:value={imageConvert.maxFileSizeKb}
            min={0}
            max={51200}
            step={64}
            unit="KB"
            label="最大ファイルサイズ上限（0 で無制限）"
            description="例: 4096 (4MB)。フル解像度エンコードが上限を超えた場合のみ品質を減衰して再エンコード（最大2回）します。"
          />

          {#if imageConvert.format === "avif"}
            <Slider
              bind:value={imageConvert.avifSpeed}
              min={0}
              max={10}
              step={1}
              label="本番エンコード速度（0: 高圧縮/低速 〜 10: 最速）"
              description="推奨: 6。品質探索時のみ高速プリセット (speed 8) を使い、本番エンコードにはこの速度を適用します。"
            />
          {/if}
        {:else if imageConvert.format === "webp"}
          <Switch
            bind:checked={imageConvert.webpLossless}
            label="ロスレス圧縮（画質劣化ゼロ・容量はやや大きめ）"
          />

          <Slider
            bind:value={imageConvert.webpQuality}
            min={1}
            max={100}
            step={1}
            disabled={imageConvert.webpLossless}
            label="WebP 品質（1〜100）"
            description="推奨: 80〜85。ロスレス OFF 時は数値を下げるほど軽くなります。"
          />
        {:else}
          <Slider
            bind:value={imageConvert.avifQuality}
            min={1}
            max={100}
            step={1}
            label="AVIF 品質（1〜100）"
            description="推奨: 60〜75。AVIF は 65 前後でも高画質かつ大幅に軽量化されます。"
          />

          <Slider
            bind:value={imageConvert.avifSpeed}
            min={0}
            max={10}
            step={1}
            label="エンコード速度（0: 高圧縮/低速 〜 10: 最速）"
            description="推奨: 6。値を大きくすると変換時間が短くなり、小さくするとさらにファイルサイズを抑えます。"
          />
        {/if}
      </div>
    </Card>
  {/if}

  <Card
    title="送信時のファイル名"
    subtitle="元のファイル名維持、または Exif ローカル撮影日時からの自動生成を選べます（無変換送信時も有効）"
    headingLevel={4}
  >
    <div class="aq-stack aq-gap-3">
      <SegmentedButton
        value={imageConvert.fileNameMode}
        options={fileNameModeOptions}
        label="ファイル名の付け方"
        onChange={selectFileNameMode}
      />

      {#if imageConvert.fileNameMode === "template"}
        <div class="aq-stack aq-gap-2">
          <span class="preset-caption aq-muted">プリセットから選択:</span>
          <div class="aq-cluster aq-gap-2">
            {#each MEDIA_FILENAME_PRESETS as preset (preset.id)}
              <Chip
                label={preset.label}
                selected={imageConvert.fileNameTemplate.trim() ===
                  preset.template}
                title={preset.example}
                onClick={() => {
                  imageConvert.fileNameTemplate = preset.template;
                }}
              />
            {/each}
          </div>
        </div>

        <TextInput
          bind:value={imageConvert.fileNameTemplate}
          label="ファイル名テンプレート（拡張子は自動付与）"
          placeholder={DEFAULT_MEDIA_FILENAME_TEMPLATE}
          description="利用可能: {'{sns}'} (小文字SNS名) / {'{SNS}'} (大文字SNS名) / {'{YYYYMMDD}'} / {'{HHMMSS}'} / {'{3f}'} (ミリ秒3桁) / {'{YYYY}'}, {'{MM}'}, {'{DD}'}, {'{HH}'}, {'{mm}'}, {'{ss}'} / {'{seq}'} (連番01..) / {'{orig}'} (元の名前)。画像の Exif 撮影日時（ローカル時刻）を最優先で読み取り、Exif が無い場合はファイルの更新日時を使用します。"
          clearable
        />
      {/if}

      <div class="preview-box aq-cluster aq-gap-2">
        <span class="aq-muted preview-label">Misskey 送信時の出力例:</span>
        <code class="aq-mono preview-code">{fileNamePreview}</code>
      </div>
    </div>
  </Card>
</div>

<style>
  .preset-caption {
    font-size: 0.78rem;
    font-weight: 600;
  }

  .preview-box {
    align-items: center;
    padding: var(--aq-space-2) var(--aq-space-3);
    background-color: var(--surface-container);
    border: 1px solid var(--outline-variant);
    border-radius: var(--aq-radius-sm);
  }

  .preview-label {
    font-size: 0.8rem;
  }

  .preview-code {
    font-size: 0.82rem;
    font-weight: 700;
    overflow-wrap: anywhere;
    color: var(--primary);
  }
</style>
