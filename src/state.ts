/**
 * 単眼とタイトルシェーダーの状態機械・物理補間・コマ落としタイマーを管理する純粋モジュール。
 * DOM に依存せず、決定論的かつ境界安全な数値更新を行う。
 */

/** タイトル一文字ずつ登場の所要時間（秒） */
export const TITLE_DURATION_SEC = 0.72;
/** ユーザー名と SNS アイコンの順次登場が終わるまでの待機時間（秒） */
export const ENTRY_DELAY_SEC = 0.85;
/** 単眼が画面下端外から定位置へイージング移動する所要時間（秒） */
export const ENTRY_DURATION_SEC = 0.7;
/** 瞬き 1 回あたりの所要時間（秒） */
export const BLINK_DURATION_SEC = 0.19;
/** 無操作放置でうとうと状態へ移行するまでの時間（秒） */
export const DROWSY_DELAY_SEC = 8.0;
/** うとうと船漕ぎ 1 ループあたりの時間（秒） */
export const DROWSY_CYCLE_SEC = 4.2;
/** うとうと状態から本格熟睡へ移行するまでのループ数 */
export const DEEP_SLEEP_LOOPS = 5.0;
/** 無操作放置で本格熟睡状態へ移行するまでの合計時間（秒） */
export const DEEP_SLEEP_DELAY_SEC = DROWSY_DELAY_SEC + DROWSY_CYCLE_SEC * DEEP_SLEEP_LOOPS;
/** なで動作開始から喜び始めるまでのラグ（秒） */
export const PET_START_LAG_SEC = 0.55;
/** ホバー演出用のコマ落としフレームレート（15fps） */
export const STEPPED_FPS = 15.0;

/** 単眼の初期表示・インタラクション状態 */
export type EyePhase = "WaitingEntry" | "Entering" | "Interactive";

/** SNS ホバーリアクション ID（0: 解除, 1..7: 各リアクション） */
export type HoverTargetId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type Vec2 = readonly [number, number];

/** シェーダーへ渡す Uniform 値のまとまり */
export interface RenderUniforms {
  readonly resolution: Vec2;
  readonly time: number;
  readonly steppedTime: number;
  readonly titleProgress: number;
  readonly entryProgress: number;
  readonly eyeOffset: Vec2;
  readonly lookDir: Vec2;
  readonly cursorNdc: Vec2;
  readonly hoverTarget: number;
  readonly hoverProgress: number;
  readonly blink: number;
  readonly drowsy: number;
  readonly drowsyLid: number;
  readonly sleep: number;
  readonly happy: number;
  readonly pupilShake: Vec2;
  readonly shakeEnergy: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - (1 - x) ** 3;
}

/** 単眼とタイトルの物理・アニメーション状態を保持するクラス */
export class EyeState {
  private _phase: EyePhase;
  private elapsed = 0;
  private titleProgress: number;
  private entryProgress: number;
  private readonly reducedMotion: boolean;
  private readonly isCoarsePointer: boolean;

  private eyeOffset: [number, number] = [0, 0];
  private lookCurrent: [number, number] = [0, 0];
  private lookTarget: [number, number] = [0, 0];
  private lastPointer: [number, number] = [0, 0];
  private cursorNdc: [number, number] = [0, 0];

  private hoverTarget = 0;
  private renderHoverTarget = 0;
  private hoverProgress = 0;
  private hoverLockTimer = 0;
  private hoverLookTarget: Vec2 | null = null;

  private idleTimer = 0;
  private drowsy = 0;
  private drowsyLid = 0;
  private sleep = 0;

  private petCharge = 0;
  private happy = 0;
  private petSway = 0;
  private petHoldTimer = 0;
  private petActiveTimer = 0;

  private tapLookTimer = 0;

  private blinkTimer = 0;
  private nextBlinkInterval = 4.2;
  private blinkElapsed = 0;
  private isBlinking = false;

  private shakePos: [number, number] = [0, 0];
  private shakeVel: [number, number] = [0, 0];
  private shakeEnergy = 0;

  private rngState = 0x172a5eed;
  private resolution: [number, number] = [1280, 720];

  constructor(reducedMotion: boolean, isCoarsePointer: boolean) {
    this.reducedMotion = reducedMotion;
    this.isCoarsePointer = isCoarsePointer;
    if (reducedMotion) {
      this._phase = "Interactive";
      this.titleProgress = 1;
      this.entryProgress = 1;
    } else {
      this._phase = "WaitingEntry";
      this.titleProgress = 0;
      this.entryProgress = 0;
    }
  }

  get phase(): EyePhase {
    return this._phase;
  }

  /** キャンバス解像度（ピクセル）を更新する */
  setResolution(width: number, height: number): void {
    const w = Number.isFinite(width) ? Math.max(width, 1) : 1;
    const h = Number.isFinite(height) ? Math.max(height, 1) : 1;
    this.resolution = [w, h];
  }

  /** マウスカーソルの視線ベクトルと画面 NDC (-1..1) を同時に設定する */
  setPointer(lookX: number, lookY: number, ndcX: number, ndcY: number): void {
    if (this.reducedMotion || this.isCoarsePointer) {
      return;
    }
    const nx = clamp(lookX, -1, 1);
    const ny = clamp(lookY, -1, 1);
    if (Math.abs(nx - this.lastPointer[0]) > 0.005 || Math.abs(ny - this.lastPointer[1]) > 0.005) {
      this.idleTimer = 0;
      this.lastPointer = [nx, ny];
    }
    this.lookTarget = [nx, ny];
    this.cursorNdc = [clamp(ndcX, -1, 1), clamp(ndcY, -1, 1)];
  }

  /** タッチデバイスでのタップ位置に応じた一時的な注視リアクションを発火する */
  triggerTap(nx: number, ny: number): void {
    if (this.reducedMotion) {
      return;
    }
    this.idleTimer = 0;
    this.lookTarget = [clamp(nx, -1, 1), clamp(ny, -1, 1)];
    this.tapLookTimer = 1.2;
    if (!this.isBlinking) {
      this.isBlinking = true;
      this.blinkElapsed = 0;
    }
  }

  /** SNS アイコンへのホバー状態を設定する（0: 解除, 1..7: リアクション種別） */
  setHover(targetId: number, lookTarget: Vec2 | null): void {
    const validId = Number.isFinite(targetId) ? Math.trunc(clamp(targetId, 0, 7)) : 0;
    this.hoverTarget = validId;
    if (validId > 0) {
      this.idleTimer = 0;
      this.renderHoverTarget = validId;
      this.hoverLookTarget =
        lookTarget === null ? null : [clamp(lookTarget[0], -1, 1), clamp(lookTarget[1], -1, 1)];
      if (validId === 2 && !this.reducedMotion) {
        this.hoverLockTimer = 0.28;
      }
    } else {
      this.hoverLookTarget = null;
      this.hoverLockTimer = 0;
    }
  }

  /** 端末シェイク等の外部インパルスを受け取り、瞳孔の減衰振動を発火する */
  triggerShake(intensity: number, dirX: number, dirY: number): void {
    if (this.reducedMotion) {
      return;
    }
    const power = clamp(intensity, 0, 1);
    if (power <= 0.01) {
      return;
    }

    // シェイクでうとうと状態から目覚めさせる
    this.idleTimer = 0;

    const sx = Number.isFinite(dirX) ? dirX : 0;
    const sy = Number.isFinite(dirY) ? dirY : 0;
    const len = Math.hypot(sx, sy);
    const dx = len > 1e-4 ? sx / len : 0.92;
    const dy = len > 1e-4 ? sy / len : 0.39;

    this.shakeVel[0] = clamp(this.shakeVel[0] + dx * power * 18.0, -28.0, 28.0);
    this.shakeVel[1] = clamp(this.shakeVel[1] + dy * power * 18.0, -28.0, 28.0);
    this.shakeEnergy = Math.min(this.shakeEnergy + power * 0.85, 1.0);
  }

  /** 目玉をなでる（こする）操作を受け取り、喜び状態と揺れを加算する */
  addPetRub(rubDistance: number, dirX: number): void {
    if (this.reducedMotion || this._phase !== "Interactive") {
      return;
    }
    const dist = clamp(rubDistance, 0, 0.25);
    if (dist <= 0.001) {
      return;
    }

    // なでるとうとうと・熟睡から即座に起床する（喜び反応にはラグを設ける）
    this.idleTimer = 0;
    this.petHoldTimer = 0.45;
    this.petSway = clamp(this.petSway + clamp(dirX, -1, 1) * 0.28, -1, 1);

    if (this.petActiveTimer >= PET_START_LAG_SEC) {
      this.isBlinking = false;
      this.blinkElapsed = 0;
      this.petCharge = Math.min(this.petCharge + dist * 4.8, 1.0);
    }
  }

  /** 1 フレーム分の時間経過（秒）を反映して状態を更新する */
  update(rawDt: number): void {
    const dt = Number.isFinite(rawDt) ? clamp(rawDt, 0, 0.1) : 0;
    this.elapsed += dt;

    if (this.reducedMotion) {
      this._phase = "Interactive";
      this.titleProgress = 1;
      this.entryProgress = 1;
      this.lookCurrent = [0, 0];
      this.drowsy = 0;
      this.drowsyLid = 0;
      this.sleep = 0;
      this.petCharge = 0;
      this.happy = 0;
      this.petSway = 0;
      this.petHoldTimer = 0;
      this.petActiveTimer = 0;
      this.isBlinking = false;
      this.blinkElapsed = 0;
      this.shakePos = [0, 0];
      this.shakeVel = [0, 0];
      this.shakeEnergy = 0;
      this.updateHoverProgress(dt);
      return;
    }

    // タイトル登場（0ms..720ms、シェーダー側で 1 文字ずつイージング）
    this.titleProgress = clamp(this.elapsed / TITLE_DURATION_SEC, 0, 1);

    // 単眼の初期表示シーケンス（待機 -> イージング移動 -> インタラクティブ）
    if (this._phase === "WaitingEntry") {
      this.entryProgress = 0;
      if (this.elapsed >= ENTRY_DELAY_SEC) {
        this._phase = "Entering";
      }
    } else if (this._phase === "Entering") {
      const progress = clamp((this.elapsed - ENTRY_DELAY_SEC) / ENTRY_DURATION_SEC, 0, 1);
      this.entryProgress = easeOutCubic(progress);
      if (progress >= 1) {
        this._phase = "Interactive";
        this.entryProgress = 1;
      }
    } else {
      this.entryProgress = 1;
    }

    this.updateDrowsy(dt);
    this.updateHappy(dt);
    this.updateHoverMotion(dt);

    // 視線追従（滑らかな指数減衰補間）
    const desiredLook = this.computeDesiredLook(dt);
    const followSpeed = this.hoverLockTimer > 0 ? 22.0 : this.drowsy > 0.3 ? 3.5 : 10.5;
    const alpha = 1 - Math.exp(-followSpeed * dt);
    this.lookCurrent[0] = clamp(
      this.lookCurrent[0] + (desiredLook[0] - this.lookCurrent[0]) * alpha,
      -1,
      1,
    );
    this.lookCurrent[1] = clamp(
      this.lookCurrent[1] + (desiredLook[1] - this.lookCurrent[1]) * alpha,
      -1,
      1,
    );

    this.updateHoverProgress(dt);
    this.updateBlink(dt);
    this.updateShake(dt);
  }

  /** 現在の状態からシェーダー用 Uniform 一式を生成する */
  uniforms(): RenderUniforms {
    const time = this.reducedMotion ? 0 : this.elapsed;
    const steppedTime = this.reducedMotion
      ? 0
      : Math.floor(this.elapsed * STEPPED_FPS) / STEPPED_FPS;

    let blink = 0;
    if (this.isBlinking && !this.reducedMotion) {
      const t = clamp(this.blinkElapsed / BLINK_DURATION_SEC, 0, 1);
      if (t < 0.36) {
        const u = t / 0.36;
        blink = u * u * (3 - 2 * u);
      } else if (t < 0.48) {
        blink = 1;
      } else {
        const u = (t - 0.48) / 0.52;
        blink = (1 - u) ** 2;
      }
    }

    return {
      resolution: [this.resolution[0], this.resolution[1]],
      time,
      steppedTime,
      titleProgress: this.titleProgress,
      entryProgress: this.entryProgress,
      eyeOffset: [this.eyeOffset[0], this.eyeOffset[1]],
      lookDir: [this.lookCurrent[0], this.lookCurrent[1]],
      cursorNdc: [this.cursorNdc[0], this.cursorNdc[1]],
      hoverTarget: this.renderHoverTarget,
      hoverProgress: this.hoverProgress,
      blink,
      drowsy: this.drowsy,
      drowsyLid: this.drowsyLid,
      sleep: this.sleep,
      happy: this.happy,
      pupilShake: [this.shakePos[0], this.shakePos[1]],
      shakeEnergy: this.shakeEnergy,
    };
  }

  private updateHappy(dt: number): void {
    if (this.petHoldTimer > 0) {
      this.petHoldTimer = Math.max(this.petHoldTimer - dt, 0);
      this.petActiveTimer = Math.min(this.petActiveTimer + dt, PET_START_LAG_SEC + 1.0);
    } else {
      this.petCharge = Math.max(this.petCharge - dt * 0.85, 0);
      this.petActiveTimer = Math.max(this.petActiveTimer - dt * 2.2, 0);
    }

    const speed = this.petCharge > this.happy ? 11.0 : 4.5;
    const alpha = 1 - Math.exp(-speed * dt);
    this.happy += (this.petCharge - this.happy) * alpha;
    if (this.happy < 0.002 && this.petCharge <= 0) {
      this.happy = 0;
    }

    this.petSway *= Math.exp(-5.5 * dt);
    if (Math.abs(this.petSway) < 0.001) {
      this.petSway = 0;
    }

    if (this.happy > 0.005) {
      const happyX = this.petSway * 0.032 + Math.sin(this.elapsed * 5.2) * 0.014 * this.happy;
      const happyY = Math.abs(Math.sin(this.elapsed * 10.4)) * 0.015 * this.happy;
      const rec = 1 - Math.exp(-10.0 * dt);
      this.eyeOffset[0] += (happyX - this.eyeOffset[0]) * rec;
      this.eyeOffset[1] += (happyY - this.eyeOffset[1]) * rec;
    }
  }

  private updateHoverMotion(dt: number): void {
    if (this.happy > 0.005 || this.drowsy > 0.01 || this.hoverProgress <= 0.01) {
      return;
    }
    const hp = this.hoverProgress;
    let tx: number;
    let ty: number;
    switch (this.renderHoverTarget) {
      case 4:
        tx = 0;
        ty = Math.abs(Math.sin(this.elapsed * 7.0)) * 0.012 * hp;
        break;
      case 5:
        tx = Math.cos(this.elapsed * 11.0) * 0.016 * hp;
        ty = Math.sin(this.elapsed * 11.0) * 0.01 * hp;
        break;
      case 6:
        tx = Math.sin(this.elapsed * 4.75) * 0.016 * hp;
        ty = Math.abs(Math.sin(this.elapsed * 9.5)) * 0.022 * hp;
        break;
      case 7:
        tx = 0.018 * hp;
        ty = 0.014 * hp;
        break;
      default:
        return;
    }
    const alpha = 1 - Math.exp(-12.0 * dt);
    this.eyeOffset[0] += (tx - this.eyeOffset[0]) * alpha;
    this.eyeOffset[1] += (ty - this.eyeOffset[1]) * alpha;
  }

  private updateDrowsy(dt: number): void {
    if (this._phase !== "Interactive" || this.hoverTarget > 0) {
      this.idleTimer = 0;
    } else {
      this.idleTimer += dt;
    }

    if (this.idleTimer >= DROWSY_DELAY_SEC) {
      this.drowsy = Math.min(this.drowsy + dt * 0.45, 1.0);
      if (this.idleTimer >= DEEP_SLEEP_DELAY_SEC) {
        this.sleep = Math.min(this.sleep + dt * 0.55, 1.0);
      } else {
        this.sleep = Math.max(this.sleep - dt * 4.0, 0.0);
      }

      const rawCycles = (this.idleTimer - DROWSY_DELAY_SEC) / DROWSY_CYCLE_SEC;
      const cycle = rawCycles - Math.floor(rawCycles);
      // ゆっくり閉じて一瞬ハッと開く船漕ぎカーブ
      let rawLid: number;
      if (cycle < 0.68) {
        const t = cycle / 0.68;
        rawLid = 0.42 + 0.48 * (t * t);
      } else if (cycle < 0.8) {
        const t = (cycle - 0.68) / 0.12;
        rawLid = 0.9 - 0.56 * t;
      } else {
        const t = (cycle - 0.8) / 0.2;
        rawLid = 0.34 + 0.08 * t;
      }
      const drowsyOnlyLid = rawLid * this.drowsy;
      this.drowsyLid = drowsyOnlyLid * (1 - this.sleep) + this.sleep;

      const nodY = -0.055 * Math.max(this.drowsyLid - 0.35, 0) * this.drowsy;
      const swayX = Math.sin(this.elapsed * 0.9) * 0.014 * this.drowsy;

      const sleepBreathY = -0.068 + Math.sin(this.elapsed * 1.85) * 0.018;
      const sleepSwayX = Math.sin(this.elapsed * 0.55) * 0.004;

      this.eyeOffset = [
        swayX * (1 - this.sleep) + sleepSwayX * this.sleep,
        nodY * (1 - this.sleep) + sleepBreathY * this.sleep,
      ];
    } else {
      this.drowsy = Math.max(this.drowsy - dt * 5.0, 0);
      this.sleep = Math.max(this.sleep - dt * 6.0, 0);
      this.drowsyLid *= Math.max(this.drowsy, this.sleep);
      const rec = 1 - Math.exp(-8.0 * dt);
      this.eyeOffset[0] += (0 - this.eyeOffset[0]) * rec;
      this.eyeOffset[1] += (0 - this.eyeOffset[1]) * rec;
    }
  }

  private computeDesiredLook(dt: number): Vec2 {
    if (this._phase !== "Interactive") {
      return [0, 0];
    }

    if (this.sleep > 0.3) {
      return [0, -0.35];
    }

    if (this.drowsy > 0.35) {
      const driftX = Math.sin(this.elapsed * 0.45) * 0.14;
      const driftY = -0.25 - 0.15 * this.drowsyLid;
      return [driftX, driftY];
    }

    if (this.hoverLockTimer > 0) {
      this.hoverLockTimer = Math.max(this.hoverLockTimer - dt, 0);
      if (this.hoverLookTarget !== null) {
        const overshoot = 1.0 + 0.22 * (this.hoverLockTimer / 0.28);
        return [
          clamp(this.hoverLookTarget[0] * overshoot, -1, 1),
          clamp(this.hoverLookTarget[1] * overshoot, -1, 1),
        ];
      }
    }

    if (this.isCoarsePointer) {
      if (this.tapLookTimer > 0) {
        this.tapLookTimer = Math.max(this.tapLookTimer - dt, 0);
        return this.lookTarget;
      }
      const idleX = Math.sin(this.elapsed * 0.55) * 0.38;
      const idleY = Math.cos(this.elapsed * 0.37) * 0.16 + 0.08;
      return [idleX, idleY];
    }

    if (this.hoverLookTarget !== null && this.hoverTarget === 2) {
      return this.hoverLookTarget;
    }

    return this.lookTarget;
  }

  private updateHoverProgress(dt: number): void {
    const targetProgress = this.hoverTarget > 0 ? 1.0 : 0.0;
    if (this.reducedMotion) {
      this.hoverProgress = targetProgress;
      if (this.hoverTarget === 0) {
        this.renderHoverTarget = 0;
      }
      return;
    }

    const alpha = 1 - Math.exp(-14.0 * dt);
    this.hoverProgress += (targetProgress - this.hoverProgress) * alpha;

    if (this.hoverTarget === 0 && this.hoverProgress < 0.02) {
      this.hoverProgress = 0;
      this.renderHoverTarget = 0;
    }
  }

  private updateBlink(dt: number): void {
    if (this._phase !== "Interactive") {
      return;
    }
    if (this.drowsy > 0.5 || this.sleep > 0.05 || this.happy > 0.25) {
      this.isBlinking = false;
      this.blinkElapsed = 0;
      return;
    }

    if (this.isBlinking) {
      this.blinkElapsed += dt;
      if (this.blinkElapsed >= BLINK_DURATION_SEC) {
        this.isBlinking = false;
        this.blinkElapsed = 0;
        this.blinkTimer = 0;
        this.nextBlinkInterval = this.randomBlinkInterval();
      }
    } else {
      this.blinkTimer += dt;
      if (this.blinkTimer >= this.nextBlinkInterval) {
        this.isBlinking = true;
        this.blinkElapsed = 0;
      }
    }
  }

  private updateShake(dt: number): void {
    if (
      this.shakeEnergy <= 0.0005 &&
      Math.abs(this.shakePos[0]) <= 0.0005 &&
      Math.abs(this.shakePos[1]) <= 0.0005 &&
      Math.abs(this.shakeVel[0]) <= 0.0005 &&
      Math.abs(this.shakeVel[1]) <= 0.0005
    ) {
      this.shakePos = [0, 0];
      this.shakeVel = [0, 0];
      this.shakeEnergy = 0;
      return;
    }

    const subDt = dt * 0.5;
    const stiffness = 520.0;
    const damping = 9.5;
    for (let i = 0; i < 2; i++) {
      const ax = -stiffness * this.shakePos[0] - damping * this.shakeVel[0];
      const ay = -stiffness * this.shakePos[1] - damping * this.shakeVel[1];
      this.shakeVel[0] = clamp(this.shakeVel[0] + ax * subDt, -32, 32);
      this.shakeVel[1] = clamp(this.shakeVel[1] + ay * subDt, -32, 32);
      this.shakePos[0] = clamp(this.shakePos[0] + this.shakeVel[0] * subDt, -1, 1);
      this.shakePos[1] = clamp(this.shakePos[1] + this.shakeVel[1] * subDt, -1, 1);
    }

    this.shakeEnergy *= Math.exp(-3.2 * dt);
    if (this.shakeEnergy < 0.002) {
      this.shakeEnergy = 0;
    }
  }

  private randomBlinkInterval(): number {
    let x = this.rngState >>> 0;
    x ^= (x << 13) >>> 0;
    x ^= x >>> 17;
    x ^= (x << 5) >>> 0;
    this.rngState = x >>> 0;
    const norm = (x & 0xffff) / 65535.0;
    return 3.0 + norm * 4.0;
  }
}
