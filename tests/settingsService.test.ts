import { describe, expect, test } from "bun:test";
import {
  MAX_TARGET_FILES_LIMIT,
  SettingsService,
} from "../src/core/storage/settingsService";

describe("SettingsService", () => {
  const service = new SettingsService();

  test("デフォルト設定が仕様通りの初期値を持つ", () => {
    const defaults = service.createDefaultSettings();

    expect(defaults.aiProvider).toBe("gemini");
    expect(defaults.aiFilterStrictness).toBe("standard");
    expect(defaults.enableAiFilter).toBe(true);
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
    });
    expect(defaults.themePreference).toBe("auto");
    expect(defaults.reduceMotion).toBe(false);
    expect(defaults.setupCompleted).toBe(false);
    expect(defaults.targets).toHaveLength(3);
    expect(defaults.targets[0].type).toBe("misskey");
    expect(defaults.targets[0].maxFiles).toBe(16);
    expect(defaults.targets[0].misskeyVisibility).toBe("public");
    expect(defaults.targets[1].type).toBe("mastodon");
    expect(defaults.targets[1].maxFiles).toBe(4);
    expect(defaults.targets[1].maxTextLength).toBe(500);
    expect(defaults.targets[1].mastodonVisibility).toBe("public");
    expect(defaults.targets[2].type).toBe("x");
    expect(defaults.targets[2].maxFiles).toBe(4);
    expect(defaults.targets[2].endpoint).toBe("");
    expect(service.isTargetReady(defaults.targets[2])).toBe(true);
  });

  test("sanitizeSettings が数値上限クランプ・トリム・Mastodon/X・reduceMotionを正規化する", () => {
    const defaults = service.createDefaultSettings();
    const sanitized = service.sanitizeSettings({
      ...defaults,
      geminiApiKey: "  AIza-test  ",
      reduceMotion: true,
      targets: [
        {
          ...defaults.targets[0],
          name: "  ",
          group: "  活動用  ",
          maxFiles: 99,
          maxTextLength: -5,
          misskeyVisibility: "home",
          misskeyLocalOnly: true,
        },
        {
          ...defaults.targets[1],
          name: "  ",
          endpoint: "  https://mstdn.jp  ",
          token: "  md-token  ",
          mastodonVisibility: "unlisted",
          mastodonSupportedMimeTypes: [" image/png ", "", "image/avif"],
          maxFiles: 0,
          maxTextLength: 0,
        },
        {
          ...defaults.targets[2],
          name: "",
          // 旧版で保存された中継先 URL・トークンは引き継がない
          endpoint: "https://relay.example.com/post",
          token: "old-relay-token",
          maxFiles: 0,
          maxTextLength: 0,
        },
      ],
    });

    expect(sanitized.geminiApiKey).toBe("AIza-test");
    expect(sanitized.reduceMotion).toBe(true);
    expect(sanitized.targets[0].name).toBe("Misskey");
    expect(sanitized.targets[0].group).toBe("活動用");
    expect(sanitized.targets[0].maxFiles).toBe(MAX_TARGET_FILES_LIMIT);
    expect(sanitized.targets[0].maxTextLength).toBe(3000);
    expect(sanitized.targets[0].misskeyVisibility).toBe("home");
    expect(sanitized.targets[0].misskeyLocalOnly).toBe(true);

    expect(sanitized.targets[1].name).toBe("Mastodon");
    expect(sanitized.targets[1].endpoint).toBe("https://mstdn.jp");
    expect(sanitized.targets[1].token).toBe("md-token");
    expect(sanitized.targets[1].mastodonVisibility).toBe("unlisted");
    expect(sanitized.targets[1].mastodonSupportedMimeTypes).toEqual([
      "image/png",
      "image/avif",
    ]);
    expect(sanitized.targets[1].maxFiles).toBe(4);
    expect(sanitized.targets[1].maxTextLength).toBe(500);

    expect(sanitized.targets[2].name).toBe("X");
    expect(sanitized.targets[2].maxFiles).toBe(4);
    expect(sanitized.targets[2].maxTextLength).toBe(280);
    expect(sanitized.targets[2].endpoint).toBe("");
    expect(sanitized.targets[2].token).toBe("");
  });

  test("moveTargetInList でアカウントの上下並べ替えと境界ガードが機能する", () => {
    const a = service.createMisskeyTarget({ id: "a", name: "A" });
    const b = service.createXTarget({ id: "b", name: "B" });
    const c = service.createMisskeyTarget({ id: "c", name: "C" });
    const list = [a, b, c];

    expect(service.moveTargetInList(list, "b", -1).map((t) => t.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
    expect(service.moveTargetInList(list, "b", 1).map((t) => t.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
    // 境界外は変化しない
    expect(service.moveTargetInList(list, "a", -1).map((t) => t.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(service.moveTargetInList(list, "c", 1).map((t) => t.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  test("collectGroupNames と toggleGroupTargets がグループ一括切替を正しく行う", () => {
    const targets = [
      service.createMisskeyTarget({
        id: "m1",
        name: "Misskey活動",
        group: "活動用",
        enabled: true,
      }),
      service.createXTarget({
        id: "x1",
        name: "X活動",
        group: "活動用",
        enabled: false,
      }),
      service.createMisskeyTarget({
        id: "m2",
        name: "Misskey裏",
        group: "プライベート",
        enabled: false,
      }),
      service.createXTarget({
        id: "x2",
        name: "単体X",
        group: "   ",
        enabled: true,
      }),
    ];

    expect(service.collectGroupNames(targets)).toEqual([
      "活動用",
      "プライベート",
    ]);

    // 一部ONのグループをトグル -> グループ全員ONになる（他は不変）
    const afterFirst = service.toggleGroupTargets(targets, "活動用");
    expect(afterFirst.find((t) => t.id === "m1")?.enabled).toBe(true);
    expect(afterFirst.find((t) => t.id === "x1")?.enabled).toBe(true);
    expect(afterFirst.find((t) => t.id === "m2")?.enabled).toBe(false);
    expect(afterFirst.find((t) => t.id === "x2")?.enabled).toBe(true);

    // 全員ONのグループをトグル -> グループ全員OFFになる
    const afterSecond = service.toggleGroupTargets(afterFirst, "活動用");
    expect(afterSecond.find((t) => t.id === "m1")?.enabled).toBe(false);
    expect(afterSecond.find((t) => t.id === "x1")?.enabled).toBe(false);
    expect(afterSecond.find((t) => t.id === "x2")?.enabled).toBe(true);
  });

  test("getSetupIssues が未設定項目（Mastodon含む）を正しく診断する", () => {
    const settings = service.createDefaultSettings();
    settings.targets[1].enabled = true;
    const issues = service.getSetupIssues(settings, false);

    expect(issues.some((i) => i.id === "missing-gemini-key")).toBe(true);
    expect(issues.some((i) => i.id === "target-misskey-default")).toBe(true);
    expect(issues.some((i) => i.id === "target-mastodon-default")).toBe(true);
    expect(service.isTargetReady(settings.targets[1], false)).toBe(false);
    settings.targets[1].token = "md-tok";
    expect(service.isTargetReady(settings.targets[1], false)).toBe(true);

    // ブラウザ組み込み AI 選択時は Gemini API キー未設定でも警告にならない
    settings.aiProvider = "browser-builtin";
    const browserAiIssues = service.getSetupIssues(settings, false);
    expect(browserAiIssues.some((i) => i.id === "missing-gemini-key")).toBe(
      false,
    );
  });

  test("sanitizeSettings が画像変換パラメータ・NGワード重複・aiProvider=none整合を正規化する", () => {
    const defaults = service.createDefaultSettings();
    const sanitized = service.sanitizeSettings({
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
    });

    const boundedSize = service.sanitizeSettings({
      ...defaults,
      imageConvert: {
        ...defaults.imageConvert,
        format: "webp",
        qualityMode: "auto",
        targetSsim: 0.4,
        maxFileSizeKb: 2048.6,
      },
    });
    expect(boundedSize.imageConvert.targetSsim).toBe(0.75);
    expect(boundedSize.imageConvert.maxFileSizeKb).toBe(2049);
  });
});
