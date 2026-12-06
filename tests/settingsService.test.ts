import { describe, expect, test } from "bun:test";
import {
  MAX_TARGET_FILES_LIMIT,
  SettingsService,
} from "../src/core/storage/settingsService";

describe("SettingsService", () => {
  const service = new SettingsService();

  test("デフォルト設定が仕様通りの初期値を持つ", () => {
    const defaults = service.createDefaultSettings();

    expect(defaults.enableAiFilter).toBe(true);
    expect(defaults.aiThinkingLevel).toBe("low");
    expect(defaults.themePreference).toBe("auto");
    expect(defaults.setupCompleted).toBe(false);
    expect(defaults.targets).toHaveLength(2);
    expect(defaults.targets[0].type).toBe("misskey");
    expect(defaults.targets[0].maxFiles).toBe(16);
    expect(defaults.targets[0].misskeyVisibility).toBe("public");
    expect(defaults.targets[1].type).toBe("x");
    expect(defaults.targets[1].maxFiles).toBe(20);
    expect(defaults.targets[1].xMode).toBe("intent");
  });

  test("sanitizeSettings が数値上限クランプ・トリム・新項目を正規化する", () => {
    const defaults = service.createDefaultSettings();
    const sanitized = service.sanitizeSettings({
      ...defaults,
      geminiApiKey: "  AIza-test  ",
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
      ],
    });

    expect(sanitized.geminiApiKey).toBe("AIza-test");
    expect(sanitized.targets[0].name).toBe("Misskey");
    expect(sanitized.targets[0].group).toBe("活動用");
    expect(sanitized.targets[0].maxFiles).toBe(MAX_TARGET_FILES_LIMIT);
    expect(sanitized.targets[0].maxTextLength).toBe(3000);
    expect(sanitized.targets[0].misskeyVisibility).toBe("home");
    expect(sanitized.targets[0].misskeyLocalOnly).toBe(true);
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

  test("getSetupIssues が未設定項目を正しく診断する", () => {
    const settings = service.createDefaultSettings();
    const issues = service.getSetupIssues(settings, false);

    expect(issues.some((i) => i.id === "missing-gemini-key")).toBe(true);
    expect(issues.some((i) => i.id === "target-misskey-default")).toBe(true);
  });
});
