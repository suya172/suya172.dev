//! 単眼とタイトルシェーダーの状態機械・物理補間・コマ落としタイマーを管理するモジュール。

#![cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]

/// タイトルフェードイン所要時間（秒）
pub const TITLE_DURATION_SEC: f32 = 0.50;
/// ユーザー名と SNS アイコンのフェードインが終わるまでの待機時間（秒）
pub const ENTRY_DELAY_SEC: f32 = 0.65;
/// 単眼が画面下端外から定位置へ線形移動する所要時間（秒）
pub const ENTRY_DURATION_SEC: f32 = 0.60;
/// 無操作放置でうとうと状態へ移行するまでの時間（秒）
pub const DROWSY_DELAY_SEC: f32 = 8.0;
/// ホバー演出用のコマ落としフレームレート（15fps）
pub const STEPPED_FPS: f32 = 15.0;

/// 単眼の初期表示・インタラクション状態
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EyePhase {
    /// UI フェードイン待機中（0ms 〜 650ms）
    WaitingEntry,
    /// 画面下部から定位置への線形移動中（650ms 〜 1250ms）
    Entering,
    /// インタラクティブ待機中（1250ms 以降）
    Interactive,
}

/// シェーダーへ渡す Uniform 値のまとまり
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RenderUniforms {
    pub resolution: [f32; 2],
    pub time: f32,
    pub stepped_time: f32,
    pub title_progress: f32,
    pub entry_progress: f32,
    pub eye_offset: [f32; 2],
    pub look_dir: [f32; 2],
    pub cursor_ndc: [f32; 2],
    pub hover_target: i32,
    pub hover_progress: f32,
    pub blink: f32,
    pub drowsy: f32,
    pub drowsy_lid: f32,
}

/// 単眼とタイトルの物理・アニメーション状態を保持する構造体
#[derive(Debug, Clone)]
pub struct EyeState {
    phase: EyePhase,
    elapsed: f32,
    title_progress: f32,
    entry_progress: f32,
    reduced_motion: bool,
    is_coarse_pointer: bool,
    eye_offset: [f32; 2],
    look_current: [f32; 2],
    look_target: [f32; 2],
    last_pointer: [f32; 2],
    cursor_ndc: [f32; 2],
    hover_target: i32,
    render_hover_target: i32,
    hover_progress: f32,
    hover_lock_timer: f32,
    hover_look_target: Option<[f32; 2]>,
    idle_timer: f32,
    drowsy: f32,
    drowsy_lid: f32,
    tap_look_timer: f32,
    blink_timer: f32,
    next_blink_interval: f32,
    blink_elapsed: f32,
    is_blinking: bool,
    rng_state: u32,
    resolution: [f32; 2],
}

impl EyeState {
    /// 環境設定を受け取り、初期状態を生成する
    pub fn new(reduced_motion: bool, is_coarse_pointer: bool) -> Self {
        let (phase, title_progress, entry_progress) = if reduced_motion {
            (EyePhase::Interactive, 1.0, 1.0)
        } else {
            (EyePhase::WaitingEntry, 0.0, 0.0)
        };

        Self {
            phase,
            elapsed: 0.0,
            title_progress,
            entry_progress,
            reduced_motion,
            is_coarse_pointer,
            eye_offset: [0.0, 0.0],
            look_current: [0.0, 0.0],
            look_target: [0.0, 0.0],
            last_pointer: [0.0, 0.0],
            cursor_ndc: [0.0, 0.0],
            hover_target: 0,
            render_hover_target: 0,
            hover_progress: 0.0,
            hover_lock_timer: 0.0,
            hover_look_target: None,
            idle_timer: 0.0,
            drowsy: 0.0,
            drowsy_lid: 0.0,
            tap_look_timer: 0.0,
            blink_timer: 0.0,
            next_blink_interval: 4.2,
            blink_elapsed: 0.0,
            is_blinking: false,
            rng_state: 0x172A_5EED,
            resolution: [1280.0, 720.0],
        }
    }

    /// 現在のフェーズを取得する（テスト用）
    #[cfg(test)]
    pub fn phase(&self) -> EyePhase {
        self.phase
    }

    /// キャンバス解像度（ピクセル）を更新する
    pub fn set_resolution(&mut self, width: f32, height: f32) {
        self.resolution = [width.max(1.0), height.max(1.0)];
    }

    /// マウスカーソルの視線ベクトルと画面 NDC (-1..1) を同時に設定する
    pub fn set_pointer(&mut self, look_x: f32, look_y: f32, ndc_x: f32, ndc_y: f32) {
        if self.reduced_motion || self.is_coarse_pointer {
            return;
        }
        let nx = look_x.clamp(-1.0, 1.0);
        let ny = look_y.clamp(-1.0, 1.0);
        if (nx - self.last_pointer[0]).abs() > 0.005 || (ny - self.last_pointer[1]).abs() > 0.005 {
            self.idle_timer = 0.0;
            self.last_pointer = [nx, ny];
        }
        self.look_target = [nx, ny];
        self.cursor_ndc = [ndc_x.clamp(-1.0, 1.0), ndc_y.clamp(-1.0, 1.0)];
    }

    /// タッチデバイスでのタップ位置に応じた一時的な注視リアクションを発火する
    pub fn trigger_tap(&mut self, nx: f32, ny: f32) {
        if self.reduced_motion {
            return;
        }
        self.idle_timer = 0.0;
        self.look_target = [nx.clamp(-1.0, 1.0), ny.clamp(-1.0, 1.0)];
        self.tap_look_timer = 1.2;
        if !self.is_blinking {
            self.is_blinking = true;
            self.blink_elapsed = 0.0;
        }
    }

    /// SNS アイコンへのホバー状態を設定する（0: 解除, 1: GitHub, 2: X, 3: Misskey）
    pub fn set_hover(&mut self, target_id: i32, look_target: Option<[f32; 2]>) {
        self.hover_target = target_id;
        if target_id > 0 {
            self.idle_timer = 0.0;
            self.render_hover_target = target_id;
            self.hover_look_target =
                look_target.map(|v| [v[0].clamp(-1.0, 1.0), v[1].clamp(-1.0, 1.0)]);
            if target_id == 2 && !self.reduced_motion {
                self.hover_lock_timer = 0.28;
            }
        } else {
            self.hover_look_target = None;
            self.hover_lock_timer = 0.0;
        }
    }

    /// 1 フレーム分の時間経過（秒）を反映して状態を更新する
    pub fn update(&mut self, raw_dt: f32) {
        let dt = raw_dt.clamp(0.0, 0.1);
        self.elapsed += dt;

        if self.reduced_motion {
            self.phase = EyePhase::Interactive;
            self.title_progress = 1.0;
            self.entry_progress = 1.0;
            self.look_current = [0.0, 0.0];
            self.drowsy = 0.0;
            self.drowsy_lid = 0.0;
            self.is_blinking = false;
            self.blink_elapsed = 0.0;
            self.update_hover_progress(dt);
            return;
        }

        // タイトル登場（0ms..500ms, Cubic Ease-Out）
        let t_title = (self.elapsed / TITLE_DURATION_SEC).clamp(0.0, 1.0);
        self.title_progress = 1.0 - (1.0 - t_title).powi(3);

        // 単眼の初期表示シーケンス（待機 -> 厳密線形移動 -> インタラクティブ）
        match self.phase {
            EyePhase::WaitingEntry => {
                self.entry_progress = 0.0;
                if self.elapsed >= ENTRY_DELAY_SEC {
                    self.phase = EyePhase::Entering;
                }
            }
            EyePhase::Entering => {
                let progress =
                    ((self.elapsed - ENTRY_DELAY_SEC) / ENTRY_DURATION_SEC).clamp(0.0, 1.0);
                self.entry_progress = progress;
                if progress >= 1.0 {
                    self.phase = EyePhase::Interactive;
                    self.entry_progress = 1.0;
                }
            }
            EyePhase::Interactive => {
                self.entry_progress = 1.0;
            }
        }

        // 放置うとうと状態（Interactive かつ非ホバーで 8 秒放置）
        self.update_drowsy(dt);

        // 視線追従（滑らかな指数減衰補間）
        let desired_look = self.compute_desired_look(dt);
        let follow_speed = if self.hover_lock_timer > 0.0 {
            22.0
        } else if self.drowsy > 0.3 {
            3.5
        } else {
            10.5
        };
        let alpha = 1.0 - (-follow_speed * dt).exp();
        self.look_current[0] += (desired_look[0] - self.look_current[0]) * alpha;
        self.look_current[1] += (desired_look[1] - self.look_current[1]) * alpha;

        self.update_hover_progress(dt);
        self.update_blink(dt);
    }

    /// 現在の状態からシェーダー用 Uniform 一式を生成する
    pub fn uniforms(&self) -> RenderUniforms {
        let (time, stepped_time) = if self.reduced_motion {
            (0.0, 0.0)
        } else {
            (
                self.elapsed,
                (self.elapsed * STEPPED_FPS).floor() / STEPPED_FPS,
            )
        };

        let blink = if self.is_blinking && !self.reduced_motion {
            let t = (self.blink_elapsed / 0.16).clamp(0.0, 1.0);
            if t < 0.45 {
                (t / 0.45).clamp(0.0, 1.0)
            } else {
                (1.0 - (t - 0.45) / 0.55).clamp(0.0, 1.0)
            }
        } else {
            0.0
        };

        RenderUniforms {
            resolution: self.resolution,
            time,
            stepped_time,
            title_progress: self.title_progress,
            entry_progress: self.entry_progress,
            eye_offset: self.eye_offset,
            look_dir: self.look_current,
            cursor_ndc: self.cursor_ndc,
            hover_target: self.render_hover_target,
            hover_progress: self.hover_progress,
            blink,
            drowsy: self.drowsy,
            drowsy_lid: self.drowsy_lid,
        }
    }

    fn update_drowsy(&mut self, dt: f32) {
        if self.phase != EyePhase::Interactive || self.hover_target > 0 {
            self.idle_timer = 0.0;
        } else {
            self.idle_timer += dt;
        }

        if self.idle_timer >= DROWSY_DELAY_SEC {
            self.drowsy = (self.drowsy + dt * 0.45).min(1.0);
            let cycle = ((self.idle_timer - DROWSY_DELAY_SEC) / 4.2).fract();
            // ゆっくり閉じて一瞬ハッと開く船漕ぎカーブ
            let raw_lid = if cycle < 0.68 {
                let t = cycle / 0.68;
                0.42 + 0.48 * (t * t)
            } else if cycle < 0.80 {
                let t = (cycle - 0.68) / 0.12;
                0.90 - 0.56 * t
            } else {
                let t = (cycle - 0.80) / 0.20;
                0.34 + 0.08 * t
            };
            self.drowsy_lid = raw_lid * self.drowsy;

            let nod_y = -0.055 * (self.drowsy_lid - 0.35).max(0.0) * self.drowsy;
            let sway_x = (self.elapsed * 0.9).sin() * 0.014 * self.drowsy;
            self.eye_offset = [sway_x, nod_y];
        } else {
            self.drowsy = (self.drowsy - dt * 5.0).max(0.0);
            self.drowsy_lid *= self.drowsy;
            let rec = 1.0 - (-8.0 * dt).exp();
            self.eye_offset[0] += (0.0 - self.eye_offset[0]) * rec;
            self.eye_offset[1] += (0.0 - self.eye_offset[1]) * rec;
        }
    }

    fn compute_desired_look(&mut self, dt: f32) -> [f32; 2] {
        if self.phase != EyePhase::Interactive {
            return [0.0, 0.0];
        }

        if self.drowsy > 0.35 {
            let drift_x = (self.elapsed * 0.45).sin() * 0.14;
            let drift_y = -0.25 - 0.15 * self.drowsy_lid;
            return [drift_x, drift_y];
        }

        if self.hover_lock_timer > 0.0 {
            self.hover_lock_timer = (self.hover_lock_timer - dt).max(0.0);
            if let Some(target) = self.hover_look_target {
                let overshoot = 1.0 + 0.22 * (self.hover_lock_timer / 0.28);
                return [
                    (target[0] * overshoot).clamp(-1.0, 1.0),
                    (target[1] * overshoot).clamp(-1.0, 1.0),
                ];
            }
        }

        if self.is_coarse_pointer {
            if self.tap_look_timer > 0.0 {
                self.tap_look_timer = (self.tap_look_timer - dt).max(0.0);
                return self.look_target;
            }
            let idle_x = (self.elapsed * 0.55).sin() * 0.38;
            let idle_y = (self.elapsed * 0.37).cos() * 0.16 + 0.08;
            return [idle_x, idle_y];
        }

        if let Some(target) = self.hover_look_target {
            if self.hover_target == 2 {
                return target;
            }
        }

        self.look_target
    }

    fn update_hover_progress(&mut self, dt: f32) {
        let target_progress = if self.hover_target > 0 { 1.0 } else { 0.0 };
        if self.reduced_motion {
            self.hover_progress = target_progress;
            if self.hover_target == 0 {
                self.render_hover_target = 0;
            }
            return;
        }

        let speed = 14.0;
        let alpha = 1.0 - (-speed * dt).exp();
        self.hover_progress += (target_progress - self.hover_progress) * alpha;

        if self.hover_target == 0 && self.hover_progress < 0.02 {
            self.hover_progress = 0.0;
            self.render_hover_target = 0;
        }
    }

    fn update_blink(&mut self, dt: f32) {
        if self.phase != EyePhase::Interactive {
            return;
        }
        if self.drowsy > 0.5 {
            self.is_blinking = false;
            self.blink_elapsed = 0.0;
            return;
        }

        if self.is_blinking {
            self.blink_elapsed += dt;
            if self.blink_elapsed >= 0.16 {
                self.is_blinking = false;
                self.blink_elapsed = 0.0;
                self.blink_timer = 0.0;
                self.next_blink_interval = self.random_blink_interval();
            }
        } else {
            self.blink_timer += dt;
            if self.blink_timer >= self.next_blink_interval {
                self.is_blinking = true;
                self.blink_elapsed = 0.0;
            }
        }
    }

    fn random_blink_interval(&mut self) -> f32 {
        let mut x = self.rng_state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng_state = x;
        let norm = (x & 0xFFFF) as f32 / 65535.0;
        3.0 + norm * 4.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_linear_entry_sequence() {
        let mut state = EyeState::new(false, false);
        assert_eq!(state.phase(), EyePhase::WaitingEntry);
        assert_eq!(state.uniforms().entry_progress, 0.0);

        for _ in 0..5 {
            state.update(0.1);
        }
        assert_eq!(state.phase(), EyePhase::WaitingEntry);
        assert!((state.uniforms().title_progress - 1.0).abs() < 1e-4);

        for _ in 0..2 {
            state.update(0.1);
        }
        assert_eq!(state.phase(), EyePhase::Entering);

        state.update(0.05);
        for _ in 0..2 {
            state.update(0.1);
        }
        assert!((state.uniforms().entry_progress - 0.5).abs() < 1e-4);

        for _ in 0..3 {
            state.update(0.1);
        }
        assert_eq!(state.phase(), EyePhase::Interactive);
        assert!((state.uniforms().entry_progress - 1.0).abs() < 1e-4);
    }

    #[test]
    fn test_reduced_motion_skips_animations() {
        let mut state = EyeState::new(true, false);
        assert_eq!(state.phase(), EyePhase::Interactive);
        assert!((state.uniforms().title_progress - 1.0).abs() < 1e-4);
        assert!((state.uniforms().entry_progress - 1.0).abs() < 1e-4);

        state.set_pointer(0.9, -0.8, 0.9, -0.8);
        state.update(0.5);
        assert_eq!(state.uniforms().look_dir, [0.0, 0.0]);
        assert_eq!(state.uniforms().time, 0.0);
        assert_eq!(state.uniforms().stepped_time, 0.0);
        assert_eq!(state.uniforms().blink, 0.0);
    }

    #[test]
    fn test_hover_transition_and_reset() {
        let mut state = EyeState::new(false, false);
        for _ in 0..14 {
            state.update(0.1);
        }
        assert_eq!(state.phase(), EyePhase::Interactive);

        state.set_hover(1, Some([-0.5, 0.4]));
        for _ in 0..6 {
            state.update(0.05);
        }
        let u = state.uniforms();
        assert_eq!(u.hover_target, 1);
        assert!(u.hover_progress > 0.8);

        state.set_hover(0, None);
        for _ in 0..10 {
            state.update(0.05);
        }
        assert_eq!(state.uniforms().hover_target, 0);
        assert_eq!(state.uniforms().hover_progress, 0.0);
    }

    #[test]
    fn test_drowsy_after_idle_and_wakeup() {
        let mut state = EyeState::new(false, false);
        // 初期出現 (1.25s) + 放置 (8.0s+)
        for _ in 0..115 {
            state.update(0.1);
        }
        let u = state.uniforms();
        assert!(u.drowsy > 0.5, "drowsy={}", u.drowsy);
        assert!(u.drowsy_lid > 0.2, "drowsy_lid={}", u.drowsy_lid);

        // カーソル操作で素早く目覚めること
        state.set_pointer(0.5, 0.4, 0.5, 0.4);
        for _ in 0..6 {
            state.update(0.05);
        }
        let u_awake = state.uniforms();
        assert!(u_awake.drowsy < 0.05, "drowsy_awake={}", u_awake.drowsy);
        assert!(u_awake.drowsy_lid < 0.05);
    }
}
