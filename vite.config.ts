import { createAppDefines } from "@ankred/toolkit-dev/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import packageJson from "./package.json";

export default defineConfig({
  define: createAppDefines({
    packageJson,
    includeChangelog: true,
    changelogFormat: "releases",
    includeReadme: true,
  }),
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["@jsquash/avif", "@jsquash/webp"],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          genai: ["@google/genai"],
          ui: ["beercss", "material-dynamic-colors"],
        },
      },
    },
  },
  plugins: [
    svelte(),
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
          "**/localGemma*",
          "**/imageConvert*",
          "**/avif_enc*",
          "**/avif_dec*",
          "**/webp_enc*",
          "**/webp_dec*",
        ],
      },
    }),
  ],
});
