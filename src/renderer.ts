/**
 * 標準 WebGL2 API を用いた単眼シェーダーおよび `@suya172` タイトルシェーダーの描画モジュール。
 */

import eyeFragSrc from "../shaders/eye.frag?raw";
import eyeVertSrc from "../shaders/eye.vert?raw";
import titleFragSrc from "../shaders/title.frag?raw";
import titleVertSrc from "../shaders/title.vert?raw";
import type { RenderUniforms } from "./state";

/** タイトルシェーダーの描画先ビューポート（WebGL 原点＝左下） */
export interface TitleViewport {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error("シェーダーオブジェクトの作成に失敗しました");
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "unknown error";
    gl.deleteShader(shader);
    throw new Error(`シェーダーのコンパイルに失敗しました: ${log}`);
  }
  return shader;
}

function linkProgram(
  gl: WebGL2RenderingContext,
  vert: WebGLShader,
  frag: WebGLShader,
): WebGLProgram {
  const program = gl.createProgram();
  if (!program) {
    throw new Error("シェーダープログラムの作成に失敗しました");
  }
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? "unknown error";
    gl.deleteProgram(program);
    throw new Error(`シェーダープログラムのリンクに失敗しました: ${log}`);
  }
  return program;
}

function buildProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  let frag: WebGLShader | null = null;
  try {
    frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
    const program = linkProgram(gl, vert, frag);
    return program;
  } finally {
    gl.deleteShader(vert);
    if (frag) {
      gl.deleteShader(frag);
    }
  }
}

/** WebGL2 で宇宙背景＋巨大単眼および `@suya172` タイトルを描画するレンダラー */
export class EyeRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly vao: WebGLVertexArrayObject;
  private readonly eyeProgram: WebGLProgram;
  private readonly titleProgram: WebGLProgram;
  private readonly titleTex: WebGLTexture;
  private readonly titleTexSize: readonly [number, number];
  private readonly titleCharCount: number;
  private readonly titleTextX: readonly [number, number];

  private readonly uResolution: WebGLUniformLocation | null;
  private readonly uTime: WebGLUniformLocation | null;
  private readonly uSteppedTime: WebGLUniformLocation | null;
  private readonly uEntryProgress: WebGLUniformLocation | null;
  private readonly uEyeOffset: WebGLUniformLocation | null;
  private readonly uLookDir: WebGLUniformLocation | null;
  private readonly uHoverTarget: WebGLUniformLocation | null;
  private readonly uHoverProgress: WebGLUniformLocation | null;
  private readonly uBlink: WebGLUniformLocation | null;
  private readonly uDrowsy: WebGLUniformLocation | null;
  private readonly uDrowsyLid: WebGLUniformLocation | null;
  private readonly uSleep: WebGLUniformLocation | null;
  private readonly uHappy: WebGLUniformLocation | null;
  private readonly uPupilShake: WebGLUniformLocation | null;
  private readonly uShakeEnergy: WebGLUniformLocation | null;

  private readonly uTitleTex: WebGLUniformLocation | null;
  private readonly uTitleTexSize: WebGLUniformLocation | null;
  private readonly uTitleCharCount: WebGLUniformLocation | null;
  private readonly uTitleTextX: WebGLUniformLocation | null;
  private readonly uTitleTime: WebGLUniformLocation | null;
  private readonly uTitleSteppedTime: WebGLUniformLocation | null;
  private readonly uTitleProgress: WebGLUniformLocation | null;
  private readonly uTitleCursorNdc: WebGLUniformLocation | null;
  private readonly uTitleHoverProgress: WebGLUniformLocation | null;

  private disposed = false;

  constructor(
    gl: WebGL2RenderingContext,
    titleRgba: Uint8Array,
    titleW: number,
    titleH: number,
    titleCharCount: number,
    titleTextXMin: number,
    titleTextXMax: number,
  ) {
    const expectedLen = titleW * titleH * 4;
    if (
      titleW <= 0 ||
      titleH <= 0 ||
      !Number.isSafeInteger(expectedLen) ||
      titleRgba.length < expectedLen
    ) {
      throw new Error("タイトルテクスチャデータが不正です");
    }

    this.gl = gl;
    this.eyeProgram = buildProgram(gl, eyeVertSrc, eyeFragSrc);

    try {
      this.titleProgram = buildProgram(gl, titleVertSrc, titleFragSrc);
    } catch (err) {
      gl.deleteProgram(this.eyeProgram);
      throw err;
    }

    const vao = gl.createVertexArray();
    if (!vao) {
      gl.deleteProgram(this.eyeProgram);
      gl.deleteProgram(this.titleProgram);
      throw new Error("VAO の作成に失敗しました");
    }
    this.vao = vao;

    const titleTex = gl.createTexture();
    if (!titleTex) {
      gl.deleteVertexArray(this.vao);
      gl.deleteProgram(this.eyeProgram);
      gl.deleteProgram(this.titleProgram);
      throw new Error("タイトルテクスチャの作成に失敗しました");
    }
    this.titleTex = titleTex;

    gl.bindTexture(gl.TEXTURE_2D, this.titleTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      titleW,
      titleH,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      titleRgba.subarray(0, expectedLen),
    );
    gl.bindTexture(gl.TEXTURE_2D, null);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0.098, 0.098, 0.106, 1.0);

    this.uResolution = gl.getUniformLocation(this.eyeProgram, "u_resolution");
    this.uTime = gl.getUniformLocation(this.eyeProgram, "u_time");
    this.uSteppedTime = gl.getUniformLocation(this.eyeProgram, "u_stepped_time");
    this.uEntryProgress = gl.getUniformLocation(this.eyeProgram, "u_entry_progress");
    this.uEyeOffset = gl.getUniformLocation(this.eyeProgram, "u_eye_offset");
    this.uLookDir = gl.getUniformLocation(this.eyeProgram, "u_look_dir");
    this.uHoverTarget = gl.getUniformLocation(this.eyeProgram, "u_hover_target");
    this.uHoverProgress = gl.getUniformLocation(this.eyeProgram, "u_hover_progress");
    this.uBlink = gl.getUniformLocation(this.eyeProgram, "u_blink");
    this.uDrowsy = gl.getUniformLocation(this.eyeProgram, "u_drowsy");
    this.uDrowsyLid = gl.getUniformLocation(this.eyeProgram, "u_drowsy_lid");
    this.uSleep = gl.getUniformLocation(this.eyeProgram, "u_sleep");
    this.uHappy = gl.getUniformLocation(this.eyeProgram, "u_happy");
    this.uPupilShake = gl.getUniformLocation(this.eyeProgram, "u_pupil_shake");
    this.uShakeEnergy = gl.getUniformLocation(this.eyeProgram, "u_shake_energy");

    this.uTitleTex = gl.getUniformLocation(this.titleProgram, "u_tex");
    this.uTitleTexSize = gl.getUniformLocation(this.titleProgram, "u_tex_size");
    this.uTitleCharCount = gl.getUniformLocation(this.titleProgram, "u_char_count");
    this.uTitleTextX = gl.getUniformLocation(this.titleProgram, "u_text_x");
    this.uTitleTime = gl.getUniformLocation(this.titleProgram, "u_time");
    this.uTitleSteppedTime = gl.getUniformLocation(this.titleProgram, "u_stepped_time");
    this.uTitleProgress = gl.getUniformLocation(this.titleProgram, "u_title_progress");
    this.uTitleCursorNdc = gl.getUniformLocation(this.titleProgram, "u_cursor_ndc");
    this.uTitleHoverProgress = gl.getUniformLocation(this.titleProgram, "u_hover_progress");

    this.titleTexSize = [titleW, titleH];
    this.titleCharCount = Math.max(titleCharCount, 1);
    this.titleTextX = [
      Math.min(Math.max(titleTextXMin, 0), 1),
      Math.min(Math.max(titleTextXMax, 0), 1),
    ];
  }

  /** ビューポート解像度を更新する */
  resize(width: number, height: number): void {
    if (this.disposed || this.gl.isContextLost()) return;
    this.gl.viewport(0, 0, Math.max(width, 1), Math.max(height, 1));
  }

  /** 宇宙背景＋巨大単眼および `@suya172` タイトルを描画する */
  render(u: RenderUniforms, titleVp: TitleViewport): void {
    if (this.disposed || this.gl.isContextLost()) return;
    const gl = this.gl;
    const fullW = Math.max(Math.trunc(u.resolution[0]), 1);
    const fullH = Math.max(Math.trunc(u.resolution[1]), 1);

    gl.bindVertexArray(this.vao);

    // 1. 全画面パス: 宇宙ノイズ背景 + 巨大単眼
    gl.viewport(0, 0, fullW, fullH);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.eyeProgram);

    if (this.uResolution) gl.uniform2f(this.uResolution, u.resolution[0], u.resolution[1]);
    if (this.uTime) gl.uniform1f(this.uTime, u.time);
    if (this.uSteppedTime) gl.uniform1f(this.uSteppedTime, u.steppedTime);
    if (this.uEntryProgress) gl.uniform1f(this.uEntryProgress, u.entryProgress);
    if (this.uEyeOffset) gl.uniform2f(this.uEyeOffset, u.eyeOffset[0], u.eyeOffset[1]);
    if (this.uLookDir) gl.uniform2f(this.uLookDir, u.lookDir[0], u.lookDir[1]);
    if (this.uHoverTarget) gl.uniform1i(this.uHoverTarget, u.hoverTarget);
    if (this.uHoverProgress) gl.uniform1f(this.uHoverProgress, u.hoverProgress);
    if (this.uBlink) gl.uniform1f(this.uBlink, u.blink);
    if (this.uDrowsy) gl.uniform1f(this.uDrowsy, u.drowsy);
    if (this.uDrowsyLid) gl.uniform1f(this.uDrowsyLid, u.drowsyLid);
    if (this.uSleep) gl.uniform1f(this.uSleep, u.sleep);
    if (this.uHappy) gl.uniform1f(this.uHappy, u.happy);
    if (this.uPupilShake) gl.uniform2f(this.uPupilShake, u.pupilShake[0], u.pupilShake[1]);
    if (this.uShakeEnergy) gl.uniform1f(this.uShakeEnergy, u.shakeEnergy);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. タイトルシェーダーパス: @suya172 領域に専用シェーダーを重ね描画
    if (titleVp.width > 0 && titleVp.height > 0) {
      gl.viewport(titleVp.x, titleVp.y, titleVp.width, titleVp.height);
      gl.useProgram(this.titleProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.titleTex);

      if (this.uTitleTex) gl.uniform1i(this.uTitleTex, 0);
      if (this.uTitleTexSize) {
        gl.uniform2f(this.uTitleTexSize, this.titleTexSize[0], this.titleTexSize[1]);
      }
      if (this.uTitleCharCount) gl.uniform1f(this.uTitleCharCount, this.titleCharCount);
      if (this.uTitleTextX) {
        gl.uniform2f(this.uTitleTextX, this.titleTextX[0], this.titleTextX[1]);
      }
      if (this.uTitleTime) gl.uniform1f(this.uTitleTime, u.time);
      if (this.uTitleSteppedTime) gl.uniform1f(this.uTitleSteppedTime, u.steppedTime);
      if (this.uTitleProgress) gl.uniform1f(this.uTitleProgress, u.titleProgress);
      if (this.uTitleCursorNdc) {
        gl.uniform2f(this.uTitleCursorNdc, u.cursorNdc[0], u.cursorNdc[1]);
      }
      if (this.uTitleHoverProgress) gl.uniform1f(this.uTitleHoverProgress, u.hoverProgress);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    gl.bindVertexArray(null);
  }

  /** 保持している WebGL2 リソースを解放する */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    gl.deleteTexture(this.titleTex);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.eyeProgram);
    gl.deleteProgram(this.titleProgram);
  }
}
