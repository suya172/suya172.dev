import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

const PLACEHOLDER = "<!-- PORTFOLIO_SECTION -->";

/**
 * ルート index.html 内のプレースホルダへ portfolio/section.html を差し込む Vite プラグイン。
 * 開発サーバー時は portfolio/assets/ へのリクエストもローカルから配信する。
 */
function portfolioSectionPlugin(): Plugin {
  const rootDir = import.meta.dirname;
  const sectionPath = path.resolve(rootDir, "portfolio/section.html");
  const portfolioAssetsDir = path.resolve(rootDir, "portfolio/assets");

  return {
    name: "suya172-portfolio-section",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        if (!html.includes(PLACEHOLDER)) {
          throw new Error(`index.html にプレースホルダ '${PLACEHOLDER}' が見つかりません。`);
        }
        const sectionHtml = fs.readFileSync(sectionPath, "utf-8").trimEnd();
        return html.replace(PLACEHOLDER, sectionHtml);
      },
    },
    configureServer(server) {
      server.middlewares.use("/portfolio/assets", (req, res, next) => {
        const reqPath = (req.url ?? "").split("?")[0] ?? "";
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
