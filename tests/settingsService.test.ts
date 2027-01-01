import { afterEach, describe, expect, test } from "bun:test";
import { installMockLocalStorage } from "@ankred/toolkit-dev/testing";
import { DEFAULT_MEDIA_FILENAME_TEMPLATE } from "../src/core/mediaExifDate.ts";
import {
  collectGroupNames,
  createDefaultSettings,
  createMisskeyTarget,
  createXTarget,
  getSetupIssues,
  isTargetReady,
  MAX_TARGET_FILES_LIMIT,
  moveTargetInList,
  sanitizeSettings,
  SettingsService,
  toggleGroupTargets,
} from "../src/core/storageSettings.ts";

let storageMock: ReturnType<typeof installMockLocalStorage> | null = null;

afterEach(() => {
  storageMock?.restore();
  storageMock = null;
});

describe("storageSettings / SettingsService", () => {
  test("デフォルト設定が仕様通りの初期値（AI既定OFF・Exifファイル名テンプレート初期値）を持つ", () => {
    const defaults = createDefaultSettings();

    expect(defaults.aiProvider).toBe("none");
    expect(defaults.aiFilterStrictness).toBe("standard");
    expect(defaults.enableAiFilter).toBe(false);
    expect(defaults.aiThinkingLevel).toBe("low");
    expect(defaults.ngWords.enabled).toBe(true);
    expect(defaults.ngWords.subscriptions.length).toBeGreaterThanOrEqual(3);
    expect(defaults.imageConvert).toEqual({
      format: "none",
      qualityMode: "manual",
      targetSsim: 0.95,
      maxFileSizeKb: 0,
      webpLossless: false,
      webpQuality: 82,
      avifQuality: 65,
      avifSpeed: 6,
      fileNameMode: "original",
      fileNameTemplate: DEFAULT_MEDIA_FILENAME_TEMPLATE,
    });
    expect(defaults.themePreference).toBe("auto");
    expect(defaults.reduceMotion).toBe(false);
    expect(defaults.setupCompleted).toBe(false);
    expect(defaults.targets).toHaveLength(3);

    const [mk, md, x] = defaults.targets;
    expect(mk?.type).toBe("misskey");
    expect(mk?.maxFiles).toBe(16);
    expect(mk?.misskeyVisibility).toBe("public");
    expect(mk?.misskeyFolderId).toBe("");
    expect(mk?.misskeyFolderName).toBe("");
    expect(md?.type).toBe("mastodon");
    expect(md?.maxFiles).toBe(4);
    expect(md?.maxTextLength).toBe(500);
    expect(md?.mastodonVisibility).toBe("public");
    expect(x?.type).toBe("x");
    expect(x?.maxFiles).toBe(4);
    expect(x?.endpoint).toBe("");
    expect(x ? isTargetReady(x) : false).toBe(true);
  });

  test("sanitizeSettings が数値上限クランプ・トリム・Mastodon/X・reduceMotionを正規化する", () => {
    const defaults = createDefaultSettings();
    const [defaultMk, defaultMd, defaultX] = defaults.targets;
    if (!defaultMk || !defaultMd || !defaultX) {
      throw new Error("初期ターゲットが不足しています");
    }

    const sanitized = sanitizeSettings({
      ...defaults,
      geminiApiKey: "  AIza-test  ",
      reduceMotion: true,
      targets: [
        {
          ...defaultMk,
          name: "  ",
          group: "  活動用  ",
          maxFiles: 99,
          maxTextLength: -5,
          misskeyVisibility: "home",
          misskeyLocalOnly: true,
        },
        {
          ...defaultMd,
          name: "  ",
          endpoint: "  https://mstdn.jp  ",
          token: "  md-token  ",
          mastodonVisibility: "unlisted",
          mastodonSupportedMimeTypes: [" image/png ", "", "image/avif"],
          maxFiles: 0,
          maxTextLength: 0,
        },
        {
          ...defaultX,
          name: "",
          endpoint: "https://relay.example.com/post",
          token: "old-relay-token",
          maxFiles: 0,
          maxTextLength: 0,
        },
      ],
    });

    expect(sanitized.geminiApiKey).toBe("AIza-test");
    expect(sanitized.reduceMotion).toBe(true);

    const [mk, md, x] = sanitized.targets;
    expect(mk?.name).toBe("Misskey");
    expect(mk?.group).toBe("活動用");
    expect(mk?.maxFiles).toBe(MAX_TARGET_FILES_LIMIT);
    expect(mk?.maxTextLength).toBe(3000);
    expect(mk?.misskeyVisibility).toBe("home");
    expect(mk?.misskeyLocalOnly).toBe(true);

    expect(md?.name).toBe("Mastodon");
    expect(md?.endpoint).toBe("https://mstdn.jp");
    expect(md?.token).toBe("md-token");
    expect(md?.mastodonVisibility).toBe("unlisted");
    expect(md?.mastodonSupportedMimeTypes).toEqual(["image/png", "image/avif"]);
    expect(md?.maxFiles).toBe(4);
    expect(md?.maxTextLength).toBe(500);

    expect(x?.name).toBe("X");
    expect(x?.maxFiles).toBe(4);
    expect(x?.maxTextLength).toBe(280);
    expect(x?.endpoint).toBe("");
    expect(x?.token).toBe("");
  });

  test("moveTargetInList でアカウントの上下並べ替えと境界ガードが機能する", () => {
    const a = createMisskeyTarget({ id: "a", name: "A" });
    const b = createXTarget({ id: "b", name: "B" });
    const c = createMisskeyTarget({ id: "c", name: "C" });
    const list = [a, b, c];

    expect(moveTargetInList(list, "b", -1).map((t) => t.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
    expect(moveTargetInList(list, "b", 1).map((t) => t.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
    expect(moveTargetInList(list, "a", -1).map((t) => t.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(moveTargetInList(list, "c", 1).map((t) => t.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  test("collectGroupNames と toggleGroupTargets がグループ一括切替を正しく行う", () => {
    const targets = [
      createMisskeyTarget({
        id: "m1",
        name: "Misskey活動",
        group: "活動用",
        enabled: true,
      }),
      createXTarget({
        id: "x1",
        name: "X活動",
        group: "活動用",
        enabled: false,
      }),
      createMisskeyTarget({
        id: "m2",
        name: "Misskey裏",
        group: "プライベート",
        enabled: false,
      }),
      createXTarget({
        id: "x2",
        name: "単体X",
        group: "   ",
        enabled: true,
      }),
    ];

    expect(collectGroupNames(targets)).toEqual(["活動用", "プライベート"]);

    const afterFirst = toggleGroupTargets(targets, "活動用");
    expect(afterFirst.find((t) => t.id === "m1")?.enabled).toBe(true);
    expect(afterFirst.find((t) => t.id === "x1")?.enabled).toBe(true);
    expect(afterFirst.find((t) => t.id === "m2")?.enabled).toBe(false);
    expect(afterFirst.find((t) => t.id === "x2")?.enabled).toBe(true);

    const afterSecond = toggleGroupTargets(afterFirst, "活動用");
    expect(afterSecond.find((t) => t.id === "m1")?.enabled).toBe(false);
    expect(afterSecond.find((t) => t.id === "x1")?.enabled).toBe(false);
    expect(afterSecond.find((t) => t.id === "x2")?.enabled).toBe(true);
  });

  test("getSetupIssues が未設定項目（既定AI OFF時・Gemini有効時・Mastodon含む）を正しく診断する", () => {
    const settings = createDefaultSettings();
    const md = settings.targets[1];
    if (!md) {
      throw new Error("Mastodon 初期ターゲットが見つかりません");
    }
    md.enabled = true;

    // 既定の AI OFF 状態では Gemini API キー未設定警告は出ない
    const defaultIssues = getSetupIssues(settings);
    expect(defaultIssues.some((i) => i.id === "missing-gemini-key")).toBe(
      false,
    );
    expect(defaultIssues.some((i) => i.id === "target-misskey-default")).toBe(
      true,
    );
    expect(defaultIssues.some((i) => i.id === "target-mastodon-default")).toBe(
      true,
    );
    expect(isTargetReady(md)).toBe(false);
    md.token = "md-tok";
    expect(isTargetReady(md)).toBe(true);

    // Gemini を明示有効化した場合は API キー未設定を警告する
    settings.aiProvider = "gemini";
    settings.enableAiFilter = true;
    const geminiIssues = getSetupIssues(settings);
    expect(geminiIssues.some((i) => i.id === "missing-gemini-key")).toBe(true);

    // ブラウザ組み込み AI 選択時は Gemini API キー未設定でも警告にならない
    settings.aiProvider = "browser-builtin";
    const browserAiIssues = getSetupIssues(settings);
    expect(browserAiIssues.some((i) => i.id === "missing-gemini-key")).toBe(
      false,
    );
  });

  test("sanitizeSettings が画像変換・ファイル名テンプレート・NGワード重複・aiProvider=none整合を正規化する", () => {
    const defaults = createDefaultSettings();
    const sanitized = sanitizeSettings({
      ...defaults,
      aiProvider: "none",
      enableAiFilter: true,
      aiFilterStrictness: "relaxed",
      ngWords: {
        ...defaults.ngWords,
        customWords: ["  暴言 ", "暴言", ""],
        excludedWords: [" テスト ", "ﾃｽﾄ"],
      },
      imageConvert: {
        format: "avif",
        qualityMode: "auto",
        targetSsim: 1.5,
        maxFileSizeKb: -100,
        webpLossless: true,
        webpQuality: 150,
        avifQuality: 0,
        avifSpeed: 20,
        fileNameMode: "template",
        fileNameTemplate: "  {SNS}_{YYYYMMDD}_{HHMMSS}_{3f}  ",
      },
    });

    expect(sanitized.aiProvider).toBe("none");
    expect(sanitized.enableAiFilter).toBe(false);
    expect(sanitized.aiFilterStrictness).toBe("relaxed");
    expect(sanitized.ngWords.customWords).toEqual(["暴言"]);
    expect(sanitized.ngWords.excludedWords).toEqual(["テスト"]);
    expect(sanitized.imageConvert).toEqual({
      format: "avif",
      qualityMode: "auto",
      targetSsim: 0.99,
      maxFileSizeKb: 0,
      webpLossless: true,
      webpQuality: 100,
      avifQuality: 1,
      avifSpeed: 10,
      fileNameMode: "template",
      fileNameTemplate: "{SNS}_{YYYYMMDD}_{HHMMSS}_{3f}",
    });

    const boundedSize = sanitizeSettings({
      ...defaults,
      imageConvert: {
        ...defaults.imageConvert,
        format: "webp",
        qualityMode: "auto",
        targetSsim: 0.4,
        maxFileSizeKb: 2048.6,
        fileNameMode: "template",
        fileNameTemplate: "   ",
      },
    });
    expect(boundedSize.imageConvert.targetSsim).toBe(0.75);
    expect(boundedSize.imageConvert.maxFileSizeKb).toBe(2049);
    expect(boundedSize.imageConvert.fileNameTemplate).toBe(
      DEFAULT_MEDIA_FILENAME_TEMPLATE,
    );
  });

  test("SettingsService が LocalStorage への保存と読み込み復元を正しく行う", () => {
    storageMock = installMockLocalStorage();
    const service = new SettingsService("poto:test:settings");
    const custom = sanitizeSettings({
      ...createDefaultSettings(),
      setupCompleted: true,
      imageConvert: {
        ...createDefaultSettings().imageConvert,
        fileNameMode: "template",
        fileNameTemplate: "{SNS}_{YYYYMMDD}_{HHMMSS}_{3f}",
      },
    });

    expect(service.saveSettings(custom)).toBe(true);
    const loaded = service.loadSettings();
    expect(loaded.setupCompleted).toBe(true);
    expect(loaded.aiProvider).toBe("none");
    expect(loaded.enableAiFilter).toBe(false);
    expect(loaded.imageConvert.fileNameMode).toBe("template");
    expect(loaded.imageConvert.fileNameTemplate).toBe(
      "{SNS}_{YYYYMMDD}_{HHMMSS}_{3f}",
    );

    // Misskey アカウントごとに異なるドライブ保存先フォルダ（URL からの ID 抽出・空欄時の名前クリア）を保持できる
    const multiMk = sanitizeSettings({
      ...loaded,
      targets: [
        createMisskeyTarget({
          id: "mk-main",
          name: "Misskey本垢",
          misskeyFolderId: "  https://misskey.io/my/drive/folder/folder-aaa  ",
          misskeyFolderName: "  日常ログ  ",
        }),
        createMisskeyTarget({
          id: "mk-art",
          name: "Misskey創作",
          misskeyFolderId: "",
          misskeyFolderName: "残ってはいけない古い名前",
        }),
      ],
    });
    expect(service.saveSettings(multiMk)).toBe(true);
    const reloadedMulti = service.loadSettings();
    expect(reloadedMulti.targets[0]?.misskeyFolderId).toBe("folder-aaa");
    expect(reloadedMulti.targets[0]?.misskeyFolderName).toBe("日常ログ");
    expect(reloadedMulti.targets[1]?.misskeyFolderId).toBe("");
    expect(reloadedMulti.targets[1]?.misskeyFolderName).toBe("");
  });
});
