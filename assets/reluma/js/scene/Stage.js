import * as THREE from 'three';
import { createRelightMaterial, PLANE_W, PLANE_H, BG } from '../core/relightMaterial.js';
import { scanVertex, scanFragment, glowVertex, glowFragment } from '../core/shaders.js';
import { lerp, smooth } from './timeline.js';
import { makeTextureSet, disposeTextureSet } from '../core/assets.js';

const FOV = 30;
const D0 = 4;
const DISP_FULL = 0.25; // portfolio port: +25% relief (was 0.2)

/**
 * The single WebGL scene shared by HERO and TECHNOLOGY.
 * One plane geometry, one textured surface: the hero portrait *is* the mesh
 * that is later scanned, displaced, exploded into layers and relit.
 */
export class Stage {
  constructor(canvas, images, anchors, { mobile = false, mirror = false, topCut = 2 } = {}) {
    this.canvas = canvas;
    // portfolio port: mirror = the layers fan out to the other side (the subject looks left)
    this.mx = mirror ? -1 : 1;
    this.mobile = mobile;
    // ?capture keeps the drawn frame readable, so design-import tools can grab the canvas as an image
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: /[?&]capture\b/.test(location.search) });
    this.renderer.setClearColor(BG, 0); // portfolio port: transparent, the page shows through
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75));
    // one texture set, shared by the mesh and both exploded layers
    const textures = makeTextureSet(images, this.renderer);
    this.textures = textures;
    const depthImage = images.depth;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 50);
    this.camera.position.set(0, 0, D0);

    this.group = new THREE.Group();
    this.scene.add(this.group);

    const segX = mobile ? 120 : 216;
    const segY = Math.round(segX * 1.25);
    this.geometry = new THREE.PlaneGeometry(PLANE_W, PLANE_H, segX, segY);

    // 03 / DEPTH MESH — the hero portrait itself
    this.matMesh = createRelightMaterial(textures);
    this.mesh = new THREE.Mesh(this.geometry, this.matMesh);
    this.mesh.renderOrder = 2;
    this.group.add(this.mesh);

    // 02 / DEPTH MAP and 01 / RGB IMAGE — flat layers that separate from the mesh
    this.matDepth = createRelightMaterial(textures, { mode: 1, transparent: true });
    this.depthLayer = new THREE.Mesh(this.geometry, this.matDepth);
    this.depthLayer.renderOrder = 1;
    this.group.add(this.depthLayer);

    this.matRgb = createRelightMaterial(textures, { mode: 2, transparent: true });
    this.rgbLayer = new THREE.Mesh(this.geometry, this.matRgb);
    this.rgbLayer.renderOrder = 0;
    this.group.add(this.rgbLayer);

    // corner ticks around each layer
    // portfolio port: the padded top of the photo is cut away (transparent) in every layer
    [this.matMesh, this.matDepth, this.matRgb].forEach((m) => { m.uniforms.uTopCut.value = topCut; });
    this.matMesh.transparent = true;
    this.ticks = [this.mesh, this.depthLayer, this.rgbLayer].map((layer) => {
      const t = makeCornerTicks(topCut);
      layer.add(t);
      return t;
    });

    // scan sheet: a plane perpendicular to the photo, intersecting its surface
    this.scanMat = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: scanVertex,
      fragmentShader: scanFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.scanSheet = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_W * 1.16, 0.5), this.scanMat);
    this.scanSheet.rotation.x = Math.PI / 2; // lies in the plane's XZ plane
    this.scanSheet.renderOrder = 4;
    this.mesh.add(this.scanSheet);

    // visible light source used in RELIGHT
    this.glowMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(1, 0.93, 0.82) }, uOpacity: { value: 0 } },
      vertexShader: glowVertex,
      fragmentShader: glowFragment,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.glowMat);
    this.glow.scale.setScalar(0.09);
    this.glow.renderOrder = 6;
    this.group.add(this.glow);

    // connectors between matching points of the three layers
    this.anchors = anchors || [];
    this.depthSampler = makeDepthSampler(depthImage);
    const segs = this.anchors.length * 2;
    this.connGeo = new THREE.BufferGeometry();
    this.connGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segs * 2 * 3), 3));
    this.connMat = new THREE.LineBasicMaterial({ color: 0xf2e6d2, transparent: true, opacity: 0, depthWrite: false });
    this.connectors = new THREE.LineSegments(this.connGeo, this.connMat);
    this.connectors.renderOrder = 5;
    this.connectors.frustumCulled = false;
    this.group.add(this.connectors);

    this.heroRect = { x: 0, y: 0, w: 1, h: 1 };
    this.size = { w: 1, h: 1 };
    this.raycaster = new THREE.Raycaster();
    this._v = new THREE.Vector3();
    this._plane = new THREE.Plane();
    this._ndc = new THREE.Vector2();
    this.lightLocal = new THREE.Vector3(-0.2, 0.2, 0.32);
    // intro: the photo rises out of the dark first, the cursor light follows
    this.introPhoto = 1;
    this.introLight = 1;
  }

  resize(w, h, heroRect) {
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (heroRect) this.heroRect = heroRect;
  }

  /** world-space height and width visible at the origin for the base camera distance */
  viewSize() {
    const Hv = 2 * D0 * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    return { Hv, Wv: Hv * this.camera.aspect };
  }

  /** Converts a pointer position (px, relative to the canvas) to a light position in mesh space. */
  pointerToLight(px, py, height) {
    this._ndc.set((px / this.size.w) * 2 - 1, -(py / this.size.h) * 2 + 1);
    this.raycaster.setFromCamera(this._ndc, this.camera);
    this.mesh.updateMatrixWorld();
    const n = new THREE.Vector3(0, 0, 1).transformDirection(this.mesh.matrixWorld);
    const o = new THREE.Vector3().setFromMatrixPosition(this.mesh.matrixWorld);
    this._plane.setFromNormalAndCoplanarPoint(n, o);
    const hit = this.raycaster.ray.intersectPlane(this._plane, this._v);
    if (!hit) return null;
    const local = this.mesh.worldToLocal(hit.clone());
    local.z = height;
    return local;
  }

  /**
   * @param s     stage state from timeline.js
   * @param hero  { light: Vector3 (mesh-local), intensity }
   * @param t     seconds
   */
  update(s, hero, t) {
    const { Hv, Wv } = this.viewSize();
    const { w, h } = this.size;
    const r = this.heroRect;

    // ---- object placement: hero rect → centred technology object -------------
    const sHero = ((r.h / h) * Hv) / PLANE_H;
    const hx = ((r.x + r.w / 2) / w - 0.5) * Wv;
    const hy = -((r.y + r.h / 2) / h - 0.5) * Hv;

    const narrow = w / h < 0.9;
    let sTech = (0.65 * Hv) / PLANE_H;
    if (narrow) sTech = Math.min(sTech, (0.78 * Wv) / PLANE_W);
    const tx = narrow ? 0 : s.shiftX * Wv;
    const ty = narrow ? -0.04 * Hv : -0.015 * Hv;

    // portfolio port: on narrow screens the final (collapsed) photo can be lifted by finalLiftPx to make room below it
    // portfolio port (narrow screens): introLiftPx raises the stage under the header through the scroll stages
    // (fixed world offset measured at the bio/depth camera), finalLiftPx places the collapsed final photo
    const lift = narrow
      ? (this.introLiftPx || 0) * (Hv * 1.12 / h) * s.intro * (1 - s.collapse) + (this.finalLiftPx || 0) * (Hv * s.camK / h) * s.collapse
      : 0;
    this.group.position.set(lerp(hx, tx, s.intro), lerp(hy, ty, s.intro) + lift, 0);
    this.group.scale.setScalar(lerp(sHero, sTech, s.intro));
    this.group.rotation.set(s.rotX, s.rotY * this.mx, 0);
    // narrow screens need more distance to fit the three separated layers
    this.camera.position.set(0, 0, D0 * s.camK * (narrow ? 1 + 0.55 * s.ex : 1));
    this.camera.lookAt(0, 0, 0);

    // ---- layer separation -----------------------------------------------------
    const ex = s.ex;
    this.mesh.position.set(0.3 * ex * this.mx, 0, 0.4 * ex);
    this.depthLayer.position.set(0, 0, -0.26 * ex);
    this.rgbLayer.position.set(-0.3 * ex * this.mx, 0, -0.92 * ex);
    const layerO = smooth(0.0, 0.4, ex);
    this.matDepth.uniforms.uOpacity.value = layerO * 0.94;
    this.matRgb.uniforms.uOpacity.value = layerO * 0.94;
    this.depthLayer.visible = this.rgbLayer.visible = layerO > 0.002;

    const tickBase = smooth(0.05, 0.1, s.intro) * (1 - smooth(0.0, 0.15, s.relight));
    this.ticks[0].material.opacity = Math.max(tickBase * 0.55, layerO * 0.5);
    this.ticks[1].material.opacity = layerO * 0.5;
    this.ticks[2].material.opacity = layerO * 0.5;

    // ---- surface uniforms -----------------------------------------------------
    const u = this.matMesh.uniforms;
    const disp = DISP_FULL * s.relief;
    u.uDisp.value = disp;
    u.uScanRelief.value = s.scanRelief;
    u.uScanY.value = s.scanY;
    u.uDepthMix.value = s.depthMix;
    u.uBand.value = s.scanVis;
    u.uWire.value = s.wire;

    // ---- the one light: hero cursor → static key light → moving source --------
    const key = new THREE.Vector3(-0.62 * this.mx, 0.34, 0.42); // raking key: makes the relief legible
    const a = t * 0.55 + s.relight * 2.4;
    const moving = new THREE.Vector3(
      0.3 * Math.cos(a) * this.mx,
      0.07 + 0.27 * Math.sin(a * 0.8),
      0.22 + 0.04 * Math.sin(a * 1.3)
    );
    let L;
    if (s.intro < 0.999) L = hero.light;
    else L = key.clone().lerp(moving, s.relight);
    u.uLightPos.value.copy(L);

    const heroI = hero.intensity * (1 - s.intro) * this.introLight;
    u.uFade.value = 1 - this.introPhoto;
    const keyI = 1.25 * s.relief * (1 - s.relight);
    u.uLightInt.value = heroI + keyI + 2.3 * s.relight;

    let amb = lerp(0.45, 1.0, s.intro);
    amb = lerp(amb, 0.52, s.relief);
    amb = lerp(amb, 0.46, s.relight);
    u.uAmbient.value = amb;
    u.uRadius.value = lerp(lerp(0.36, 1.5, s.intro), 0.42, s.relight);
    u.uSoft.value = lerp(lerp(0.4, 0.8, s.intro), 0.4, s.relight);
    u.uSpec.value = 0.35;
    u.uShadow.value = 0.75;

    this.group.updateMatrixWorld(true);
    u.uCamLocal.value.copy(this.mesh.worldToLocal(this.camera.position.clone()));

    // scan sheet follows the scan line in the mesh's local space
    this.scanSheet.position.set(0, (s.scanY - 0.5) * PLANE_H, 0.075);
    this.scanMat.uniforms.uOpacity.value = s.scanVis * 0.5;
    this.scanSheet.visible = s.scanVis > 0.002;

    // glow marker sits exactly at the light position (mesh space → group space)
    this.glow.position.copy(L).add(this.mesh.position);
    this.glowMat.uniforms.uOpacity.value = s.relight;
    this.glow.visible = s.relight > 0.002;

    this.updateConnectors(ex, disp + s.scanRelief);
    return L;
  }

  updateConnectors(ex, disp) {
    const o = smooth(0.35, 0.85, ex) * 0.5;
    this.connMat.opacity = o;
    this.connectors.visible = o > 0.002;
    if (!this.connectors.visible) return;
    const pos = this.connGeo.attributes.position.array;
    let i = 0;
    const m = this.mesh.position, d = this.depthLayer.position, c = this.rgbLayer.position;
    for (const [uu, vv] of this.anchors) {
      const x = (uu - 0.5) * PLANE_W, y = (vv - 0.5) * PLANE_H;
      const hz = (this.depthSampler(uu, vv) - 0.35) * disp;
      pos.set([x + c.x, y, c.z, x + d.x, y, d.z], i); i += 6;
      pos.set([x + d.x, y, d.z, x + m.x, y, m.z + hz], i); i += 6;
    }
    this.connGeo.attributes.position.needsUpdate = true;
  }

  /** screen position (px) of a point in a layer's local space */
  project(object, x, y, z = 0) {
    const v = this._v.set(x, y, z);
    object.localToWorld(v);
    v.project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.size.w, y: (-v.y * 0.5 + 0.5) * this.size.h, behind: v.z > 1 };
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.geometry.dispose();
    [this.matMesh, this.matDepth, this.matRgb, this.scanMat, this.glowMat, this.connMat].forEach((m) => m.dispose());
    this.connGeo.dispose();
    disposeTextureSet(this.textures);
    this.renderer.dispose();
  }
}

function makeCornerTicks(topCut = 2) {
  const w = PLANE_W / 2 + 0.03, h = PLANE_H / 2 + 0.03, k = 0.06;
  const top = topCut < 1 ? PLANE_H * (topCut - 0.5) + 0.03 : h; // portfolio port: top ticks sit on the cut
  const p = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const y = sy > 0 ? top : -h;
    p.push(sx * w, y, 0, sx * (w - k), y, 0);
    p.push(sx * w, y, 0, sx * w, y - sy * k, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  const m = new THREE.LineBasicMaterial({ color: 0xe8e2d8, transparent: true, opacity: 0, depthWrite: false });
  const l = new THREE.LineSegments(g, m);
  l.renderOrder = 3;
  return l;
}

/** CPU-side depth lookup (for connector end points on the displaced mesh). */
function makeDepthSampler(img) {
  if (!img) return () => 0.5;
  const c = document.createElement('canvas');
  c.width = 180; c.height = 225;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  return (u, v) => {
    const x = Math.min(c.width - 1, Math.max(0, Math.round(u * (c.width - 1))));
    const y = Math.min(c.height - 1, Math.max(0, Math.round((1 - v) * (c.height - 1))));
    return data[(y * c.width + x) * 4] / 255;
  };
}
