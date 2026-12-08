#version 300 es
precision highp float;

in vec2 v_uv;

uniform sampler2D u_tex;
uniform vec2 u_tex_size;
uniform float u_char_count;
uniform vec2 u_text_x;
uniform float u_time;
uniform float u_stepped_time;
uniform float u_title_progress;
uniform vec2 u_cursor_ndc;
uniform float u_hover_progress;

out vec4 fragColor;

float hash11(float p) {
    float x = fract(p * 0.1031);
    x *= x + 33.33;
    return fract((x + x) * x);
}

float sampleCharAlpha(vec2 uv, float minX, float maxX) {
    if (uv.x < minX || uv.x > maxX || uv.y < 0.0 || uv.y > 1.0) {
        return 0.0;
    }
    return texture(u_tex, uv).a;
}

void main() {
    float tp = clamp(u_title_progress, 0.0, 1.0);
    if (tp <= 0.001) {
        fragColor = vec4(0.0);
        return;
    }

    vec2 uv = v_uv;
    float minX = 0.0;
    float maxX = 1.0;
    float charAlpha = 1.0;

    // 登場中（tp < 0.999）は等幅スロットごとに左から右へ 1 文字ずつ弾みながら登場
    if (tp < 0.999) {
        float nChars = max(u_char_count, 1.0);
        float xMin = u_text_x.x;
        float xMax = max(u_text_x.y, xMin + 0.001);
        float normX = (v_uv.x - xMin) / (xMax - xMin);
        float charIdx = floor(clamp(normX, 0.0, 0.9999) * nChars);
        float cellW = (xMax - xMin) / nChars;

        minX = (charIdx < 0.5) ? 0.0 : (xMin + charIdx * cellW);
        maxX = (charIdx >= nChars - 1.5) ? 1.0 : (xMin + (charIdx + 1.0) * cellW);

        float staggerSpan = 0.56;
        float charDur = 0.44;
        float startT = (nChars > 1.0) ? (charIdx / (nChars - 1.0)) * staggerSpan : 0.0;
        float localT = clamp((tp - startT) / charDur, 0.0, 1.0);
        if (localT <= 0.001) {
            fragColor = vec4(0.0);
            return;
        }

        float inv = 1.0 - localT;
        float eased = 1.0 - inv * inv * inv;
        float popY = (1.0 - eased) * 0.24 - sin(localT * 3.14159) * 0.03 * (1.0 - localT);
        // title.vert は v_uv.y = 1.0 - v_uv.y で上下反転しているため、上から降りるには +popY
        uv.y += popY;
        charAlpha = smoothstep(0.0, 0.45, localT);
    }

    vec2 px = 1.0 / max(u_tex_size, vec2(1.0));

    // 15fps コマ落としによるマイクログリッチ（周期的またはホバー時）
    float burst = step(0.93, hash11(floor(u_stepped_time * 1.4))) + clamp(u_hover_progress, 0.0, 1.0) * 0.45;
    float rowId = floor(uv.y * 28.0);
    float rowRnd = hash11(rowId + floor(u_stepped_time * 15.0) * 0.13);
    float glitchShift = (burst > 0.5 && rowRnd > 0.84) ? (rowRnd - 0.92) * 0.08 : 0.0;
    vec2 gUv = uv + vec2(glitchShift, 0.0);

    float aCore = sampleCharAlpha(gUv, minX, maxX);

    // 立体アウトライン（8方向サンプリングで均一な太さの主線を生成）
    float rad = 2.6;
    float aOut = 0.0;
    for (int i = 0; i < 8; i++) {
        float ang = float(i) * 0.78539816;
        vec2 off = vec2(cos(ang), sin(ang)) * px * rad;
        aOut = max(aOut, sampleCharAlpha(gUv + off, minX, maxX));
    }

    // 右下への 2 段押し出しシャドウ（ミント影 -> 暗色影）
    float aShadMint = sampleCharAlpha(gUv - px * vec2(4.5, 4.5), minX, maxX);
    float aShadDark = sampleCharAlpha(gUv - px * vec2(7.5, 7.5), minX, maxX);

    // 文字内部のカーソル連動・4 階調オーロラシマー
    float diag = gUv.x * 1.65 - gUv.y * 0.45 + u_cursor_ndc.x * 0.35 + u_time * 0.28;
    float band = fract(diag * 0.55);

    vec3 colWhite  = vec3(0.957, 0.969, 1.000); // #F4F7FF
    vec3 colMint   = vec3(0.408, 0.827, 0.690); // #68D3B0
    vec3 colYellow = vec3(1.000, 0.808, 0.361); // #FFCE5C
    vec3 colCyan   = vec3(0.490, 0.827, 0.988); // #7DD3FC

    vec3 fillCol = colWhite;
    fillCol = mix(fillCol, colMint,   smoothstep(0.22, 0.25, band));
    fillCol = mix(fillCol, colCyan,   smoothstep(0.48, 0.51, band));
    fillCol = mix(fillCol, colYellow, smoothstep(0.70, 0.73, band));
    fillCol = mix(fillCol, colWhite,  smoothstep(0.86, 0.89, band));

    // 上半分を明るく、下半分にクールブルーの微かな 2 階調セル陰影を乗せる
    float topShade = smoothstep(0.56, 0.52, gUv.y);
    fillCol = mix(fillCol * vec3(0.82, 0.88, 0.98), mix(fillCol, colWhite, 0.42), topShade);

    // 周期的なハードエッジ斜めシャイン（約 3.5 秒ごと）
    float shinePhase = fract(u_time * 0.28);
    float shinePos = gUv.x - gUv.y * 0.35 - (shinePhase * 3.2 - 0.8);
    float mShine = smoothstep(0.11, 0.08, abs(shinePos)) * step(shinePhase, 0.45);
    fillCol = mix(fillCol, vec3(1.0), mShine * 0.85);

    // マイクログリッチ時のミント／イエロー色収差エッジ
    if (abs(glitchShift) > 0.0001) {
        float aL = sampleCharAlpha(gUv + vec2(px.x * 4.0, 0.0), minX, maxX);
        float aR = sampleCharAlpha(gUv - vec2(px.x * 4.0, 0.0), minX, maxX);
        fillCol = mix(fillCol, colMint,   clamp(aL - aCore, 0.0, 1.0));
        fillCol = mix(fillCol, colYellow, clamp(aR - aCore, 0.0, 1.0));
    }

    vec3 colDark     = vec3(0.078, 0.094, 0.102); // #14181A
    vec3 colMintDark = vec3(0.247, 0.651, 0.608); // #3FA69B

    // 背面から前面へ合成
    vec3 outCol = vec3(0.0);
    float outAlpha = 0.0;

    // 1. 最背面ハード暗色シャドウ
    outCol = mix(outCol, colDark, aShadDark);
    outAlpha = max(outAlpha, aShadDark);

    // 2. ミント押し出しシャドウ
    outCol = mix(outCol, colMintDark, aShadMint);
    outAlpha = max(outAlpha, aShadMint);

    // 3. 立体アウトライン
    outCol = mix(outCol, colDark, aOut);
    outAlpha = max(outAlpha, aOut);

    // 4. 文字本体
    outCol = mix(outCol, fillCol, aCore);
    outAlpha = max(outAlpha, aCore);

    float finalAlpha = outAlpha * charAlpha;
    fragColor = vec4(outCol * finalAlpha, finalAlpha);
}
