import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

function parseHeadersFile() {
  const headersPath = path.join(DIST_DIR, "_headers");
  const lines = fs.readFileSync(headersPath, "utf-8").split(/\r?\n/);
  const result = {};
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed === "/*") continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx > 0) {
      const key = trimmed.slice(0, colonIdx).trim();
      const value = trimmed.slice(colonIdx + 1).trim();
      result[key] = value;
    }
  }
  return result;
}

function startStaticServer() {
  const securityHeaders = parseHeadersFile();
  const server = http.createServer((req, res) => {
    const reqPath = (req.url ?? "/").split("?")[0] ?? "/";
    const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
    const safePath = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
    const filePath = path.join(DIST_DIR, safePath);

    if (
      !filePath.startsWith(DIST_DIR) ||
      !fs.existsSync(filePath) ||
      fs.statSync(filePath).isDirectory()
    ) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": contentType,
      ...securityHeaders,
    });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        throw new Error("ローカルテストサーバーのポート取得に失敗しました");
      }
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`E2E Assertion Failed: ${message}`);
  }
}

async function run() {
  const { server, baseUrl } = await startStaticServer();
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl"],
  });

  try {
    const consoleErrors = [];
    const pageErrors = [];
    const externalRequests = [];
    const failedResponses = [];

    // 1. デスクトップ (1280x800) 検証
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const page = await desktopCtx.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("request", (req) => {
      const url = req.url();
      if (!url.startsWith(baseUrl)) {
        externalRequests.push(url);
      }
    });
    page.on("response", (res) => {
      if (res.status() >= 400) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (e) => {
        window.__cspViolations.push(`${e.violatedDirective}: ${e.blockedURI}`);
      });
    });

    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForTimeout(2400);

    const desktopCheck = await page.evaluate(async () => {
      await document.fonts.ready;
      const root = document.documentElement;
      const canvas = document.getElementById("eye-canvas");
      const portfolioInner = document.querySelector("#portfolio > div");
      const cs = portfolioInner ? getComputedStyle(portfolioInner) : null;
      const links = Array.from(document.querySelectorAll("#social-links a"));
      const loadedFonts = Array.from(document.fonts)
        .filter((f) => f.status === "loaded")
        .map((f) => `${f.family}:${f.weight}`);

      return {
        fallback: root.getAttribute("data-webgl-fallback"),
        canvasW: canvas ? canvas.width : 0,
        canvasH: canvas ? canvas.height : 0,
        linkCount: links.length,
        hasUnsafeTarget: links.some(
          (a) =>
            a.getAttribute("target") === "_blank" &&
            a.getAttribute("rel") !== "noopener noreferrer",
        ),
        noHorizontalOverflow: root.scrollWidth <= window.innerWidth,
        portfolioPadding: cs
          ? {
              top: Number.parseFloat(cs.paddingTop),
              bottom: Number.parseFloat(cs.paddingBottom),
              left: Number.parseFloat(cs.paddingLeft),
              right: Number.parseFloat(cs.paddingRight),
            }
          : null,
        loadedFonts,
        cspViolations: window.__cspViolations ?? [],
      };
    });

    assert(
      desktopCheck.fallback === null,
      `WebGL2 がフォールバックしました: ${desktopCheck.fallback}`,
    );
    assert(desktopCheck.canvasW > 0 && desktopCheck.canvasH > 0, "canvas サイズが 0 です");
    assert(desktopCheck.linkCount >= 4, `SNS リンク数が不足しています: ${desktopCheck.linkCount}`);
    assert(
      !desktopCheck.hasUnsafeTarget,
      "rel='noopener noreferrer' が欠落しているリンクがあります",
    );
    assert(desktopCheck.noHorizontalOverflow, "PC 表示で横スクロールが発生しています");
    assert(
      desktopCheck.portfolioPadding &&
        desktopCheck.portfolioPadding.top > 0 &&
        desktopCheck.portfolioPadding.bottom > 0 &&
        desktopCheck.portfolioPadding.left > 0 &&
        desktopCheck.portfolioPadding.right > 0,
      `ポートフォリオの余白が消滅しています: ${JSON.stringify(desktopCheck.portfolioPadding)}`,
    );
    assert(
      desktopCheck.cspViolations.length === 0,
      `CSP 違反: ${desktopCheck.cspViolations.join(", ")}`,
    );

    await page.screenshot({ path: "/tmp/verify_ts_desktop.png" });

    // ポインター・SNSホバー・パレットコピー・スクロール一時停止の確認
    await page.hover('[data-hover-id="1"]');
    await page.waitForTimeout(250);
    await page.locator('#portfolio .palette-swatch[data-color="#558b2f"]').click();
    await page.waitForTimeout(150);
    const copiedState = await page.evaluate(() => ({
      copied: document
        .querySelector('#portfolio .palette-swatch[data-color="#558b2f"]')
        ?.getAttribute("data-copied"),
      status: document.getElementById("palette-status")?.textContent,
    }));
    assert(
      copiedState.copied === "true",
      "パレットクリックコピーの data-copied が設定されませんでした",
    );
    assert(
      copiedState.status?.includes("#558b2f"),
      "パレットコピーの aria-live 通知が更新されませんでした",
    );

    await page.evaluate(() => window.scrollTo(0, 1000));
    await page.waitForTimeout(250);
    const paused = await page.evaluate(() => document.documentElement.dataset.webglPaused);
    assert(paused === "true", `スクロールアウトで WebGL が一時停止しませんでした: ${paused}`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    const resumed = await page.evaluate(() => document.documentElement.dataset.webglPaused);
    assert(resumed === "false", `スクロール復帰で WebGL が再開しませんでした: ${resumed}`);

    // 2. モバイル (390x844) 検証
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mPage = await mobileCtx.newPage();
    mPage.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    mPage.on("pageerror", (err) => pageErrors.push(err.message));
    await mPage.goto(baseUrl, { waitUntil: "networkidle" });
    await mPage.waitForTimeout(2400);
    const mobileCheck = await mPage.evaluate(() => {
      const root = document.documentElement;
      const portfolioInner = document.querySelector("#portfolio > div");
      const cs = portfolioInner ? getComputedStyle(portfolioInner) : null;
      return {
        noHorizontalOverflow: root.scrollWidth <= window.innerWidth,
        paddingLeft: cs ? Number.parseFloat(cs.paddingLeft) : 0,
        paddingTop: cs ? Number.parseFloat(cs.paddingTop) : 0,
      };
    });
    assert(mobileCheck.noHorizontalOverflow, "モバイル表示で横スクロールが発生しています");
    assert(
      mobileCheck.paddingLeft > 0 && mobileCheck.paddingTop > 0,
      "モバイル表示でポートフォリオ余白が消滅しています",
    );
    await mPage.screenshot({ path: "/tmp/verify_ts_mobile.png" });

    // 3. WebGL2 無効環境モック時のフォールバック検証
    const fbCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const fbPage = await fbCtx.newPage();
    fbPage.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    fbPage.on("pageerror", (err) => pageErrors.push(err.message));
    await fbPage.addInitScript(() => {
      const origGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (type === "webgl2") return null;
        return origGetContext.call(this, type, ...args);
      };
    });
    await fbPage.goto(baseUrl, { waitUntil: "networkidle" });
    await fbPage.waitForTimeout(600);
    const fbCheck = await fbPage.evaluate(() => {
      const img = document.getElementById("eye-fallback");
      const cs = img ? getComputedStyle(img) : null;
      return {
        fallbackAttr: document.documentElement.getAttribute("data-webgl-fallback"),
        display: cs?.display ?? "none",
        complete: img instanceof HTMLImageElement ? img.complete : false,
        naturalWidth: img instanceof HTMLImageElement ? img.naturalWidth : 0,
      };
    });
    assert(
      fbCheck.fallbackAttr === "true",
      "WebGL2 無効時に data-webgl-fallback='true' が設定されませんでした",
    );
    assert(
      fbCheck.display !== "none" && fbCheck.complete && fbCheck.naturalWidth > 0,
      `eye-fallback.svg が正しく表示されていません: ${JSON.stringify(fbCheck)}`,
    );
    await fbPage.screenshot({ path: "/tmp/verify_ts_fallback.png" });

    assert(consoleErrors.length === 0, `コンソールエラー: ${consoleErrors.join(" | ")}`);
    assert(pageErrors.length === 0, `ページエラー: ${pageErrors.join(" | ")}`);
    assert(externalRequests.length === 0, `外部通信検出: ${externalRequests.join(", ")}`);
    assert(failedResponses.length === 0, `HTTP エラーレスポンス: ${failedResponses.join(", ")}`);

    console.log(
      JSON.stringify(
        {
          status: "PASS",
          desktopCheck,
          copiedState,
          mobileCheck,
          fbCheck,
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
