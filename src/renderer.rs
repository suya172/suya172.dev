//! WebGL2 コンテキスト、宇宙背景＋単眼シェーダー、および @suya172 タイトルシェーダーの描画モジュール。

use glow::HasContext;
use web_sys::WebGl2RenderingContext;

use crate::state::RenderUniforms;

const EYE_VERT_SRC: &str = include_str!("../shaders/eye.vert");
const EYE_FRAG_SRC: &str = include_str!("../shaders/eye.frag");
const TITLE_VERT_SRC: &str = include_str!("../shaders/title.vert");
const TITLE_FRAG_SRC: &str = include_str!("../shaders/title.frag");

/// タイトルシェーダーの描画先ビューポート（WebGL 原点＝左下）
#[derive(Debug, Clone, Copy)]
pub struct TitleViewport {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// WebGL2 で宇宙背景＋巨大単眼および @suya172 タイトルを描画するレンダラー
pub struct EyeRenderer {
    gl: glow::Context,
    vao: glow::VertexArray,
    eye_program: glow::Program,
    u_resolution: Option<glow::UniformLocation>,
    u_time: Option<glow::UniformLocation>,
    u_stepped_time: Option<glow::UniformLocation>,
    u_entry_progress: Option<glow::UniformLocation>,
    u_eye_offset: Option<glow::UniformLocation>,
    u_look_dir: Option<glow::UniformLocation>,
    u_hover_target: Option<glow::UniformLocation>,
    u_hover_progress: Option<glow::UniformLocation>,
    u_blink: Option<glow::UniformLocation>,
    u_drowsy: Option<glow::UniformLocation>,
    u_drowsy_lid: Option<glow::UniformLocation>,
    u_sleep: Option<glow::UniformLocation>,
    u_happy: Option<glow::UniformLocation>,
    u_pupil_shake: Option<glow::UniformLocation>,
    u_shake_energy: Option<glow::UniformLocation>,
    title_program: glow::Program,
    title_tex: glow::Texture,
    title_tex_size: [f32; 2],
    title_char_count: f32,
    title_text_x: [f32; 2],
    u_title_tex: Option<glow::UniformLocation>,
    u_title_tex_size: Option<glow::UniformLocation>,
    u_title_char_count: Option<glow::UniformLocation>,
    u_title_text_x: Option<glow::UniformLocation>,
    u_title_time: Option<glow::UniformLocation>,
    u_title_stepped_time: Option<glow::UniformLocation>,
    u_title_progress: Option<glow::UniformLocation>,
    u_title_cursor_ndc: Option<glow::UniformLocation>,
    u_title_hover_progress: Option<glow::UniformLocation>,
}

impl EyeRenderer {
    /// WebGL2 コンテキストとタイトル用 RGBA テクスチャを受け取りレンダラーを初期化する
    pub fn new(
        webgl2: WebGl2RenderingContext,
        title_rgba: &[u8],
        title_w: u32,
        title_h: u32,
        title_char_count: u32,
        title_text_x_min: f32,
        title_text_x_max: f32,
    ) -> Result<Self, String> {
        let expected_len = (title_w as usize)
            .checked_mul(title_h as usize)
            .and_then(|n| n.checked_mul(4))
            .ok_or_else(|| "タイトルテクスチャサイズがオーバーフローしました".to_string())?;
        if title_rgba.len() < expected_len || title_w == 0 || title_h == 0 {
            return Err("タイトルテクスチャデータが不正です".to_string());
        }

        let gl = glow::Context::from_webgl2_context(webgl2);

        unsafe {
            let eye_vert = compile_shader(&gl, glow::VERTEX_SHADER, EYE_VERT_SRC)?;
            let eye_frag = compile_shader(&gl, glow::FRAGMENT_SHADER, EYE_FRAG_SRC)?;
            let eye_program = link_program(&gl, eye_vert, eye_frag)?;
            gl.delete_shader(eye_vert);
            gl.delete_shader(eye_frag);

            let title_vert = compile_shader(&gl, glow::VERTEX_SHADER, TITLE_VERT_SRC)?;
            let title_frag = compile_shader(&gl, glow::FRAGMENT_SHADER, TITLE_FRAG_SRC)?;
            let title_program = link_program(&gl, title_vert, title_frag)?;
            gl.delete_shader(title_vert);
            gl.delete_shader(title_frag);

            let vao = gl
                .create_vertex_array()
                .map_err(|e| format!("VAO の作成に失敗しました: {e}"))?;

            let title_tex = gl
                .create_texture()
                .map_err(|e| format!("タイトルテクスチャの作成に失敗しました: {e}"))?;
            gl.bind_texture(glow::TEXTURE_2D, Some(title_tex));
            gl.tex_parameter_i32(
                glow::TEXTURE_2D,
                glow::TEXTURE_MIN_FILTER,
                glow::LINEAR as i32,
            );
            gl.tex_parameter_i32(
                glow::TEXTURE_2D,
                glow::TEXTURE_MAG_FILTER,
                glow::LINEAR as i32,
            );
            gl.tex_parameter_i32(
                glow::TEXTURE_2D,
                glow::TEXTURE_WRAP_S,
                glow::CLAMP_TO_EDGE as i32,
            );
            gl.tex_parameter_i32(
                glow::TEXTURE_2D,
                glow::TEXTURE_WRAP_T,
                glow::CLAMP_TO_EDGE as i32,
            );
            gl.tex_image_2d(
                glow::TEXTURE_2D,
                0,
                glow::RGBA8 as i32,
                title_w as i32,
                title_h as i32,
                0,
                glow::RGBA,
                glow::UNSIGNED_BYTE,
                glow::PixelUnpackData::Slice(Some(&title_rgba[..expected_len])),
            );
            gl.bind_texture(glow::TEXTURE_2D, None);

            gl.enable(glow::BLEND);
            gl.blend_func(glow::ONE, glow::ONE_MINUS_SRC_ALPHA);
            gl.clear_color(0.027, 0.043, 0.094, 1.0);

            Ok(Self {
                u_resolution: gl.get_uniform_location(eye_program, "u_resolution"),
                u_time: gl.get_uniform_location(eye_program, "u_time"),
                u_stepped_time: gl.get_uniform_location(eye_program, "u_stepped_time"),
                u_entry_progress: gl.get_uniform_location(eye_program, "u_entry_progress"),
                u_eye_offset: gl.get_uniform_location(eye_program, "u_eye_offset"),
                u_look_dir: gl.get_uniform_location(eye_program, "u_look_dir"),
                u_hover_target: gl.get_uniform_location(eye_program, "u_hover_target"),
                u_hover_progress: gl.get_uniform_location(eye_program, "u_hover_progress"),
                u_blink: gl.get_uniform_location(eye_program, "u_blink"),
                u_drowsy: gl.get_uniform_location(eye_program, "u_drowsy"),
                u_drowsy_lid: gl.get_uniform_location(eye_program, "u_drowsy_lid"),
                u_sleep: gl.get_uniform_location(eye_program, "u_sleep"),
                u_happy: gl.get_uniform_location(eye_program, "u_happy"),
                u_pupil_shake: gl.get_uniform_location(eye_program, "u_pupil_shake"),
                u_shake_energy: gl.get_uniform_location(eye_program, "u_shake_energy"),
                u_title_tex: gl.get_uniform_location(title_program, "u_tex"),
                u_title_tex_size: gl.get_uniform_location(title_program, "u_tex_size"),
                u_title_char_count: gl.get_uniform_location(title_program, "u_char_count"),
                u_title_text_x: gl.get_uniform_location(title_program, "u_text_x"),
                u_title_time: gl.get_uniform_location(title_program, "u_time"),
                u_title_stepped_time: gl.get_uniform_location(title_program, "u_stepped_time"),
                u_title_progress: gl.get_uniform_location(title_program, "u_title_progress"),
                u_title_cursor_ndc: gl.get_uniform_location(title_program, "u_cursor_ndc"),
                u_title_hover_progress: gl.get_uniform_location(title_program, "u_hover_progress"),
                gl,
                vao,
                eye_program,
                title_program,
                title_tex,
                title_tex_size: [title_w as f32, title_h as f32],
                title_char_count: (title_char_count.max(1)) as f32,
                title_text_x: [
                    title_text_x_min.clamp(0.0, 1.0),
                    title_text_x_max.clamp(0.0, 1.0),
                ],
            })
        }
    }

    /// ビューポート解像度を更新する
    pub fn resize(&self, width: i32, height: i32) {
        unsafe {
            self.gl.viewport(0, 0, width.max(1), height.max(1));
        }
    }

    /// 宇宙背景＋巨大単眼および @suya172 タイトルを描画する
    pub fn render(&self, u: &RenderUniforms, title_vp: TitleViewport) {
        let full_w = u.resolution[0] as i32;
        let full_h = u.resolution[1] as i32;

        unsafe {
            self.gl.bind_vertex_array(Some(self.vao));

            // 1. 全画面パス: 宇宙ノイズ背景 + 巨大単眼
            self.gl.viewport(0, 0, full_w.max(1), full_h.max(1));
            self.gl.clear(glow::COLOR_BUFFER_BIT);
            self.gl.use_program(Some(self.eye_program));

            if let Some(loc) = &self.u_resolution {
                self.gl
                    .uniform_2_f32(Some(loc), u.resolution[0], u.resolution[1]);
            }
            if let Some(loc) = &self.u_time {
                self.gl.uniform_1_f32(Some(loc), u.time);
            }
            if let Some(loc) = &self.u_stepped_time {
                self.gl.uniform_1_f32(Some(loc), u.stepped_time);
            }
            if let Some(loc) = &self.u_entry_progress {
                self.gl.uniform_1_f32(Some(loc), u.entry_progress);
            }
            if let Some(loc) = &self.u_eye_offset {
                self.gl
                    .uniform_2_f32(Some(loc), u.eye_offset[0], u.eye_offset[1]);
            }
            if let Some(loc) = &self.u_look_dir {
                self.gl
                    .uniform_2_f32(Some(loc), u.look_dir[0], u.look_dir[1]);
            }
            if let Some(loc) = &self.u_hover_target {
                self.gl.uniform_1_i32(Some(loc), u.hover_target);
            }
            if let Some(loc) = &self.u_hover_progress {
                self.gl.uniform_1_f32(Some(loc), u.hover_progress);
            }
            if let Some(loc) = &self.u_blink {
                self.gl.uniform_1_f32(Some(loc), u.blink);
            }
            if let Some(loc) = &self.u_drowsy {
                self.gl.uniform_1_f32(Some(loc), u.drowsy);
            }
            if let Some(loc) = &self.u_drowsy_lid {
                self.gl.uniform_1_f32(Some(loc), u.drowsy_lid);
            }
            if let Some(loc) = &self.u_sleep {
                self.gl.uniform_1_f32(Some(loc), u.sleep);
            }
            if let Some(loc) = &self.u_happy {
                self.gl.uniform_1_f32(Some(loc), u.happy);
            }
            if let Some(loc) = &self.u_pupil_shake {
                self.gl
                    .uniform_2_f32(Some(loc), u.pupil_shake[0], u.pupil_shake[1]);
            }
            if let Some(loc) = &self.u_shake_energy {
                self.gl.uniform_1_f32(Some(loc), u.shake_energy);
            }

            self.gl.draw_arrays(glow::TRIANGLES, 0, 3);

            // 2. タイトルシェーダーパス: @suya172 領域に専用シェーダーを重ね描画
            if title_vp.width > 0 && title_vp.height > 0 {
                self.gl
                    .viewport(title_vp.x, title_vp.y, title_vp.width, title_vp.height);
                self.gl.use_program(Some(self.title_program));
                self.gl.active_texture(glow::TEXTURE0);
                self.gl.bind_texture(glow::TEXTURE_2D, Some(self.title_tex));

                if let Some(loc) = &self.u_title_tex {
                    self.gl.uniform_1_i32(Some(loc), 0);
                }
                if let Some(loc) = &self.u_title_tex_size {
                    self.gl.uniform_2_f32(
                        Some(loc),
                        self.title_tex_size[0],
                        self.title_tex_size[1],
                    );
                }
                if let Some(loc) = &self.u_title_char_count {
                    self.gl.uniform_1_f32(Some(loc), self.title_char_count);
                }
                if let Some(loc) = &self.u_title_text_x {
                    self.gl
                        .uniform_2_f32(Some(loc), self.title_text_x[0], self.title_text_x[1]);
                }
                if let Some(loc) = &self.u_title_time {
                    self.gl.uniform_1_f32(Some(loc), u.time);
                }
                if let Some(loc) = &self.u_title_stepped_time {
                    self.gl.uniform_1_f32(Some(loc), u.stepped_time);
                }
                if let Some(loc) = &self.u_title_progress {
                    self.gl.uniform_1_f32(Some(loc), u.title_progress);
                }
                if let Some(loc) = &self.u_title_cursor_ndc {
                    self.gl
                        .uniform_2_f32(Some(loc), u.cursor_ndc[0], u.cursor_ndc[1]);
                }
                if let Some(loc) = &self.u_title_hover_progress {
                    self.gl.uniform_1_f32(Some(loc), u.hover_progress);
                }

                self.gl.draw_arrays(glow::TRIANGLES, 0, 3);
                self.gl.bind_texture(glow::TEXTURE_2D, None);
            }

            self.gl.bind_vertex_array(None);
        }
    }
}

impl Drop for EyeRenderer {
    fn drop(&mut self) {
        unsafe {
            self.gl.delete_texture(self.title_tex);
            self.gl.delete_vertex_array(self.vao);
            self.gl.delete_program(self.eye_program);
            self.gl.delete_program(self.title_program);
        }
    }
}

unsafe fn compile_shader(
    gl: &glow::Context,
    shader_type: u32,
    source: &str,
) -> Result<glow::Shader, String> {
    let shader = gl
        .create_shader(shader_type)
        .map_err(|e| format!("シェーダーオブジェクトの作成に失敗しました: {e}"))?;
    gl.shader_source(shader, source);
    gl.compile_shader(shader);

    if gl.get_shader_compile_status(shader) {
        Ok(shader)
    } else {
        let log = gl.get_shader_info_log(shader);
        gl.delete_shader(shader);
        Err(format!("シェーダーのコンパイルに失敗しました: {log}"))
    }
}

unsafe fn link_program(
    gl: &glow::Context,
    vert: glow::Shader,
    frag: glow::Shader,
) -> Result<glow::Program, String> {
    let program = gl
        .create_program()
        .map_err(|e| format!("シェーダープログラムの作成に失敗しました: {e}"))?;
    gl.attach_shader(program, vert);
    gl.attach_shader(program, frag);
    gl.link_program(program);

    if gl.get_program_link_status(program) {
        Ok(program)
    } else {
        let log = gl.get_program_info_log(program);
        gl.delete_program(program);
        Err(format!("シェーダープログラムのリンクに失敗しました: {log}"))
    }
}
