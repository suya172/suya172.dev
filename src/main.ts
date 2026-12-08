/**
 * suya172.dev フロントエンドエントリポイント。
 * ヒーロー領域の標準 WebGL2 描画、ポインター／シェイク／ホバー制御、およびポートフォリオ UI を初期化する。
 */

import rawLinksConfig from "../config/links.json";
import { parseSiteConfig, REACTION_IDS, type SiteLink } from "./links";
import { initPaletteCopy } from "./palette";
import { EyeRenderer, type TitleViewport } from "./renderer";
import { EyeState, type Vec2 } from "./state";

interface TitleTextureData {
  readonly rgba: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly charCount: number;
  readonly textXMin: number;
  readonly textXMax: number;
}

interface CursorParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  size: number;
  color: string;
  kind: number;
  age: number;
  life: number;
}

interface DeviceMotionConstructorWithPermission {
  requestPermission?: () => Promise<"granted" | "denied">;
}

function enableFallback(): void {
  const fallbackImg = document.getElementById("eye-fallback");
  if (fallbackImg instanceof HTMLElement) {
    fallbackImg.hidden = false;
  }
  document.documentElement.dataset.webglFallback = "true";
  document.documentElement.dataset.heroReady = "true";
}

function getWebGL2Context(canvas: HTMLCanvasElement | null): WebGL2RenderingContext | null {
  if (!canvas || typeof window.WebGL2RenderingContext === "undefined") {
    return null;
  }
  try {
    return canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
    });
  } catch {
    return null;
  }
}

function computeLinkDensity(count: number): string {
  if (count <= 3) return "normal";
  if (count === 4) return "medium";
  if (count <= 6) return "compact";
  return "dense";
}

function renderSocialLinks(links: readonly SiteLink[]): void {
  const nav = document.getElementById("social-links");
  if (!nav) return;

  const count = links.length;
  document.documentElement.dataset.linkDensity = computeLinkDensity(count);
  nav.dataset.count = String(count);

  const frag = document.createDocumentFragment();

  links.forEach((item, index) => {
    const a = document.createElement("a");
    a.className = "social-link";
    a.href = item.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.draggable = false;
    a.setAttribute("aria-label", item.label);
    const reactionId = item.reaction ? REACTION_IDS[item.reaction] : undefined;
    a.dataset.hoverId = String(reactionId ?? (index % 7) + 1);

    const iconWrap = document.createElement("span");
    iconWrap.className = "social-link-icon-wrap";
    iconWrap.setAttribute("aria-hidden", "true");

    const img = document.createElement("img");
    img.className = "social-icon";
    img.src = item.icon;
    img.alt = "";
    img.draggable = false;
    img.setAttribute("aria-hidden", "true");
    img.decoding = "async";

    const label = document.createElement("span");
    label.className = "social-link-label";
    label.textContent = item.label;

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
async function buildTitleTexture(username: string): Promise<TitleTextureData> {
  const fontSize = 180;
  const fontSpec = `700 ${fontSize}px "JetBrainsMono Nerd Font", ui-monospace, monospace`;
  try {
    await document.fonts.load(fontSpec);
  } catch {
    // フォントロードに失敗してもフォールバック等幅フォントで描画を継続する
  }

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

function setupCustomCursor(): void {
  const cursor = document.getElementById("custom-cursor");
  if (!cursor) return;

  const isFinePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!isFinePointer || isReduced) return;

  document.documentElement.classList.add("has-custom-cursor");

  const trailCanvas = document.getElementById("cursor-trail") as HTMLCanvasElement | null;
  const trailCtx = trailCanvas ? trailCanvas.getContext("2d") : null;
  const particles: CursorParticle[] = [];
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

  function syncTrailSize(): void {
    if (!trailCanvas || !trailCtx) return;
    trailDpr = Math.min(window.devicePixelRatio || 1, 2);
    trailCanvas.width = Math.round(window.innerWidth * trailDpr);
    trailCanvas.height = Math.round(window.innerHeight * trailDpr);
  }

  if (trailCanvas && trailCtx) {
    syncTrailSize();
    window.addEventListener("resize", syncTrailSize);
  }

  function spawnParticle(x: number, y: number, vx: number, vy: number, sizeBase: number): void {
    if (particles.length >= MAX_PARTICLES) {
      particles.shift();
    }
    const palette = isHoveringLink ? HOVER_COLORS : NORMAL_COLORS;
    const color =
      palette[Math.floor(Math.random() * palette.length)] ?? "rgba(240, 248, 255, 0.85)";
    const kind = Math.floor(Math.random() * 4);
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

  function drawParticleShape(
    ctx: CanvasRenderingContext2D,
    p: CursorParticle,
    scale: number,
  ): void {
    const r = p.size * scale;
    if (r < 0.8) return;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.beginPath();

    if (p.kind === 0) {
      const inner = r * 0.34;
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? r : inner;
        const a = (i * Math.PI) / 4;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
    } else if (p.kind === 1) {
      const inner = r * 0.46;
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? r : inner;
        const a = (i * Math.PI) / 5 - Math.PI * 0.5;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
    } else if (p.kind === 2) {
      ctx.moveTo(0, -r * 1.15);
      ctx.lineTo(r * 0.78, 0);
      ctx.lineTo(0, r * 1.15);
      ctx.lineTo(-r * 0.78, 0);
      ctx.closePath();
    } else {
      ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2);
    }

    ctx.globalAlpha = Math.max(0, Math.min(1, scale * 0.85));
    ctx.fillStyle = p.color;
    ctx.fill();
    ctx.restore();
  }

  function tickTrail(now: number): void {
    if (!trailCanvas || !trailCtx) return;
    const dt = Math.min((now - lastTrailTime) / 1000, 0.05);
    lastTrailTime = now;

    trailCtx.setTransform(trailDpr, 0, 0, trailDpr, 0, 0);
    trailCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (!p) continue;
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

  function ensureTrailLoop(): void {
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
          isHoveringLink ? 7.2 : 5.6,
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
        spawnParticle(ev.clientX, ev.clientY, Math.cos(ang) * spd, Math.sin(ang) * spd, 6.5);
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

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function clientToCoords(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
): { look: Vec2; ndc: Vec2 } {
  const rect = canvas.getBoundingClientRect();
  const vw = Math.max(rect.width, 1);
  const vh = Math.max(rect.height, 1);
  const localX = clientX - rect.left;
  const localY = clientY - rect.top;

  const eyeCenterX = vw * 0.5;
  const eyeCenterY = vh * 0.88;
  const lookX = clamp((localX - eyeCenterX) / (vw * 0.5), -1, 1);
  const lookY = clamp((eyeCenterY - localY) / (vh * 0.85), -1, 1);

  const ndcX = clamp((localX / vw) * 2 - 1, -1, 1);
  const ndcY = clamp(1 - (localY / vh) * 2, -1, 1);

  return { look: [lookX, lookY], ndc: [ndcX, ndcY] };
}

/** シェーダーと同一のレイ-球交差判定でポインタが目玉の上にあるか判定する */
function isOverEye(canvas: HTMLCanvasElement, clientX: number, clientY: number): boolean {
  const rect = canvas.getBoundingClientRect();
  const vw = Math.max(rect.width, 1);
  const vh = Math.max(rect.height, 1);
  const localX = clientX - rect.left;
  const localY = clientY - rect.top;
  if (localX < 0 || localX > vw || localY < 0 || localY > vh) {
    return false;
  }

  const aspect = vw / vh;
  const uvX = (localX - 0.5 * vw) / (0.5 * vh);
  const uvY = (0.5 * vh - localY) / (0.5 * vh);

  const r = clamp(aspect * 0.72, 0.95, 1.45);
  const hitR = r * 1.06;
  const scY = -0.28 - r;

  const len = Math.hypot(uvX, uvY, 2.3);
  const rdy = uvY / len;
  const rdz = -2.3 / len;

  const ocy = -scY;
  const ocz = 3.2;
  const b = ocy * rdy + ocz * rdz;
  const c = ocy * ocy + ocz * ocz - hitR * hitR;
  return b * b - c >= 0;
}

function isInPortfolio(ev: Event): boolean {
  return ev.target instanceof Element && ev.target.closest("#portfolio") !== null;
}

function isInHeroFrame(ev: Event): boolean {
  return ev.target instanceof Element && ev.target.closest("#hero-frame") !== null;
}

function setupShakeDetection(
  onShake: (intensity: number, dirX: number, dirY: number) => void,
): void {
  const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (isReduced || typeof window.DeviceMotionEvent === "undefined") {
    return;
  }

  let listenerAttached = false;
  let permissionRequested = false;
  let lastTriggerMs = 0;
  let gravityInitialized = false;
  const gravity = { x: 0, y: 0, z: 0 };

  function onDeviceMotion(ev: DeviceMotionEvent): void {
    let ax = 0;
    let ay = 0;
    let az = 0;

    const acc = ev.acceleration;
    if (
      acc &&
      acc.x !== null &&
      acc.y !== null &&
      acc.z !== null &&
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
        inc.x === null ||
        inc.y === null ||
        inc.z === null ||
        !Number.isFinite(inc.x) ||
        !Number.isFinite(inc.y) ||
        !Number.isFinite(inc.z)
      ) {
        return;
      }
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
    onShake(intensity, dirX, dirY);
  }

  function attachListener(): void {
    if (listenerAttached) return;
    listenerAttached = true;
    window.addEventListener("devicemotion", onDeviceMotion, { passive: true });
  }

  const dmCtor = window.DeviceMotionEvent as unknown as DeviceMotionConstructorWithPermission;
  if (typeof dmCtor.requestPermission === "function") {
    const requestOnGesture = async (): Promise<void> => {
      if (permissionRequested) return;
      permissionRequested = true;
      window.removeEventListener("pointerdown", requestOnGesture);
      window.removeEventListener("touchend", requestOnGesture);
      try {
        const res = await dmCtor.requestPermission?.();
        if (res === "granted") {
          attachListener();
        }
      } catch {
        // 権限拒否または非対応環境では静かにフォールバック
      }
    };
    window.addEventListener("pointerdown", requestOnGesture, { passive: true });
    window.addEventListener("touchend", requestOnGesture, { passive: true });
  } else {
    attachListener();
  }
}

function startApp(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  titleTex: TitleTextureData,
): void {
  const renderer = new EyeRenderer(
    gl,
    titleTex.rgba,
    titleTex.width,
    titleTex.height,
    titleTex.charCount,
    titleTex.textXMin,
    titleTex.textXMax,
  );

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
  const state = new EyeState(reducedMotion, coarsePointer);
  const titleElement = document.querySelector(".username");
  const titleAspect = titleTex.width / Math.max(titleTex.height, 1);

  let dpr = 1;
  let lastTimeMs = performance.now();
  let contextLost = false;
  let isPaused = false;
  let rafId = 0;
  let isPetting = false;
  let lastPetClient: Vec2 | null = null;

  function syncCanvasSize(): void {
    const rect = canvas.getBoundingClientRect();
    const width = rect.width >= 1 ? rect.width : Math.max(canvas.clientWidth, 1);
    const height = rect.height >= 1 ? rect.height : Math.max(canvas.clientHeight, 1);
    dpr = clamp(window.devicePixelRatio || 1, 1, 2);

    const pixelW = Math.max(Math.round(width * dpr), 1);
    const pixelH = Math.max(Math.round(height * dpr), 1);

    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }

    renderer.resize(pixelW, pixelH);
    state.setResolution(pixelW, pixelH);
  }

  function computeTitleViewport(): TitleViewport {
    if (!titleElement) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    const canvasRect = canvas.getBoundingClientRect();
    const rect = titleElement.getBoundingClientRect();
    if (rect.bottom <= canvasRect.top || rect.top >= canvasRect.bottom || rect.height <= 0) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    const canvasH = canvas.height;
    const localLeft = rect.left - canvasRect.left;
    const localTop = rect.top - canvasRect.top;
    const cx = (localLeft + rect.width * 0.5) * dpr;
    const cyTop = (localTop + rect.height * 0.5) * dpr;

    const vpH = Math.round(rect.height * 1.48 * dpr);
    const vpW = Math.round(vpH * titleAspect);
    const x = Math.round(cx - vpW * 0.5);
    const y = Math.round(canvasH - (cyTop + vpH * 0.5));

    return {
      x,
      y,
      width: Math.max(vpW, 0),
      height: Math.max(vpH, 0),
    };
  }

  function scheduleNextFrame(): void {
    if (rafId !== 0 || contextLost || isPaused) return;
    rafId = window.requestAnimationFrame(tick);
  }

  function tick(now: number): void {
    rafId = 0;
    if (contextLost || isPaused) return;

    const dt = (now - lastTimeMs) / 1000;
    lastTimeMs = now;

    state.update(dt);
    renderer.render(state.uniforms(), computeTitleViewport());
    scheduleNextFrame();
  }

  syncCanvasSize();
  // 初回フレームを同期描画してからキャンバスをフェードインさせ、UI 登場とタイミングを揃える
  renderer.render(state.uniforms(), computeTitleViewport());
  document.documentElement.dataset.webglReady = "true";
  document.documentElement.dataset.heroReady = "true";

  window.addEventListener("mousemove", (ev) => {
    if (isInPortfolio(ev) || isPaused) return;
    const { look, ndc } = clientToCoords(canvas, ev.clientX, ev.clientY);
    state.setPointer(look[0], look[1], ndc[0], ndc[1]);
  });

  window.addEventListener("pointerdown", (ev) => {
    if (isInPortfolio(ev) || isPaused) return;
    const isMouseLeft = ev.pointerType === "mouse" && ev.button === 0;
    const isTouchOrPen = ev.pointerType !== "mouse";
    const inFrame = isInHeroFrame(ev);

    if ((isMouseLeft || isTouchOrPen) && isOverEye(canvas, ev.clientX, ev.clientY)) {
      isPetting = true;
      lastPetClient = [ev.clientX, ev.clientY];
    } else if (isTouchOrPen && inFrame) {
      const { look } = clientToCoords(canvas, ev.clientX, ev.clientY);
      state.triggerTap(look[0], look[1]);
    }
  });

  window.addEventListener("pointermove", (ev) => {
    if (isInPortfolio(ev) || isPaused) {
      isPetting = false;
      lastPetClient = null;
      return;
    }
    const isMouse = ev.pointerType === "mouse";
    const leftHeld = (ev.buttons & 1) !== 0;
    if (isMouse && !leftHeld) {
      isPetting = false;
      lastPetClient = null;
      return;
    }
    if (isPetting && isOverEye(canvas, ev.clientX, ev.clientY)) {
      if (lastPetClient !== null) {
        const dx = ev.clientX - lastPetClient[0];
        const dy = ev.clientY - lastPetClient[1];
        const distPx = Math.hypot(dx, dy);
        if (distPx > 0.5) {
          const vh = Math.max(canvas.getBoundingClientRect().height, 1);
          state.addPetRub(distPx / vh, dx / distPx);
        }
      }
      lastPetClient = [ev.clientX, ev.clientY];
    } else if (isPetting) {
      lastPetClient = null;
    }
  });

  for (const endEv of ["pointerup", "pointercancel", "blur"] as const) {
    window.addEventListener(endEv, () => {
      isPetting = false;
      lastPetClient = null;
    });
  }

  window.addEventListener("resize", syncCanvasSize);

  canvas.addEventListener("webglcontextlost", (ev) => {
    ev.preventDefault();
    contextLost = true;
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    renderer.dispose();
    enableFallback();
  });

  document.querySelectorAll("[data-hover-id]").forEach((el) => {
    const hoverId = Number(el.getAttribute("data-hover-id") ?? "0");
    if (!Number.isFinite(hoverId) || hoverId <= 0) return;

    const onEnter = (): void => {
      const rect = el.getBoundingClientRect();
      const { look } = clientToCoords(
        canvas,
        rect.left + rect.width * 0.5,
        rect.top + rect.height * 0.5,
      );
      state.setHover(hoverId, look);
    };
    const onLeave = (): void => {
      state.setHover(0, null);
    };

    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("focus", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("blur", onLeave);
  });

  const heroFrame = document.getElementById("hero-frame");
  document.documentElement.dataset.webglPaused = "false";

  const applyPaused = (paused: boolean): void => {
    if (paused === isPaused) return;
    isPaused = paused;
    document.documentElement.dataset.webglPaused = paused ? "true" : "false";
    if (paused) {
      isPetting = false;
      lastPetClient = null;
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    } else {
      syncCanvasSize();
      // 初回フレームを同期描画してからキャンバスをフェードインさせ、UI 登場とタイミングを揃える
      renderer.render(state.uniforms(), computeTitleViewport());
      document.documentElement.dataset.webglReady = "true";
      document.documentElement.dataset.heroReady = "true";
      lastTimeMs = performance.now();
      scheduleNextFrame();
    }
  };

  if (heroFrame && typeof IntersectionObserver === "function") {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          applyPaused(!entry.isIntersecting);
        }
      },
      { threshold: 0 },
    );
    observer.observe(heroFrame);
  }

  if (heroFrame && typeof ResizeObserver === "function") {
    const resizeObserver = new ResizeObserver(() => {
      if (!isPaused) {
        syncCanvasSize();
        // 初回フレームを同期描画してからキャンバスをフェードインさせ、UI 登場とタイミングを揃える
        renderer.render(state.uniforms(), computeTitleViewport());
        document.documentElement.dataset.webglReady = "true";
        document.documentElement.dataset.heroReady = "true";
      }
    });
    resizeObserver.observe(heroFrame);
  }

  setupShakeDetection((intensity, dirX, dirY) => {
    state.triggerShake(intensity, dirX, dirY);
  });

  lastTimeMs = performance.now();
  scheduleNextFrame();
}

async function bootstrap(): Promise<void> {
  initPaletteCopy();

  const config = parseSiteConfig(rawLinksConfig);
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

  renderSocialLinks(config.links);
  setupCustomCursor();

  const canvas = document.getElementById("eye-canvas") as HTMLCanvasElement | null;
  const gl = getWebGL2Context(canvas);
  if (!canvas || !gl) {
    enableFallback();
    return;
  }

  try {
    const titleTex = await buildTitleTexture(config.username);
    startApp(canvas, gl, titleTex);
  } catch (err) {
    console.error("WebGL2 の初期化に失敗したためフォールバック表示へ切り替えます:", err);
    enableFallback();
  }
}

void bootstrap();
