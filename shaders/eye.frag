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

    // ベース宇宙グラデーション（#070B18 〜 #0D152B）
    float vGrad = clamp(uv.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 colVoid = vec3(0.027, 0.043, 0.094); // #070B18
    vec3 colDeep = vec3(0.051, 0.082, 0.169); // #0D152B
    vec3 bg = mix(colVoid, colDeep, smoothstep(0.0, 1.0, vGrad));

    // ドメインワーピング付き 3 階調量子化星雲
    vec2 np = uv * 1.45 + parallax * 0.55;
    float warp = fbm3(np + vec2(t * 0.65, -t * 0.42));
    float neb = fbm3(np + vec2(warp * 1.35 - t * 0.3, warp * 0.95 + t * 0.25));

    vec3 colNeb1 = vec3(0.071, 0.118, 0.239); // #121E3D
    vec3 colNeb2 = vec3(0.102, 0.169, 0.322); // #1A2B52
    vec3 colNeb3 = vec3(0.106, 0.235, 0.306); // #1B3C4E（ミントシアン星雲帯）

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

// 2D 回転
vec2 rot2(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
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

// ガラス越しにわずかに焦点が奥まった柔らかいアンチエイリアス
const float GLASS_DEFOCUS = 2.2;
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
    if (u_drowsy > 0.02) {
        float dr = clamp(u_drowsy, 0.0, 1.0);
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
        float outerAlpha = clamp(sqrt(discOut) * minRes * 0.16, 0.0, 1.0);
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
                float isGitHub  = (u_hover_target == 1) ? hp : 0.0;
                float isX       = (u_hover_target == 2) ? hp : 0.0;
                float isMisskey = (u_hover_target == 3) ? hp : 0.0;

                float xPulse = 1.0 + isX * 0.065 * sin(u_stepped_time * 16.0);

                float irisHalfH = 0.095 * xPulse;
                float irisRadius = 0.132 * xPulse;
                float dIris = sdCapsule2D(eyeP, vec2(0.0, -irisHalfH), vec2(0.0, irisHalfH), irisRadius);
                float mIris = aaStepSoft(dIris, GLASS_DEFOCUS);

                float pupilHalfH = 0.050 + isGitHub * 0.016 + isMisskey * 0.010;
                float pupilRadius = 0.044 - isGitHub * 0.024 + isMisskey * 0.016;
                float dPupil = sdCapsule2D(eyeP, vec2(0.0, -pupilHalfH), vec2(0.0, pupilHalfH), pupilRadius);
                float mPupil = aaStepSoft(dPupil, GLASS_DEFOCUS);

                vec3 scleraCol = mix(colScleraShadow, colScleraLight, toon1);
                vec3 irisCol   = mix(colIrisShadow, colIrisLight, toon1);
                vec3 pupilCol  = mix(colPupilShadow, colPupilLight, toon1);

                if (isX > 0.01) {
                    float ringPhase = 0.5 + 0.5 * step(0.0, sin(u_stepped_time * 18.0));
                    float dRing = abs(dIris + 0.012) - 0.012;
                    float mRing = aaStepSoft(dRing, GLASS_DEFOCUS) * isX * mix(0.6, 1.0, ringPhase);
                    irisCol = mix(irisCol, colIrisRing, mRing);
                }

                vec3 eyeCol = scleraCol;
                eyeCol = mix(eyeCol, irisCol, mIris);
                eyeCol = mix(eyeCol, pupilCol, mPupil);

                vec2 hlBasePos = vec2(0.068, 0.095);
                float mHighlight = 0.0;

                if (isGitHub > 0.5) {
                    float spScale = 1.0 + 0.15 * sin(u_stepped_time * 14.0);
                    float dSp = sdCrossSparkle(eyeP - hlBasePos, 0.056 * spScale, 0.016 * spScale);
                    mHighlight = aaStepSoft(dSp, GLASS_DEFOCUS);
                } else if (isMisskey > 0.5) {
                    float starTwinkle = 1.0 + 0.12 * sin(u_stepped_time * 12.0);
                    vec2 starP = rot2(eyeP - hlBasePos, u_stepped_time * 1.4);
                    float dStar = sdStar5(starP, 0.048 * starTwinkle, 0.45);
                    float dSub = length(eyeP - vec2(-0.065, -0.085)) - (0.020 * (1.0 - 0.12 * sin(u_stepped_time * 12.0)));
                    mHighlight = max(aaStepSoft(dStar, GLASS_DEFOCUS), aaStepSoft(dSub, GLASS_DEFOCUS));
                } else {
                    vec2 hpVec = (eyeP - hlBasePos) / vec2(0.035, 0.046);
                    float dHl = (length(hpVec) - 1.0) * 0.035;
                    mHighlight = aaStepSoft(dHl, GLASS_DEFOCUS);
                }

                eyeCol = mix(eyeCol, vec3(1.0), mHighlight * mSclera);

                float b = clamp(u_blink, 0.0, 1.0);
                float dl = clamp(u_drowsy_lid, 0.0, 1.0);
                if (b > 0.005 || dl > 0.005) {
                    float topY = mix(0.56, -0.30, dl);
                    float botY = mix(-0.56, -0.34, dl);
                    topY = mix(topY, 0.0, b);
                    botY = mix(botY, 0.0, b);

                    float lidStrength = max(b, dl);
                    float lidCurve = 0.06 * eyeP.x * eyeP.x * (1.0 - lidStrength);
                    float yAdj = eyeP.y + lidCurve;

                    // dLid < 0 が開眼部（中央）、dLid > 0 がまぶた部（上下）
                    float dLid = max(yAdj - topY, botY - yAdj);
                    float lidW = mix(0.014, 0.022, lidStrength);
                    // 開口部を線幅ぶん内側に縮め、閉じかけの2本の線の隙間に白目や瞳の縞が残らないようにする
                    float mLid = aaStepSoft(dLid + lidW, GLASS_DEFOCUS);
                    float mLidLine = aaStepSoft(abs(dLid) - lidW, GLASS_DEFOCUS) * mSclera * smoothstep(0.03, 0.14, lidStrength);

                    eyeCol = mix(mintCol, eyeCol, mLid);
                    eyeCol = mix(eyeCol, colOutline, mLidLine);
                }

                eyeSurface = mix(eyeSurface, eyeCol, mSclera);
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

// 手前側 UI と奥側（目玉＋宇宙）の間にある厚い観測窓ガラス風ポストエフェクト（すべて固定・非まぶしい強度）
vec3 applyGlassPane(
    vec3 sceneCol,
    vec2 uv,
    float aspect,
    float frostMask,
    float eyeMaskCenter,
    float dEyeEdge
) {
    // 1. ソーダ石灰ガラス特有の透過吸収と環境光ベールによる黒レベル微持ち上げ
    vec3 col = sceneCol * vec3(0.91, 0.96, 0.985);
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(luma), 0.06 + 0.04 * eyeMaskCenter);

    vec3 ambientVeil = mix(
        vec3(0.015, 0.028, 0.046),
        vec3(0.028, 0.052, 0.076),
        smoothstep(-0.9, 1.0, uv.y)
    );
    col = col * 0.93 + ambientVeil;

    // 擬似ソフト拡散（5タップぼかしの代わりに明るさを平均方向へ寄せ、ガラス越しにわずかに奥まった見え方を作る）
    col = mix(col, vec3(dot(col, vec3(0.333))) * 0.6 + col * 0.4, 0.04 + 0.05 * frostMask);

    // 擬似ブラー靄：ぼかした目玉シルエットの代理色を薄く混ぜ、厚いガラス越しの霞みを再現
    float entryVis = smoothstep(0.15, 0.95, clamp(u_entry_progress, 0.0, 1.0));
    float softSil = smoothstep(0.07, -0.09, dEyeEdge) * entryVis;
    vec3 hazeProxy = mix(vec3(0.05, 0.09, 0.15), vec3(0.56, 0.82, 0.78), softSil);
    col = mix(col, hazeProxy, 0.10 + 0.10 * frostMask);
    // 全体にごく淡い乳白ブルーの霧
    col = mix(col, vec3(0.30, 0.42, 0.52), 0.035 + 0.05 * frostMask);

    // 2. 目玉の明かりによるガラス内面への控えめな照り返し（Glass Proximity Scatter）
    float haloOuter = exp(-max(dEyeEdge, 0.0) * 7.5) * smoothstep(-0.28, 0.06, dEyeEdge);
    float haloInner = smoothstep(0.10, -0.22, dEyeEdge) * (0.30 + 0.70 * frostMask);
    float scatter = (haloOuter * (0.55 + 0.65 * frostMask) + haloInner * 0.28) * entryVis;
    col += vec3(0.54, 0.90, 0.82) * scatter * 0.10;

    // 3. 固定・まぶしくない自然な斜めガラス反射（上側から下側へ自然にフェード）
    float topFade = smoothstep(-0.95, 0.95, uv.y);
    float diag = uv.x * 0.68 + uv.y * 0.92 + uv.x * uv.x * 0.055;
    float stripeWide = smoothstep(0.32, 0.12, abs(diag - 0.16)) * (0.012 + 0.014 * topFade);
    float stripeThin = smoothstep(0.075, 0.025, abs(diag + 0.24)) * (0.012 + 0.016 * topFade);
    float stripeSub  = smoothstep(0.18, 0.04, abs(diag - 0.78)) * (0.008 * topFade);
    vec3 colSheen = vec3(0.82, 0.93, 1.00);
    col += colSheen * (stripeWide + stripeThin + stripeSub);

    // 4. 繊細なフロストムラ・結露微粒子・固定ヘアライン
    col = mix(col, vec3(0.42, 0.60, 0.72), frostMask * 0.045);

    float microLine = smoothstep(0.008, 0.002, abs(fract((uv.x * 0.8 + uv.y * 1.1) * 4.5) - 0.5))
        * step(0.84, vnoise(uv * 2.2 + vec2(3.1, 7.4))) * 0.008;
    col += vec3(0.659, 0.953, 0.847) * microLine;

    // 結露微粒子は vnoise ではなく軽量な 1 回ハッシュで生成
    float dewMask = step(0.992, hash21(floor(uv * 90.0))) * (0.35 + 0.65 * frostMask);
    col += vec3(0.72, 0.90, 0.98) * dewMask * 0.014;

    // 5. 厚い強化ガラスの二重ベベルエッジ＆ソーダガラス青緑リム＋穏やかな周辺減光
    vec2 edgeN = vec2(abs(uv.x) / max(aspect, 0.1), abs(uv.y));
    float boxEdge = max(edgeN.x, edgeN.y);
    float innerBevel = smoothstep(0.014, 0.003, abs(boxEdge - 0.956));
    float outerRim = smoothstep(0.968, 0.996, boxEdge);
    float vignette = smoothstep(0.75, 1.24, length(edgeN * vec2(0.84, 0.94)));
    col *= mix(1.0, 0.87, vignette);
    col += vec3(0.74, 0.90, 0.98) * innerBevel * 0.055;
    col += vec3(0.35, 0.79, 0.72) * outerRim * 0.115;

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

    // 固定フロストマスク（1回の vnoise で四隅と下端〜目玉周辺に広がる自然な艶ムラを生成）
    float baseFrost = smoothstep(0.40, 0.80, vnoise(uv * 2.2 + vec2(4.2, -1.9)));
    float cornerBias = smoothstep(0.45, 1.15, length(edgeN));
    float bottomBias = smoothstep(0.25, -0.95, uv.y) * 0.35;
    float frostMask = clamp(baseFrost * (0.35 + 0.65 * max(cornerBias, bottomBias)), 0.0, 1.0);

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

    // 奥側シーンを 1 回だけ評価（軽量化のため 5 タップを廃止）
    float eyeMask;
    vec3 sceneCol = evalBehindGlass(glassUv, aspect, minRes, topRest, R, R_out, sc, eyeMask);

    // 球表面からの見かけ距離（ガラス内面照り返しハロー＆擬似色収差用）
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
    vec3 finalCol = applyGlassPane(sceneCol, uv, aspect, frostMask, eyeMask, dEyeEdge);

    fragColor = vec4(finalCol, 1.0);
}
