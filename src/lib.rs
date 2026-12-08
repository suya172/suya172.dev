//! WASM エントリポイントおよび DOM イベント・アニメーションループ制御。

#[cfg(target_arch = "wasm32")]
mod renderer;
mod state;

#[cfg(target_arch = "wasm32")]
mod wasm_app {
    use std::cell::RefCell;
    use std::rc::Rc;

    use wasm_bindgen::prelude::*;
    use wasm_bindgen::JsCast;
    use web_sys::{
        Document, Element, Event, HtmlCanvasElement, MouseEvent, Performance, PointerEvent,
        WebGl2RenderingContext, Window,
    };

    use crate::renderer::{EyeRenderer, TitleViewport};
    use crate::state::EyeState;

    struct AppContext {
        state: EyeState,
        renderer: EyeRenderer,
        canvas: HtmlCanvasElement,
        window: Window,
        performance: Performance,
        title_element: Option<Element>,
        title_aspect: f64,
        dpr: f64,
        last_time_ms: f64,
        context_lost: bool,
        is_paused: bool,
        raf_id: Option<i32>,
        is_petting: bool,
        last_pet_client: Option<[f64; 2]>,
    }

    type RafCallback = Rc<RefCell<Option<Closure<dyn FnMut()>>>>;

    thread_local! {
        static ACTIVE_CTX: RefCell<Option<Rc<RefCell<AppContext>>>> = const { RefCell::new(None) };
        static ACTIVE_RAF: RefCell<Option<RafCallback>> = const { RefCell::new(None) };
    }

    impl AppContext {
        fn sync_canvas_size(&mut self) {
            let rect = self.canvas.get_bounding_client_rect();
            let width = if rect.width() >= 1.0 {
                rect.width()
            } else {
                (self.canvas.client_width() as f64).max(1.0)
            };
            let height = if rect.height() >= 1.0 {
                rect.height()
            } else {
                (self.canvas.client_height() as f64).max(1.0)
            };
            self.dpr = self.window.device_pixel_ratio().clamp(1.0, 2.0);

            let pixel_w = (width * self.dpr).round().max(1.0) as u32;
            let pixel_h = (height * self.dpr).round().max(1.0) as u32;

            if self.canvas.width() != pixel_w || self.canvas.height() != pixel_h {
                self.canvas.set_width(pixel_w);
                self.canvas.set_height(pixel_h);
            }

            self.renderer.resize(pixel_w as i32, pixel_h as i32);
            self.state.set_resolution(pixel_w as f32, pixel_h as f32);
        }

        fn compute_title_viewport(&self) -> TitleViewport {
            let Some(el) = &self.title_element else {
                return TitleViewport {
                    x: 0,
                    y: 0,
                    width: 0,
                    height: 0,
                };
            };

            let canvas_rect = self.canvas.get_bounding_client_rect();
            let rect = el.get_bounding_client_rect();
            if rect.bottom() <= canvas_rect.top()
                || rect.top() >= canvas_rect.bottom()
                || rect.height() <= 0.0
            {
                return TitleViewport {
                    x: 0,
                    y: 0,
                    width: 0,
                    height: 0,
                };
            }
            let canvas_h = self.canvas.height() as f64;
            let local_left = rect.left() - canvas_rect.left();
            let local_top = rect.top() - canvas_rect.top();
            let cx = (local_left + rect.width() * 0.5) * self.dpr;
            let cy_top = (local_top + rect.height() * 0.5) * self.dpr;

            // パディング込みのタイトルテクスチャ比率に合わせて描画領域を算出
            let vp_h = (rect.height() * 1.48 * self.dpr).round();
            let vp_w = (vp_h * self.title_aspect).round();
            let x = (cx - vp_w * 0.5).round() as i32;
            let y = (canvas_h - (cy_top + vp_h * 0.5)).round() as i32;

            TitleViewport {
                x,
                y,
                width: (vp_w as i32).max(0),
                height: (vp_h as i32).max(0),
            }
        }
    }

    /// 指定された `<canvas>` と `@suya172` タイトルテクスチャを初期化し、描画ループを開始する
    #[wasm_bindgen]
    pub fn start_app(
        canvas_id: &str,
        title_rgba: &[u8],
        title_w: u32,
        title_h: u32,
        title_char_count: u32,
        title_text_x_min: f32,
        title_text_x_max: f32,
    ) -> Result<(), JsValue> {
        let window = web_sys::window()
            .ok_or_else(|| JsValue::from_str("window オブジェクトを取得できませんでした"))?;
        let document = window
            .document()
            .ok_or_else(|| JsValue::from_str("document オブジェクトを取得できませんでした"))?;
        let performance = window
            .performance()
            .ok_or_else(|| JsValue::from_str("performance オブジェクトを取得できませんでした"))?;

        let canvas_el = document
            .get_element_by_id(canvas_id)
            .ok_or_else(|| JsValue::from_str("指定された canvas 要素が見つかりません"))?;
        let canvas: HtmlCanvasElement = canvas_el
            .dyn_into()
            .map_err(|_| JsValue::from_str("要素を HtmlCanvasElement に変換できませんでした"))?;

        let gl_obj = canvas
            .get_context("webgl2")?
            .ok_or_else(|| JsValue::from_str("WebGL2 コンテキストが利用できません"))?;
        let gl: WebGl2RenderingContext = gl_obj
            .dyn_into()
            .map_err(|_| JsValue::from_str("WebGl2RenderingContext への変換に失敗しました"))?;

        let renderer = EyeRenderer::new(
            gl,
            title_rgba,
            title_w,
            title_h,
            title_char_count,
            title_text_x_min,
            title_text_x_max,
        )
        .map_err(|e| JsValue::from_str(&e))?;

        let reduced_motion = matches_media(&window, "(prefers-reduced-motion: reduce)");
        let coarse_pointer = matches_media(&window, "(pointer: coarse)");
        let title_element = document.query_selector(".username").ok().flatten();

        let mut ctx = AppContext {
            state: EyeState::new(reduced_motion, coarse_pointer),
            renderer,
            canvas: canvas.clone(),
            window: window.clone(),
            performance: performance.clone(),
            title_element,
            title_aspect: (title_w as f64) / (title_h.max(1) as f64),
            dpr: 1.0,
            last_time_ms: performance.now(),
            context_lost: false,
            is_paused: false,
            raf_id: None,
            is_petting: false,
            last_pet_client: None,
        };
        ctx.sync_canvas_size();

        let ctx_rc = Rc::new(RefCell::new(ctx));
        ACTIVE_CTX.with(|slot| *slot.borrow_mut() = Some(Rc::clone(&ctx_rc)));

        bind_window_events(&window, &ctx_rc)?;
        bind_context_lost(&canvas, &document, &ctx_rc)?;
        bind_hover_targets(&document, &canvas, &ctx_rc)?;
        start_raf_loop(&window, ctx_rc)?;

        Ok(())
    }

    fn matches_media(window: &Window, query: &str) -> bool {
        window
            .match_media(query)
            .ok()
            .flatten()
            .map(|m| m.matches())
            .unwrap_or(false)
    }

    fn client_to_coords(
        canvas: &HtmlCanvasElement,
        client_x: f64,
        client_y: f64,
    ) -> ([f32; 2], [f32; 2]) {
        let rect = canvas.get_bounding_client_rect();
        let vw = rect.width().max(1.0);
        let vh = rect.height().max(1.0);
        let local_x = client_x - rect.left();
        let local_y = client_y - rect.top();

        let eye_center_x = vw * 0.5;
        let eye_center_y = vh * 0.88;
        let look_x = ((local_x - eye_center_x) / (vw * 0.5)).clamp(-1.0, 1.0) as f32;
        let look_y = ((eye_center_y - local_y) / (vh * 0.85)).clamp(-1.0, 1.0) as f32;

        let ndc_x = ((local_x / vw) * 2.0 - 1.0).clamp(-1.0, 1.0) as f32;
        let ndc_y = (1.0 - (local_y / vh) * 2.0).clamp(-1.0, 1.0) as f32;

        ([look_x, look_y], [ndc_x, ndc_y])
    }

    fn element_look_dir(canvas: &HtmlCanvasElement, el: &Element) -> [f32; 2] {
        let rect = el.get_bounding_client_rect();
        let cx = rect.left() + rect.width() * 0.5;
        let cy = rect.top() + rect.height() * 0.5;
        client_to_coords(canvas, cx, cy).0
    }

    /// シェーダーと同一のレイ-球交差判定でポインタが目玉の上にあるか判定する
    fn is_over_eye(canvas: &HtmlCanvasElement, client_x: f64, client_y: f64) -> bool {
        let rect = canvas.get_bounding_client_rect();
        let vw = rect.width().max(1.0);
        let vh = rect.height().max(1.0);
        let local_x = client_x - rect.left();
        let local_y = client_y - rect.top();
        if local_x < 0.0 || local_x > vw || local_y < 0.0 || local_y > vh {
            return false;
        }
        let aspect = vw / vh;
        let uv_x = (local_x - 0.5 * vw) / (0.5 * vh);
        let uv_y = (0.5 * vh - local_y) / (0.5 * vh);

        let r = (aspect * 0.72).clamp(0.95, 1.45);
        let hit_r = r * 1.06;
        let sc_y = -0.28 - r;

        let len = (uv_x * uv_x + uv_y * uv_y + 2.3 * 2.3).sqrt();
        let rdx = uv_x / len;
        let rdy = uv_y / len;
        let rdz = -2.3 / len;

        let ocx = 0.0;
        let ocy = -sc_y;
        let ocz = 3.2;
        let b = ocx * rdx + ocy * rdy + ocz * rdz;
        let c = ocx * ocx + ocy * ocy + ocz * ocz - hit_r * hit_r;
        b * b - c >= 0.0
    }

    fn is_in_portfolio(ev: &Event) -> bool {
        ev.target()
            .and_then(|t| t.dyn_into::<Element>().ok())
            .and_then(|el| el.closest("#portfolio").ok().flatten())
            .is_some()
    }

    fn is_in_hero_frame(ev: &Event) -> bool {
        ev.target()
            .and_then(|t| t.dyn_into::<Element>().ok())
            .and_then(|el| el.closest("#hero-frame").ok().flatten())
            .is_some()
    }

    fn bind_window_events(
        window: &Window,
        ctx_rc: &Rc<RefCell<AppContext>>,
    ) -> Result<(), JsValue> {
        {
            let ctx_move = Rc::clone(ctx_rc);
            let cb = Closure::<dyn FnMut(MouseEvent)>::wrap(Box::new(move |ev: MouseEvent| {
                if is_in_portfolio(ev.as_ref()) {
                    return;
                }
                if let Ok(mut ctx) = ctx_move.try_borrow_mut() {
                    if ctx.is_paused {
                        return;
                    }
                    let (look, ndc) =
                        client_to_coords(&ctx.canvas, ev.client_x() as f64, ev.client_y() as f64);
                    ctx.state.set_pointer(look[0], look[1], ndc[0], ndc[1]);
                }
            }));
            window.add_event_listener_with_callback("mousemove", cb.as_ref().unchecked_ref())?;
            cb.forget();
        }

        {
            let ctx_down = Rc::clone(ctx_rc);
            let cb = Closure::<dyn FnMut(PointerEvent)>::wrap(Box::new(move |ev: PointerEvent| {
                if is_in_portfolio(ev.as_ref()) {
                    return;
                }
                let cx = ev.client_x() as f64;
                let cy = ev.client_y() as f64;
                let is_mouse_left = ev.pointer_type() == "mouse" && ev.button() == 0;
                let is_touch_or_pen = ev.pointer_type() != "mouse";
                let in_frame = is_in_hero_frame(ev.as_ref());

                if let Ok(mut ctx) = ctx_down.try_borrow_mut() {
                    if ctx.is_paused {
                        return;
                    }
                    if (is_mouse_left || is_touch_or_pen) && is_over_eye(&ctx.canvas, cx, cy) {
                        ctx.is_petting = true;
                        ctx.last_pet_client = Some([cx, cy]);
                    } else if is_touch_or_pen && in_frame {
                        let (look, _) = client_to_coords(&ctx.canvas, cx, cy);
                        ctx.state.trigger_tap(look[0], look[1]);
                    }
                }
            }));
            window.add_event_listener_with_callback("pointerdown", cb.as_ref().unchecked_ref())?;
            cb.forget();
        }

        {
            let ctx_pmove = Rc::clone(ctx_rc);
            let cb = Closure::<dyn FnMut(PointerEvent)>::wrap(Box::new(move |ev: PointerEvent| {
                if is_in_portfolio(ev.as_ref()) {
                    if let Ok(mut ctx) = ctx_pmove.try_borrow_mut() {
                        ctx.is_petting = false;
                        ctx.last_pet_client = None;
                    }
                    return;
                }
                let cx = ev.client_x() as f64;
                let cy = ev.client_y() as f64;
                let is_mouse = ev.pointer_type() == "mouse";
                let left_held = (ev.buttons() & 1) != 0;

                if let Ok(mut ctx) = ctx_pmove.try_borrow_mut() {
                    if ctx.is_paused {
                        ctx.is_petting = false;
                        ctx.last_pet_client = None;
                        return;
                    }
                    if is_mouse && !left_held {
                        ctx.is_petting = false;
                        ctx.last_pet_client = None;
                        return;
                    }
                    if ctx.is_petting && is_over_eye(&ctx.canvas, cx, cy) {
                        if let Some([lx, ly]) = ctx.last_pet_client {
                            let dx = cx - lx;
                            let dy = cy - ly;
                            let dist_px = (dx * dx + dy * dy).sqrt();
                            if dist_px > 0.5 {
                                let vh = ctx.canvas.get_bounding_client_rect().height().max(1.0);
                                let rub_dist = (dist_px / vh) as f32;
                                let dir_x = (dx / dist_px) as f32;
                                ctx.state.add_pet_rub(rub_dist, dir_x);
                            }
                        }
                        ctx.last_pet_client = Some([cx, cy]);
                    } else if ctx.is_petting {
                        ctx.last_pet_client = None;
                    }
                }
            }));
            window.add_event_listener_with_callback("pointermove", cb.as_ref().unchecked_ref())?;
            cb.forget();
        }

        for end_event in ["pointerup", "pointercancel", "blur"] {
            let ctx_end = Rc::clone(ctx_rc);
            let cb = Closure::<dyn FnMut(Event)>::wrap(Box::new(move |_ev: Event| {
                if let Ok(mut ctx) = ctx_end.try_borrow_mut() {
                    ctx.is_petting = false;
                    ctx.last_pet_client = None;
                }
            }));
            window.add_event_listener_with_callback(end_event, cb.as_ref().unchecked_ref())?;
            cb.forget();
        }

        {
            let ctx_resize = Rc::clone(ctx_rc);
            let cb = Closure::<dyn FnMut(Event)>::wrap(Box::new(move |_ev: Event| {
                if let Ok(mut ctx) = ctx_resize.try_borrow_mut() {
                    ctx.sync_canvas_size();
                }
            }));
            window.add_event_listener_with_callback("resize", cb.as_ref().unchecked_ref())?;
            cb.forget();
        }

        Ok(())
    }

    fn bind_context_lost(
        canvas: &HtmlCanvasElement,
        document: &Document,
        ctx_rc: &Rc<RefCell<AppContext>>,
    ) -> Result<(), JsValue> {
        let ctx_lost = Rc::clone(ctx_rc);
        let doc_lost = document.clone();
        let cb = Closure::<dyn FnMut(Event)>::wrap(Box::new(move |ev: Event| {
            ev.prevent_default();
            if let Ok(mut ctx) = ctx_lost.try_borrow_mut() {
                ctx.context_lost = true;
            }
            if let Some(root) = doc_lost.document_element() {
                let _ = root.set_attribute("data-webgl-fallback", "true");
            }
        }));
        canvas.add_event_listener_with_callback("webglcontextlost", cb.as_ref().unchecked_ref())?;
        cb.forget();
        Ok(())
    }

    fn bind_hover_targets(
        document: &Document,
        canvas: &HtmlCanvasElement,
        ctx_rc: &Rc<RefCell<AppContext>>,
    ) -> Result<(), JsValue> {
        let nodes = document.query_selector_all("[data-hover-id]")?;
        for i in 0..nodes.length() {
            let Some(node) = nodes.item(i) else {
                continue;
            };
            let Ok(el) = node.dyn_into::<Element>() else {
                continue;
            };
            let Some(id_str) = el.get_attribute("data-hover-id") else {
                continue;
            };
            let Ok(hover_id) = id_str.parse::<i32>() else {
                continue;
            };

            for event_name in ["pointerenter", "focus"] {
                let ctx_enter = Rc::clone(ctx_rc);
                let canvas_enter = canvas.clone();
                let el_enter = el.clone();
                let cb = Closure::<dyn FnMut(Event)>::wrap(Box::new(move |_ev: Event| {
                    let dir = element_look_dir(&canvas_enter, &el_enter);
                    if let Ok(mut ctx) = ctx_enter.try_borrow_mut() {
                        ctx.state.set_hover(hover_id, Some(dir));
                    }
                }));
                el.add_event_listener_with_callback(event_name, cb.as_ref().unchecked_ref())?;
                cb.forget();
            }

            for event_name in ["pointerleave", "blur"] {
                let ctx_leave = Rc::clone(ctx_rc);
                let cb = Closure::<dyn FnMut(Event)>::wrap(Box::new(move |_ev: Event| {
                    if let Ok(mut ctx) = ctx_leave.try_borrow_mut() {
                        ctx.state.set_hover(0, None);
                    }
                }));
                el.add_event_listener_with_callback(event_name, cb.as_ref().unchecked_ref())?;
                cb.forget();
            }
        }
        Ok(())
    }

    fn start_raf_loop(window: &Window, ctx_rc: Rc<RefCell<AppContext>>) -> Result<(), JsValue> {
        let raf_cell: RafCallback = Rc::new(RefCell::new(None));
        let raf_clone = Rc::clone(&raf_cell);
        let win_loop = window.clone();
        let ctx_loop = Rc::clone(&ctx_rc);

        *raf_cell.borrow_mut() = Some(Closure::wrap(Box::new(move || {
            let mut should_continue = false;
            if let Ok(mut ctx) = ctx_loop.try_borrow_mut() {
                ctx.raf_id = None;
                if !ctx.context_lost && !ctx.is_paused {
                    let now = ctx.performance.now();
                    let dt = ((now - ctx.last_time_ms) / 1000.0) as f32;
                    ctx.last_time_ms = now;

                    ctx.state.update(dt);
                    let uniforms = ctx.state.uniforms();
                    let title_vp = ctx.compute_title_viewport();
                    ctx.renderer.render(&uniforms, title_vp);
                    should_continue = true;
                }
            }

            if should_continue {
                if let Some(cb) = raf_clone.borrow().as_ref() {
                    if let Ok(next_id) =
                        win_loop.request_animation_frame(cb.as_ref().unchecked_ref())
                    {
                        if let Ok(mut ctx) = ctx_loop.try_borrow_mut() {
                            ctx.raf_id = Some(next_id);
                        }
                    }
                }
            }
        }) as Box<dyn FnMut()>));

        ACTIVE_RAF.with(|slot| *slot.borrow_mut() = Some(Rc::clone(&raf_cell)));

        if let Some(cb) = raf_cell.borrow().as_ref() {
            let first_id = window.request_animation_frame(cb.as_ref().unchecked_ref())?;
            if let Ok(mut ctx) = ctx_rc.try_borrow_mut() {
                ctx.raf_id = Some(first_id);
            }
        }

        Ok(())
    }

    /// フレームコンテナ実寸の変化に合わせてキャンバス解像度を再同期する
    #[wasm_bindgen]
    pub fn sync_canvas_size() {
        ACTIVE_CTX.with(|slot| {
            if let Some(ctx_rc) = slot.borrow().as_ref() {
                if let Ok(mut ctx) = ctx_rc.try_borrow_mut() {
                    ctx.sync_canvas_size();
                }
            }
        });
    }

    /// ポートフォリオ領域が画面を完全に覆った際に WebGL 描画ループを一時停止・再開する
    #[wasm_bindgen]
    pub fn set_rendering_paused(paused: bool) {
        ACTIVE_CTX.with(|slot| {
            let Some(ctx_rc) = slot.borrow().as_ref().map(Rc::clone) else {
                return;
            };
            let Ok(mut ctx) = ctx_rc.try_borrow_mut() else {
                return;
            };
            if ctx.is_paused == paused {
                return;
            }
            ctx.is_paused = paused;
            if paused {
                ctx.is_petting = false;
                ctx.last_pet_client = None;
                if let Some(id) = ctx.raf_id.take() {
                    let _ = ctx.window.cancel_animation_frame(id);
                }
            } else {
                ctx.sync_canvas_size();
                ctx.last_time_ms = ctx.performance.now();
                if ctx.raf_id.is_none() && !ctx.context_lost {
                    let window = ctx.window.clone();
                    drop(ctx);
                    ACTIVE_RAF.with(|raf_slot| {
                        if let Some(raf_cell) = raf_slot.borrow().as_ref() {
                            if let Some(cb) = raf_cell.borrow().as_ref() {
                                if let Ok(next_id) =
                                    window.request_animation_frame(cb.as_ref().unchecked_ref())
                                {
                                    if let Ok(mut ctx_mut) = ctx_rc.try_borrow_mut() {
                                        ctx_mut.raf_id = Some(next_id);
                                    }
                                }
                            }
                        }
                    });
                }
            }
        });
    }

    /// モバイル端末のシェイク検知結果（強度 0..1 と方向ベクトル）を瞳孔の減衰振動へ反映する
    #[wasm_bindgen]
    pub fn trigger_shake(intensity: f32, dir_x: f32, dir_y: f32) {
        if !intensity.is_finite() || !dir_x.is_finite() || !dir_y.is_finite() {
            return;
        }
        ACTIVE_CTX.with(|slot| {
            if let Some(ctx_rc) = slot.borrow().as_ref() {
                if let Ok(mut ctx) = ctx_rc.try_borrow_mut() {
                    ctx.state.trigger_shake(intensity, dir_x, dir_y);
                }
            }
        });
    }
}

#[cfg(target_arch = "wasm32")]
pub use wasm_app::{set_rendering_paused, start_app, sync_canvas_size, trigger_shake};
