# suya172.dev

個人プロフィールサイト `suya172.dev` のソースコードです。  
フレームワークに依存しない静的 HTML / CSS と、Rust (WebAssembly) + WebGL2 (GLSL ES 3.00) によるアニメ調（セルルック）シェーダーで構成されています。

## 主な特徴
* **宇宙ノイズ背景 & 観測窓ガラス越しシェーダー**: 量子化 fBm 星雲・パララックス星空・控えめなガラス反射により、手前側の UI と奥側の単眼・宇宙空間の奥行きを表現しています。
* **セルルック巨大単眼**: 解析的レイ-球交差と球面 SDF で描画し、カーソル追従・自動まばたき・放置時のうとうと（船漕ぎ）アニメーション・SNS ホバー時の 15fps コマ落とし表情＆パーティクルを備えています。
* **`@suya172` タイトルシェーダー**: セルフホストした Nerd Font テクスチャに対し、立体アウトライン・2 段押し出しシャドウ・カーソル連動オーロラシマー・マイクログリッチを描画します。
* **設定分離＆自動レイアウト**: `config/links.json` のリンク数に応じて枠サイズ・間隔・余白を自動調整します。
* **ポップなカスタムカーソル**: 2 階調セル影付き矢印カーソルと、移動・クリックに反応するセルルック軌跡パーティクルを描画します。
* **フォールバック & アクセシビリティ**: WebGL2 非対応時は静的 SVG へフォールバックし、`prefers-reduced-motion: reduce` 時はアニメーションを抑制します。

---

## 技術スタック
* **フロントエンド**: Semantic HTML5 / Vanilla CSS3 / ES Modules（JavaScript フレームワーク不使用）
* **グラフィックス / 状態管理**: Rust (`1.99.0`, `rust-toolchain.toml` でピン留め) + WebAssembly (`wasm-bindgen`, `web-sys`, `glow`) + WebGL2 / GLSL ES 3.00
* **ビルド / 最適化**: `wasm-pack` + `wasm-opt -Oz`
* **ホスティング / セキュリティ**: Cloudflare Pages + `public/_headers`（厳格な CSP / `nosniff` / `DENY`）

---

## ディレクトリ構成

```text
.
├── Cargo.toml                  # Rust 依存関係・Release/wasm-opt 設定
├── Makefile                    # check / test / build / serve / clean
├── rust-toolchain.toml         # Rust ツールチェーン・ターゲット固定
├── config/
│   └── links.json              # ユーザー名・SNS リンク・アイコン設定
├── public/
│   └── _headers                # Cloudflare Pages 用セキュリティヘッダ
├── scripts/
│   ├── build.sh                # WASM ビルド＆dist/ 生成スクリプト
│   └── prepare_assets.py       # Nerd Font WOFF2 サブセット生成スクリプト
├── shaders/
│   ├── eye.vert                # 単眼・宇宙背景用頂点シェーダー
│   ├── eye.frag                # 宇宙ノイズ・巨大単眼・パーティクル・ガラス越しシェーダー
│   ├── title.vert              # タイトル用頂点シェーダー
│   └── title.frag              # @suya172 タイトル用シェーダー
├── src/
│   ├── lib.rs                  # WASM エントリポイント・DOM イベント・rAF ループ
│   ├── renderer.rs             # WebGL2 初期化・シェーダー描画
│   └── state.rs                # 状態機械・視線追従・うとうと・コマ落としタイマー
└── web/
    ├── index.html
    ├── style.css
    ├── main.js                 # links.json 読込・動的DOM生成・カスタムカーソル・WASM起動
    └── assets/
        ├── eye-fallback.svg    # WebGL2 非対応時フォールバック SVG
        ├── fonts/              # セルフホスト Nerd Font (WOFF2)
        └── icons/              # SNS 用 SVG アイコン
```

---

## リンク・アイコンの編集方法
[config/links.json](config/links.json) の `links` 配列を編集し、対応する SVG を `web/assets/icons/` に配置します。リンク数に応じてレイアウトが自動調整されます。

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
* `reaction`: `"sparkle"` / `"lockon"` / `"star"` から指定できます（省略時は順番に自動割り当て）。

---

## ビルド・ローカル開発手順

### 前提ツール
* Rust ツールチェーン（`rustup` が `rust-toolchain.toml` に従って `1.99.0` と `wasm32-unknown-unknown` ターゲットを導入します）
* `wasm-pack`

```bash
# 未導入の場合の例
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
```

### コマンド一覧

```bash
# フォーマット・Clippy 検査（警告ゼロ）
make check

# Rust ユニットテスト
make test

# 本番ビルド（dist/ を生成）
make build

# ローカル配信確認（http://localhost:8080）
make serve
```

### Cloudflare Pages デプロイ設定
* **自動デプロイ（GitHub Actions）**: [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)
  * `main` ブランチへの `push` をトリガーに、`cargo fmt` / `clippy` / `test`、`bash scripts/build.sh`、および `dist/` のパス混入検査を実行したうえで Cloudflare Pages へ自動デプロイします。
  * GitHub Secrets / Variables に登録された `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を使用します（プロジェクト名が `suya172-dev` と異なる場合は Repository Variables に `CLOUDFLARE_PAGES_PROJECT` を設定するか、ワークフロー内の `--project-name` を変更してください）。
* **Cloudflare Pages Git 連携を使う場合**:
  * **Build command**: `bash scripts/build.sh`
  * **Build output directory**: `dist`

---

## クレジット
* **単眼キャラクター モチーフ元アイコン製作**: `@bbb8627`（[Picrew: 48225](https://picrew.me/ja/image_maker/48225/)）
* 使用しているフォントおよび SNS アイコンのライセンス表記は [CREDITS.md](CREDITS.md) を参照してください。
