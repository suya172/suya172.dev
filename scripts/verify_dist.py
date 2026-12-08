#!/usr/bin/env python3
"""dist/ ビルド成果物および src/ ソースコードのセキュリティ・品質検査スクリプト。"""

from __future__ import annotations

import re
import sys
from html.parser import HTMLParser
from pathlib import Path

from PIL import Image

ROOT_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT_DIR / "dist"
SRC_DIR = ROOT_DIR / "src"

TEXT_EXTENSIONS = {".html", ".js", ".css", ".json", ".svg", ".txt", ""}
RASTER_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}

FORBIDDEN_DIST_PATTERNS = [
    (re.compile(r"/home/"), "ローカル /home/ パス"),
    (re.compile(r"/mnt/[a-z]/"), "WSL マウントパス"),
    (re.compile(r"C:\\\\Users|/Users/"), "ローカルユーザーディレクトリパス"),
    (re.compile(r"BEGIN [A-Z ]*PRIVATE KEY"), "秘密鍵"),
    (re.compile(r"AKIA[0-9A-Z]{16}"), "AWS アクセスキー"),
    (
        re.compile(r"https?://(cdn\.|fonts\.googleapis\.com|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)"),
        "外部 CDN 参照",
    ),
]

FORBIDDEN_DOM_SINKS = re.compile(
    r"\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval)\b|new\s+Function\b"
)


class _HtmlSecurityParser(HTMLParser):
    """dist/index.html 内のインライン script / style および style 属性を検出する。"""

    def __init__(self) -> None:
        super().__init__()
        self.violations: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): v for k, v in attrs}
        if t == "script" and "src" not in attr_map:
            self.violations.append("src 属性のないインライン <script> が検出されました")
        if t == "style":
            self.violations.append("インライン <style> タグが検出されました")
        if "style" in attr_map:
            self.violations.append(f"<{t}> にインライン style 属性が検出されました")


def check_dist_files() -> list[str]:
    errors: list[str] = []
    if not DIST_DIR.is_dir():
        return ["dist/ ディレクトリが存在しません"]

    for path in DIST_DIR.rglob("*"):
        if path.is_dir():
            continue
        if path.suffix.lower() in TEXT_EXTENSIONS or path.name == "_headers":
            try:
                content = path.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                continue
            for pattern, desc in FORBIDDEN_DIST_PATTERNS:
                if pattern.search(content):
                    errors.append(f"{path.relative_to(ROOT_DIR)}: {desc} が検出されました")
        elif path.suffix.lower() in RASTER_EXTENSIONS:
            with Image.open(path) as img:
                exif = img.getexif()
                if len(exif) > 0 or "exif" in img.info:
                    errors.append(f"{path.relative_to(ROOT_DIR)}: EXIF メタデータが残存しています")

    return errors


def check_index_html() -> list[str]:
    index_path = DIST_DIR / "index.html"
    if not index_path.is_file():
        return ["dist/index.html が存在しません"]

    html = index_path.read_text(encoding="utf-8")
    errors: list[str] = []
    if "<!-- PORTFOLIO_SECTION -->" in html:
        errors.append("dist/index.html に未置換のプレースホルダが残っています")

    parser = _HtmlSecurityParser()
    parser.feed(html)
    parser.close()
    errors.extend(parser.violations)
    return errors


def check_hashed_assets_and_fonts() -> list[str]:
    errors: list[str] = []
    assets_dir = DIST_DIR / "assets"
    if not assets_dir.is_dir():
        return ["dist/assets/ ディレクトリが存在しません"]

    hashed_js = list(assets_dir.glob("*-*.js"))
    hashed_css = list(assets_dir.glob("*-*.css"))
    if not hashed_js:
        errors.append("dist/assets/ にコンテンツハッシュ付き JS ファイルが出力されていません")
    if not hashed_css:
        errors.append("dist/assets/ にコンテンツハッシュ付き CSS ファイルが出力されていません")

    fonts_dir = DIST_DIR / "portfolio" / "assets" / "fonts"
    expected_fonts = [
        "ibm-plex-sans-jp-regular.woff2",
        "ibm-plex-sans-jp-semibold.woff2",
        "ibm-plex-mono-regular.woff2",
        "ibm-plex-mono-semibold.woff2",
    ]
    for font_name in expected_fonts:
        fp = fonts_dir / font_name
        if not fp.is_file() or fp.stat().st_size == 0:
            errors.append(f"サブセットフォント {fp.relative_to(ROOT_DIR)} が欠落しています")

    return errors


def check_headers() -> list[str]:
    headers_path = DIST_DIR / "_headers"
    if not headers_path.is_file():
        return ["dist/_headers が存在しません"]

    content = headers_path.read_text(encoding="utf-8")
    errors: list[str] = []
    if "wasm-unsafe-eval" in content:
        errors.append("dist/_headers に不要な 'wasm-unsafe-eval' が残っています")
    if "unsafe-inline" in content:
        errors.append("dist/_headers に 'unsafe-inline' が含まれています")
    if "script-src 'self'" not in content:
        errors.append("dist/_headers に script-src 'self' が設定されていません")
    return errors


def check_src_dom_sinks() -> list[str]:
    errors: list[str] = []
    for path in SRC_DIR.rglob("*.ts"):
        if path.name.endswith(".test.ts"):
            continue
        text = path.read_text(encoding="utf-8")
        if FORBIDDEN_DOM_SINKS.search(text):
            errors.append(f"{path.relative_to(ROOT_DIR)}: 危険な DOM シンクまたは動的実行 API が含まれています")
    return errors


def main() -> int:
    errors: list[str] = []
    errors.extend(check_dist_files())
    errors.extend(check_index_html())
    errors.extend(check_hashed_assets_and_fonts())
    errors.extend(check_headers())
    errors.extend(check_src_dom_sinks())

    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    print("verify_dist: all security & artifact checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
