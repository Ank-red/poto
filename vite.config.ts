import { createAppDefines } from "@ankred/toolkit-dev/vite";
import { beerCssFontSanitizerPlugin } from "@ankred/toolkit-ui/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import packageJson from "./package.json" with { type: "json" };

/**
 * ローカル LLM 用 ONNX Runtime の WASM（約 26 MB）を配信物から除外する。
 * `@huggingface/transformers` はブラウザ実行時に jsDelivr
 * の同一バージョンを読み込む設定（`wasmPaths`）を既定で使うため、 バンドルへ同梱されるコピーは使われず、Cloudflare Workers の
 * 1 ファイル 25 MiB 上限で配備が失敗する原因になる。
 */
function excludeOnnxRuntimeWasm(): Plugin {
  return {
    name: "poto-exclude-onnx-runtime-wasm",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (/(^|\/)ort-wasm[^/]*\.wasm$/.test(fileName)) {
          delete bundle[fileName];
        }
      }
    },
  };
}

export default defineConfig({
  define: createAppDefines({
    packageJson,
    includeChangelog: true,
    changelogFormat: "releases",
    includeReadme: true,
  }),
  css: {
    transformer: "lightningcss",
  },
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["@jsquash/avif", "@jsquash/webp"],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/@google/genai")) {
            return "genai";
          }
          if (
            id.includes("node_modules/beercss") ||
            id.includes("node_modules/material-dynamic-colors")
          ) {
            return "ui";
          }
          return undefined;
        },
      },
    },
  },
  plugins: [
    beerCssFontSanitizerPlugin(),
    svelte({
      compilerOptions: {
        warningFilter: (w) =>
          w.code !== "class_directive_deprecated" &&
          w.code !== "const_tag_deprecated",
      },
    }),
    excludeOnnxRuntimeWasm(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "auto",
      includeAssets: ["favicon.svg", "icon.svg", "icon-maskable.svg"],
      manifest: {
        id: "/",
        name: "poto (Poto Or Tuck Off)",
        short_name: "poto",
        description:
          "SNS投稿前のAI文面フィルタリングと、AVIF画像を維持したままのマルチポストPWA",
        lang: "ja",
        theme_color: "#1b1d22",
        background_color: "#14161a",
        display: "standalone",
        display_override: ["window-controls-overlay", "standalone"],
        start_url: "/",
        scope: "/",
        icons: [
          {
            src: "icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
          {
            src: "icon-maskable.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "maskable",
          },
        ],
        screenshots: [
          {
            src: "screenshots/wide.png",
            sizes: "1280x720",
            type: "image/png",
            form_factor: "wide",
            label: "poto の投稿画面（PC）",
          },
          {
            src: "screenshots/narrow.png",
            sizes: "720x1280",
            type: "image/png",
            form_factor: "narrow",
            label: "poto の投稿画面（スマホ）",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,ico,woff2}"],
        // BeerCSS の未使用フォントと、動的 import される巨大 WASM / ONNX / Worker チャンクを precache から除外する
        globIgnores: [
          "**/material-symbols-sharp-*.woff2",
          "**/material-symbols-rounded-*.woff2",
          "**/*.wasm",
          "**/*.onnx",
          "**/onnx*",
          "**/ort-wasm*",
          "**/transformers*",
          "**/aiLocalGemma*",
          "**/mediaConverter*",
          "**/avif_enc*",
          "**/avif_dec*",
          "**/webp_enc*",
          "**/webp_dec*",
        ],
      },
    }),
  ],
});
