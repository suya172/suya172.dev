#!/usr/bin/env python3
"""portfolio/ のアセット処理（正立・EXIF除去）、フォントサブセット化、および index.html 結合を行うビルド補助スクリプト。"""

from __future__ import annotations

import shutil
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

from fontTools import subset as ft_subset
from PIL import Image, ImageOps

ROOT_DIR = Path(__file__).resolve().parent.parent
PORTFOLIO_ASSETS_DIR = ROOT_DIR / "portfolio" / "assets"
DIST_PORTFOLIO_ASSETS_DIR = ROOT_DIR / "dist" / "portfolio" / "assets"
DIST_PORTFOLIO_FONTS_DIR = DIST_PORTFOLIO_ASSETS_DIR / "fonts"
WEB_INDEX_PATH = ROOT_DIR / "web" / "index.html"
PORTFOLIO_SECTION_PATH = ROOT_DIR / "portfolio" / "section.html"
DIST_INDEX_PATH = ROOT_DIR / "dist" / "index.html"
NODE_MODULES_DIR = ROOT_DIR / "node_modules"

PLACEHOLDER = "<!-- PORTFOLIO_SECTION -->"
RASTER_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}

FONT_TARGETS = [
    (
        NODE_MODULES_DIR
        / "@ibm"
        / "plex-sans-jp"
        / "fonts"
        / "complete"
        / "woff2"
        / "hinted"
        / "IBMPlexSansJP-Regular.woff2",
        DIST_PORTFOLIO_FONTS_DIR / "ibm-plex-sans-jp-regular.woff2",
    ),
    (
        NODE_MODULES_DIR
        / "@ibm"
        / "plex-sans-jp"
        / "fonts"
        / "complete"
        / "woff2"
        / "hinted"
        / "IBMPlexSansJP-SemiBold.woff2",
        DIST_PORTFOLIO_FONTS_DIR / "ibm-plex-sans-jp-semibold.woff2",
    ),
    (
        NODE_MODULES_DIR
        / "@ibm"
        / "plex-mono"
        / "fonts"
        / "complete"
        / "woff2"
        / "IBMPlexMono-Regular.woff2",
        DIST_PORTFOLIO_FONTS_DIR / "ibm-plex-mono-regular.woff2",
    ),
    (
        NODE_MODULES_DIR
        / "@ibm"
        / "plex-mono"
        / "fonts"
        / "complete"
        / "woff2"
        / "IBMPlexMono-SemiBold.woff2",
        DIST_PORTFOLIO_FONTS_DIR / "ibm-plex-mono-semibold.woff2",
    ),
]


class _VisibleTextParser(HTMLParser):
    """HTML から script / style を除く可視テキストを抽出するパーサー。"""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self.chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in {"script", "style"}:
            self._skip_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in {"script", "style"} and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self.chunks.append(data)


def collect_used_chars() -> str:
    """section.html と web/index.html の可視テキスト＋基本ASCII・UI記号を抽出する。"""
    chars: set[str] = {chr(cp) for cp in range(0x20, 0x7F)}
    chars.update("Copied—©")

    for html_path in (PORTFOLIO_SECTION_PATH, WEB_INDEX_PATH):
        parser = _VisibleTextParser()
        parser.feed(html_path.read_text(encoding="utf-8"))
        parser.close()
        for chunk in parser.chunks:
            for ch in chunk:
                if ch not in {"\r", "\n", "\t"}:
                    chars.add(ch)

    return "".join(sorted(chars))


def subset_portfolio_fonts() -> None:
    """IBM Plex Sans JP / Mono の WOFF2 を使用文字のみにサブセット化して出力する。"""
    DIST_PORTFOLIO_FONTS_DIR.mkdir(parents=True, exist_ok=True)
    text_chars = collect_used_chars()

    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", suffix=".txt", delete=True
    ) as tf:
        tf.write(text_chars)
        tf.flush()

        for src, dst in FONT_TARGETS:
            if not src.is_file():
                raise RuntimeError(
                    f"エラー: 元フォント {src} が見つかりません。先に 'npm ci' を実行してください。"
                )
            ft_subset.main(
                [
                    str(src),
                    f"--text-file={tf.name}",
                    f"--output-file={dst}",
                    "--flavor=woff2",
                    "--layout-features=palt,kern,tnum,liga",
                ]
            )
            if not dst.is_file() or dst.stat().st_size == 0:
                raise RuntimeError(f"エラー: サブセットフォント {dst} の生成に失敗しました。")


def strip_exif_and_save(src: Path, dst: Path) -> None:
    """ラスタ画像を EXIF Orientation に従って正立化し、メタデータを除去して保存する。"""
    dst.parent.mkdir(parents=True, exist_ok=True)
    ext = src.suffix.lower()

    with Image.open(src) as img:
        transposed = ImageOps.exif_transpose(img)
        if ext in {".jpg", ".jpeg"} and transposed.mode not in {"RGB", "L"}:
            transposed = transposed.convert("RGB")

        clean = Image.new(transposed.mode, transposed.size)
        clean.putdata(list(transposed.getdata()))

        if ext in {".jpg", ".jpeg"}:
            clean.save(dst, format="JPEG", quality=92, optimize=True)
        elif ext == ".png":
            clean.save(dst, format="PNG", optimize=True)
        elif ext == ".webp":
            clean.save(dst, format="WEBP", quality=90)
        else:
            clean.save(dst)


def copy_portfolio_assets() -> None:
    """portfolio/assets/ 配下を dist/portfolio/assets/ へコピー（ラスタ画像は EXIF 除去）する。"""
    if not PORTFOLIO_ASSETS_DIR.exists():
        return

    for src in PORTFOLIO_ASSETS_DIR.rglob("*"):
        if src.is_dir():
            continue
        rel = src.relative_to(PORTFOLIO_ASSETS_DIR)
        dst = DIST_PORTFOLIO_ASSETS_DIR / rel
        dst.parent.mkdir(parents=True, exist_ok=True)

        if src.suffix.lower() in RASTER_EXTENSIONS:
            strip_exif_and_save(src, dst)
        else:
            shutil.copy2(src, dst)


def assemble_index_html() -> None:
    """web/index.html のプレースホルダへ portfolio/section.html を差し込んで dist/index.html を生成する。"""
    index_html = WEB_INDEX_PATH.read_text(encoding="utf-8")
    if PLACEHOLDER not in index_html:
        raise RuntimeError(
            f"エラー: {WEB_INDEX_PATH} にプレースホルダ '{PLACEHOLDER}' が見つかりません。"
        )

    section_html = PORTFOLIO_SECTION_PATH.read_text(encoding="utf-8").rstrip()
    merged = index_html.replace(PLACEHOLDER, section_html, 1)
    DIST_INDEX_PATH.write_text(merged, encoding="utf-8")


def main() -> int:
    copy_portfolio_assets()
    subset_portfolio_fonts()
    assemble_index_html()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(exc, file=sys.stderr)
        raise SystemExit(1)
