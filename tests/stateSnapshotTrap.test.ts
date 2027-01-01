/** StructuredClone Proxy トラップ（$state.snapshot() 相当のプレーン値変換・設定正規化）振る舞いテスト */
import { afterEach, describe, expect, test } from "bun:test";
import {
  createProxyTrapMock,
  installMockLocalStorage,
} from "@ankred/toolkit-dev/testing";
import {
  collectGroupNames,
  createDefaultSettings,
  getSetupIssues,
  sanitizeSettings,
  SettingsService,
} from "../src/core/storageSettings.ts";

let storageMock: ReturnType<typeof installMockLocalStorage> | null = null;

afterEach(() => {
  storageMock?.restore();
  storageMock = null;
});

describe("Proxy ラップされたリアクティブ設定オブジェクトの複製・正規化安全性", () => {
  test("Proxy ラップされた AppSettings は生の structuredClone では拒否され、sanitizeSettings またはスナップショット変換後は複製・保存できる", () => {
    storageMock = installMockLocalStorage();
    const rawSettings = createDefaultSettings();
    const proxied = createProxyTrapMock(rawSettings);

    // Svelte 5 $state Proxy 相当のモックは直接 structuredClone すると例外を送出する
    expect(() => structuredClone(proxied)).toThrow();

    // 純粋関数群は Proxy 経由でも安全にプロパティを読み取り、プレーンオブジェクトを生成する
    expect(collectGroupNames(proxied.targets)).toEqual([]);
    expect(getSetupIssues(proxied).length).toBeGreaterThan(0);

    const sanitizedPlain = sanitizeSettings(proxied);
    const cloned = structuredClone(sanitizedPlain);
    expect(cloned).toEqual(rawSettings);
    expect(cloned).not.toBe(rawSettings);

    const service = new SettingsService("poto:proxy-trap-test");
    expect(service.saveSettings(cloned)).toBe(true);
    expect(service.loadSettings()).toEqual(rawSettings);
  });
});
