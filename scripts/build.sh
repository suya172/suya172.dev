#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Cloudflare Pages などの CI 環境で未導入の場合のみツールを補完する
if [ "${CF_PAGES:-}" = "1" ]; then
  if command -v rustup >/dev/null 2>&1; then
    rustup target add wasm32-unknown-unknown || true
  fi
  if ! command -v wasm-pack >/dev/null 2>&1; then
    curl https://rustwasm.github.io/wasm-pack/installer/init.sh -sSf | sh
    export PATH="$HOME/.cargo/bin:$PATH"
  fi
fi

if ! command -v wasm-pack >/dev/null 2>&1; then
  echo "エラー: wasm-pack が見つかりません。インストール後に再実行してください。" >&2
  exit 1
fi

echo "==> WASM パッケージをビルド中..."
export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=${HOME}=/build --remap-path-prefix=${ROOT_DIR}=/workspace"
wasm-pack build --target web --release --out-dir pkg

echo "==> dist/ ディレクトリを生成中..."
rm -rf dist
mkdir -p dist/pkg dist/assets

cp web/index.html web/style.css web/main.js dist/
cp config/links.json dist/links.json
cp -r web/assets/. dist/assets/
cp pkg/suya172_eye.js pkg/suya172_eye_bg.wasm dist/pkg/
cp public/_headers dist/_headers

echo "==> ビルド完了: dist/ 内容"
ls -lh dist dist/pkg dist/assets
