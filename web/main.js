import init, {
  set_rendering_paused,
  start_app,
  sync_canvas_size,
  trigger_shake,
} from "./pkg/suya172_eye.js";

const REACTION_IDS = {
  sparkle: "1",
  lockon: "2",
  star: "3",
  heart: "4",
  spiral: "5",
  music: "6",
  question: "7",
};

const FALLBACK_CONFIG = {
  username: "@suya172",
  links: [
    {
      id: "github",
      label: "GitHub",
      url: "https://github.com/suya172",
      icon: "./assets/icons/github.svg",
      reaction: "sparkle",
    },
    {
      id: "x",
      label: "X",
      url: "https://x.com/suya172",
      icon: "./assets/icons/x.svg",
      reaction: "lockon",
    },
    {
      id: "misskey",
      label: "Misskey",
      url: "https://misskey.io/@suya172",
      icon: "./assets/icons/misskey.svg",
      reaction: "star",
    },
  ],
};

function enableFallback() {
  document.documentElement.dataset.webglFallback = "true";
}

function supportsWebGL2(canvas) {
  if (!canvas || typeof WebGL2RenderingContext === "undefined") {
    return false;
  }
  try {
    return Boolean(
      canvas.getContext("webgl2", {
        alpha: true,
        antialias: false,
        premultipliedAlpha: true,
      })
    );
  } catch {
    return false;
  }
}

function isSafeUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("mailto:")
  );
}

function isSafeIconPath(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  return (
    trimmed.startsWith("./assets/") ||
    trimmed.startsWith("/assets/") ||
    trimmed.startsWith("data:image/svg+xml")
  );
}

function computeLinkDensity(count) {
  if (count <= 3) return "normal";
  if (count === 4) return "medium";
  if (count <= 6) return "compact";
  return "dense";
}

async function loadSiteConfig() {
  try {
    const resp = await fetch("./links.json", { cache: "no-cache", priority: "high" });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const parsed = await resp.json();
    if (!parsed || !Array.isArray(parsed.links)) {
      throw new Error("links.json の形式が不正です");
    }
    return {
      username:
        typeof parsed.username === "string" && parsed.username.trim()
          ? parsed.username.trim()
          : FALLBACK_CONFIG.username,
      links: parsed.links,
    };
  } catch (err) {
    console.warn("links.json の読み込みに失敗したため既定設定を使用します:", err);
    return FALLBACK_CONFIG;
  }
}

function renderSocialLinks(links) {
  const nav = document.getElementById("social-links");
  if (!nav) return;

  const validLinks = links.filter(
    (item) => item && isSafeUrl(item.url) && isSafeIconPath(item.icon)
  );
  const count = validLinks.length;

  document.documentElement.dataset.linkDensity = computeLinkDensity(count);
  nav.dataset.count = String(count);

  const frag = document.createDocumentFragment();

  validLinks.forEach((item, index) => {
    const labelText = String(item.label || item.id || "Link");

    const a = document.createElement("a");
    a.className = "social-link";
    a.href = item.url.trim();
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.draggable = false;
    a.setAttribute("aria-label", labelText);
    a.dataset.hoverId = REACTION_IDS[item.reaction] || String((index % 7) + 1);

    const iconWrap = document.createElement("span");
    iconWrap.className = "social-link-icon-wrap";
    iconWrap.setAttribute("aria-hidden", "true");

    const img = document.createElement("img");
    img.className = "social-icon";
    img.src = item.icon.trim();
    img.alt = "";
    img.draggable = false;
    img.setAttribute("aria-hidden", "true");
    img.decoding = "async";

    const label = document.createElement("span");
    label.className = "social-link-label";
    label.textContent = labelText;

    iconWrap.appendChild(img);
    a.appendChild(iconWrap);
    a.appendChild(label);
    frag.appendChild(a);
  });

  nav.replaceChildren(frag);
}

/**
 * オフスクリーン 2D キャンバスに Nerd Font でユーザー名を高解像度描画し、
 * シェーダー用の RGBA テクスチャデータを生成する。
 */
async function buildTitleTexture(username) {
  await document.fonts.ready;
  const fontSize = 180;
  const fontSpec = `700 ${fontSize}px "JetBrainsMono Nerd Font", ui-monospace, monospace`;

  const offscreen = document.createElement("canvas");
  const ctx = offscreen.getContext("2d");
  if (!ctx) {
    throw new Error("2D キャンバスの取得に失敗しました");
  }

  ctx.font = fontSpec;
  const metrics = ctx.measureText(username);
  const padX = 56;
  const padY = 44;
  const width = Math.ceil(metrics.width + padX * 2);
  const height = Math.ceil(fontSize * 1.15 + padY * 2);

  offscreen.width = width;
  offscreen.height = height;

  ctx.clearRect(0, 0, width, height);
  ctx.font = fontSpec;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(username, width * 0.5, height * 0.52);

  const img = ctx.getImageData(0, 0, width, height);
  const chars = Array.from(username);
  const textXMin = Math.max(0, (width * 0.5 - metrics.width * 0.5) / width);
  const textXMax = Math.min(1, (width * 0.5 + metrics.width * 0.5) / width);

  return {
    rgba: new Uint8Array(img.data.buffer),
    width,
    height,
    charCount: Math.max(1, chars.length),
    textXMin,
    textXMax,
  };
}

function setupCustomCursor() {
  const cursor = document.getElementById("custom-cursor");
  if (!cursor) return;

  const isFinePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!isFinePointer || isReduced) return;

  document.documentElement.classList.add("has-custom-cursor");

  // 2D 軌跡パーティクルシステム（ぼかしなしのセルルック描画）
  const trailCanvas = document.getElementById("cursor-trail");
  const trailCtx = trailCanvas ? trailCanvas.getContext("2d") : null;
  const particles = [];
  const MAX_PARTICLES = 48;
  let trailDpr = 1;
  let trailRafId = 0;
  let lastTrailTime = 0;
  let lastSpawnX = -9999;
  let lastSpawnY = -9999;
  let isHoveringLink = false;

  const NORMAL_COLORS = [
    "rgba(240, 248, 255, 0.85)",
    "rgba(168, 243, 216, 0.78)",
    "rgba(165, 220, 255, 0.78)",
    "rgba(255, 232, 165, 0.72)",
  ];
  const HOVER_COLORS = [
    "rgba(255, 255, 255, 0.92)",
    "rgba(168, 243, 216, 0.88)",
    "rgba(165, 220, 255, 0.88)",
    "rgba(216, 180, 254, 0.82)",
  ];

  function syncTrailSize() {
    if (!trailCanvas || !trailCtx) return;
    trailDpr = Math.min(window.devicePixelRatio || 1, 2);
    trailCanvas.width = Math.round(window.innerWidth * trailDpr);
    trailCanvas.height = Math.round(window.innerHeight * trailDpr);
  }

  if (trailCanvas && trailCtx) {
    syncTrailSize();
    window.addEventListener("resize", syncTrailSize);
  }

  function spawnParticle(x, y, vx, vy, sizeBase) {
    if (particles.length >= MAX_PARTICLES) {
      particles.shift();
    }
    const palette = isHoveringLink ? HOVER_COLORS : NORMAL_COLORS;
    const color = palette[Math.floor(Math.random() * palette.length)];
    const kind = Math.floor(Math.random() * 4); // 0: 十字スパークル, 1: 5芒星, 2: ダイヤ, 3: ドット
    particles.push({
      x,
      y,
      vx,
      vy,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 6.5,
      size: sizeBase * (0.75 + Math.random() * 0.55),
      color,
      kind,
      age: 0,
      life: 0.45 + Math.random() * 0.25,
    });
    ensureTrailLoop();
  }

  function drawParticleShape(ctx, p, scale) {
    const r = p.size * scale;
    if (r < 0.8) return;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.beginPath();

    if (p.kind === 0) {
      // 4芒十字スパークル
      const inner = r * 0.34;
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? r : inner;
        const a = (i * Math.PI) / 4;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
    } else if (p.kind === 1) {
      // 5芒星
      const inner = r * 0.46;
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? r : inner;
        const a = (i * Math.PI) / 5 - Math.PI * 0.5;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
    } else if (p.kind === 2) {
      // シャープダイヤ
      ctx.moveTo(0, -r * 1.15);
      ctx.lineTo(r * 0.78, 0);
      ctx.lineTo(0, r * 1.15);
      ctx.lineTo(-r * 0.78, 0);
      ctx.closePath();
    } else {
      // 丸ドット
      ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2);
    }

    ctx.globalAlpha = Math.max(0, Math.min(1, scale * 0.85));
    ctx.fillStyle = p.color;
    ctx.fill();
    ctx.restore();
  }

  function tickTrail(now) {
    if (!trailCanvas || !trailCtx) return;
    const dt = Math.min((now - lastTrailTime) / 1000, 0.05);
    lastTrailTime = now;

    trailCtx.setTransform(trailDpr, 0, 0, trailDpr, 0, 0);
    trailCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }
      p.vx *= Math.exp(-3.2 * dt);
      p.vy = p.vy * Math.exp(-3.2 * dt) - 24 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;

      const t = p.age / p.life;
      const scale = t < 0.18 ? t / 0.18 : Math.max(0, 1 - (t - 0.18) / 0.82);
      drawParticleShape(trailCtx, p, scale);
    }

    if (particles.length > 0) {
      trailRafId = window.requestAnimationFrame(tickTrail);
    } else {
      trailRafId = 0;
    }
  }

  function ensureTrailLoop() {
    if (trailRafId === 0 && trailCtx) {
      lastTrailTime = performance.now();
      trailRafId = window.requestAnimationFrame(tickTrail);
    }
  }

  window.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse") return;
    if (!(ev.target instanceof Element) || !ev.target.closest("#hero-frame")) {
      cursor.classList.remove("is-visible");
      return;
    }
    cursor.classList.add("is-visible");
    cursor.style.transform = `translate3d(${ev.clientX - 6}px, ${ev.clientY - 5}px, 0)`;

    const dist = Math.hypot(ev.clientX - lastSpawnX, ev.clientY - lastSpawnY);
    if (dist >= 18) {
      lastSpawnX = ev.clientX;
      lastSpawnY = ev.clientY;
      const count = dist > 48 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        spawnParticle(
          ev.clientX + 16 + (Math.random() - 0.5) * 12,
          ev.clientY + 18 + (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 55,
          (Math.random() - 0.5) * 55,
          isHoveringLink ? 7.2 : 5.6
        );
      }
    }
  });

  window.addEventListener("pointerdown", (ev) => {
    if (!(ev.target instanceof Element) || !ev.target.closest("#hero-frame")) {
      return;
    }
    cursor.classList.add("is-pressed");
    if (ev.pointerType === "mouse") {
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.3;
        const spd = 90 + Math.random() * 75;
        spawnParticle(
          ev.clientX,
          ev.clientY,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          6.5
        );
      }
    }
  });

  window.addEventListener("pointerup", () => {
    cursor.classList.remove("is-pressed");
  });

  document.addEventListener("mouseleave", () => {
    cursor.classList.remove("is-visible");
  });

  document.querySelectorAll("[data-hover-id]").forEach((el) => {
    el.addEventListener("pointerenter", () => {
      isHoveringLink = true;
      cursor.classList.add("is-hover");
    });
    el.addEventListener("pointerleave", () => {
      isHoveringLink = false;
      cursor.classList.remove("is-hover");
    });
  });
}

/**
 * モバイル端末のシェイク動作を DeviceMotion API で検知し、瞳孔の減衰振動を駆動する。
 * iOS Safari の requestPermission() 要件および PC/非対応ブラウザでの安全フォールバックに対応する。
 */
function setupShakeDetection() {
  const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (isReduced || typeof window.DeviceMotionEvent === "undefined") {
    return;
  }

  let listenerAttached = false;
  let permissionRequested = false;
  let lastTriggerMs = 0;
  let gravityInitialized = false;
  const gravity = { x: 0, y: 0, z: 0 };

  function onDeviceMotion(ev) {
    let ax = 0;
    let ay = 0;
    let az = 0;

    const acc = ev.acceleration;
    if (
      acc &&
      Number.isFinite(acc.x) &&
      Number.isFinite(acc.y) &&
      Number.isFinite(acc.z)
    ) {
      ax = acc.x;
      ay = acc.y;
      az = acc.z;
    } else {
      const inc = ev.accelerationIncludingGravity;
      if (
        !inc ||
        !Number.isFinite(inc.x) ||
        !Number.isFinite(inc.y) ||
        !Number.isFinite(inc.z)
      ) {
        return;
      }
      // 重力成分をローパスフィルタで推定・除去して線形加速度を求める
      if (!gravityInitialized) {
        gravity.x = inc.x;
        gravity.y = inc.y;
        gravity.z = inc.z;
        gravityInitialized = true;
        return;
      }
      const alpha = 0.8;
      gravity.x = alpha * gravity.x + (1 - alpha) * inc.x;
      gravity.y = alpha * gravity.y + (1 - alpha) * inc.y;
      gravity.z = alpha * gravity.z + (1 - alpha) * inc.z;
      ax = inc.x - gravity.x;
      ay = inc.y - gravity.y;
      az = inc.z - gravity.z;
    }

    const mag = Math.hypot(ax, ay, az);
    const THRESHOLD = 4.5;
    if (mag <= THRESHOLD) return;

    const now = performance.now();
    if (now - lastTriggerMs < 65) return;
    lastTriggerMs = now;

    const intensity = Math.min((mag - THRESHOLD) / 18.0, 1.0);
    const dirLen = Math.hypot(ax, ay);
    const dirX = dirLen > 1e-3 ? ax / dirLen : 1.0;
    const dirY = dirLen > 1e-3 ? -ay / dirLen : 0.0;
    trigger_shake(intensity, dirX, dirY);
  }

  function attachListener() {
    if (listenerAttached) return;
    listenerAttached = true;
    window.addEventListener("devicemotion", onDeviceMotion, { passive: true });
  }

  if (typeof window.DeviceMotionEvent.requestPermission === "function") {
    const requestOnGesture = async () => {
      if (permissionRequested) return;
      permissionRequested = true;
      window.removeEventListener("pointerdown", requestOnGesture);
      window.removeEventListener("touchend", requestOnGesture);
      try {
        const res = await window.DeviceMotionEvent.requestPermission();
        if (res === "granted") {
          attachListener();
        }
      } catch {
        // 権限拒否または非対応環境ではエラーを出さず静かにフォールバック
      }
    };
    window.addEventListener("pointerdown", requestOnGesture, { passive: true });
    window.addEventListener("touchend", requestOnGesture, { passive: true });
  } else {
    attachListener();
  }
}

/**
 * #hero-frame の可視状態を IntersectionObserver で監視し、
 * 画面外へ出た際に WebGL 描画ループを一時停止し、再表示時にサイズ再同期して再開する。
 */
function setupHeroVisibilityPause() {
  const heroFrame = document.getElementById("hero-frame");
  if (!heroFrame) return;

  let currentPaused = false;
  document.documentElement.dataset.webglPaused = "false";

  const applyPaused = (paused) => {
    if (paused === currentPaused) return;
    currentPaused = paused;
    document.documentElement.dataset.webglPaused = paused ? "true" : "false";
    set_rendering_paused(paused);
  };

  if (typeof IntersectionObserver === "function") {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          applyPaused(!entry.isIntersecting);
        }
      },
      { threshold: 0 }
    );
    observer.observe(heroFrame);
  }

  if (typeof ResizeObserver === "function") {
    const resizeObserver = new ResizeObserver(() => {
      if (!currentPaused) {
        sync_canvas_size();
      }
    });
    resizeObserver.observe(heroFrame);
  }
}

async function bootstrap() {
  const config = await loadSiteConfig();
  const titleEl = document.querySelector(".username");
  if (titleEl) {
    titleEl.setAttribute("aria-label", config.username);
    const titleFrag = document.createDocumentFragment();
    for (const ch of Array.from(config.username)) {
      const span = document.createElement("span");
      span.className = "username-char";
      span.setAttribute("aria-hidden", "true");
      span.textContent = ch;
      titleFrag.appendChild(span);
    }
    titleEl.replaceChildren(titleFrag);
  }

  // リンク要素を DOM に生成したあとでカーソル・WASM イベントをバインドする
  renderSocialLinks(config.links);
  setupCustomCursor();

  const canvas = document.getElementById("eye-canvas");
  if (!supportsWebGL2(canvas)) {
    enableFallback();
    return;
  }

  try {
    const [, titleTex] = await Promise.all([
      init({ module_or_path: fetch("./pkg/suya172_eye_bg.wasm", { priority: "high" }) }),
      buildTitleTexture(config.username),
    ]);
    start_app(
      "eye-canvas",
      titleTex.rgba,
      titleTex.width,
      titleTex.height,
      titleTex.charCount,
      titleTex.textXMin,
      titleTex.textXMax
    );
    setupHeroVisibilityPause();
    setupShakeDetection();
  } catch (err) {
    console.error("WebGL2/WASM の初期化に失敗したためフォールバック表示へ切り替えます:", err);
    enableFallback();
  }
}

bootstrap();
