# suya172.dev

[English (README.md)](README.md)

個人プロフィール兼ポートフォリオサイト `suya172.dev` のソースコードです。  
WebGL2（GLSL ES 3.00）によるセルルック調のインタラクティブなヒーロー領域と、Tailwind CSS + DaisyUI で構築したポートフォリオ領域を Vite + TypeScript で統合しています。

---

## 主な機能

### ヒーロー領域（WebGL2 & TypeScript）
* **宇宙ノイズ背景＆観測窓ガラスシェーダー**（`shaders/eye.frag`）：量子化 fBm 星雲、パララックス星空、ガラス表面の微細な屈折、目玉輪郭沿いの擬似色分散、斜めグロス反射、強化ガラスの二重ベベルとソーダガラス青緑エッジを描画します。
* **インタラクティブなセルルック巨大単眼**（`shaders/eye.frag`, `src/state.ts`）：解析的レイ-球交差と球面 SDF で描画。カーソル視線追従、自動まばたき、無操作放置（8秒）で始まるうとうと船漕ぎと本格熟睡モード、ドラッグ／スワイプで目玉をなでる「喜び」状態、タップや端末シェイク（`DeviceMotionEvent`）への反応、SNS リンクホバー時の 15fps コマ落とし 7 種類リアクション（`sparkle`, `lockon`, `star`, `heart`, `spiral`, `music`, `question`）を備えています。
* **`@suya172` タイトルシェーダー**（`shaders/title.frag`）：セルフホストした `JetBrainsMono Nerd Font (Bold)` のオフスクリーン文字テクスチャに対し、立体アウトライン、2段押し出しシャドウ、カーソル連動オーロラシマー、マイクログリッチを描画します。
* **クリアガラス風カスタムカーソル＆軌跡パーティクル**（`src/main.ts`）：`pointer: fine` かつアニメーション抑制が無効なデスクトップ環境で、移動・クリック・リンクホバーに反応するカスタム SVG ポインタと 2D Canvas パーティクルを表示します。
* **省電力・フォールバック・アクセシビリティ**：`IntersectionObserver` により `#hero-frame` が画面外にスクロールされた間は WebGL2 描画ループを一時停止します。WebGL2 非対応環境やコンテキストロスト時は静的 SVG（`public/assets/eye-fallback.svg`）へフォールバックし、`prefers-reduced-motion: reduce` にも対応しています。

### ポートフォリオ領域（`#portfolio`）
* **スコープ化されたライトテーマ（`wakaba`）**（`portfolio/section.html`, `portfolio/styles/input.css`）：独自 Vite プラグイン（`suya172-portfolio-section`）により `index.html` へ結合され、上部の WebGL2 ヒーローに干渉しない形で Tailwind CSS v4 + DaisyUI v5 のカスタムテーマを適用します。
* **カラーパレットスウォッチ**（`src/palette.ts`）：クリックでカラーコードをクリップボードへコピーでき、`aria-live` によるスクリーンリーダー通知にも対応しています（インラインスタイル不使用）。
* **アセット最適化＆ビルド成果物検査**（`scripts/build_portfolio.py`, `scripts/verify_dist.py`）：ビルド時にラスタ画像の EXIF オリエンテーション正立化・メタデータ除去、`IBM Plex Sans JP` / `IBM Plex Mono`（WOFF2）の使用文字サブセット化を実施し、ローカルパス漏洩・外部 CDN 参照・CSP 違反がないかを自動検査します。

### 外部設定と自動レイアウト
* **SNS リンク設定と自動密度調整**（`config/links.json`, `src/links.ts`）：`https://` スキームとローカルアイコンパスを厳格に検証したうえでリンクを動的生成し、リンク件数に応じて `data-link-density`（`normal` / `medium` / `compact` / `dense`）を切り替えてボタンサイズや余白を自動調整します。

---

## 技術スタック
* **ビルド・フロントエンド**: Vite (`8.x`), TypeScript (`strict`), Tailwind CSS v4 (`@tailwindcss/vite`), DaisyUI v5
* **グラフィックス・シェーダー**: WebGL2 API + GLSL ES 3.00
* **アセット処理・検証**: Python 3.12 (`Pillow`, `fontTools`, `Brotli`)
* **品質管理・テスト**: Biome（リント／フォーマット）, Vitest（ユニットテスト）, Playwright（E2E／ヘッドレス WebGL2／フォールバック／CSP 検証）
* **ホスティング・セキュリティ**: Cloudflare Pages + `public/_headers`（厳格な `script-src 'self'` CSP, `nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`）

---

## ディレクトリ構成

```text
.
├── .github/workflows/
│   └── deploy.yml              # CI チェックおよび Cloudflare Pages デプロイ
├── Makefile                    # ビルド・検証・起動用ショートカット（build, check, test, serve, dev, preview-portfolio, clean）
├── biome.json                  # Biome フォーマッタ／リンタ設定
├── index.html                  # ルート HTML（<!-- PORTFOLIO_SECTION --> を含む）
├── package.json                # Node.js 依存関係・npm スクリプト
├── requirements.txt            # Python 依存関係（Pillow, fontTools, Brotli）
├── tsconfig.json               # TypeScript コンパイラ設定
├── vite.config.ts              # Vite 設定およびポートフォリオ差し込み・開発配信プラグイン
├── vitest.config.ts            # Vitest ユニットテスト設定
├── config/
│   └── links.json              # ユーザー名・SNS リンク・アイコンパス・リアクション定義
├── portfolio/
│   ├── section.html            # ポートフォリオ領域のマークアップ（#portfolio）
│   ├── styles/input.css        # Tailwind CSS v4 + DaisyUI wakaba テーマ・フォント定義
│   └── assets/                 # ポートフォリオ用画像アセット（avatar.jpg 等）
├── public/
│   ├── _headers                # Cloudflare Pages 用セキュリティヘッダー
│   └── assets/
│       ├── eye-fallback.svg    # WebGL2 無効環境向け静的 SVG フォールバック
│       ├── favicon/            # ファビコン
│       ├── fonts/              # セルフホスト JetBrainsMono Nerd Font (WOFF2)
│       └── icons/              # SNS リンク用 SVG アイコン
├── scripts/
│   ├── build_portfolio.py      # 画像 EXIF 除去・正立化および IBM Plex WOFF2 サブセット化
│   ├── verify_dist.py          # dist/ および src/ のセキュリティ・CSP・成果物検査
│   └── prepare_assets.py       # Nerd Font WOFF2 サブセット化用補助スクリプト
├── shaders/
│   ├── eye.vert                # 宇宙背景・巨大単眼用頂点シェーダー
│   ├── eye.frag                # 宇宙ノイズ・巨大単眼・パーティクル・ガラス用フラグメントシェーダー
│   ├── title.vert              # @suya172 タイトル用頂点シェーダー
│   └── title.frag              # @suya172 タイトル用フラグメントシェーダー
├── src/
│   ├── main.ts                 # エントリポイント・WebGL2 描画ループ・操作・カスタムカーソル制御
│   ├── renderer.ts             # WebGL2 シェーダーコンパイル・Uniform 更新・描画処理
│   ├── state.ts                # 状態機械（登場、視線、うとうと／熟睡、喜び、シェイク、15fps タイマー）
│   ├── links.ts                # リンク設定の型安全パーサー・URL／パス検証
│   ├── palette.ts              # カラーパレットクリックコピー制御
│   ├── palette-preview.ts      # ポートフォリオ単体プレビュー用エントリポイント
│   ├── *.test.ts               # Vitest ユニットテスト
│   └── styles/hero.css         # ヒーロー領域レイアウト・SNS ピル・カスタムカーソル CSS
└── tests/
    └── e2e.mjs                 # Playwright E2E 検証スクリプト
```

---

## カスタマイズ

### SNS リンク・アイコンの編集
[config/links.json](config/links.json) の `links` 配列を編集し、対応する SVG ファイルを `public/assets/icons/` に配置します。

```json
{
  "username": "@suya172",
  "links": [
    {
      "id": "github",
      "label": "GitHub",
      "url": "https://github.com/suya172",
      "icon": "./assets/icons/github.svg",
      "reaction": "sparkle"
    }
  ]
}
```
* `url`：`https://` スキームのみ許可されます。
* `icon`：`./assets/` または `/assets/` 配下のローカルパスのみ許可されます。
* `reaction`：`"sparkle"`, `"lockon"`, `"star"`, `"heart"`, `"spiral"`, `"music"`, `"question"` の 7 種類から指定できます（省略時はインデックス順で自動割り当てされます）。

### ポートフォリオ領域の編集
[portfolio/section.html](portfolio/section.html)、[portfolio/styles/input.css](portfolio/styles/input.css)、および `portfolio/assets/` 配下を編集します。  
WebGL2 ヒーロー領域なしでポートフォリオ部分のみをライブリロード確認したい場合は、`npm run preview:portfolio`（または `make preview-portfolio`）を起動して `http://localhost:4174/` を開くか、`npm run dev` 起動中に `/portfolio-preview` へアクセスしてください。  
`public/_headers` で厳格な CSP（`script-src 'self'`, `style-src 'self'`）を強制しているため、HTML 内にインライン `<script>`・`<style>`・`style="..."` 属性を記述しないでください（`npm run verify:dist` で検査されます）。

---

## ビルドとローカル開発

### 前提条件
* **Node.js**（CI 環境準拠の 24 推奨）および **npm**
* **Python 3.12**（`Pillow`, `fontTools`, `Brotli`）
* **Playwright Chromium**（`npm run test:e2e` を実行する場合に必要）

```bash
# Node.js および Python 依存関係のインストール
npm ci
pip install -r requirements.txt

# Playwright E2E 用 Chromium のインストール（必要な場合）
npx playwright install chromium
```

### コマンド一覧

```bash
# Vite 開発サーバーを起動
npm run dev          # または: make dev

# portfolio/section.html のみを単体プレビュー（http://localhost:4174、ライブリロード対応）
npm run preview:portfolio  # または: make preview-portfolio

# 型チェック・Biome リント／フォーマット検査・ユニットテスト
npm run typecheck
npm run lint
npm run test:unit
make test            # typecheck + lint + test:unit を一括実行

# 本番ビルドを dist/ へ出力（Vite ビルド + 画像 EXIF 除去 + フォントサブセット化）
npm run build        # または: make build

# dist/ のセキュリティ・CSP・EXIF 除去・アセット出力を検証
npm run verify:dist

# dist/ に対する Playwright E2E テストを実行（ヘッドレス WebGL2・モバイル・フォールバック検証）
npm run test:e2e

# 全チェックを一括実行（typecheck, lint, test:unit, build, verify:dist, test:e2e）
npm run check        # または: make check

# ビルド済み dist/ をローカルプレビュー（make serve は http://127.0.0.1:8080）
make serve           # または: npm run preview
```

---

## Cloudflare Pages へのデプロイ
* **自動デプロイ（GitHub Actions）**: [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)
  * `main` ブランチへの `push` または `workflow_dispatch` で実行されます。
  * `typecheck`、`lint`、`test:unit`、`build`、`verify:dist` を通過したうえで、`cloudflare/wrangler-action` により `dist/` を Cloudflare Pages へデプロイします。
  * GitHub Secrets に `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_PAGES_PROJECT` の設定が必要です。
* **Cloudflare Pages Git 連携を使う場合**:
  * **Build command**: `npm run build`
  * **Build output directory**: `dist`

---

## クレジット
* **単眼キャラクター モチーフ元アイコン**: `@bbb8627`（[Picrew: 48225](https://picrew.me/ja/image_maker/48225/)）
* フォントおよび SNS アイコンのライセンス詳細は [CREDITS.md](CREDITS.md) を参照してください。
