/**
 * カラーパレットスウォッチのクリックコピー制御モジュール。
 * 厳格な CSP に準拠し、インラインスタイルを使用せず WeakMap でタイマー管理する。
 */

const COPIED_DURATION_MS = 1500;
const resetTimers = new WeakMap<HTMLButtonElement, number>();

/**
 * 文字列をクリップボードへコピーする（非セキュア環境向けフォールバック付き）。
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 非セキュア環境や権限拒否時は下の execCommand フォールバックへ進む
    }
  }

  if (typeof document === "undefined" || !document.body) {
    return false;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.readOnly = true;
  textarea.className = "sr-only";
  textarea.setAttribute("aria-hidden", "true");
  document.body.appendChild(textarea);

  let ok = false;
  try {
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    ok = typeof document.execCommand === "function" ? document.execCommand("copy") : false;
  } catch {
    ok = false;
  } finally {
    textarea.remove();
  }
  return ok;
}

function markCopied(btn: HTMLButtonElement, color: string, statusEl: HTMLElement | null): void {
  const prevTimer = resetTimers.get(btn);
  if (prevTimer !== undefined) {
    window.clearTimeout(prevTimer);
  }

  const hexEl = btn.querySelector<HTMLElement>(".palette-hex");
  btn.dataset.copied = "true";
  if (hexEl) {
    if (!hexEl.dataset.hex) {
      hexEl.dataset.hex = hexEl.textContent?.trim() || color;
    }
    hexEl.textContent = "Copied";
  }

  if (statusEl) {
    statusEl.textContent = `${color} をコピーしました`;
  }

  const timerId = window.setTimeout(() => {
    delete btn.dataset.copied;
    if (hexEl) {
      hexEl.textContent = hexEl.dataset.hex || color;
    }
    resetTimers.delete(btn);
  }, COPIED_DURATION_MS);

  resetTimers.set(btn, timerId);
}

/**
 * `#portfolio` 内の `.palette-swatch[data-color]` ボタンへクリックコピー動作をバインドする。
 */
export function initPaletteCopy(root: ParentNode = document): void {
  const buttons = root.querySelectorAll<HTMLButtonElement>(
    "#portfolio .palette-swatch[data-color]",
  );
  if (buttons.length === 0) return;

  const statusEl =
    root instanceof Document
      ? root.getElementById("palette-status")
      : root.querySelector<HTMLElement>("#palette-status");

  for (const btn of buttons) {
    btn.addEventListener("click", async () => {
      const color = btn.dataset.color;
      if (!color) return;
      const copied = await copyToClipboard(color);
      if (copied) {
        markCopied(btn, color, statusEl);
      } else if (statusEl) {
        statusEl.textContent = `${color} のコピーに失敗しました`;
      }
    });
  }
}
