// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initPaletteCopy } from "./palette";

function mountPaletteDom(): void {
  document.body.innerHTML = `
    <main id="portfolio">
      <button type="button" class="palette-swatch" data-color="#558b2f">
        <span class="palette-hex">#558b2f</span>
      </button>
      <p id="palette-status" role="status" aria-live="polite"></p>
    </main>
  `;
}

describe("palette copy", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mountPaletteDom();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("クリック時にクリップボードへカラーコードを書き込み aria-live 通知と復元を行う", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    initPaletteCopy(document);

    const btn = document.querySelector<HTMLButtonElement>(".palette-swatch");
    const hex = document.querySelector<HTMLElement>(".palette-hex");
    const status = document.getElementById("palette-status");
    expect(btn).not.toBeNull();

    btn?.click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("#558b2f");
      expect(btn?.dataset.copied).toBe("true");
    });

    expect(hex?.textContent).toBe("Copied");
    expect(status?.textContent).toBe("#558b2f をコピーしました");

    vi.advanceTimersByTime(1500);
    expect(btn?.dataset.copied).toBeUndefined();
    expect(hex?.textContent).toBe("#558b2f");
  });

  it("クリップボード API とフォールバックが両方失敗してもクラッシュせず失敗通知を出す", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("Permission denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    Object.defineProperty(document, "execCommand", {
      value: vi.fn().mockReturnValue(false),
      configurable: true,
    });

    initPaletteCopy(document);

    const btn = document.querySelector<HTMLButtonElement>(".palette-swatch");
    const status = document.getElementById("palette-status");

    btn?.click();
    await vi.waitFor(() => {
      expect(status?.textContent).toBe("#558b2f のコピーに失敗しました");
    });
    expect(btn?.dataset.copied).toBeUndefined();
  });
});
