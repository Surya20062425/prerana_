import * as THREE from 'three';
import { relightVertex, relightFragment } from './shaders.js';

export const PLANE_W = 1;
export const PLANE_H = 1.25; // every RELUMA source is 4:5

export const BG = new THREE.Color(0x080808);

/** Default uniform values. Everything the scene animates lives here. */
function defaults(set) {
  return {
    uPhoto: { value: set.photo },
    uDepth: { value: set.depth },
    uNormal: { value: set.normal },
    uTexel: { value: new THREE.Vector2(1 / 720, 1 / 900) },
    uSize: { value: new THREE.Vector2(PLANE_W, PLANE_H) },
    uDisp: { value: 0 },
    uScanY: { value: 1.2 },
    uScanRelief: { value: 0 },
    uDetail: { value: 1.6 },

    uMode: { value: 0 },
    uLightPos: { value: new THREE.Vector3(0, 0, 0.35) },
    uLightColor: { value: new THREE.Color(1, 0.95, 0.88) },
    uLightInt: { value: 1 },
    uRadius: { value: 0.55 },
    uSoft: { value: 0.5 },
    uAmbient: { value: 0.72 },
    uSpec: { value: 0.35 },
    uNormalStr: { value: 1 },
    uVH: { value: 0.18 },
    uShadow: { value: 0.75 },
    uCamLocal: { value: new THREE.Vector3(0, 0, 3) },

    uDepthMix: { value: 0 },
    uBand: { value: 0 },
    uWire: { value: 0 },
    uDepthView: { value: 0 },
    uOriginal: { value: 0 },
    uOpacity: { value: 1 },
    uFade: { value: 0 },
    uBg: { value: new THREE.Vector3(BG.r, BG.g, BG.b) },
    uMelt: { value: 0 }, // portfolio port
    uTopCut: { value: 2 }, // portfolio port: > 1 = no cut
  };
}

export function createRelightMaterial(set, { mode = 0, transparent = false } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: defaults(set),
    vertexShader: relightVertex,
    fragmentShader: relightFragment,
    transparent,
    depthWrite: !transparent,
    extensions: { derivatives: true },
  });
  m.uniforms.uMode.value = mode;
  return m;
}

/** Swap the three textures of a material (playground image switch). */
export function setTextures(material, set) {
  material.uniforms.uPhoto.value = set.photo;
  material.uniforms.uDepth.value = set.depth;
  material.uniforms.uNormal.value = set.normal;
}
