// One scroll progress value p ∈ [0, 1] drives the whole EXPERIENCE → UNDERSTAND story.
// Every property is a pure function of p, so scrolling backwards replays the
// exact same frames in reverse — nothing is triggered once, nothing can desync.

export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const seg = (p, a, b) => clamp01((p - a) / (b - a));
export const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** visibility window with soft edges */
export const win = (p, a, b, f = 0.025) => smooth(a, a + f, p) * (1 - smooth(b - f, b, p));

/** Stage markers, also used by the progress rail and the nav. */
export const STAGES = [
  { id: 'input', at: 0.13, label: 'Input' },
  { id: 'analyze', at: 0.3, label: 'Analyze' },
  { id: 'reconstruct', at: 0.64, label: 'Reconstruct' },
  { id: 'relight', at: 0.86, label: 'Relight' },
];

export const TEXT_WINDOWS = {
  hero: [-1, 0.045],
  intro: [0.055, 0.205],
  input: [0.085, 0.205],
  analyze: [0.215, 0.43],
  reconstruct: [0.45, 0.755],
  relightTop: [0.775, 1.2],
  relight: [0.775, 0.905],
  final: [0.915, 1.2],
};

export function stageState(p) {
  const intro = ease(seg(p, 0.0, 0.1));
  const scan = seg(p, 0.2, 0.42);
  const depthIn = ease(seg(p, 0.19, 0.225));
  const depthOut = ease(seg(p, 0.435, 0.53));
  const relief = ease(seg(p, 0.44, 0.57));
  const explode = ease(seg(p, 0.585, 0.68));
  const collapse = ease(seg(p, 0.755, 0.845));
  const relight = ease(seg(p, 0.8, 0.9));
  const ex = explode * (1 - collapse);

  // Rotation stays modest: a depth map is not a full 3D scan, so large angles
  // would expose stretched texels at the silhouettes.
  let rotY = lerp(0, 0.34, intro);
  rotY = lerp(rotY, 0.24, ease(scan));
  rotY = lerp(rotY, 0.56, relief);
  rotY = lerp(rotY, 0.58, explode);
  rotY = lerp(rotY, 0.0, collapse);

  let rotX = lerp(0, 0.09, intro);
  rotX = lerp(rotX, 0.13, relief);
  rotX = lerp(rotX, 0.0, collapse);

  let camK = lerp(1, 1.12, intro);
  camK = lerp(camK, 1.78, explode);
  camK = lerp(camK, 1.04, collapse);

  // horizontal placement of the object in the tech scene (fraction of view width)
  // the object stays centred, like the hero frame (layout: image centre, text in the corners)
  const shiftX = 0;

  return {
    intro,
    scanY: lerp(1.04, -0.04, scan),
    scanVis: smooth(0.19, 0.215, p) * (1 - smooth(0.415, 0.44, p)),
    depthMix: depthIn * (1 - depthOut),
    scanRelief: 0.035 * depthIn,
    relief,
    ex,
    explode,
    collapse,
    relight,
    wire: smooth(0.47, 0.54, p) * (1 - smooth(0.7, 0.8, p)) * 0.55,
    rotY,
    rotX,
    camK,
    shiftX,
  };
}
