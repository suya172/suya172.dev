import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

const PLACEHOLDER = "<!-- PORTFOLIO_SECTION -->";

/**
 * ルート index.html 内のプレースホルダへ portfolio/section.html を差し込む Vite プラグイン。
 * 開発サーバー時は portfolio/assets/・完全版フォントの配信、HMR、および単体プレビュー (/portfolio-preview) を提供する。
 */
function portfolioSectionPlugin(): Plugin {
  const rootDir = import.meta.dirname;
  const sectionPath = path.resolve(rootDir, "portfolio/section.html");
  const portfolioAssetsDir = path.resolve(rootDir, "portfolio/assets");
  const devFontFiles: Record<string, string> = {
    "/fonts/ibm-plex-sans-jp-regular.woff2": path.resolve(
      rootDir,
      "node_modules/@ibm/plex-sans-jp/fonts/complete/woff2/hinted/IBMPlexSansJP-Regular.woff2",
    ),
    "/fonts/ibm-plex-sans-jp-semibold.woff2": path.resolve(
      rootDir,
      "node_modules/@ibm/plex-sans-jp/fonts/complete/woff2/hinted/IBMPlexSansJP-SemiBold.woff2",
    ),
    "/fonts/ibm-plex-mono-regular.woff2": path.resolve(
      rootDir,
      "node_modules/@ibm/plex-mono/fonts/complete/woff2/IBMPlexMono-Regular.woff2",
    ),
    "/fonts/ibm-plex-mono-semibold.woff2": path.resolve(
      rootDir,
      "node_modules/@ibm/plex-mono/fonts/complete/woff2/IBMPlexMono-SemiBold.woff2",
    ),
  };
  let isBuild = false;

  return {
    name: "suya172-portfolio-section",
    configResolved(config) {
      isBuild = config.command === "build";
    },
    transformIndexHtml: {
      order: "post",
      handler(html) {
        if (!html.includes(PLACEHOLDER)) {
          if (isBuild) {
            throw new Error(`index.html にプレースホルダ '${PLACEHOLDER}' が見つかりません。`);
          }
          return html;
        }
        const sectionHtml = fs.readFileSync(sectionPath, "utf-8").trimEnd();
        return html.replace(PLACEHOLDER, sectionHtml);
      },
    },
    configureServer(server) {
      server.watcher.add(sectionPath);
      server.watcher.on("change", (changedPath) => {
        if (path.resolve(changedPath) === sectionPath) {
          server.ws.send({ type: "full-reload" });
        }
      });

      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url ?? "/";
        const reqPath = rawUrl.split("?")[0] ?? "/";
        const isStandalonePreview =
          reqPath === "/portfolio-preview" ||
          reqPath === "/portfolio-preview/" ||
          (process.env.PORTFOLIO_PREVIEW === "1" && (reqPath === "/" || reqPath === "/index.html"));

        if (!isStandalonePreview) {
          next();
          return;
        }

        try {
          const sectionHtml = fs.readFileSync(sectionPath, "utf-8").trimEnd();
          const previewHtml = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <title>@suya172 — Portfolio Preview</title>
  <link rel="icon" href="/assets/favicon/favicon.ico" type="image/x-icon">
  <link rel="stylesheet" href="/portfolio/styles/input.css">
  <script type="module" src="/src/palette-preview.ts"></script>
</head>
<body id="top">
${sectionHtml}
</body>
</html>`;
          const transformed = await server.transformIndexHtml(rawUrl, previewHtml);
          res.statusCode = 200;
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(transformed);
        } catch (err) {
          next(err);
        }
      });

      server.middlewares.use("/portfolio/assets", (req, res, next) => {
        const reqPath = (req.url ?? "").split("?")[0] ?? "";
        const mappedFont = devFontFiles[reqPath];
        if (mappedFont && fs.existsSync(mappedFont)) {
          res.setHeader("Content-Type", "font/woff2");
          fs.createReadStream(mappedFont).pipe(res);
          return;
        }

        const safeRel = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, "");
        const target = path.join(portfolioAssetsDir, safeRel);
        if (
          !target.startsWith(portfolioAssetsDir) ||
          !fs.existsSync(target) ||
          fs.statSync(target).isDirectory()
        ) {
          next();
          return;
        }
        const ext = path.extname(target).toLowerCase();
        const mime =
          ext === ".jpg" || ext === ".jpeg"
            ? "image/jpeg"
            : ext === ".png"
              ? "image/png"
              : ext === ".webp"
                ? "image/webp"
                : ext === ".svg"
                  ? "image/svg+xml"
                  : ext === ".woff2"
                    ? "font/woff2"
                    : "application/octet-stream";
        res.setHeader("Content-Type", mime);
        fs.createReadStream(target).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), portfolioSectionPlugin()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    // CSP (img-src 'self') 準拠のため小サイズアセットの data: URI 化を全面禁止する
    assetsInlineLimit: 0,
    target: "es2022",
  },
});
