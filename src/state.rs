//! 単眼とタイトルシェーダーの状態機械・物理補間・コマ落としタイマーを管理するモジュール。

#![cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]

/// タイトル一文字ずつ登場の所要時間（秒）
pub const TITLE_DURATION_SEC: f32 = 0.72;
/// ユーザー名と SNS アイコンの順次登場が終わるまでの待機時間（秒）
pub const ENTRY_DELAY_SEC: f32 = 0.85;
/// 単眼が画面下端外から定位置へイージング移動する所要時間（秒）
pub const ENTRY_DURATION_SEC: f32 = 0.70;
/// 瞬き 1 回あたりの所要時間（秒）
pub const BLINK_DURATION_SEC: f32 = 0.19;
/// 無操作放置でうとうと状態へ移行するまでの時間（秒）
pub const DROWSY_DELAY_SEC: f32 = 8.0;
/// うとうと船漕ぎ 1 ループあたりの時間（秒）
pub const DROWSY_CYCLE_SEC: f32 = 4.2;
/// うとうと状態から本格熟睡へ移行するまでのループ数
pub const DEEP_SLEEP_LOOPS: f32 = 5.0;
/// 無操作放置で本格熟睡状態へ移行するまでの合計時間（秒）
pub const DEEP_SLEEP_DELAY_SEC: f32 = DROWSY_DELAY_SEC + DROWSY_CYCLE_SEC * DEEP_SLEEP_LOOPS;
/// なで動作開始から喜び始めるまでのラグ（秒）
pub const PET_START_LAG_SEC: f32 = 0.55;
/// ホバー演出用のコマ落としフレームレート（15fps）
pub const STEPPED_FPS: f32 = 15.0;

/// 減速感のある Ease-Out Cubic イージング（0.0..=1.0 -> 0.0..=1.0）
fn ease_out_cubic(t: f32) -> f32 {
    let x = t.clamp(0.0, 1.0);
    1.0 - (1.0 - x).powi(3)
}

/// 単眼の初期表示・インタラクション状態
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EyePhase {
    /// UI フェードイン待機中（0ms 〜 650ms）
    WaitingEntry,
    /// 画面下部から定位置へのイージング移動中（650ms 〜 1350ms）
    Entering,
    /// インタラクティブ待機中（1350ms 以降）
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
    pub sleep: f32,
    pub happy: f32,
    pub pupil_shake: [f32; 2],
    pub shake_energy: f32,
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
    sleep: f32,
    pet_charge: f32,
    happy: f32,
    pet_sway: f32,
    pet_hold_timer: f32,
    pet_active_timer: f32,
    tap_look_timer: f32,
    blink_timer: f32,
    next_blink_interval: f32,
    blink_elapsed: f32,
    is_blinking: bool,
    shake_pos: [f32; 2],
    shake_vel: [f32; 2],
    shake_energy: f32,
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
            sleep: 0.0,
            pet_charge: 0.0,
            happy: 0.0,
            pet_sway: 0.0,
            pet_hold_timer: 0.0,
            pet_active_timer: 0.0,
            tap_look_timer: 0.0,
            blink_timer: 0.0,
            next_blink_interval: 4.2,
            blink_elapsed: 0.0,
            is_blinking: false,
            shake_pos: [0.0, 0.0],
            shake_vel: [0.0, 0.0],
            shake_energy: 0.0,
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

    /// SNS アイコンへのホバー状態を設定する
    /// （0: 解除, 1: sparkle, 2: lockon, 3: star, 4: heart, 5: spiral, 6: music, 7: question）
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

    /// 端末シェイク等の外部インパルスを受け取り、瞳孔の減衰振動を発火する
    pub fn trigger_shake(&mut self, intensity: f32, dir_x: f32, dir_y: f32) {
        if self.reduced_motion {
            return;
        }
        let power = intensity.clamp(0.0, 1.0);
        if power <= 0.01 {
            return;
        }

        // シェイクでうとうと状態から目覚めさせる
        self.idle_timer = 0.0;

        let len = (dir_x * dir_x + dir_y * dir_y).sqrt();
        let (dx, dy) = if len > 1e-4 {
            (dir_x / len, dir_y / len)
        } else {
            (0.92, 0.39)
        };

        self.shake_vel[0] = (self.shake_vel[0] + dx * power * 18.0).clamp(-28.0, 28.0);
        self.shake_vel[1] = (self.shake_vel[1] + dy * power * 18.0).clamp(-28.0, 28.0);
        self.shake_energy = (self.shake_energy + power * 0.85).min(1.0);
    }

    /// 目玉をなでる（こする）操作を受け取り、喜び状態と揺れを加算する
    pub fn add_pet_rub(&mut self, rub_distance: f32, dir_x: f32) {
        if self.reduced_motion || self.phase != EyePhase::Interactive {
            return;
        }
        let dist = rub_distance.clamp(0.0, 0.25);
        if dist <= 0.001 {
            return;
        }

        // なでるとうとうと・熟睡から即座に起床する（喜び反応にはラグを設ける）
        self.idle_timer = 0.0;
        self.pet_hold_timer = 0.45;
        self.pet_sway = (self.pet_sway + dir_x.clamp(-1.0, 1.0) * 0.28).clamp(-1.0, 1.0);

        if self.pet_active_timer >= PET_START_LAG_SEC {
            self.is_blinking = false;
            self.blink_elapsed = 0.0;
            self.pet_charge = (self.pet_charge + dist * 4.8).min(1.0);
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
            self.sleep = 0.0;
            self.pet_charge = 0.0;
            self.happy = 0.0;
            self.pet_sway = 0.0;
            self.pet_hold_timer = 0.0;
            self.pet_active_timer = 0.0;
            self.is_blinking = false;
            self.blink_elapsed = 0.0;
            self.shake_pos = [0.0, 0.0];
            self.shake_vel = [0.0, 0.0];
            self.shake_energy = 0.0;
            self.update_hover_progress(dt);
            return;
        }

        // タイトル登場（0ms..720ms、シェーダー側で 1 文字ずつイージング）
        self.title_progress = (self.elapsed / TITLE_DURATION_SEC).clamp(0.0, 1.0);

        // 単眼の初期表示シーケンス（待機 -> イージング移動（Ease-Out Cubic） -> インタラクティブ）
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
                self.entry_progress = ease_out_cubic(progress);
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
        // なで喜び状態（なでられると目を細めて喜ぶ）
        self.update_happy(dt);
        // ホバー種別に応じた体の動き（heart / spiral / music / question）
        self.update_hover_motion(dt);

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
        self.update_shake(dt);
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
            let t = (self.blink_elapsed / BLINK_DURATION_SEC).clamp(0.0, 1.0);
            if t < 0.36 {
                let u = t / 0.36;
                u * u * (3.0 - 2.0 * u)
            } else if t < 0.48 {
                1.0
            } else {
                let u = (t - 0.48) / 0.52;
                (1.0 - u).powi(2)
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
            sleep: self.sleep,
            happy: self.happy,
            pupil_shake: self.shake_pos,
            shake_energy: self.shake_energy,
        }
    }

    fn update_happy(&mut self, dt: f32) {
        if self.pet_hold_timer > 0.0 {
            self.pet_hold_timer = (self.pet_hold_timer - dt).max(0.0);
            self.pet_active_timer = (self.pet_active_timer + dt).min(PET_START_LAG_SEC + 1.0);
        } else {
            self.pet_charge = (self.pet_charge - dt * 0.85).max(0.0);
            self.pet_active_timer = (self.pet_active_timer - dt * 2.2).max(0.0);
        }

        let speed = if self.pet_charge > self.happy {
            11.0
        } else {
            4.5
        };
        let alpha = 1.0 - (-speed * dt).exp();
        self.happy += (self.pet_charge - self.happy) * alpha;
        if self.happy < 0.002 && self.pet_charge <= 0.0 {
            self.happy = 0.0;
        }

        self.pet_sway *= (-5.5 * dt).exp();
        if self.pet_sway.abs() < 0.001 {
            self.pet_sway = 0.0;
        }

        if self.happy > 0.005 {
            let happy_x = self.pet_sway * 0.032 + (self.elapsed * 5.2).sin() * 0.014 * self.happy;
            let happy_y = (self.elapsed * 10.4).sin().abs() * 0.015 * self.happy;
            self.eye_offset[0] += (happy_x - self.eye_offset[0]) * (1.0 - (-10.0 * dt).exp());
            self.eye_offset[1] += (happy_y - self.eye_offset[1]) * (1.0 - (-10.0 * dt).exp());
        }
    }

    fn update_hover_motion(&mut self, dt: f32) {
        if self.happy > 0.005 || self.drowsy > 0.01 || self.hover_progress <= 0.01 {
            return;
        }
        let hp = self.hover_progress;
        let target_offset = match self.render_hover_target {
            4 => [0.0, (self.elapsed * 7.0).sin().abs() * 0.012 * hp],
            5 => [
                (self.elapsed * 11.0).cos() * 0.016 * hp,
                (self.elapsed * 11.0).sin() * 0.010 * hp,
            ],
            6 => [
                (self.elapsed * 4.75).sin() * 0.016 * hp,
                (self.elapsed * 9.5).sin().abs() * 0.022 * hp,
            ],
            7 => [0.018 * hp, 0.014 * hp],
            _ => return,
        };
        let alpha = 1.0 - (-12.0 * dt).exp();
        self.eye_offset[0] += (target_offset[0] - self.eye_offset[0]) * alpha;
        self.eye_offset[1] += (target_offset[1] - self.eye_offset[1]) * alpha;
    }

    fn update_drowsy(&mut self, dt: f32) {
        if self.phase != EyePhase::Interactive || self.hover_target > 0 {
            self.idle_timer = 0.0;
        } else {
            self.idle_timer += dt;
        }

        if self.idle_timer >= DROWSY_DELAY_SEC {
            self.drowsy = (self.drowsy + dt * 0.45).min(1.0);
            if self.idle_timer >= DEEP_SLEEP_DELAY_SEC {
                self.sleep = (self.sleep + dt * 0.55).min(1.0);
            } else {
                self.sleep = (self.sleep - dt * 4.0).max(0.0);
            }

            let cycle = ((self.idle_timer - DROWSY_DELAY_SEC) / DROWSY_CYCLE_SEC).fract();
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
            let drowsy_only_lid = raw_lid * self.drowsy;
            self.drowsy_lid = drowsy_only_lid * (1.0 - self.sleep) + self.sleep;

            let nod_y = -0.055 * (self.drowsy_lid - 0.35).max(0.0) * self.drowsy;
            let sway_x = (self.elapsed * 0.9).sin() * 0.014 * self.drowsy;

            let sleep_breath_y = -0.068 + (self.elapsed * 1.85).sin() * 0.018;
            let sleep_sway_x = (self.elapsed * 0.55).sin() * 0.004;

            self.eye_offset = [
                sway_x * (1.0 - self.sleep) + sleep_sway_x * self.sleep,
                nod_y * (1.0 - self.sleep) + sleep_breath_y * self.sleep,
            ];
        } else {
            self.drowsy = (self.drowsy - dt * 5.0).max(0.0);
            self.sleep = (self.sleep - dt * 6.0).max(0.0);
            self.drowsy_lid *= self.drowsy.max(self.sleep);
            let rec = 1.0 - (-8.0 * dt).exp();
            self.eye_offset[0] += (0.0 - self.eye_offset[0]) * rec;
            self.eye_offset[1] += (0.0 - self.eye_offset[1]) * rec;
        }
    }

    fn compute_desired_look(&mut self, dt: f32) -> [f32; 2] {
        if self.phase != EyePhase::Interactive {
            return [0.0, 0.0];
        }

        if self.sleep > 0.3 {
            return [0.0, -0.35];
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
        if self.drowsy > 0.5 || self.sleep > 0.05 || self.happy > 0.25 {
            self.is_blinking = false;
            self.blink_elapsed = 0.0;
            return;
        }

        if self.is_blinking {
            self.blink_elapsed += dt;
            if self.blink_elapsed >= BLINK_DURATION_SEC {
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

    fn update_shake(&mut self, dt: f32) {
        if self.shake_energy <= 0.0005
            && self.shake_pos[0].abs() <= 0.0005
            && self.shake_pos[1].abs() <= 0.0005
            && self.shake_vel[0].abs() <= 0.0005
            && self.shake_vel[1].abs() <= 0.0005
        {
            self.shake_pos = [0.0, 0.0];
            self.shake_vel = [0.0, 0.0];
            self.shake_energy = 0.0;
            return;
        }

        let sub_dt = dt * 0.5;
        const STIFFNESS: f32 = 520.0;
        const DAMPING: f32 = 9.5;
        for _ in 0..2 {
            let ax = -STIFFNESS * self.shake_pos[0] - DAMPING * self.shake_vel[0];
            let ay = -STIFFNESS * self.shake_pos[1] - DAMPING * self.shake_vel[1];
            self.shake_vel[0] = (self.shake_vel[0] + ax * sub_dt).clamp(-32.0, 32.0);
            self.shake_vel[1] = (self.shake_vel[1] + ay * sub_dt).clamp(-32.0, 32.0);
            self.shake_pos[0] = (self.shake_pos[0] + self.shake_vel[0] * sub_dt).clamp(-1.0, 1.0);
            self.shake_pos[1] = (self.shake_pos[1] + self.shake_vel[1] * sub_dt).clamp(-1.0, 1.0);
        }

        self.shake_energy *= (-3.2 * dt).exp();
        if self.shake_energy < 0.002 {
            self.shake_energy = 0.0;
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
    fn test_eased_entry_sequence() {
        let mut state = EyeState::new(false, false);
        assert_eq!(state.phase(), EyePhase::WaitingEntry);
        assert_eq!(state.uniforms().entry_progress, 0.0);

        // 0.80s 時点では待機中かつタイトル登場完了（0.72s 以上）
        for _ in 0..8 {
            state.update(0.1);
        }
        assert_eq!(state.phase(), EyePhase::WaitingEntry);
        assert!((state.uniforms().title_progress - 1.0).abs() < 1e-4);

        // 0.85s を超えて進入開始し、進入の半分（0.35s 経過＝合計 1.20s）時点を確認
        for _ in 0..4 {
            state.update(0.1);
        }
        assert_eq!(state.phase(), EyePhase::Entering);
        let mid = state.uniforms().entry_progress;
        assert!(
            (mid - 0.875).abs() < 1e-3,
            "expected ease_out_cubic(0.5)=0.875, got {mid}"
        );

        // 完了時点（合計 1.60s >= 1.55s）
        for _ in 0..4 {
            state.update(0.1);
        }
        assert_eq!(state.phase(), EyePhase::Interactive);
        assert!((state.uniforms().entry_progress - 1.0).abs() < 1e-4);
    }

    #[test]
    fn test_blink_curve_reaches_peak_and_closes() {
        let mut state = EyeState::new(false, false);
        for _ in 0..16 {
            state.update(0.1);
        }
        assert_eq!(state.phase(), EyePhase::Interactive);

        state.trigger_tap(0.0, 0.0);
        // 0.08s 時点（t ≈ 0.42）で完全閉鎖ピーク（1.0）付近に達すること
        state.update(0.08);
        assert!(
            state.uniforms().blink >= 0.99,
            "blink={}",
            state.uniforms().blink
        );

        // 合計 0.22s 経過で瞬きが完了し 0.0 へ戻ること
        for _ in 0..3 {
            state.update(0.05);
        }
        assert_eq!(state.uniforms().blink, 0.0);
    }

    #[test]
    fn test_shake_damped_oscillation_and_wakeup() {
        let mut state = EyeState::new(false, false);
        // 初期出現 + 放置でうとうと状態へ
        for _ in 0..115 {
            state.update(0.1);
        }
        assert!(state.uniforms().drowsy > 0.5);

        state.trigger_shake(0.9, 1.0, 0.2);
        state.update(0.016);
        let u = state.uniforms();
        assert!(u.shake_energy > 0.5, "shake_energy={}", u.shake_energy);
        assert!(
            u.pupil_shake[0].abs() > 0.01 || u.pupil_shake[1].abs() > 0.01,
            "pupil_shake={:?}",
            u.pupil_shake
        );

        // 0.3s 後にはうとうとから目覚め、2.0s 後には減衰収束すること
        for _ in 0..15 {
            state.update(0.02);
        }
        assert!(state.uniforms().drowsy < 0.05);

        for _ in 0..100 {
            state.update(0.02);
        }
        let settled = state.uniforms();
        assert_eq!(settled.shake_energy, 0.0);
        assert!(settled.pupil_shake[0].abs() < 0.005);
        assert!(settled.pupil_shake[1].abs() < 0.005);

        // reduced_motion 時はシェイクを受け付けないこと
        let mut reduced = EyeState::new(true, false);
        reduced.trigger_shake(1.0, 1.0, 0.5);
        reduced.update(0.016);
        assert_eq!(reduced.uniforms().shake_energy, 0.0);
        assert_eq!(reduced.uniforms().pupil_shake, [0.0, 0.0]);
    }

    #[test]
    fn test_petting_makes_eye_happy_and_decays() {
        let mut state = EyeState::new(false, false);
        // 初期出現 + 放置でうとうと状態へ
        for _ in 0..120 {
            state.update(0.1);
        }
        assert!(state.uniforms().drowsy > 0.5);

        // ラグ区間（0.30s）のなでではまだ喜び始めないこと
        for i in 0..10 {
            let dir = if i % 2 == 0 { 1.0 } else { -1.0 };
            state.add_pet_rub(0.06, dir);
            state.update(0.03);
        }
        assert_eq!(state.uniforms().happy, 0.0);

        // ラグを超えて継続してなでると喜び始めること
        for i in 0..22 {
            let dir = if i % 2 == 0 { 1.0 } else { -1.0 };
            state.add_pet_rub(0.06, dir);
            state.update(0.03);
        }
        let u_happy = state.uniforms();
        assert!(u_happy.happy > 0.6, "happy={}", u_happy.happy);
        assert!(u_happy.drowsy < 0.3, "drowsy={}", u_happy.drowsy);

        // 約 2.5s 放置すると元の表情へ戻ること
        for _ in 0..50 {
            state.update(0.05);
        }
        assert!(
            state.uniforms().happy < 0.02,
            "happy_after={}",
            state.uniforms().happy
        );

        // reduced_motion 時はなで反応しないこと
        let mut reduced = EyeState::new(true, false);
        reduced.add_pet_rub(0.1, 1.0);
        reduced.update(0.03);
        assert_eq!(reduced.uniforms().happy, 0.0);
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
        for _ in 0..16 {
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

    #[test]
    fn test_deep_sleep_after_five_drowsy_loops_and_wakeup() {
        let mut state = EyeState::new(false, false);
        // 約 12s 経過時点ではうとうと 1 ループ目（本格熟睡はまだ 0）
        for _ in 0..120 {
            state.update(0.1);
        }
        let u_drowsy = state.uniforms();
        assert!(u_drowsy.drowsy > 0.5, "drowsy={}", u_drowsy.drowsy);
        assert_eq!(u_drowsy.sleep, 0.0);

        // さらに 21s（合計 33s = 5 ループ超）放置すると本格熟睡＋完全閉眼になること
        for _ in 0..210 {
            state.update(0.1);
        }
        let u_sleep = state.uniforms();
        assert!(u_sleep.sleep > 0.9, "sleep={}", u_sleep.sleep);
        assert!(
            u_sleep.drowsy_lid > 0.95,
            "drowsy_lid={}",
            u_sleep.drowsy_lid
        );

        // カーソル操作で素早く目覚めること
        state.set_pointer(0.3, 0.2, 0.3, 0.2);
        for _ in 0..10 {
            state.update(0.05);
        }
        let u_awake = state.uniforms();
        assert!(u_awake.sleep < 0.05, "sleep_awake={}", u_awake.sleep);
        assert!(u_awake.drowsy < 0.05, "drowsy_awake={}", u_awake.drowsy);
    }

    #[test]
    fn test_all_seven_reactions_supported() {
        let mut state = EyeState::new(false, false);
        for _ in 0..16 {
            state.update(0.1);
        }
        assert_eq!(state.phase(), EyePhase::Interactive);

        for id in 1..=7 {
            state.set_hover(id, Some([0.2, 0.3]));
            for _ in 0..8 {
                state.update(0.05);
            }
            let u = state.uniforms();
            assert_eq!(u.hover_target, id);
            assert!(
                u.hover_progress > 0.85,
                "id={id}, hover_progress={}",
                u.hover_progress
            );
            if id == 6 {
                assert!(
                    u.eye_offset[0].abs() > 0.0005 || u.eye_offset[1].abs() > 0.0005,
                    "music reaction should move eye_offset: {:?}",
                    u.eye_offset
                );
            }
        }

        state.set_hover(0, None);
        for _ in 0..12 {
            state.update(0.05);
        }
        let u_reset = state.uniforms();
        assert_eq!(u_reset.hover_target, 0);
        assert_eq!(u_reset.hover_progress, 0.0);
    }
}
