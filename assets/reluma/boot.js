// portfolio port of the RELUMA "How it works" stage (Leandro's Reluma export, three.js r160)
import { Stage } from './js/scene/Stage.js';
import { stageState, smooth } from './js/scene/timeline.js';
import { loadImage } from './js/core/assets.js';
import { PLANE_W, PLANE_H } from './js/core/relightMaterial.js';
window.__relumaPort = { Stage, stageState, smooth, loadImage, PLANE_W, PLANE_H };
window.dispatchEvent(new Event('reluma:port'));
