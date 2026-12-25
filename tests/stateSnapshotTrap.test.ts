/** structuredClone Proxy トラップ（$state.snapshot() 漏れ検出）回帰テスト */
import { describe, expect, test } from "bun:test";
import { createProxyTrapMock } from "@ankred/toolkit-dev/testing";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const STATES_DIR = join(import.meta.dir, "..", "src", "states");

describe("$state.snapshot() 漏れ防止（structuredClone Proxy トラップ）", () => {
  test("src/states 配下のすべての structuredClone 呼び出しが $state.snapshot() を経由している", () => {
    const entries = readdirSync(STATES_DIR).filter((name) =>
      name.endsWith(".ts"),
    );
    expect(entries.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const fileName of entries) {
      const content = readFileSync(join(STATES_DIR, fileName), "utf8");
      // JSDoc / 行コメントを除外した上で、実コードの structuredClone(...) 呼び出しを検査する
      const codeOnly = content
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      const matches = codeOnly.matchAll(/structuredClone\(([^)]*)\)/g);
      for (const match of matches) {
        const arg = match[1].trim();
        if (!arg.startsWith("$state.snapshot(")) {
          violations.push(`${fileName}: structuredClone(${arg})`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  test("Proxy ラップされた設定オブジェクトは structuredClone で拒否され、プレーン値化後は複製できる", () => {
    const rawSettings = {
      aiProvider: "gemini",
      targets: [{ id: "mk-1", name: "Misskey.io", enabled: true }],
    };
    const proxied = createProxyTrapMock(rawSettings);

    expect(() => structuredClone(proxied)).toThrow();

    const snapshot = JSON.parse(JSON.stringify(proxied)) as typeof rawSettings;
    const cloned = structuredClone(snapshot);
    expect(cloned).toEqual(rawSettings);
    expect(cloned).not.toBe(rawSettings);
  });
});
