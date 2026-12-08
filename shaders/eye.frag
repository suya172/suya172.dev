#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_stepped_time;
uniform float u_entry_progress;
uniform vec2 u_eye_offset;
uniform vec2 u_look_dir;
uniform int u_hover_target;
uniform float u_hover_progress;
uniform float u_blink;
uniform float u_drowsy;
uniform float u_drowsy_lid;
uniform float u_sleep;
uniform float u_happy;
uniform vec2 u_pupil_shake;
uniform float u_shake_energy;

out vec4 fragColor;

// 2D ハッシュとバリューノイズ（宇宙空間用）
float hash21(vec2 p) {
    vec2 q = fract(p * vec2(127.1, 311.7));
    q += dot(q, q + 34.23);
    return fract(q.x * q.y);
}

float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm3(vec2 p) {
    float val = 0.0;
    float amp = 0.55;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
        val += amp * vnoise(p);
        p = rot * p * 2.07 + vec2(13.1, 7.7);
        amp *= 0.5;
    }
    return val;
}

// セルルック量子化星雲＋パララックス星空の宇宙背景
vec3 evalCosmosBg(vec2 uv) {
    float t = u_time * 0.08;
    vec2 parallax = u_look_dir * 0.06;

    // ベース宇宙グラデーション（#19191B 〜 #1F222C）
    float vGrad = clamp(uv.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 colVoid = vec3(0.098, 0.098, 0.106); // #19191B
    vec3 colDeep = vec3(0.122, 0.133, 0.173); // #1F222C
    vec3 bg = mix(colVoid, colDeep, smoothstep(0.0, 1.0, vGrad));

    // ドメインワーピング付き 3 階調量子化星雲
    vec2 np = uv * 1.45 + parallax * 0.55;
    float warp = fbm3(np + vec2(t * 0.65, -t * 0.42));
    float neb = fbm3(np + vec2(warp * 1.35 - t * 0.3, warp * 0.95 + t * 0.25));

    vec3 colNeb1 = vec3(0.137, 0.149, 0.196); // #232632
    vec3 colNeb2 = vec3(0.165, 0.188, 0.255); // #2A3041
    vec3 colNeb3 = vec3(0.145, 0.227, 0.267); // #253A44（落ち着いたミントシアン星雲帯）

    bg = mix(bg, colNeb1, smoothstep(0.40, 0.43, neb));
    bg = mix(bg, colNeb2, smoothstep(0.56, 0.59, neb));
    bg = mix(bg, colNeb3, smoothstep(0.71, 0.74, neb) * (0.65 + 0.35 * clamp(u_hover_progress, 0.0, 1.0)));

    // 遠景・近景の 2 層星空（ハードエッジ丸星＋十字スパークル瞬き）
    for (int layer = 0; layer < 2; layer++) {
        float fl = float(layer);
        float scale = (layer == 0) ? 14.0 : 9.0;
        vec2 sp = (uv + parallax * (0.35 + fl * 0.45) + vec2(fl * 19.3, fl * 7.1)) * scale;
        vec2 gid = floor(sp);
        vec2 gv = fract(sp) - 0.5;

        float rnd = hash21(gid + fl * 71.0);
        if (rnd > 0.86) {
            vec2 off = vec2(hash21(gid + 11.3), hash21(gid + 29.7)) - 0.5;
            vec2 dvec = gv - off * 0.55;
            float dist = length(dvec);
            float twinkle = 0.55 + 0.45 * sin(u_time * (1.8 + rnd * 2.5) + rnd * 40.0);
            float rStar = (layer == 0 ? 0.045 : 0.065) * (0.75 + 0.35 * twinkle);
            float mDot = smoothstep(rStar + 0.02, rStar - 0.01, dist);

            // 明るい星の一部はシャープな十字スパークルにする
            float mCross = 0.0;
            if (rnd > 0.955) {
                float arm = 0.14 * twinkle;
                float thick = 0.016;
                float cx = max(abs(dvec.x) - arm, abs(dvec.y) - thick * max(0.0, 1.0 - abs(dvec.x) / arm));
                float cy = max(abs(dvec.y) - arm, abs(dvec.x) - thick * max(0.0, 1.0 - abs(dvec.y) / arm));
                mCross = smoothstep(0.015, -0.005, min(cx, cy));
            }

            vec3 starCol = vec3(0.902, 0.929, 0.969); // #E6EDF7
            if (rnd > 0.96) {
                starCol = vec3(0.659, 0.953, 0.847); // #A8F3D8（ミント星）
            } else if (rnd > 0.93) {
                starCol = vec3(1.000, 0.894, 0.604); // #FFE49A（イエロー星）
            }

            bg = mix(bg, starCol, max(mDot, mCross) * (0.55 + 0.45 * twinkle));
        }
    }

    // ごく微細なデジタル宇宙グレイン
    float grain = (hash21(gl_FragCoord.xy + fract(u_time) * 100.0) - 0.5) * 0.018;
    return clamp(bg + grain, 0.0, 1.0);
}

// 2D カプセル型 SDF（縦長の虹彩・瞳孔・Z文字用）
float sdCapsule2D(vec2 p, vec2 a, vec2 b, float r) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    return length(pa - ba * h) - r;
}

// アニメ調「Z」文字 SDF
float sdLetterZ(vec2 p, float s) {
    float r = s * 0.24;
    float d1 = sdCapsule2D(p, vec2(-s, s), vec2(s, s), r);
    float d2 = sdCapsule2D(p, vec2(s, s), vec2(-s, -s), r);
    float d3 = sdCapsule2D(p, vec2(-s, -s), vec2(s, -s), r);
    return min(d1, min(d2, d3));
}

// シャープダイヤ SDF
float sdDiamond(vec2 p, vec2 size) {
    vec2 q = abs(p) / max(size, vec2(1e-4));
    return (q.x + q.y - 1.0) * min(size.x, size.y) * 0.7;
}

// 4芒の十字スパークル SDF（GitHub ホバー用）
float sdCrossSparkle(vec2 p, float r, float thickness) {
    vec2 q = abs(p);
    float dH = max(q.x - r, q.y - thickness * max(0.0, 1.0 - q.x / max(r, 0.0001)));
    float dV = max(q.y - r, q.x - thickness * max(0.0, 1.0 - q.y / max(r, 0.0001)));
    return min(dH, dV);
}

// 5芒星 SDF（Misskey ホバー用）
float sdStar5(vec2 p, float r, float rf) {
    const vec2 k1 = vec2(0.809016994375, -0.587785252292);
    const vec2 k2 = vec2(-k1.x, k1.y);
    p.x = abs(p.x);
    p -= 2.0 * max(dot(k1, p), 0.0) * k1;
    p -= 2.0 * max(dot(k2, p), 0.0) * k2;
    p.x = abs(p.x);
    p.y -= r;
    vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
    float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
    return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

// 2D ハート SDF（なで喜びパーティクル用）
float sdHeart2D(vec2 p, float s) {
    p /= max(s, 1e-4);
    p.x = abs(p.x);
    p.y += 0.55;
    float d;
    if (p.y + p.x > 1.0) {
        d = length(p - vec2(0.25, 0.75)) - 0.35355;
    } else {
        float t = 0.5 * max(p.x + p.y, 0.0);
        d = sqrt(min(dot(p - vec2(0.0, 1.0), p - vec2(0.0, 1.0)),
                     dot(p - vec2(t, t), p - vec2(t, t)))) * sign(p.x - p.y);
    }
    return d * s;
}

// 2D 回転
vec2 rot2(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

// 2D リング SDF（渦巻きパーティクル用）
float sdRing2D(vec2 p, float r, float halfW) {
    return abs(length(p) - r) - halfW;
}

// 2D 8分音符 SDF（music リアクション用：上方向が +Y）
float sdNote8th(vec2 p, float s) {
    p /= max(s, 1e-4);
    // 傾いた音符玉
    vec2 headP = rot2(p - vec2(-0.18, -0.45), -0.35);
    float dHead = (length(headP / vec2(0.42, 0.30)) - 1.0) * 0.30;
    // 右側の縦棒
    float dStem = sdCapsule2D(p, vec2(0.16, -0.42), vec2(0.16, 0.72), 0.11);
    // 右上カーブ旗
    float dFlag1 = sdCapsule2D(p, vec2(0.16, 0.72), vec2(0.58, 0.40), 0.11);
    float dFlag2 = sdCapsule2D(p, vec2(0.58, 0.40), vec2(0.48, 0.08), 0.09);
    return min(min(dHead, dStem), min(dFlag1, dFlag2)) * s;
}

// 2D はてなマーク SDF（question リアクション用：上方向が +Y）
float sdQuestionMark(vec2 p, float s) {
    p /= max(s, 1e-4);
    float r = 0.13;
    float dArc1 = sdCapsule2D(p, vec2(-0.34, 0.42), vec2(-0.16, 0.74), r);
    float dArc2 = sdCapsule2D(p, vec2(-0.16, 0.74), vec2(0.22, 0.74), r);
    float dArc3 = sdCapsule2D(p, vec2(0.22, 0.74), vec2(0.36, 0.44), r);
    float dArc4 = sdCapsule2D(p, vec2(0.36, 0.44), vec2(0.02, 0.14), r);
    float dStem = sdCapsule2D(p, vec2(0.02, 0.14), vec2(0.02, -0.18), r);
    float dDot = length(p - vec2(0.02, -0.58)) - 0.16;
    float dHook = min(min(min(dArc1, dArc2), min(dArc3, dArc4)), dStem);
    return min(dHook, dDot) * s;
}

// 解析的レイ-球交差判定
float intersectSphere(vec3 ro, vec3 rd, vec3 center, float radius) {
    vec3 oc = ro - center;
    float b = dot(oc, rd);
    float c = dot(oc, oc) - radius * radius;
    float disc = b * b - c;
    if (disc < 0.0) {
        return -1.0;
    }
    float t = -b - sqrt(disc);
    return t > 0.0 ? t : -1.0;
}

// 距離場に対する 1px 幅のシャープなアンチエイリアス
float aaStep(float d) {
    float w = max(fwidth(d), 0.0015);
    return smoothstep(w, -w, d);
}

// ガラス越しに自然な奥行きを作る控えめなアンチエイリアス
const float GLASS_DEFOCUS = 1.25;
float aaStepSoft(float d, float k) {
    float w = max(fwidth(d), 0.0015) * k;
    return smoothstep(w, -w, d);
}

// セルルック・アウトライン付きパーティクル合成ヘルパー
void blendToonParticle(inout vec3 col, inout float alpha, float d, float outW, vec3 fillCol, float opacity) {
    if (opacity <= 0.01) return;
    vec3 colOutline = vec3(0.078, 0.094, 0.102); // #14181A
    float mOut = aaStep(d - outW) * opacity;
    float mFill = aaStep(d) * opacity;
    col = mix(col, colOutline, mOut);
    alpha = max(alpha, mOut);
    col = mix(col, fillCol, mFill);
    alpha = max(alpha, mFill);
}

// 各表情（うとうと・GitHub・X・Misskey）にマッチするセルルック・パーティクル
vec4 evalExpressionParticles(vec2 uv, float topRest) {
    if (u_entry_progress < 0.85) {
        return vec4(0.0);
    }

    vec3 outCol = vec3(0.0);
    float outAlpha = 0.0;
    float px = 2.0 / max(u_resolution.y, 1.0);
    float outW = px * 2.2;

    vec3 colWhite  = vec3(1.000, 1.000, 1.000);
    vec3 colMint   = vec3(0.408, 0.827, 0.690); // #68D3B0
    vec3 colMintLt = vec3(0.659, 0.953, 0.847); // #A8F3D8
    vec3 colYellow = vec3(1.000, 0.808, 0.361); // #FFCE5C
    vec3 colCyan   = vec3(0.490, 0.827, 0.988); // #7DD3FC
    vec3 colCoral  = vec3(0.957, 0.549, 0.447); // #F48C72

    // 1. うとうと状態（右上へぷかぷか浮かぶ「Z」×3 + 眠りバブル×2）
    float sl = clamp(u_sleep, 0.0, 1.0);
    if (u_drowsy > 0.02) {
        float dr = clamp(u_drowsy, 0.0, 1.0) * (1.0 - sl * 0.75);
        for (int i = 0; i < 3; i++) {
            float fi = float(i);
            float phase = fract(u_time * 0.36 + fi * 0.333);
            float fade = smoothstep(0.0, 0.18, phase) * smoothstep(1.0, 0.68, phase) * dr;
            vec2 pos = vec2(
                0.26 + phase * 0.26 + sin(phase * 6.283 + fi * 1.5) * 0.032,
                topRest + 0.12 + phase * 0.36
            );
            float size = mix(0.024, 0.044, phase);
            float ang = sin(phase * 4.5 + fi) * 0.22 - 0.12;
            float dZ = sdLetterZ(rot2(uv - pos, ang), size);
            vec3 zCol = (i == 1) ? colWhite : colMintLt;
            blendToonParticle(outCol, outAlpha, dZ, outW, zCol, fade);
        }

        // 眠りバブル（丸＋右下ハイライト点）
        for (int i = 0; i < 2; i++) {
            float fi = float(i);
            float phase = fract(u_time * 0.45 + fi * 0.5 + 0.2);
            float fade = smoothstep(0.0, 0.2, phase) * smoothstep(1.0, 0.72, phase) * dr;
            vec2 bPos = vec2(
                -0.24 - phase * 0.14 + cos(phase * 5.0 + fi) * 0.025,
                topRest + 0.10 + phase * 0.28
            );
            float bRad = mix(0.016, 0.028, phase);
            float dBub = length(uv - bPos) - bRad;
            blendToonParticle(outCol, outAlpha, dBub, outW * 0.9, colMintLt, fade * 0.92);
        }
    }

    // 1.5 本格熟睡状態（ゆったり大きく昇る「Z」×4 + 寝息同期のつややか眠りバブル）
    if (sl > 0.02) {
        for (int i = 0; i < 4; i++) {
            float fi = float(i);
            float phase = fract(u_time * 0.25 + fi * 0.25);
            float fade = smoothstep(0.0, 0.18, phase) * smoothstep(1.0, 0.68, phase) * sl;
            vec2 pos = vec2(
                0.28 + phase * 0.34 + sin(phase * 6.283 + fi * 1.4) * 0.042,
                topRest + 0.12 + phase * 0.46
            );
            float size = mix(0.032, 0.064, phase);
            float ang = sin(phase * 3.8 + fi) * 0.22 - 0.14;
            float dZ = sdLetterZ(rot2(uv - pos, ang), size);
            vec3 zCol = (i % 3 == 0) ? colWhite : ((i % 3 == 1) ? colMintLt : colYellow);
            blendToonParticle(outCol, outAlpha, dZ, outW * 1.05, zCol, fade);
        }

        // 寝息と同期して膨らみ縮む鼻ちょうちん風眠りバブル
        float breath = 0.5 + 0.5 * sin(u_time * 1.85 - 0.6);
        vec2 bubCenter = vec2(0.18, topRest + 0.02 + breath * 0.03);
        float bubRad = mix(0.030, 0.062, breath) * sl;
        float dBub = length(uv - bubCenter) - bubRad;
        vec3 bubCol = mix(colMintLt, colWhite, 0.45);
        blendToonParticle(outCol, outAlpha, dBub, outW * 0.78, bubCol, sl * 0.88);
        // バブル左上のつややかな白い丸ハイライト光点
        vec2 hlPos = bubCenter + vec2(-0.34, 0.34) * bubRad;
        float dBubHl = length(uv - hlPos) - bubRad * 0.24;
        float mBubHl = aaStep(dBubHl) * sl * 0.92;
        outCol = mix(outCol, colWhite, mBubHl);
        outAlpha = max(outAlpha, mBubHl);
    }

    // 2. ホバー表情別パーティクル（15fps コマ落とし駆動）
    float hp = clamp(u_hover_progress, 0.0, 1.0);
    if (hp > 0.02) {
        if (u_hover_target == 1) {
            // GitHub (sparkle): 弾け上がる 4 芒十字スパークル × 5
            for (int i = 0; i < 5; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 0.95 + fi * 0.20);
                float fade = smoothstep(0.0, 0.15, phase) * smoothstep(1.0, 0.65, phase) * hp;
                float side = (fi - 2.0) * 0.18;
                vec2 pos = vec2(
                    side + sin(fi * 2.1) * 0.04,
                    topRest + 0.10 + phase * 0.32 - abs(side) * 0.12
                );
                float r = mix(0.026, 0.048, sin(phase * 3.14159));
                float dSp = sdCrossSparkle(uv - pos, r, r * 0.32);
                vec3 c = (i % 2 == 0) ? colYellow : ((i == 1) ? colWhite : colMint);
                blendToonParticle(outCol, outAlpha, dSp, outW * 0.9, c, fade);
            }
        } else if (u_hover_target == 2) {
            // X (lockon): シャープダイヤ × 4 + ロックオン弧ライン
            for (int i = 0; i < 4; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 1.15 + fi * 0.25);
                float fade = smoothstep(0.0, 0.15, phase) * smoothstep(1.0, 0.70, phase) * hp;
                float dirX = (i % 2 == 0 ? -1.0 : 1.0) * (0.20 + floor(fi * 0.5) * 0.16);
                vec2 pos = vec2(dirX * (0.7 + phase * 0.4), topRest + 0.10 + phase * 0.30);
                float sc = mix(0.026, 0.042, sin(phase * 3.14159));
                float dDia = sdDiamond(uv - pos, vec2(sc * 0.85, sc * 1.25));
                vec3 c = (i % 2 == 0) ? colYellow : colCyan;
                blendToonParticle(outCol, outAlpha, dDia, outW * 0.9, c, fade);
            }

            // ロックオン弧パルス（上方へ広がる 2 重弧）
            float arcPhase = fract(u_stepped_time * 1.2);
            float arcFade = smoothstep(0.0, 0.15, arcPhase) * smoothstep(1.0, 0.5, arcPhase) * hp;
            vec2 arcOrigin = vec2(0.0, topRest - 0.18);
            vec2 dv = uv - arcOrigin;
            float distArc = length(dv);
            float targetR = 0.24 + arcPhase * 0.26;
            float dArc = max(abs(distArc - targetR) - 0.008, -(dv.y - abs(dv.x) * 0.55));
            blendToonParticle(outCol, outAlpha, dArc, outW * 0.7, colYellow, arcFade * 0.85);
        } else if (u_hover_target == 3) {
            // Misskey (star): くるくる回転する 5 芒星 × 4 + ポップドット × 2
            for (int i = 0; i < 4; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 0.88 + fi * 0.25);
                float fade = smoothstep(0.0, 0.15, phase) * smoothstep(1.0, 0.68, phase) * hp;
                float spread = (fi - 1.5) * 0.21;
                vec2 pos = vec2(
                    spread + sin(phase * 4.0 + fi) * 0.04,
                    topRest + 0.10 + phase * 0.32 - abs(spread) * 0.10
                );
                float r = mix(0.026, 0.044, sin(phase * 3.14159));
                vec2 sp = rot2(uv - pos, u_stepped_time * 2.4 + fi * 1.1);
                float dSt = sdStar5(sp, r, 0.45);
                vec3 c = (i == 0) ? colYellow : ((i == 1) ? colMint : ((i == 2) ? colCoral : colWhite));
                blendToonParticle(outCol, outAlpha, dSt, outW * 0.9, c, fade);
            }

            for (int i = 0; i < 2; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 1.05 + fi * 0.5 + 0.15);
                float fade = smoothstep(0.0, 0.2, phase) * smoothstep(1.0, 0.7, phase) * hp;
                vec2 pos = vec2((i == 0 ? -0.14 : 0.14), topRest + 0.06 + phase * 0.24);
                float dDot = length(uv - pos) - 0.016;
                blendToonParticle(outCol, outAlpha, dDot, outW * 0.85, colMintLt, fade);
            }
        } else if (u_hover_target == 4) {
            // heart: ふわっと舞うハート × 5 + ポップドット × 2
            vec3 colPink = vec3(1.000, 0.545, 0.655); // #FF8BA7
            for (int i = 0; i < 5; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 0.78 + fi * 0.20);
                float fade = smoothstep(0.0, 0.16, phase) * smoothstep(1.0, 0.66, phase) * hp;
                float spread = (fi - 2.0) * 0.18;
                vec2 pos = vec2(
                    spread + sin(phase * 5.0 + fi * 1.3) * 0.04,
                    topRest + 0.09 + phase * 0.34 - abs(spread) * 0.08
                );
                float hSize = mix(0.028, 0.046, sin(phase * 3.14159));
                float ang = sin(phase * 4.2 + fi) * 0.20;
                float dH = sdHeart2D(rot2(uv - pos, ang), hSize);
                vec3 c = (i % 2 == 0) ? colPink : ((i == 1) ? colYellow : colMintLt);
                blendToonParticle(outCol, outAlpha, dH, outW * 0.9, c, fade);
            }
            for (int i = 0; i < 2; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 1.0 + fi * 0.5 + 0.1);
                float fade = smoothstep(0.0, 0.2, phase) * smoothstep(1.0, 0.7, phase) * hp;
                vec2 pos = vec2((i == 0 ? -0.18 : 0.18), topRest + 0.07 + phase * 0.22);
                float dDot = length(uv - pos) - 0.015;
                blendToonParticle(outCol, outAlpha, dDot, outW * 0.85, colWhite, fade);
            }
        } else if (u_hover_target == 5) {
            // spiral: 頭上を公転する 5 芒星 × 3 + 広がる渦リング × 3
            for (int i = 0; i < 3; i++) {
                float fi = float(i);
                float ang = u_stepped_time * 2.6 + fi * 2.094395;
                vec2 pos = vec2(cos(ang) * 0.28, topRest + 0.22 + sin(ang) * 0.08);
                float r = 0.030 + 0.008 * sin(u_stepped_time * 6.0 + fi);
                float dSt = sdStar5(rot2(uv - pos, ang * 1.5), r, 0.45);
                vec3 c = (i == 0) ? colYellow : ((i == 1) ? colCyan : colWhite);
                blendToonParticle(outCol, outAlpha, dSt, outW * 0.9, c, hp * 0.95);
            }
            for (int i = 0; i < 3; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 0.90 + fi * 0.333);
                float fade = smoothstep(0.0, 0.15, phase) * smoothstep(1.0, 0.6, phase) * hp;
                vec2 pos = vec2((fi - 1.0) * 0.16, topRest + 0.14 + phase * 0.24);
                float r = mix(0.020, 0.046, phase);
                float dRing = sdRing2D(uv - pos, r, 0.007);
                vec3 c = (i % 2 == 0) ? colMintLt : colCyan;
                blendToonParticle(outCol, outAlpha, dRing, outW * 0.75, c, fade * 0.9);
            }
        } else if (u_hover_target == 6) {
            // music: 揺れながら浮かび上がる 8 分音符 × 4 + ポップドット × 2
            for (int i = 0; i < 4; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 0.85 + fi * 0.25);
                float fade = smoothstep(0.0, 0.16, phase) * smoothstep(1.0, 0.65, phase) * hp;
                float spread = (fi - 1.5) * 0.21;
                vec2 pos = vec2(
                    spread + sin(phase * 6.283 + fi * 1.2) * 0.045,
                    topRest + 0.10 + phase * 0.34 - abs(spread) * 0.08
                );
                float nSize = mix(0.030, 0.048, sin(phase * 3.14159));
                float ang = sin(phase * 5.0 + fi) * 0.18;
                float dNote = sdNote8th(rot2(uv - pos, ang), nSize);
                vec3 c = (i == 0) ? colYellow : ((i == 1) ? colMint : ((i == 2) ? colCyan : colCoral));
                blendToonParticle(outCol, outAlpha, dNote, outW * 0.9, c, fade);
            }
            for (int i = 0; i < 2; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 1.1 + fi * 0.5 + 0.2);
                float fade = smoothstep(0.0, 0.2, phase) * smoothstep(1.0, 0.7, phase) * hp;
                vec2 pos = vec2((i == 0 ? -0.15 : 0.15), topRest + 0.06 + phase * 0.22);
                float dDot = length(uv - pos) - 0.015;
                blendToonParticle(outCol, outAlpha, dDot, outW * 0.85, colYellow, fade);
            }
        } else if (u_hover_target == 7) {
            // question: 少し傾いてぽよんと浮かぶ「？」マーク × 3 + ポップドット × 2
            for (int i = 0; i < 3; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 0.78 + fi * 0.333);
                float fade = smoothstep(0.0, 0.18, phase) * smoothstep(1.0, 0.65, phase) * hp;
                float spread = (fi - 1.0) * 0.23;
                vec2 pos = vec2(
                    spread + sin(phase * 4.2 + fi) * 0.03,
                    topRest + 0.12 + phase * 0.30 - abs(spread) * 0.06
                );
                float qSize = mix(0.032, 0.050, sin(phase * 3.14159));
                float ang = (fi - 1.0) * 0.20 + sin(phase * 4.0 + fi) * 0.12;
                float dQ = sdQuestionMark(rot2(uv - pos, ang), qSize);
                vec3 c = (i == 0) ? colYellow : ((i == 1) ? colWhite : colCyan);
                blendToonParticle(outCol, outAlpha, dQ, outW * 0.92, c, fade);
            }
            for (int i = 0; i < 2; i++) {
                float fi = float(i);
                float phase = fract(u_stepped_time * 1.0 + fi * 0.5 + 0.15);
                float fade = smoothstep(0.0, 0.2, phase) * smoothstep(1.0, 0.7, phase) * hp;
                vec2 pos = vec2((i == 0 ? -0.16 : 0.16), topRest + 0.08 + phase * 0.20);
                float dDot = length(uv - pos) - 0.014;
                blendToonParticle(outCol, outAlpha, dDot, outW * 0.85, colMintLt, fade);
            }
        }
    }

    // 3. なで喜び状態（ふわっと舞い上がるセルルック・ハート×4＋キラキラ×3）
    if (u_happy > 0.02) {
        float hpy = clamp(u_happy, 0.0, 1.0);
        vec3 colPink = vec3(1.000, 0.545, 0.655); // #FF8BA7

        for (int i = 0; i < 4; i++) {
            float fi = float(i);
            float phase = fract(u_time * 0.72 + fi * 0.25);
            float fade = smoothstep(0.0, 0.16, phase) * smoothstep(1.0, 0.65, phase) * hpy;
            float spread = (fi - 1.5) * 0.22;
            vec2 pos = vec2(
                spread + sin(phase * 5.2 + fi * 1.4) * 0.045,
                topRest + 0.08 + phase * 0.36 - abs(spread) * 0.08
            );
            float hSize = mix(0.028, 0.046, sin(phase * 3.14159));
            float ang = sin(phase * 4.5 + fi) * 0.18;
            float dHeart = sdHeart2D(rot2(uv - pos, ang), hSize);
            vec3 hCol = (i == 1) ? colYellow : ((i == 3) ? colMintLt : colPink);
            blendToonParticle(outCol, outAlpha, dHeart, outW * 0.9, hCol, fade);
        }

        for (int i = 0; i < 3; i++) {
            float fi = float(i);
            float phase = fract(u_time * 1.05 + fi * 0.333 + 0.15);
            float fade = smoothstep(0.0, 0.18, phase) * smoothstep(1.0, 0.68, phase) * hpy;
            vec2 pos = vec2((fi - 1.0) * 0.26, topRest + 0.12 + phase * 0.30);
            float r = mix(0.018, 0.032, sin(phase * 3.14159));
            float dSp = sdCrossSparkle(uv - pos, r, r * 0.34);
            blendToonParticle(outCol, outAlpha, dSp, outW * 0.8, colWhite, fade * 0.92);
        }
    }

    return vec4(outCol, outAlpha);
}

// ガラスの向こう側にある奥側シーン（宇宙背景＋巨大単眼＋表情パーティクル）を描画する
vec3 evalBehindGlass(
    vec2 sampleUv,
    float aspect,
    float minRes,
    float topRest,
    float R,
    float R_out,
    vec3 sc,
    out float eyeMask
) {
    // 未使用パラメータ抑制用（将来的な横長比補正に利用可能）
    float _aspectKeep = aspect;
    vec3 bgCol = evalCosmosBg(sampleUv + vec2(0.0) * _aspectKeep);

    vec3 ro = vec3(0.0, 0.0, 3.2);
    vec3 rd = normalize(vec3(sampleUv, -2.3));

    vec3 finalCol = bgCol;
    eyeMask = 0.0;

    float tOut = intersectSphere(ro, rd, sc, R_out);
    if (tOut >= 0.0) {
        vec3 oc = ro - sc;
        float bOut = dot(oc, rd);
        float cOut = dot(oc, oc) - R_out * R_out;
        float discOut = max(bOut * bOut - cOut, 0.0);
        float outerAlpha = clamp(sqrt(discOut) * minRes * 0.32, 0.0, 1.0);
        eyeMask = outerAlpha;

        vec3 colOutline = vec3(0.078, 0.094, 0.102); // #14181A

        float tBody = intersectSphere(ro, rd, sc, R);
        if (tBody < 0.0) {
            finalCol = mix(bgCol, colOutline, outerAlpha);
        } else {
            vec3 hitPos = ro + rd * tBody;
            vec3 N = normalize(hitPos - sc);
            vec3 V = -rd;

            // 巨大単眼の上部だけ見せるため、基準仰角を +42° 傾けた上で視線追従を加算
            float yaw = clamp(u_look_dir.x, -1.0, 1.0) * 0.56;
            float pitch = 0.74 + clamp(u_look_dir.y, -1.0, 1.0) * 0.42;

            float cy = cos(-yaw);
            float sy = sin(-yaw);
            float cp = cos(pitch);
            float sp = sin(pitch);

            vec3 n1 = vec3(cy * N.x + sy * N.z, N.y, -sy * N.x + cy * N.z);
            vec3 localN = vec3(n1.x, cp * n1.y - sp * n1.z, sp * n1.y + cp * n1.z);

            vec2 eyeP = vec2(atan(localN.x, max(localN.z, 0.0001)), asin(clamp(localN.y, -1.0, 1.0)));

            vec3 colMintLight   = vec3(0.408, 0.827, 0.690); // #68D3B0
            vec3 colMintShadow1 = vec3(0.247, 0.651, 0.608); // #3FA69B
            vec3 colMintShadow2 = vec3(0.180, 0.510, 0.522); // #2E8285
            vec3 colMintRim     = vec3(0.659, 0.953, 0.847); // #A8F3D8

            vec3 colScleraLight  = vec3(0.957, 0.961, 0.969); // #F4F5F7
            vec3 colScleraShadow = vec3(0.831, 0.863, 0.910); // #D4DCE8

            vec3 colIrisLight  = vec3(1.000, 0.808, 0.361); // #FFCE5C
            vec3 colIrisShadow = vec3(0.902, 0.635, 0.235); // #E6A23C
            vec3 colIrisRing   = vec3(1.000, 0.965, 0.839); // #FFF6D6

            vec3 colPupilLight  = vec3(0.722, 0.353, 0.290); // #B85A4A
            vec3 colPupilShadow = vec3(0.561, 0.247, 0.212); // #8F3F36

            vec3 L = normalize(vec3(0.45, 0.65, 0.62));
            float NdotL = dot(N, L);
            float toon1 = smoothstep(0.18, 0.21, NdotL);
            float toon2 = smoothstep(-0.32, -0.29, NdotL);

            float fresnel = 1.0 - max(dot(N, V), 0.0);
            float rimMask = smoothstep(0.68, 0.72, fresnel) * smoothstep(-0.10, 0.15, NdotL);

            vec3 mintCol = mix(colMintShadow2, colMintShadow1, toon2);
            mintCol = mix(mintCol, colMintLight, toon1);
            mintCol = mix(mintCol, colMintRim, rimMask * 0.75);

            vec3 eyeSurface = mintCol;

            if (localN.z > 0.0) {
                float dSclera = length(eyeP) - 0.50;
                float mSclera = aaStepSoft(dSclera, GLASS_DEFOCUS);

                float hp = clamp(u_hover_progress, 0.0, 1.0);
                float isGitHub   = (u_hover_target == 1) ? hp : 0.0;
                float isX        = (u_hover_target == 2) ? hp : 0.0;
                float isMisskey  = (u_hover_target == 3) ? hp : 0.0;
                float isHeart    = (u_hover_target == 4) ? hp : 0.0;
                float isSpiral   = (u_hover_target == 5) ? hp : 0.0;
                float isMusic    = (u_hover_target == 6) ? hp : 0.0;
                float isQuestion = (u_hover_target == 7) ? hp : 0.0;

                float b = clamp(u_blink, 0.0, 1.0);
                float dl = clamp(u_drowsy_lid, 0.0, 1.0);
                float sl = clamp(u_sleep, 0.0, 1.0);
                float happy = clamp(u_happy, 0.0, 1.0);
                float lidStrength = max(max(max(b, max(dl, sl)), happy), max(isMusic * 0.5, isQuestion * 0.5));

                // うとうと・本格熟睡（完全閉眼）・なで喜び・音楽/疑問ホバー・瞬きのまぶた位置を統合
                float drowsyTop = mix(mix(0.56, -0.05, dl), -0.14, sl);
                float drowsyBot = mix(mix(-0.56, -0.21, dl), -0.14, sl);
                float baseTop = min(min(drowsyTop, mix(0.56, 0.17, happy)), mix(0.56, 0.28, isQuestion));
                float baseBot = max(max(drowsyBot, mix(-0.56, -0.02, happy)), mix(-0.56, -0.22, isMusic));
                float closeCenterY = mix(0.0, -0.14, max(dl, sl));
                float topY = mix(baseTop, closeCenterY, b);
                float botY = mix(baseBot, closeCenterY, b);

                float openSpan = max(topY - botY, 0.0);
                float closeFactor = clamp(1.0 - openSpan / 1.12, 0.0, 1.0);
                float lidCenterY = 0.5 * (topY + botY);

                // モバイルシェイク連動の瞳孔ぷるぷる振動オフセット（瞳孔・虹彩は縮めず等倍を維持）
                float se = clamp(u_shake_energy, 0.0, 1.0);
                vec2 highFreqJiggle = vec2(
                    sin(u_time * 46.0) * 0.022 + cos(u_time * 31.0) * 0.010,
                    cos(u_time * 52.0) * 0.018 + sin(u_time * 37.0) * 0.008
                ) * se;
                vec2 springOffset = u_pupil_shake * 0.065;
                vec2 irisP = eyeP - (springOffset * 0.45 + highFreqJiggle * 0.40);
                vec2 pupilP = eyeP - (springOffset + highFreqJiggle);
                float wobble = sin(u_time * 42.0) * 0.14 * se;

                float xPulse = 1.0 + isX * 0.065 * sin(u_stepped_time * 16.0);
                float musicBounce = isMusic * 0.055 * sin(u_stepped_time * 10.0);

                float irisHalfH = 0.095 * xPulse;
                float irisRadius = 0.132 * xPulse;
                float dIris = sdCapsule2D(irisP, vec2(0.0, -irisHalfH), vec2(0.0, irisHalfH), irisRadius);
                float mIris = aaStepSoft(dIris, GLASS_DEFOCUS);

                float shakeShrink = 1.0 - 0.14 * se;
                float pupilHalfH = (0.050 + isGitHub * 0.016 + isMisskey * 0.010 + isHeart * 0.008 - isQuestion * 0.012 + musicBounce) * shakeShrink * (1.0 - wobble);
                float pupilRadius = (0.044 - isGitHub * 0.024 + isMisskey * 0.016 + isHeart * 0.016 - isQuestion * 0.012 + musicBounce) * shakeShrink * (1.0 + wobble);
                float dPupil = sdCapsule2D(pupilP, vec2(0.0, -pupilHalfH), vec2(0.0, pupilHalfH), pupilRadius);
                float mPupil = aaStepSoft(dPupil, GLASS_DEFOCUS);

                vec3 scleraCol = mix(colScleraShadow, colScleraLight, toon1);
                vec3 irisCol   = mix(colIrisShadow, colIrisLight, toon1);
                irisCol = mix(irisCol, vec3(1.000, 0.722, 0.541), isHeart * 0.42);
                vec3 pupilCol  = mix(colPupilShadow, colPupilLight, toon1);

                if (isX > 0.01) {
                    float ringPhase = 0.5 + 0.5 * step(0.0, sin(u_stepped_time * 18.0));
                    float dRing = abs(dIris + 0.012) - 0.012;
                    float mRing = aaStepSoft(dRing, GLASS_DEFOCUS) * isX * mix(0.6, 1.0, ringPhase);
                    irisCol = mix(irisCol, colIrisRing, mRing);
                }

                // spiral: 虹彩〜瞳孔内に回転するアニメ調ぐるぐる渦巻き模様
                if (isSpiral > 0.01) {
                    float sr = length(pupilP);
                    float sang = atan(pupilP.y, pupilP.x);
                    float swirl = sin(sr * 44.0 - sang * 2.0 - u_stepped_time * 11.0);
                    float mSwirl = smoothstep(0.05, 0.25, swirl) * isSpiral;
                    irisCol = mix(irisCol, vec3(1.000, 0.965, 0.839), mSwirl * 0.88);
                    pupilCol = mix(pupilCol, vec3(1.000, 0.808, 0.361), mSwirl * 0.92);
                }

                vec3 eyeCol = scleraCol;
                eyeCol = mix(eyeCol, irisCol, mIris);
                eyeCol = mix(eyeCol, pupilCol, mPupil);

                vec2 hlP = irisP;
                vec2 hlBasePos = vec2(0.068, 0.095);
                float mHighlight = 0.0;

                if (isGitHub > 0.5) {
                    float spScale = 1.0 + 0.15 * sin(u_stepped_time * 14.0);
                    float dSp = sdCrossSparkle(hlP - hlBasePos, 0.056 * spScale, 0.016 * spScale);
                    mHighlight = aaStepSoft(dSp, GLASS_DEFOCUS);
                } else if (isMisskey > 0.5) {
                    float starTwinkle = 1.0 + 0.12 * sin(u_stepped_time * 12.0);
                    vec2 starP = rot2(hlP - hlBasePos, u_stepped_time * 1.4);
                    float dStar = sdStar5(starP, 0.048 * starTwinkle, 0.45);
                    float dSub = length(hlP - vec2(-0.065, -0.085)) - (0.020 * (1.0 - 0.12 * sin(u_stepped_time * 12.0)));
                    mHighlight = max(aaStepSoft(dStar, GLASS_DEFOCUS), aaStepSoft(dSub, GLASS_DEFOCUS));
                } else if (isHeart > 0.5) {
                    float hPulse = 1.0 + 0.14 * sin(u_stepped_time * 11.0);
                    float dHeartHl = sdHeart2D(hlP - hlBasePos, 0.048 * hPulse);
                    float dSubDot = length(hlP - vec2(-0.062, -0.082)) - 0.018;
                    mHighlight = max(aaStepSoft(dHeartHl, GLASS_DEFOCUS), aaStepSoft(dSubDot, GLASS_DEFOCUS));
                } else if (isSpiral > 0.5) {
                    vec2 sp1 = rot2(vec2(0.072, 0.078), u_stepped_time * 3.0);
                    vec2 sp2 = rot2(vec2(-0.072, -0.078), u_stepped_time * 3.0);
                    float dS1 = length(hlP - sp1) - 0.026;
                    float dS2 = length(hlP - sp2) - 0.020;
                    mHighlight = max(aaStepSoft(dS1, GLASS_DEFOCUS), aaStepSoft(dS2, GLASS_DEFOCUS));
                } else if (isMusic > 0.5) {
                    float bounce = 0.014 * sin(u_stepped_time * 10.0);
                    float dM1 = length(hlP - (hlBasePos + vec2(0.0, bounce))) - 0.032;
                    float dM2 = length(hlP - vec2(-0.056, -0.078 - bounce)) - 0.022;
                    mHighlight = max(aaStepSoft(dM1, GLASS_DEFOCUS), aaStepSoft(dM2, GLASS_DEFOCUS));
                } else if (isQuestion > 0.5) {
                    float qTwinkle = 1.0 + 0.12 * sin(u_stepped_time * 14.0);
                    vec2 hpVec = (hlP - hlBasePos) / (vec2(0.026, 0.044) * qTwinkle);
                    float dQ1 = (length(hpVec) - 1.0) * 0.026;
                    float dQ2 = length(hlP - vec2(0.068, 0.022)) - 0.012;
                    mHighlight = max(aaStepSoft(dQ1, GLASS_DEFOCUS), aaStepSoft(dQ2, GLASS_DEFOCUS));
                } else {
                    float happyGlow = 1.0 + 0.18 * happy * sin(u_time * 12.0);
                    vec2 hpVec = (hlP - hlBasePos) / (vec2(0.035, 0.046) * happyGlow);
                    float dHl = (length(hpVec) - 1.0) * 0.035;
                    mHighlight = aaStepSoft(dHl, GLASS_DEFOCUS);
                }

                eyeCol = mix(eyeCol, vec3(1.0), mHighlight * mSclera);

                float mOpenEye = mSclera;
                if (lidStrength > 0.005) {
                    // 強膜円（r = 0.50）に沿った自然なアーモンド楕円カーブまぶた
                    float rx = 0.505;
                    float nx = clamp(eyeP.x / rx, -1.0, 1.0);
                    float curveProfile = sqrt(max(0.0, 1.0 - nx * nx));
                    float halfH = 0.505 * clamp(openSpan / 1.12, 0.0, 1.0);

                    // 喜び・ごきげん時は中央がふんわり持ち上がる「⌒」微笑みアーチを加える
                    float archOffset = (0.18 * happy + 0.07 * isMusic) * curveProfile * (1.0 - b);
                    float upperTilt = 0.14 * eyeP.x * isQuestion * (1.0 - b);
                    float upperY = lidCenterY + archOffset + upperTilt + halfH * curveProfile;
                    float lowerY = lidCenterY + archOffset - halfH * curveProfile;

                    // dLid < 0 が開眼部（中央）、dLid > 0 がまぶた部（上下）
                    // 黒い線は描かず、閉じきり付近で滑らかにミント肌へ溶け込ませる
                    float dLid = max(eyeP.y - upperY, lowerY - eyeP.y);
                    float mLid = aaStepSoft(dLid, GLASS_DEFOCUS) * smoothstep(0.94, 0.78, max(b, sl));

                    eyeCol = mix(mintCol, eyeCol, mLid);
                    mOpenEye = mSclera * mLid;
                }

                eyeSurface = mix(eyeSurface, eyeCol, mSclera);

                // なで喜び・熟睡・heart リアクション時のコミカルなピンク丸ほっぺ（セルルック）
                if (happy > 0.01 || isHeart > 0.01) {
                    float cheekAmt = clamp(max(happy, isHeart), 0.0, 1.0);
                    float cheekScale = mix(0.35, 1.0, smoothstep(0.0, 0.55, cheekAmt));
                    float closeBlend = clamp(happy, 0.0, 1.0);
                    float cx = mix(0.57, 0.45, closeBlend);
                    float cy = mix(-0.07, -0.11, closeBlend);

                    vec2 cheekRad = vec2(0.088, 0.068) * cheekScale;
                    vec2 q = (vec2(abs(eyeP.x) - cx, eyeP.y - cy)) / max(cheekRad, vec2(0.001));
                    float dCheek = (length(q) - 1.0) * cheekRad.y;
                    float mCheek = aaStepSoft(dCheek, GLASS_DEFOCUS) * (1.0 - mOpenEye * 0.95);

                    vec3 colCheek = mix(vec3(0.933, 0.451, 0.600), vec3(1.000, 0.584, 0.722), toon1);
                    float dCheekHl = (length(q - vec2(-0.30, 0.28)) - 0.20) * cheekRad.y;
                    float mCheekHl = aaStepSoft(dCheekHl, GLASS_DEFOCUS) * mCheek;
                    colCheek = mix(colCheek, vec3(1.000, 0.855, 0.910), mCheekHl * 0.85);

                    float cheekOpacity = smoothstep(0.0, 0.35, cheekAmt) * mix(0.84, 0.92, happy);
                    eyeSurface = mix(eyeSurface, colCheek, mCheek * cheekOpacity);
                }
            }

            float bodyEdge = smoothstep(0.0, 0.08, max(dot(N, V), 0.0));
            eyeSurface = mix(colOutline, eyeSurface, bodyEdge);
            finalCol = mix(bgCol, eyeSurface, outerAlpha);
        }
    }

    // 表情別セルルック・パーティクルを合成（パースペクティブ投影後の球体上端基準）
    vec4 pt = evalExpressionParticles(sampleUv, topRest * 0.72);
    finalCol = mix(finalCol, pt.rgb, pt.a);

    return finalCol;
}

// 手前側 UI と奥側（目玉＋宇宙）の間にある光沢クリア観測窓ガラスポストエフェクト（すべて固定）
vec3 applyGlassPane(
    vec3 sceneCol,
    vec2 uv,
    float aspect,
    float dEyeEdge
) {
    // 1. 澄んだクリアガラス透過と上部からの微かなフレネル環境光グロス
    vec3 col = sceneCol * vec3(0.96, 0.99, 1.00);
    float topFresnel = pow(smoothstep(-0.35, 1.0, uv.y), 2.2);
    col += vec3(0.18, 0.34, 0.50) * topFresnel * 0.075;

    // 2. 固定・艶やかな鏡面斜めグロス反射（表裏2面反射＋片側シャープな光沢帯）
    float topFade = smoothstep(-0.85, 0.95, uv.y);
    float diag = uv.x * 0.62 + uv.y * 0.88 + uv.x * uv.x * 0.04;

    float dMain = diag - 0.14;
    float glossMain = smoothstep(-0.02, 0.015, dMain) * smoothstep(0.34, 0.02, dMain)
        * (0.032 + 0.045 * topFade);
    float glossSharp = smoothstep(0.032, 0.008, abs(diag + 0.22))
        * (0.026 + 0.036 * topFade);
    float glossSub = smoothstep(0.14, 0.015, abs(diag - 0.72))
        * (0.018 * topFade);
    vec3 colGloss = vec3(0.86, 0.95, 1.00);
    col += colGloss * (glossMain + glossSharp + glossSub);

    // 3. 目玉上縁の繊細なクリア反射（靄ではなくシャープな表面映り込み）
    float entryVis = smoothstep(0.15, 0.95, clamp(u_entry_progress, 0.0, 1.0));
    float eyeRimGloss = exp(-abs(dEyeEdge) * 26.0) * smoothstep(-0.3, 0.6, uv.y) * entryVis;
    col += vec3(0.62, 0.96, 0.88) * eyeRimGloss * 0.045;

    // 4. 磨かれた強化ガラスのシャープな二重ベベル光沢＆ソーダガラス青緑エッジ
    vec2 edgeN = vec2(abs(uv.x) / max(aspect, 0.1), abs(uv.y));
    float boxEdge = max(edgeN.x, edgeN.y);
    float bevelLight = 0.55 + 0.45 * clamp(uv.y * 0.6 - uv.x * 0.25 + 0.3, 0.0, 1.0);
    float innerBevel = smoothstep(0.009, 0.002, abs(boxEdge - 0.956));
    float outerRim = smoothstep(0.972, 0.998, boxEdge);
    float vignette = smoothstep(0.78, 1.25, length(edgeN * vec2(0.85, 0.95)));
    col *= mix(1.0, 0.90, vignette);
    col += vec3(0.86, 0.95, 1.00) * innerBevel * (0.075 + 0.065 * bevelLight);
    col += vec3(0.42, 0.86, 0.78) * outerRim * (0.11 + 0.06 * bevelLight);

    return clamp(col, 0.0, 1.0);
}

void main() {
    float minRes = max(u_resolution.y, 1.0);
    float aspect = u_resolution.x / minRes;
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / (0.5 * minRes);

    // 画面端・ベベル帯の幾何情報を算出
    vec2 edgeN = vec2(abs(uv.x) / max(aspect, 0.1), abs(uv.y));
    vec2 edgeVec = vec2(uv.x / max(aspect, 0.1), uv.y);
    float edgeDist = dot(edgeVec, edgeVec);
    float edgeFactor = clamp(edgeDist, 0.0, 1.5);
    float boxEdge = max(edgeN.x, edgeN.y);
    float bevelZone = smoothstep(0.948, 0.994, boxEdge);

    // ガラス表面の微細な屈折ディストーション（外周曲率＋単一周波ウェーブ＋ベベルプリズム）
    float glassWave = (vnoise(uv * 3.2) - 0.5) * 0.0040;
    vec2 edgeDir = edgeVec / max(length(edgeVec), 1e-4);
    vec2 glassUv = uv
        - uv * (edgeDist * 0.011)
        + vec2(glassWave, -glassWave * 0.7)
        - edgeDir * (bevelZone * 0.024);

    // 画面下部に大きく弧を描き、上 30〜35% のみ見える巨大単眼ジオメトリ
    float R = clamp(aspect * 0.72, 0.95, 1.45);
    float outlineW = (9.5 / minRes) * clamp(R, 0.95, 1.35);
    float R_out = R + outlineW;

    float topRest = -0.28;
    float restCenterY = topRest - R;
    float startCenterY = -1.48 - R - outlineW;
    float centerY = mix(startCenterY, restCenterY, clamp(u_entry_progress, 0.0, 1.0)) + u_eye_offset.y;

    vec3 sc = vec3(u_eye_offset.x, centerY, 0.0);

    // 奥側シーンを 1 回だけ評価
    float eyeMask;
    vec3 sceneCol = evalBehindGlass(glassUv, aspect, minRes, topRest, R, R_out, sc, eyeMask);

    // 球表面からの見かけ距離（ガラス表面映り込み＆擬似色収差用）
    vec3 ro = vec3(0.0, 0.0, 3.2);
    vec3 rdC = normalize(vec3(glassUv, -2.3));
    vec3 ocC = ro - sc;
    float projC = dot(ocC, rdC);
    float dRayC = length(ocC - rdC * projC);
    float dEyeEdge = dRayC - R;

    // 目玉輪郭沿いの擬似 RGB 分散（厚いガラスの屈折による色ずれを解析的に近似）
    float pxUv = 2.0 / minRes;
    float fringeW = pxUv * (1.6 + edgeFactor * 1.8 + bevelZone * 2.0);
    float fringe = smoothstep(fringeW, 0.0, abs(dEyeEdge)) * smoothstep(0.15, 0.95, clamp(u_entry_progress, 0.0, 1.0));
    float side = clamp(edgeVec.x * 1.5 + 0.25, -1.0, 1.0);
    sceneCol += vec3(0.05 * max(side, 0.0), 0.0, 0.06 * max(-side, 0.0)) * fringe;
    sceneCol += vec3(0.03, 0.0, 0.04) * fringe * bevelZone;

    // 観測窓ガラス越しエフェクトを奥側シーン全体に適用
    vec3 finalCol = applyGlassPane(sceneCol, uv, aspect, dEyeEdge);

    fragColor = vec4(finalCol, 1.0);
}
