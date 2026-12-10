import * as THREE from 'three';

/**
 * Source images and their pre-computed maps.
 * Depth: Depth Anything V2 (base), run once per image, normalised 0.5–99.8 percentile.
 * Normal: derived from that depth (Sobel on a lightly smoothed height field),
 *         rg = normal.xy, b = cavity occlusion.
 */
export const SUBJECTS = {
  portrait: {
    label: 'Portrait',
    note: 'Studio portrait, soft key',
    credit: 'https://unsplash.com/photos/a-woman-with-long-hair-6Z57z0wgu_E',
    // anchor points in uv space, used for the layer connectors
    anchors: [
      [0.499, 0.568], // nose tip
      [0.411, 0.649], // left eye
      [0.589, 0.649], // right eye
      [0.5, 0.493],   // lips
      [0.5, 0.744],   // forehead
    ],
  },
  sculpture: {
    label: 'Sculpture',
    note: 'Marble bust, hard side light',
    credit: 'https://unsplash.com/photos/ancient-man-statue-jpBx2YFfVAU',
  },
};

const imageCache = new Map();

// optional URL override (used by the in-browser test harness); production loads files as-is
const resolve = (url) => (window.RELUMA_ASSET_MAP && window.RELUMA_ASSET_MAP[url]) || url;

export function loadImage(path) {
  const url = resolve(path);
  if (imageCache.has(url)) return imageCache.get(url);
  const p = new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${url}`));
    img.src = url;
  });
  imageCache.set(url, p);
  return p;
}

/** Loads (once) the three images of a subject. */
export async function loadSubjectImages(name, { small = false } = {}) {
  const base = `assets/${name}`;
  const [photo, depth, normal] = await Promise.all([
    loadImage(small ? `${base}-sm.jpg` : `${base}.jpg`),
    loadImage(`${base}-depth.png`),
    loadImage(`${base}-normal.png`),
  ]);
  return { photo, depth, normal };
}

/** Wraps already decoded images in textures for a given renderer. */
export function makeTextureSet(images, renderer) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const wrap = (img, { mips = true } = {}) => {
    const t = new THREE.Texture(img);
    t.colorSpace = THREE.NoColorSpace; // lighting does its own gamma handling
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = mips;
    t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = Math.min(8, maxAniso);
    t.needsUpdate = true;
    return t;
  };
  return {
    photo: wrap(images.photo),
    depth: wrap(images.depth, { mips: false }),
    normal: wrap(images.normal, { mips: false }),
  };
}

export function disposeTextureSet(set) {
  if (!set) return;
  set.photo.dispose();
  set.depth.dispose();
  set.normal.dispose();
}
