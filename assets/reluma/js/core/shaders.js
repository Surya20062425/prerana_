// RELUMA — depth-aware relighting shaders.
// All lighting happens in the plane's local space:
//   x ∈ [-0.5, 0.5], y ∈ [-0.625, 0.625] (4:5 image), z = height from the depth map.
// The same material renders the hero portrait, the 2.5D mesh in the
// technology scene and the playground viewer, so the light model is identical everywhere.

export const relightVertex = /* glsl */ `
  uniform sampler2D uDepth;
  uniform vec2  uTexel;
  uniform float uDisp;        // geometric displacement (local units)
  uniform float uScanY;       // uv.y of the scan line (1 = top, nothing scanned)
  uniform float uScanRelief;  // early relief that appears behind the scan line
  uniform float uDetail;      // local form boost (nose, cheekbones, eye sockets)

  varying vec2  vUv;
  varying vec3  vLocal;
  varying float vH;

  // 9-tap smoothed height: hides 8-bit steps and softens silhouette jumps,
  // which keeps the 2.5D surface from tearing at depth discontinuities.
  float smoothHeight(vec2 uv) {
    vec2 o = uTexel * 3.0;
    float h = texture2D(uDepth, uv).r * 0.28;
    h += texture2D(uDepth, uv + vec2( o.x, 0.0)).r * 0.12;
    h += texture2D(uDepth, uv + vec2(-o.x, 0.0)).r * 0.12;
    h += texture2D(uDepth, uv + vec2(0.0,  o.y)).r * 0.12;
    h += texture2D(uDepth, uv + vec2(0.0, -o.y)).r * 0.12;
    h += texture2D(uDepth, uv + o).r * 0.06;
    h += texture2D(uDepth, uv - o).r * 0.06;
    h += texture2D(uDepth, uv + vec2(o.x, -o.y)).r * 0.06;
    h += texture2D(uDepth, uv + vec2(-o.x, o.y)).r * 0.06;
    return h;
  }

  // wide average of the depth: the overall head shape, used to lift local detail
  float broadHeight(vec2 uv) {
    vec2 o = uTexel * 30.0;
    float h = 0.0;
    h += texture2D(uDepth, uv + vec2( o.x, 0.0)).r;
    h += texture2D(uDepth, uv + vec2(-o.x, 0.0)).r;
    h += texture2D(uDepth, uv + vec2(0.0,  o.y)).r;
    h += texture2D(uDepth, uv + vec2(0.0, -o.y)).r;
    h += texture2D(uDepth, uv + o * 0.7).r;
    h += texture2D(uDepth, uv - o * 0.7).r;
    h += texture2D(uDepth, uv + vec2(o.x, -o.y) * 0.7).r;
    h += texture2D(uDepth, uv + vec2(-o.x, o.y) * 0.7).r;
    return h / 8.0;
  }

  void main() {
    vUv = uv;
    float h0 = smoothHeight(uv);
    float h = h0 + uDetail * (h0 - broadHeight(uv)) * smoothstep(0.15, 0.45, h0);
    vH = h;
    float scanned = smoothstep(uScanY - 0.015, uScanY + 0.015, uv.y);
    float d = uDisp + uScanRelief * scanned;
    vec3 p = position;
    p.z += (h - 0.35) * d;
    vLocal = p;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

export const relightFragment = /* glsl */ `
  precision highp float;

  uniform sampler2D uPhoto;   // grayscale source (sRGB)
  uniform sampler2D uDepth;   // relative depth, 1 = near
  uniform sampler2D uNormal;  // rg = normal.xy, b = cavity / ambient occlusion
  uniform vec2  uTexel;
  uniform vec2  uSize;

  uniform int   uMode;        // 0 relit photo · 1 depth layer · 2 flat photo
  uniform vec3  uLightPos;    // local space
  uniform vec3  uLightColor;
  uniform float uLightInt;
  uniform float uRadius;
  uniform float uSoft;
  uniform float uAmbient;     // how much of the original exposure is kept
  uniform float uSpec;
  uniform float uNormalStr;
  uniform float uVH;          // virtual height used for light & shadow
  uniform float uShadow;
  uniform vec3  uCamLocal;

  uniform float uScanY;
  uniform float uDepthMix;
  uniform float uBand;
  uniform float uWire;
  uniform float uDepthView;   // playground: show depth map
  uniform float uOriginal;    // 1 = show untouched photo
  uniform float uOpacity;
  uniform float uFade;        // fades to background (image swaps)
  uniform vec3  uBg;
  uniform float uTopCut;      // portfolio port: uv.y above this is the photo's top padding, rendered fully transparent
  uniform float uMelt;        // portfolio port: 1 = background and plane edges melt into the page (uBg)

  varying vec2  vUv;
  varying vec3  vLocal;
  varying float vH;

  float heightAt(vec2 uv) { return (texture2D(uDepth, uv).r - 0.35) * uVH; }

  vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }
  vec3 toGamma(vec3 c)  { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }

  vec3 depthColor(float h) {
    float v = pow(clamp(h, 0.0, 1.0), 0.85);
    // near = light, far = dark; a faint warm bias on the near planes
    return mix(vec3(v), vec3(v) * vec3(1.0, 0.95, 0.88), v * 0.5);
  }

  // Soft shoulder: keeps the photo's own values below 0.75 and rolls highlights off.
  vec3 shoulder(vec3 c) {
    vec3 over = max(c - 0.75, 0.0);
    return min(c, vec3(0.75)) + over / (1.0 + over * 1.6);
  }

  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

  void main() {
    vec3 photo = texture2D(uPhoto, vUv).rgb;
    float lum = photo.r;
    vec4  nTex = texture2D(uNormal, vUv);
    float ao = mix(1.0, nTex.b, 0.85);
    float h = texture2D(uDepth, vUv).r;

    vec3 col;

    if (uMode == 1) {
      col = depthColor(h);
    } else if (uMode == 2) {
      col = photo;
    } else {
      // ---- surface ----------------------------------------------------
      vec2 nxy = (nTex.rg * 2.0 - 1.0) * uNormalStr;
      vec3 n = normalize(vec3(nxy, sqrt(max(0.02, 1.0 - dot(nxy, nxy)))));
      vec3 pos = vec3(vLocal.xy, heightAt(vUv));

      // ---- light ------------------------------------------------------
      vec3 L = uLightPos - pos;
      float dist = length(L);
      vec3 l = L / dist;
      float wrap = 0.15 + uSoft * 0.55;
      float ndl = clamp((dot(n, l) + wrap) / (1.0 + wrap), 0.0, 1.0);
      ndl = mix(ndl, ndl * ndl * (3.0 - 2.0 * ndl), 0.35);

      float r = max(uRadius, 0.05);
      // gaussian falloff over the 3D distance: a local pool of light, softer edges with uSoft
      float att = exp(-(dist * dist) / (r * r) * mix(3.0, 1.35, uSoft));

      // ---- approximate self-shadowing: march the height field toward the light
      float shadow = 1.0;
      if (uShadow > 0.001) {
        float occ = 0.0;
        float reach = min(1.0, 0.26 / max(length(L.xy), 1e-3));
        float j = hash(vUv * 731.0) * 0.8;
        for (int i = 1; i <= 14; i++) {
          float f = (float(i) + j) / 14.0 * reach;
          vec3 s = pos + L * f;
          vec2 suv = s.xy / uSize + 0.5;
          float sh = heightAt(suv);
          occ = max(occ, smoothstep(0.0, 0.004 + uSoft * 0.016, sh - s.z) * (1.0 - f * 0.6));
        }
        shadow = 1.0 - occ * uShadow;
      }

      // ---- specular (moderate, only on light surfaces: skin, marble, concrete)
      vec3 v = normalize(uCamLocal - pos);
      vec3 hv = normalize(l + v);
      float gloss = mix(70.0, 14.0, uSoft);
      float specMask = smoothstep(0.22, 0.75, lum);
      float spec = pow(max(dot(n, hv), 0.0), gloss) * uSpec * specMask * (gloss + 8.0) / 80.0;

      // ---- combine in linear space --------------------------------------
      vec3 lin = toLinear(photo);
      vec3 albedo = lin * 0.78 + 0.05 * smoothstep(0.03, 0.35, lum);
      vec3 base = lin * uAmbient * mix(1.0, ao, 0.45);
      vec3 added = (albedo * ndl * 1.25 + spec) * att * shadow * ao * uLightInt * uLightColor;
      col = toGamma(shoulder(base + added));

      // ---- scan / analysis overlays ----------------------------------
      float scanned = smoothstep(uScanY - 0.0035, uScanY + 0.0035, vUv.y);
      col = mix(col, depthColor(h), uDepthMix * scanned);

      float bandD = abs(vUv.y - uScanY);
      float band = exp(-bandD * 420.0) * 0.9 + exp(-bandD * 60.0) * 0.18;
      col += vec3(1.0, 0.94, 0.84) * band * uBand;

      // sparse sample markers trailing the scan line
      vec2 g = vUv * vec2(36.0, 45.0);
      vec2 gf = abs(fract(g) - 0.5);
      float dotM = smoothstep(0.09, 0.0, max(gf.x, gf.y) - 0.0) * step(0.62, hash(floor(g)));
      float trail = scanned * exp(-(vUv.y - uScanY) * 14.0);
      col += vec3(1.0, 0.9, 0.75) * dotM * trail * uBand * 0.55;

      // mesh lines (every 5th geometry row/column)
      if (uWire > 0.001) {
        vec2 q = vUv * vec2(48.0, 60.0);
        vec2 w = abs(fract(q - 0.5) - 0.5) / fwidth(q);
        float line = 1.0 - min(min(w.x, w.y), 1.0);
        col = mix(col, vec3(0.92, 0.9, 0.86), line * uWire * 0.32);
      }

      col = mix(col, depthColor(h), uDepthView);
      col = mix(col, photo, uOriginal);

      // portfolio port: the photo's own dark background (dark and far) and a soft edge vignette fade to the
      // exact page colour, so the hero and the final photo show no rectangle
      if (uMelt > 0.001) {
        float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x) * smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
        float bgm = (1.0 - smoothstep(0.035, 0.12, lum)) * (1.0 - smoothstep(0.3, 0.5, h));
        col = mix(col, uBg, uMelt * (1.0 - edge * (1.0 - bgm)));
      }
    }

    col = mix(col, uBg, uFade);
    float keep = 1.0 - smoothstep(uTopCut - 0.02, uTopCut, vUv.y);
    gl_FragColor = vec4(col, uOpacity * keep);
  }
`;

// A thin sheet of light that cuts through the image during ANALYZE.
export const scanVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const scanFragment = /* glsl */ `
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float edgeX = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
    // brightest where the sheet meets the surface (v ≈ 0.35), fading into depth
    float d = vUv.y - 0.35;
    float core = exp(-abs(d) * 30.0) * 0.9 + exp(-abs(d) * 5.0) * 0.25;
    float a = edgeX * core * uOpacity;
    gl_FragColor = vec4(vec3(1.0, 0.95, 0.86) * a, a);
  }
`;

// Small virtual light source drawn in the 3D scene (RELIGHT stage).
export const glowVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec2 scale = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
    mv.xy += position.xy * scale;
    gl_Position = projectionMatrix * mv;
  }
`;

export const glowFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float core = smoothstep(0.16, 0.0, d);
    float halo = exp(-d * 5.5) * 0.55;
    float a = (core + halo) * uOpacity * smoothstep(1.0, 0.7, d);
    gl_FragColor = vec4(mix(uColor, vec3(1.0), core) * a, a);
  }
`;
