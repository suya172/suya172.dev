#!/usr/bin/env python3
"""Nerd Font サブセット WOFF2 を生成するアセット準備スクリプト。"""

import urllib.request
from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "target" / "asset_cache"
FONT_OUT = ROOT / "web" / "assets" / "fonts" / "JetBrainsMonoNerdFont-Bold.woff2"

NERD_FONT_URL = (
    "https://raw.githubusercontent.com/ryanoasis/nerd-fonts/refs/tags/v3.3.0/"
    "patched-fonts/JetBrainsMono/Ligatures/Bold/JetBrainsMonoNerdFont-Bold.ttf"
)


def download_cached(url: str, filename: str) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    dest = CACHE_DIR / filename
    if not dest.exists() or dest.stat().st_size == 0:
        print(f"ダウンロード中: {url}")
        req = urllib.request.Request(url, headers={"User-Agent": "suya172-asset-prep/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            dest.write_bytes(resp.read())
    return dest


def build_nerd_font_woff2(ttf_path: Path, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    options = subset.Options()
    options.flavor = "woff2"
    options.desubroutinize = True
    font = subset.load_font(str(ttf_path), options)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=list(range(0x0020, 0x007F)))
    subsetter.subset(font)
    subset.save_font(font, str(out_path), options)
    print(f"生成完了: {out_path} ({out_path.stat().st_size} bytes)")


def main() -> None:
    ttf = download_cached(NERD_FONT_URL, "JetBrainsMonoNerdFont-Bold.ttf")
    build_nerd_font_woff2(ttf, FONT_OUT)


if __name__ == "__main__":
    main()
