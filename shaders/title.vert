#version 300 es
precision highp float;

out vec2 v_uv;

// タイトル領域のフルスクリーンクワッド三角形を生成する
void main() {
    vec2 pos = vec2(
        float((gl_VertexID & 1) << 2) - 1.0,
        float((gl_VertexID & 2) << 1) - 1.0
    );
    v_uv = pos * 0.5 + 0.5;
    // WebGL テクスチャ座標系（上下反転）に合わせる
    v_uv.y = 1.0 - v_uv.y;
    gl_Position = vec4(pos, 0.0, 1.0);
}
