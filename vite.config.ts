import { readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { createAppDefines, readmeAssetsPlugin } from "@ankred/toolkit-dev/vite";
import { beerCssFontSanitizerPlugin } from "@ankred/toolkit-ui/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import packageJson from "./package.json" with { type: "json" };

const ORT_ASYNCIFY_MJS_REL = "ort/ort-wasm-simd-threaded.asyncify.mjs";
const ORT_ASYNCIFY_WASM_BIN_REL =
  "ort/ort-wasm-simd-threaded.asyncify.wasm.bin";

/**
 * ローカル LLM 用 ONNX Runtime の WASM を外部 CDN（jsDelivr）に依存せず同一オリジン同梱する。 未圧縮の WASM（約
 * 26 MB）は Cloudflare Workers Static Assets の 1 ファイル 25 MiB 上限を超えるため、 ビルド時に事前
 * gzip 圧縮（`.wasm.bin` / 約 7 MB）して出力し、Web Worker 側で `DecompressionStream` 展開する。
 */
function bundleLocalOnnxRuntimeWasm(): Plugin {
  const ortDistDir = path.resolve(
    import.meta.dirname,
    "node_modules",
    "onnxruntime-web",
    "dist",
  );
  let cachedMjs: Uint8Array | null = null;
  let cachedGzippedWasm: Uint8Array | null = null;

  const ensureAssets = (): { mjs: Uint8Array; wasmBin: Uint8Array } => {
    if (!cachedMjs) {
      cachedMjs = new Uint8Array(
        readFileSync(
          path.join(ortDistDir, "ort-wasm-simd-threaded.asyncify.mjs"),
        ),
      );
    }
    if (!cachedGzippedWasm) {
      const rawWasm = readFileSync(
        path.join(ortDistDir, "ort-wasm-simd-threaded.asyncify.wasm"),
      );
      cachedGzippedWasm = new Uint8Array(gzipSync(rawWasm, { level: 9 }));
    }
    return { mjs: cachedMjs, wasmBin: cachedGzippedWasm };
  };

  const attachDevMiddleware = (middlewares: {
    use: (
      fn: (
        req: { url?: string },
        res: {
          statusCode: number;
          setHeader: (name: string, value: string) => void;
          end: (body: Uint8Array) => void;
        },
        next: () => void,
      ) => void,
    ) => void;
  }): void => {
    middlewares.use((req, res, next) => {
      const pathname = req.url?.split("?")[0] ?? "";
      if (pathname === `/${ORT_ASYNCIFY_MJS_REL}`) {
        const { mjs } = ensureAssets();
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/javascript; charset=utf-8");
        res.end(mjs);
        return;
      }
      if (pathname === `/${ORT_ASYNCIFY_WASM_BIN_REL}`) {
        const { wasmBin } = ensureAssets();
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/octet-stream");
        res.end(wasmBin);
        return;
      }
      next();
    });
  };

  return {
    name: "poto-local-onnx-runtime-wasm",
    configureServer(server) {
      attachDevMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachDevMiddleware(server.middlewares);
    },
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (/(^|\/)ort-wasm[^/]*\.wasm$/.test(fileName)) {
          delete bundle[fileName];
        }
      }
      const { mjs, wasmBin } = ensureAssets();
      this.emitFile({
        type: "asset",
        fileName: ORT_ASYNCIFY_MJS_REL,
        source: mjs,
      });
      this.emitFile({
        type: "asset",
        fileName: ORT_ASYNCIFY_WASM_BIN_REL,
        source: wasmBin,
      });
    },
  };
}

export default defineConfig({
  define: createAppDefines({
    packageJson,
    cwd: import.meta.dirname,
    includeChangelog: true,
    changelogFormat: "releases",
    includeReadme: true,
    rewriteReadmeRelativeLinks: true,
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
    readmeAssetsPlugin({ rootDir: import.meta.dirname }),
    beerCssFontSanitizerPlugin(),
    svelte({
      compilerOptions: {
        warningFilter: (w) =>
          w.code !== "class_directive_deprecated" &&
          w.code !== "const_tag_deprecated",
      },
    }),
    bundleLocalOnnxRuntimeWasm(),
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
          "**/ort/**",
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
