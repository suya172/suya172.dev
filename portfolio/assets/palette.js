/**
 * カラーパレットスウォッチのクリックコピー制御モジュール。
 * 厳格な CSP に準拠し、インラインスタイルを使用せず WeakMap でタイマー管理する。
 */

const COPIED_DURATION_MS = 1500;
const resetTimers = new WeakMap();

/**
 * 文字列をクリップボードへコピーする（非セキュア環境向けフォールバック付き）。
 * @param {string} text
 * @returns {Promise<boolean>}
 */
async function copyToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 非セキュア環境や権限拒否時は下の execCommand フォールバックへ進む
    }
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
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    textarea.remove();
  }
  return ok;
}

/**
 * 1 つのスウォッチボタンをコピー完了状態にし、1.5 秒後に元へ戻す。
 * @param {HTMLButtonElement} btn
 * @param {string} color
 * @param {HTMLElement | null} statusEl
 */
function markCopied(btn, color, statusEl) {
  const prevTimer = resetTimers.get(btn);
  if (prevTimer !== undefined) {
    window.clearTimeout(prevTimer);
  }

  const hexEl = btn.querySelector(".palette-hex");
  btn.dataset.copied = "true";
  if (hexEl) {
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

function initPaletteCopy() {
  const buttons = document.querySelectorAll("#portfolio .palette-swatch[data-color]");
  if (buttons.length === 0) return;

  const statusEl = document.getElementById("palette-status");

  buttons.forEach((btn) => {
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
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initPaletteCopy, { once: true });
} else {
  initPaletteCopy();
}
