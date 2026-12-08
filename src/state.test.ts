import { describe, expect, it } from "vitest";
import { DEEP_SLEEP_DELAY_SEC, DROWSY_DELAY_SEC, EyeState, PET_START_LAG_SEC } from "./state";

describe("EyeState", () => {
  it("初期登場アニメーションの進行と dt クランプ・NaN ガードが正しく動作する", () => {
    const state = new EyeState(false, false);
    expect(state.phase).toBe("WaitingEntry");
    expect(state.uniforms().entryProgress).toBe(0);

    // dt = 0 および NaN / Infinity 入力で発散しないこと
    state.update(0);
    state.update(Number.NaN);
    state.update(Number.POSITIVE_INFINITY);
    expect(state.phase).toBe("WaitingEntry");
    expect(Number.isFinite(state.uniforms().entryProgress)).toBe(true);
    expect(Number.isFinite(state.uniforms().titleProgress)).toBe(true);

    // 大きな dt は 0.1s にクランプされるため、1 回の呼び出しで待機期間を飛び越えないこと
    state.update(10.0);
    expect(state.phase).toBe("WaitingEntry");

    // 0.80s 時点: まだ WaitingEntry、タイトル登場完了（0.72s 以上）
    for (let i = 0; i < 7; i++) {
      state.update(0.1);
    }
    expect(state.phase).toBe("WaitingEntry");
    expect(state.uniforms().titleProgress).toBeCloseTo(1.0, 4);

    // 1.20s 時点: Entering（easeOutCubic(0.5) = 0.875）
    for (let i = 0; i < 4; i++) {
      state.update(0.1);
    }
    expect(state.phase).toBe("Entering");
    expect(state.uniforms().entryProgress).toBeCloseTo(0.875, 3);

    // 1.60s 時点: Interactive 到達
    for (let i = 0; i < 4; i++) {
      state.update(0.1);
    }
    expect(state.phase).toBe("Interactive");
    expect(state.uniforms().entryProgress).toBeCloseTo(1.0, 4);
  });

  it("視線追従 lerp が目標座標へ収束し、可動域 [-1, 1] を超えない", () => {
    const state = new EyeState(false, false);
    for (let i = 0; i < 16; i++) {
      state.update(0.1);
    }
    expect(state.phase).toBe("Interactive");

    // 可動域外を指定しても [-1, 1] にクランプされて収束すること
    state.setPointer(5.0, -3.5, 2.0, -2.0);
    for (let i = 0; i < 30; i++) {
      state.update(0.05);
    }
    const u = state.uniforms();
    expect(u.lookDir[0]).toBeGreaterThan(0.95);
    expect(u.lookDir[0]).toBeLessThanOrEqual(1.0);
    expect(u.lookDir[1]).toBeLessThan(-0.95);
    expect(u.lookDir[1]).toBeGreaterThanOrEqual(-1.0);
    expect(u.cursorNdc).toEqual([1, -1]);
  });

  it("なで判定のラグと微小移動閾値を守り、継続なでで喜び発動後に減衰する", () => {
    const state = new EyeState(false, false);
    for (let i = 0; i < 16; i++) {
      state.update(0.1);
    }

    // 閾値未満の微小なででは反応しないこと
    state.addPetRub(0.0005, 1.0);
    state.update(0.1);
    expect(state.uniforms().happy).toBe(0);

    // ラグ（PET_START_LAG_SEC = 0.55s）未満の区間ではまだ喜び始めないこと
    const lagSteps = Math.floor((PET_START_LAG_SEC - 0.1) / 0.03);
    for (let i = 0; i < lagSteps; i++) {
      state.addPetRub(0.06, i % 2 === 0 ? 1 : -1);
      state.update(0.03);
    }
    expect(state.uniforms().happy).toBe(0);

    // ラグを超えてなで続けると喜びが立ち上がること
    for (let i = 0; i < 22; i++) {
      state.addPetRub(0.06, i % 2 === 0 ? 1 : -1);
      state.update(0.03);
    }
    expect(state.uniforms().happy).toBeGreaterThan(0.6);

    // 2.5s 放置すると元の表情へ減衰すること
    for (let i = 0; i < 50; i++) {
      state.update(0.05);
    }
    expect(state.uniforms().happy).toBeLessThan(0.02);
  });

  it("無操作で 通常 -> うとうと -> 熟睡 へ遷移し、ポインター操作で即座に覚醒する", () => {
    const state = new EyeState(false, false);
    for (let i = 0; i < 16; i++) {
      state.update(0.1);
    }

    // うとうと開始前（7.5s）
    for (let i = 0; i < 75; i++) {
      state.update(0.1);
    }
    expect(state.uniforms().drowsy).toBe(0);
    expect(state.uniforms().sleep).toBe(0);

    // うとうと突入（DROWSY_DELAY_SEC 超過）
    const toDrowsy = Math.ceil((DROWSY_DELAY_SEC - 7.5 + 3.0) / 0.1);
    for (let i = 0; i < toDrowsy; i++) {
      state.update(0.1);
    }
    expect(state.uniforms().drowsy).toBeGreaterThan(0.5);
    expect(state.uniforms().sleep).toBe(0);

    // さらに待機して本格熟睡（DEEP_SLEEP_DELAY_SEC 超過）
    const remaining = Math.ceil((DEEP_SLEEP_DELAY_SEC - DROWSY_DELAY_SEC) / 0.1);
    for (let i = 0; i < remaining; i++) {
      state.update(0.1);
    }
    expect(state.uniforms().sleep).toBeGreaterThan(0.8);

    // ポインター移動で即座に覚醒すること
    state.setPointer(0.5, 0.2, 0.5, 0.2);
    for (let i = 0; i < 15; i++) {
      state.update(0.1);
    }
    expect(state.uniforms().sleep).toBe(0);
    expect(state.uniforms().drowsy).toBe(0);
  });

  it("7 種の SNS ホバーリアクションの切り替えと解除が動作する", () => {
    const state = new EyeState(false, false);
    for (let i = 0; i < 16; i++) {
      state.update(0.1);
    }

    for (let id = 1; id <= 7; id++) {
      state.setHover(id, [-0.4, 0.3]);
      for (let i = 0; i < 6; i++) {
        state.update(0.05);
      }
      const u = state.uniforms();
      expect(u.hoverTarget).toBe(id);
      expect(u.hoverProgress).toBeGreaterThan(0.8);
    }

    state.setHover(0, null);
    for (let i = 0; i < 12; i++) {
      state.update(0.05);
    }
    expect(state.uniforms().hoverTarget).toBe(0);
    expect(state.uniforms().hoverProgress).toBe(0);
  });

  it("reducedMotion 有効時はアニメーション・シェイク・なで反応を抑止する", () => {
    const state = new EyeState(true, false);
    expect(state.phase).toBe("Interactive");
    expect(state.uniforms().titleProgress).toBe(1);
    expect(state.uniforms().entryProgress).toBe(1);

    state.setPointer(0.9, -0.8, 0.9, -0.8);
    state.triggerShake(1.0, 1.0, 0.5);
    state.addPetRub(0.1, 1.0);
    state.update(0.5);

    const u = state.uniforms();
    expect(u.lookDir).toEqual([0, 0]);
    expect(u.time).toBe(0);
    expect(u.shakeEnergy).toBe(0);
    expect(u.happy).toBe(0);
  });
});
