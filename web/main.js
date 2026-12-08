import init, { start_app } from "./pkg/suya172_eye.js";

const REACTION_IDS = {
  sparkle: "1",
  lockon: "2",
  star: "3",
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
    const resp = await fetch("./links.json", { cache: "no-cache" });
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

  const staggerStep = count <= 3 ? 80 : Math.min(80, Math.floor(320 / Math.max(count, 1)));
  const frag = document.createDocumentFragment();

  validLinks.forEach((item, index) => {
    const a = document.createElement("a");
    a.className = "social-link";
    a.href = item.url.trim();
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.draggable = false;
    a.setAttribute("aria-label", String(item.label || item.id || "Link"));
    a.dataset.hoverId = REACTION_IDS[item.reaction] || String((index % 3) + 1);
    a.style.animationDelay = `${150 + index * staggerStep}ms`;
    a.style.setProperty("--float-delay", `${650 + index * 240}ms`);

    const inner = document.createElement("span");
    inner.className = "social-link-inner";

    const img = document.createElement("img");
    img.className = "social-icon";
    img.src = item.icon.trim();
    img.alt = "";
    img.draggable = false;
    img.setAttribute("aria-hidden", "true");
    img.decoding = "async";

    inner.appendChild(img);
    a.appendChild(inner);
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
  return {
    rgba: new Uint8Array(img.data.buffer),
    width,
    height,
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

  const NORMAL_COLORS = ["#68D3B0", "#FFCE5C", "#7DD3FC", "#F48C72", "#FFFFFF"];
  const HOVER_COLORS = ["#FFCE5C", "#68D3B0", "#FFCE5C", "#FFFFFF", "#68D3B0"];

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

    ctx.lineJoin = "round";
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = "#14181A";
    ctx.stroke();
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
    cursor.classList.add("is-visible");
    cursor.style.transform = `translate3d(${ev.clientX - 6}px, ${ev.clientY - 5}px, 0)`;

    const dist = Math.hypot(ev.clientX - lastSpawnX, ev.clientY - lastSpawnY);
    if (dist >= 18) {
      lastSpawnX = ev.clientX;
      lastSpawnY = ev.clientY;
      const count = dist > 48 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        spawnParticle(
          ev.clientX + 12 + (Math.random() - 0.5) * 12,
          ev.clientY + 14 + (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 55,
          (Math.random() - 0.5) * 55,
          isHoveringLink ? 8.5 : 7
        );
      }
    }
  });

  window.addEventListener("pointerdown", (ev) => {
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
          8.5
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

async function bootstrap() {
  const config = await loadSiteConfig();
  const titleEl = document.querySelector(".username");
  if (titleEl) {
    titleEl.textContent = config.username;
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
    const [, titleTex] = await Promise.all([init(), buildTitleTexture(config.username)]);
    start_app("eye-canvas", titleTex.rgba, titleTex.width, titleTex.height);
  } catch (err) {
    console.error("WebGL2/WASM の初期化に失敗したためフォールバック表示へ切り替えます:", err);
    enableFallback();
  }
}

bootstrap();
