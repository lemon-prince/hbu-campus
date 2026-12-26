import * as THREE from './lib/three.module.js';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { DRACOLoader } from './lib/DRACOLoader.js';
import { AUDIO_CONFIG } from './config.js';
import { CampusMessageBoard } from './messageBoard.js';
import { GrandFireworkShow } from './fireworks.js';
import { CampusQuestSystem } from './questSystem.js';
import { HiddenSportsCar } from './sportsCar.js';

// ============================================================================
// Hebei University Qiyilu New Campus — 3rd-Person Semi-Realistic 3D Web Tour
// ============================================================================

const container = document.getElementById('canvas-container');
const loadingOverlay = document.getElementById('loading-overlay');
const progressFill = document.getElementById('progress-fill');
const loadingStatus = document.getElementById('loading-status');

// --- Device & Browser Capability Detection ---
const UA = navigator.userAgent || '';
const isWeChatOrDouyin = /MicroMessenger|Aweme|BytedanceWebview|QQ\//i.test(UA);
const isIOS = /iPhone|iPad|iPod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMobileDevice =
  /Android|iPhone|iPad|iPod|Mobile/i.test(UA) ||
  (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
  window.innerWidth <= 820;

const hwCores = navigator.hardwareConcurrency || 4;
const devMem = navigator.deviceMemory || 4;
let qualityTier = 'high'; // 'low' | 'medium' | 'high' | 'ultra'
let userLockedQuality = false; // Manual user selection is NEVER overridden by auto-downgrade!
let qualityStatusNote = '默认推荐';
let mobileDynDpr = isMobileDevice ? 1.5 : 2.0;

if (isMobileDevice) {
  qualityTier = (hwCores <= 4 || devMem <= 4) ? 'medium' : 'medium';
} else {
  // Desktop / Laptop defaults to HIGH quality (never misclassifies RTX 5060 as low!)
  qualityTier = 'high';
}

function getViewportSize() {
  const vv = window.visualViewport;
  const w = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
  const h = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
  return { w, h };
}

function showWebGLFallback() {
  const fb = document.getElementById('webgl-fallback');
  if (fb) fb.classList.remove('hidden');
  if (loadingOverlay) loadingOverlay.style.display = 'none';
}

let renderer;
try {
  const testCanvas = document.createElement('canvas');
  const gl = testCanvas.getContext('webgl2') || testCanvas.getContext('webgl') || testCanvas.getContext('experimental-webgl');
  if (!gl) throw new Error('WebGL unavailable');
  const { w: initW, h: initH } = getViewportSize();
  renderer = new THREE.WebGLRenderer({ antialias: qualityTier === 'high' || qualityTier === 'ultra', powerPreference: 'high-performance' });
  const initMaxDpr = (qualityTier === 'high' || qualityTier === 'ultra') ? 2.0 : (qualityTier === 'medium' ? 1.5 : 1.15);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, initMaxDpr));
  renderer.setSize(initW, initH);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = qualityTier !== 'low';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
} catch (webglErr) {
  console.error('WebGL initialization failed:', webglErr);
  showWebGLFallback();
  throw webglErr;
}

// Detect exact WebGL GPU Renderer Name (WEBGL_debug_renderer_info)
let detectedGpuName = 'Unknown WebGL GPU';
try {
  const glCtx = renderer.getContext();
  const dbg = glCtx.getExtension('WEBGL_debug_renderer_info');
  if (dbg) {
    detectedGpuName = glCtx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || detectedGpuName;
  } else {
    detectedGpuName = glCtx.getParameter(glCtx.RENDERER) || detectedGpuName;
  }
} catch {}

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x3a2e42, 0.00072);

// Tightened near/far (0.2..1150) for 3x higher Z-buffer precision & zero road z-fighting!
const { w: _camW, h: _camH } = getViewportSize();
const camera = new THREE.PerspectiveCamera(52, _camW / _camH, 0.2, 1150);

// --- Lighting (Dusk Golden-Hour <-> Sunny Daytime Toggle) ---
const hemiLight = new THREE.HemisphereLight(0x9bb8ff, 0x3b2f2a, 0.85);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xffb46e, 2.85);
sunLight.castShadow = qualityTier !== 'low';
sunLight.shadow.mapSize.set(isMobileDevice ? 1024 : 2048, isMobileDevice ? 1024 : 2048);
sunLight.shadow.camera.near = 8;
sunLight.shadow.camera.far = 280;
const SHADOW_BOX = isMobileDevice ? 40 : 60;
sunLight.shadow.camera.left = -SHADOW_BOX;
sunLight.shadow.camera.right = SHADOW_BOX;
sunLight.shadow.camera.top = SHADOW_BOX;
sunLight.shadow.camera.bottom = -SHADOW_BOX;
sunLight.shadow.bias = -0.00025;
sunLight.shadow.normalBias = 0.045;
scene.add(sunLight);
scene.add(sunLight.target);

// Warm subtle fill light from opposite horizon
const fillLight = new THREE.DirectionalLight(0x7c97d6, 0.65);
fillLight.position.set(120, 90, -140);
scene.add(fillLight);

// Procedural Daytime Sky Dome (hidden in Dusk mode, active in Day mode)
const daySkyGeo = new THREE.SphereGeometry(2200, 32, 20);
const daySkyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: {
    topColor: { value: new THREE.Color(0x2d6fd2) },
    horizonColor: { value: new THREE.Color(0xcce4ff) },
  },
  vertexShader: `
    varying vec3 vWorldPos;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    uniform vec3 topColor;
    uniform vec3 horizonColor;
    varying vec3 vWorldPos;
    void main() {
      float h = normalize(vWorldPos).y;
      float t = pow(max(h, 0.0), 0.55);
      gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
    }
  `,
});
const daySkyDome = new THREE.Mesh(daySkyGeo, daySkyMat);
daySkyDome.visible = false;
scene.add(daySkyDome);

// --- Global State ---
let campusData = null;
let duskSkyTexture = null;
let duskEnvTexture = null;
let isDusk = true;
let isScooter = false; // Bicycle Riding mode
let isFreeFly = false;
let isHighQuality = qualityTier === 'high';
let isSprinting = false; // Tap-to-toggle sprint state (works on mobile & desktop!)
let worldLoaded = false;
const naiwaRig = {
  pivot: null,
  mixer: null,
  actions: {},
  currentState: null,
};
const bikeRig = {
  root: null,
  wheelF: null,
  wheelR: null,
  handle: null,
};

const emissiveMaterials = [];
const waterMeshes = [];
const walkableMeshes = [];
const solidMeshes = [];
const instancedGroupsByKey = {};
const instColliderGrid = new Map(); // 16m spatial hash for solid instanced props (trees, lamps, benches, bikes, shrubs, fences)
const GRID_CELL = 16.0;
let waterNormalTex = null;
let lampBulbsMesh = null;
let cityWindowMat = null;

function registerInstCollider(x, z, r) {
  const gx = Math.floor(x / GRID_CELL);
  const gz = Math.floor(z / GRID_CELL);
  const key = `${gx},${gz}`;
  let arr = instColliderGrid.get(key);
  if (!arr) { arr = []; instColliderGrid.set(key, arr); }
  arr.push(x, z, r);
}

// --- Character & Articulated Rig ---
const player = {
  pos: new THREE.Vector3(-243.0, 0.25, 30.0), // Default: right on Library Plaza facing Hero Library!
  velY: 0,
  yaw: 0.05,
  onGround: true,
  groundY: 0.24,
  animTime: 0,
  speed: 0,
  turnRate: 0,
  isSwimming: false,
  activeEmote: null, // 'dance' | 'laugh' | 'lie' | 'wave' | null
};

// --- Message Board & Laugh Audio Interface ---
const messageBoard = new CampusMessageBoard();
const _msgProjVec = new THREE.Vector3();
let laughAudioEl = null;
let laughAudioMissing = false;
let emoteToastTimer = null;

function showEmoteToast(msg) {
  const el = document.getElementById('emote-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(emoteToastTimer);
  emoteToastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
}

function playLaughAudio() {
  if (laughAudioMissing || !AUDIO_CONFIG.laughUrl) return;
  try {
    if (!laughAudioEl) {
      laughAudioEl = new Audio(AUDIO_CONFIG.laughUrl);
      laughAudioEl.loop = true;
      laughAudioEl.volume = 0.72;
      laughAudioEl.addEventListener('error', () => {
        laughAudioMissing = true;
      });
    }
    laughAudioEl.currentTime = 0;
    const p = laughAudioEl.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {}
}

function stopLaughAudio() {
  if (laughAudioEl) {
    try {
      laughAudioEl.pause();
      laughAudioEl.currentTime = 0;
    } catch {}
  }
}

const EMOTE_LABELS = {
  dance: '💃 摇摆舞（按 1 或移动停止）',
  laugh: '🤣 捧腹大笑（按 3 或移动停止）',
  lie:   '🛋️ 躺平摆烂（按 4 或移动停止）',
  wave:  '👋 挥手打招呼（按 5 或移动停止）',
};

function clearEmote() {
  if (!player.activeEmote) return;
  player.activeEmote = null;
  stopLaughAudio();
}

function triggerEmote(name) {
  if (isFreeFly || player.isSwimming) return;
  if (isScooter) toggleScooter();
  if (player.activeEmote === name) {
    clearEmote();
    showEmoteToast('✨ 已恢复站立');
    return;
  }
  stopLaughAudio();
  player.activeEmote = name;
  if (name === 'laugh') playLaughAudio();
  if (EMOTE_LABELS[name]) showEmoteToast(EMOTE_LABELS[name]);
}

const rig = {
  group: new THREE.Group(),
  hips: null,
  torso: null,
  head: null,
  pack: null,
  armL: null,
  foreL: null,
  armR: null,
  foreR: null,
  thighL: null,
  shinL: null,
  footL: null,
  thighR: null,
  shinR: null,
  footR: null,
  scooter: null,
  wheelF: null,
  wheelR: null,
  baseHipsY: 0.92,
};
scene.add(rig.group);

// Subtle ground contact blob shadow under player
const shadowCanvas = document.createElement('canvas');
shadowCanvas.width = 64;
shadowCanvas.height = 64;
const sctx = shadowCanvas.getContext('2d');
const grad = sctx.createRadialGradient(32, 32, 4, 32, 32, 30);
grad.addColorStop(0, 'rgba(0,0,0,0.48)');
grad.addColorStop(1, 'rgba(0,0,0,0)');
sctx.fillStyle = grad;
sctx.fillRect(0, 0, 64, 64);
const blobShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(1.15, 1.15),
  new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false })
);
blobShadow.rotation.x = -Math.PI / 2;
scene.add(blobShadow);

// --- 3rd-Person Orbit & Free-Fly Camera State ---
const camCtrl = {
  yaw: Math.PI,
  pitch: 0.12,
  dist: 6.4,
  targetDist: 6.4,
  smoothLook: new THREE.Vector3(-243, 1.7, 30),
  freePos: new THREE.Vector3(-240, 65, 120),
  pointerId: null,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  moved: false,
};

// --- Single-Open Panel Manager (mutually exclusive popups & click-outside close) ---
function closeAllPanels(except = null) {
  const panels = [
    ['emotes', document.getElementById('panel-emotes'), document.getElementById('btn-emotes')],
    ['menu', document.getElementById('panel-menu'), document.getElementById('btn-menu')],
    ['help', document.getElementById('controls-card'), null],
    ['teleport', document.getElementById('teleport-popover'), document.getElementById('btn-teleport-toggle')],
    ['bigmap', document.getElementById('bigmap-modal'), null],
  ];
  for (const [id, el, btn] of panels) {
    if (id === except) continue;
    if (el) el.classList.add('hidden');
    if (btn) {
      btn.classList.remove('active');
      if (btn.hasAttribute('aria-expanded')) btn.setAttribute('aria-expanded', 'false');
    }
  }
  if (except !== 'msg' && messageBoard.isOpen) {
    messageBoard.close();
  }
  if (except !== 'dialogue' && questSystem && questSystem.dialogueOpen) {
    questSystem.closeDialogue();
  }
}

function togglePanel(id, el, btn) {
  if (!el) return;
  const willOpen = el.classList.contains('hidden');
  closeAllPanels(willOpen ? id : null);
  el.classList.toggle('hidden', !willOpen);
  if (btn) {
    btn.classList.toggle('active', willOpen);
    if (btn.hasAttribute('aria-expanded')) btn.setAttribute('aria-expanded', String(willOpen));
  }
}

function toggleSprint() {
  isSprinting = !isSprinting;
  const btn = document.getElementById('btn-sprint');
  if (btn) btn.classList.toggle('active', isSprinting);
  showEmoteToast(isSprinting ? '⚡ 已开启疾行加速（再点关闭）' : '🚶 已关闭疾行');
}

function updateFullscreenLabel() {
  const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  const lbl = document.getElementById('lbl-fullscreen');
  const btn = document.getElementById('btn-fullscreen');
  if (lbl) lbl.textContent = isFs ? '退出全屏' : '进入全屏';
  if (btn) btn.classList.toggle('active', isFs);
}

async function toggleFullscreen() {
  closeAllPanels();
  const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  if (isFs) {
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
    } catch {}
    updateFullscreenLabel();
    syncViewportSize();
    return;
  }
  if (isWeChatOrDouyin) {
    showEmoteToast('当前内置浏览器不支持全屏，请点右上角「···」用系统浏览器打开体验更佳');
    return;
  }
  const el = document.documentElement;
  const reqFs = el.requestFullscreen || el.webkitRequestFullscreen;
  if (isIOS || !reqFs) {
    showEmoteToast('iPhone 请点 Safari 底部「分享」→「添加到主屏幕」，从桌面打开即可全屏');
    return;
  }
  try {
    await reqFs.call(el);
    if (screen.orientation && screen.orientation.lock) {
      screen.orientation.lock('landscape').catch(() => {});
    }
  } catch {
    showEmoteToast('当前浏览器限制网页全屏，横屏状态下已自动全屏适配');
  }
  updateFullscreenLabel();
  syncViewportSize();
}

// --- Input Handling (Keyboard + Multi-Touch Unified Pointer Events) ---
const keys = {};
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    closeAllPanels();
    return;
  }
  if (messageBoard.isTyping()) return;
  keys[e.code] = true;
  if (e.code === 'KeyE' && !e.repeat && !isFreeFly) {
    if (questSystem && questSystem.nearbyNpc && !(sportsCar && sportsCar.driving)) {
      closeAllPanels('dialogue');
      questSystem.openDialogue(questSystem.nearbyNpc);
    } else {
      if (!messageBoard.isOpen) closeAllPanels('msg');
      messageBoard.toggleNearby();
    }
  }
  if (e.code === 'KeyF' && !e.repeat && sportsCar) {
    if (sportsCar.driving) {
      const exitP = sportsCar.exitCar();
      if (exitP) {
        player.pos.copy(exitP);
        player.groundY = exitP.y;
        rig.group.visible = true;
      }
    } else if (sportsCar.loaded && Math.hypot(player.pos.x - sportsCar.pos.x, player.pos.z - sportsCar.pos.z) <= 5.2) {
      clearEmote();
      if (isScooter) toggleScooter();
      if (sportsCar.enterCar()) rig.group.visible = false;
    }
  }
  if (e.code === 'KeyK' && !e.repeat && sportsCar && sportsCar.driving) {
    sportsCar.honk();
  }
  if (e.code === 'Digit1' && !e.repeat) triggerEmote('dance');
  if (e.code === 'Digit3' && !e.repeat) triggerEmote('laugh');
  if (e.code === 'Digit4' && !e.repeat) triggerEmote('lie');
  if (e.code === 'Digit5' && !e.repeat) triggerEmote('wave');
  if (e.code === 'KeyC' && !e.repeat) { clearEmote(); toggleScooter(); }
  if (e.code === 'KeyT' && !e.repeat) toggleTimeOfDay();
  if (e.code === 'KeyV' && !e.repeat) toggleCameraMode();
  if (e.code === 'KeyG' && !e.repeat) toggleQuality();
  if (e.code === 'KeyH' && !e.repeat) togglePanel('help', document.getElementById('controls-card'), null);
  if (e.code === 'Space' && !isFreeFly && player.onGround && !player.isSwimming) {
    clearEmote();
    player.velY = isScooter ? 5.6 : 6.4;
    player.onGround = false;
  }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

// Prevent double-tap zoom & context menu globally
let lastTouchEndTs = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  if (now - lastTouchEndTs < 300 && e.target === renderer.domElement) {
    e.preventDefault();
  }
  lastTouchEndTs = now;
}, { passive: false });

// Camera Orbit Drag via Pointer Events (independent pointerId so Left Joystick + Right Camera + Jump work simultaneously!)
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
  if (e.pointerId === joyPointerId) return;
  if (camCtrl.pointerId !== null) return;
  camCtrl.pointerId = e.pointerId;
  camCtrl.startX = e.clientX;
  camCtrl.startY = e.clientY;
  camCtrl.lastX = e.clientX;
  camCtrl.lastY = e.clientY;
  camCtrl.moved = false;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch {}
});

renderer.domElement.addEventListener('pointermove', (e) => {
  if (e.pointerId !== camCtrl.pointerId) return;
  const dx = e.clientX - camCtrl.lastX;
  const dy = e.clientY - camCtrl.lastY;
  camCtrl.lastX = e.clientX;
  camCtrl.lastY = e.clientY;
  if (Math.hypot(e.clientX - camCtrl.startX, e.clientY - camCtrl.startY) > 6) {
    camCtrl.moved = true;
  }
  const rotSensX = e.pointerType === 'touch' ? 0.0076 : 0.0055;
  const rotSensY = e.pointerType === 'touch' ? 0.0060 : 0.0045;
  camCtrl.yaw -= dx * rotSensX;
  camCtrl.pitch = Math.max(-0.22, Math.min(1.28, camCtrl.pitch + dy * rotSensY));
});

const endCamPointer = (e) => {
  if (e.pointerId !== camCtrl.pointerId) return;
  try { renderer.domElement.releasePointerCapture(e.pointerId); } catch {}
  const wasTap = !camCtrl.moved;
  camCtrl.pointerId = null;
  // Tapping blank canvas closes any open popup panel
  if (wasTap) closeAllPanels();
};
renderer.domElement.addEventListener('pointerup', endCamPointer);
renderer.domElement.addEventListener('pointercancel', endCamPointer);
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('wheel', (e) => {
  camCtrl.targetDist = Math.max(2.2, Math.min(18.0, camCtrl.targetDist + e.deltaY * 0.005));
}, { passive: true });

// Bottom-Left Virtual Joystick via Unified Pointer Events (Move ONLY — NEVER rotates camera!)
const joyInput = { x: 0, y: 0 };
const joyEl = document.getElementById('touch-joystick');
const joyStick = document.getElementById('joy-stick');
let joyPointerId = null;

function updateJoyFromClient(clientX, clientY) {
  const rect = joyEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = Math.max(22, rect.width * 0.30);
  let dx = (clientX - cx) / maxR;
  let dy = (clientY - cy) / maxR;
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  joyInput.x = dx;
  joyInput.y = dy;
  const px = dx * maxR;
  const py = dy * maxR;
  joyStick.style.transform = `translate(calc(-50% + ${px}px), calc(-50% + ${py}px))`;
}

function resetJoy(e) {
  if (e && joyPointerId !== null && e.pointerId !== joyPointerId) return;
  if (joyPointerId !== null) {
    try { joyEl.releasePointerCapture(joyPointerId); } catch {}
  }
  joyPointerId = null;
  joyInput.x = 0;
  joyInput.y = 0;
  joyStick.style.transform = 'translate(-50%, -50%)';
}

if (joyEl) {
  joyEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (joyPointerId !== null) return;
    joyPointerId = e.pointerId;
    try { joyEl.setPointerCapture(e.pointerId); } catch {}
    updateJoyFromClient(e.clientX, e.clientY);
  });
  joyEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    e.stopPropagation();
    updateJoyFromClient(e.clientX, e.clientY);
  });
  joyEl.addEventListener('pointerup', resetJoy);
  joyEl.addEventListener('pointercancel', resetJoy);
}

// Bottom-Right Single Jump Button via Unified Pointer Events (never steals joystick or camera!)
const touchJumpBtn = document.getElementById('touch-jump');
if (touchJumpBtn) {
  touchJumpBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isFreeFly && player.onGround && !player.isSwimming) {
      clearEmote();
      player.velY = isScooter ? 5.6 : 6.4;
      player.onGround = false;
    }
  });
}

// --- Asset Loading Pipeline ---
const gltfLoader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('./lib/draco/');
gltfLoader.setDRACOLoader(dracoLoader);
const texLoader = new THREE.TextureLoader();

// --- Firework Show, Treasure-Map Quest System & Hidden Sports Car Easter Egg ---
const fireworkShow = new GrandFireworkShow(scene);
let fireworkRestoreDay = false;
let fireworkLaunchSpot = new THREE.Vector3();

const sportsCar = new HiddenSportsCar({
  scene,
  gltfLoader,
  sampleGround: (x, z, ry) => sampleWalkableHeight(x, z, ry),
  resolveCollisions: (pos, prev, r, blockWater) => resolveHorizontalCollisions(pos, prev, r, blockWater),
  showToast: (m) => showEmoteToast(m),
  isDuskFn: () => isDusk,
});

// Hook car enter/exit UI buttons to sync Naiwa visibility
const _origEnterCar = sportsCar.enterCar.bind(sportsCar);
sportsCar.enterCar = () => {
  clearEmote();
  if (isScooter) toggleScooter();
  const ok = _origEnterCar();
  if (ok) rig.group.visible = false;
  return ok;
};
const _origExitCar = sportsCar.exitCar.bind(sportsCar);
sportsCar.exitCar = () => {
  const exitP = _origExitCar();
  if (exitP) {
    player.pos.copy(exitP);
    player.groundY = exitP.y;
    rig.group.visible = true;
  }
  return exitP;
};

const questSystem = new CampusQuestSystem({
  scene,
  gltfLoader,
  sampleGround: (x, z, ry) => sampleWalkableHeight(x, z, ry),
  showToast: (m) => showEmoteToast(m),
  isDrivingCar: () => sportsCar.driving,
  onLaunchFirework: (pos, onDone) => {
    if (fireworkShow.active) return;
    if (sportsCar.driving) sportsCar.exitCar();
    clearEmote();
    // Place launch spot 6m ahead of Naiwa & step Naiwa back 3.5m cleanly!
    const fwdX = Math.sin(player.yaw);
    const fwdZ = Math.cos(player.yaw);
    fireworkLaunchSpot.set(pos.x + fwdX * 6.0, pos.y, pos.z + fwdZ * 6.0);
    player.pos.x -= fwdX * 3.5;
    player.pos.z -= fwdZ * 3.5;
    // Switch to deep midnight-indigo night sky so line-trail firework colors pop with cinema contrast!
    fireworkRestoreDay = !isDusk;
    if (!isDusk) {
      isDusk = true;
      applyAtmosphereMode();
    }
    scene.background = new THREE.Color(0x060a18);
    scene.fog.color.setHex(0x080d1e);
    daySkyDome.visible = false;
    sunLight.intensity = 0.55;
    hemiLight.intensity = 0.38;
    for (const item of emissiveMaterials) item.mat.emissiveIntensity = item.baseIntensity * 1.8;
    document.body.classList.add('firework-show-mode');
    renderer.shadowMap.autoUpdate = false;
    renderer.toneMappingExposure = 1.05;
    showEmoteToast('🎆 全校最大跨年烟花演出开始！');
    fireworkShow.start(fireworkLaunchSpot, qualityTier, () => {
      document.body.classList.remove('firework-show-mode');
      renderer.shadowMap.autoUpdate = true;
      if (fireworkRestoreDay) {
        isDusk = false;
        fireworkRestoreDay = false;
      }
      applyAtmosphereMode();
      if (onDone) onDone();
    }, player.yaw);
  },
});

function setProgress(pct, msg) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  progressFill.style.width = `${p}%`;
  loadingStatus.textContent = `${msg} (${p}%)`;
}

function createWaterNormalTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const dx = Math.cos(u * 3 + v * 2) * 0.25 + Math.cos(u * 7 - v * 5) * 0.14;
      const dy = Math.sin(v * 4 + u * 2) * 0.25 + Math.sin(v * 9 + u * 4) * 0.14;
      const i = (y * size + x) * 4;
      d[i] = Math.round((dx * 0.5 + 0.5) * 255);
      d[i + 1] = Math.round((dy * 0.5 + 0.5) * 255);
      d[i + 2] = 245;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(32, 32);
  return tex;
}

async function initWorld() {
  try {
    setProgress(8, '正在读取 V5 精修校区空间与刚体碰撞数据...');
    const res = await fetch('./assets/v5/campus_data_v5.json?v=6');
    campusData = await res.json();
    if (!campusData.waterZones) {
      campusData.waterZones = [
        { cx: 342, cz: -188, hw: 60, hd: 126, yaw: 0 },
        { cx: -270, cz: 185, hw: 52, hd: 33, yaw: -0.115 },
      ];
    }

    setProgress(16, '正在加载 2K 黄金时刻云霞天幕与物理环境反射...');
    waterNormalTex = createWaterNormalTexture();
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    duskSkyTexture = await new Promise((resolve) => {
      texLoader.load('./assets/v5/sunset_sky_v5.jpg?v=5', (t) => {
        t.mapping = THREE.EquirectangularReflectionMapping;
        t.colorSpace = THREE.SRGBColorSpace;
        resolve(t);
      });
    });
    duskEnvTexture = pmrem.fromEquirectangular(duskSkyTexture).texture;
    pmrem.dispose();
    scene.background = duskSkyTexture;
    scene.environment = duskEnvTexture;

    setProgress(26, '正在加载骨骼绑定奶娃、信使自行车与校园车辆...');
    const [naiwaGltf, bikeGltf, hatchGltf, saloonGltf, truckGltf] = await Promise.all([
      gltfLoader.loadAsync('./assets/v5/naiwa_rigged.glb?v=16'),
      gltfLoader.loadAsync('./assets/v5/messenger_bike.glb?v=15'),
      gltfLoader.loadAsync('./assets/v5/car_hatchback.glb?v=15'),
      gltfLoader.loadAsync('./assets/v5/car_saloon.glb?v=15'),
      gltfLoader.loadAsync('./assets/v5/truck_box.glb?v=15'),
    ]);
    setupNaiwaRig(naiwaGltf);
    setupBikeRig(bikeGltf.scene);
    window.__userVehicles = {
      bike: bikeGltf.scene,
      hatch: hatchGltf.scene,
      saloon: saloonGltf.scene,
      truck: truckGltf.scene,
    };

    setProgress(38, '正在优先加载地面与核心建筑');
    const campusCoreGltf = await new Promise((resolve, reject) => {
      gltfLoader.load(
        './assets/v5/campus_core.glb?v=19',
        resolve,
        (xhr) => {
          if (xhr.total) {
            const p = 38 + Math.round((xhr.loaded / xhr.total) * 44);
            setProgress(p, `正在加载核心校园场景 ${(xhr.loaded / 1048576).toFixed(1)} MB`);
          }
        },
        reject
      );
    });
    setupCampusScene(campusCoreGltf.scene);

    setProgress(88, '正在初始化校园小地图与 10 大地标导览');
    buildUIAndMarkers();
    applyAtmosphereMode();

    // Sync initial quality tier UI
    applyQualityTier();

    // Spawn player cleanly in front of Hero New Campus Library!
    const libLm = campusData.landmarks.find((l) => l.id === 'library') || campusData.landmarks[1];
    teleportToLandmark(libLm, true);

    setProgress(100, '加载完成，欢迎来到河北大学七一路校区');
    setTimeout(() => {
      loadingOverlay.classList.add('fade-out');
      worldLoaded = true;
    }, 240);

    // Background lazy-loading: distant buildings + instanced trees/props + parked vehicles!
    (async () => {
      try {
        const [distGltf, instRes] = await Promise.all([
          gltfLoader.loadAsync('./assets/v5/campus_distant.glb?v=19'),
          fetch('./assets/v5/instances_v5.json?v=15'),
        ]);
        setupCampusScene(distGltf.scene);
        const instBundle = await instRes.json();
        await buildAllV5Instances(instBundle);
        spawnCampusVehicles(window.__userVehicles);
        await spawnCampusFineProps();
        await questSystem.initModels();
        if (!isHighQuality) applyQualityTier();
      } catch (bgErr) {
        console.warn('Background chunk load warning:', bgErr);
      }
    })();
  } catch (err) {
    console.error('Failed to initialize 3D campus:', err);
    loadingStatus.textContent = '加载出错：' + err.message;
  }
}

function setupNaiwaRig(gltf) {
  const model = gltf.scene;
  model.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m) m.envMapIntensity = 0.78;
        }
      }
    }
  });
  const pivot = new THREE.Group();
  pivot.add(model);
  rig.group.add(pivot);
  naiwaRig.pivot = pivot;

  // Bind skeletal AnimationMixer for idle / walk / run / bike clips exported from Blender!
  if (gltf.animations && gltf.animations.length > 0) {
    const mixer = new THREE.AnimationMixer(model);
    naiwaRig.mixer = mixer;
    for (const clip of gltf.animations) {
      const k = clip.name.toLowerCase();
      const act = mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      naiwaRig.actions[k] = act;
    }
    const initAct = naiwaRig.actions.idle || Object.values(naiwaRig.actions)[0];
    if (initAct) {
      initAct.play();
      naiwaRig.currentState = 'idle';
    }
  }
}

function setupBikeRig(model) {
  const bikeClone = model.clone(true);
  let wheelF = null;
  let wheelR = null;
  let handle = null;
  bikeClone.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
    const nm = (o.name || '').toLowerCase();
    if (!o.isMesh && nm.includes('wheel') && nm.includes('front')) wheelF = o;
    if (!o.isMesh && nm.includes('wheel') && nm.includes('rear')) wheelR = o;
    if (!o.isMesh && nm.includes('steer') && nm.includes('front')) handle = o;
  });
  // Fallback to mesh nodes if empties were merged
  if (!wheelF || !wheelR) {
    bikeClone.traverse((o) => {
      const nm = (o.name || '').toLowerCase();
      if (!wheelF && nm.includes('wheel') && nm.includes('front')) wheelF = o;
      if (!wheelR && nm.includes('wheel') && nm.includes('rear')) wheelR = o;
      if (!handle && nm.includes('steer')) handle = o;
    });
  }

  // Normalize messenger-s-bicycle to ~1.05m height, grounded at Y=0, aligned along +Z forward
  const rawBox = new THREE.Box3().setFromObject(bikeClone);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const holder = new THREE.Group();
  const s = rawSize.y > 0.01 ? 1.05 / rawSize.y : 1.0;
  bikeClone.position.set(-rawCenter.x, -rawBox.min.y, -rawCenter.z);
  holder.scale.setScalar(s);
  if (rawSize.x > rawSize.z * 1.15) {
    holder.rotation.y = -Math.PI / 2;
  }
  holder.add(bikeClone);
  holder.visible = false;
  rig.group.add(holder);

  bikeRig.root = holder;
  bikeRig.wheelF = wheelF;
  bikeRig.wheelR = wheelR;
  bikeRig.handle = handle;
}

async function spawnCampusFineProps() {
  const TILT = -0.1152;
  const [rackG, hoopG, binG, flowerG] = await Promise.all([
    gltfLoader.loadAsync('./assets/v5/props/campus-bike-rack-386d4d.glb?v=11'),
    gltfLoader.loadAsync('./assets/v5/props/basketball-backboard-2624e9.glb?v=11'),
    gltfLoader.loadAsync('./assets/v5/props/metal-trash-can-f57043.glb?v=11'),
    gltfLoader.loadAsync('./assets/v5/props/flower-bed-708e73.glb?v=11'),
  ]);

  function placeInstancedModel(srcScene, spots, targetHeight, colRadius, castShad = false) {
    if (!srcScene || !spots.length) return;
    srcScene.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(srcScene);
    const rawSize = new THREE.Vector3();
    const rawCenter = new THREE.Vector3();
    rawBox.getSize(rawSize);
    rawBox.getCenter(rawCenter);
    const sc = (targetHeight && rawSize.y > 0.01) ? (targetHeight / rawSize.y) : 1.0;

    const parts = [];
    srcScene.traverse((o) => {
      if (o.isMesh && o.geometry) {
        const g = o.geometry.clone();
        g.applyMatrix4(o.matrixWorld);
        g.translate(-rawCenter.x, -rawBox.min.y, -rawCenter.z);
        g.scale(sc, sc, sc);
        parts.push({ geo: g, mat: o.material });
      }
    });

    const dummy = new THREE.Object3D();
    const matrices = spots.map(([wx, wz, yaw]) => {
      const gy = sampleWalkableHeight(wx, wz, 2.5);
      dummy.position.set(wx, gy, wz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      if (colRadius > 0) {
        registerInstCollider(wx, wz, colRadius);
        if (colRadius >= 1.0) {
          const sx = Math.sin(yaw);
          const cz = Math.cos(yaw);
          registerInstCollider(wx + sx * 1.35, wz + cz * 1.35, colRadius * 0.85);
          registerInstCollider(wx - sx * 1.35, wz - cz * 1.35, colRadius * 0.85);
        }
      }
      return dummy.matrix.clone();
    });

    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geo, part.mat, matrices.length);
      im.castShadow = castShad;
      im.receiveShadow = true;
      im.frustumCulled = false;
      for (let i = 0; i < matrices.length; i++) im.setMatrixAt(i, matrices[i]);
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
    }
  }
  const placeProp = (s, sp, h, r) => placeInstancedModel(s, sp, h, r, false);

  // 14 Campus Bike Racks near Library, Dining Hall, Teaching Cluster, Natatorium & Dorms
  placeProp(rackG.scene, [
    [-264, 24, TILT], [-216, 18, TILT],
    [-198, 96, TILT + Math.PI / 2], [-192, 48, TILT + Math.PI / 2],
    [-186, -42, TILT + Math.PI / 2], [-180, -118, TILT + Math.PI / 2],
    [16, 16, TILT], [26, 17, TILT], [54, 20, TILT],
    [-316, -278, TILT], [-308, -366, TILT],
    [282, -162, TILT + Math.PI / 2], [412, -155, TILT + Math.PI / 2], [418, -225, TILT + Math.PI / 2],
  ], 0.95, 0.85);

  // 8 Basketball Backboards (4 full outdoor courts facing each other in the Sports Area!)
  placeProp(hoopG.scene, [
    [-428, -268, TILT + Math.PI / 2], [-400, -265, TILT - Math.PI / 2],
    [-426, -286, TILT + Math.PI / 2], [-398, -283, TILT - Math.PI / 2],
    [-424, -304, TILT + Math.PI / 2], [-396, -301, TILT - Math.PI / 2],
    [-456, -268, TILT + Math.PI / 2], [-428, -265, TILT - Math.PI / 2],
  ], 3.45, 0.55);

  // 24 Metal Trash Cans along main plazas, walkways & Kunyu Lake promenade
  placeProp(binG.scene, [
    [-286, 485, TILT], [-306, 483, TILT],
    [-258, 34, TILT], [-228, 30, TILT], [-266, 8, TILT], [-218, 4, TILT],
    [-196, 112, TILT], [-192, 62, TILT], [-186, -12, TILT], [-180, -88, TILT],
    [-312, -262, TILT], [-306, -372, TILT],
    [-4, 14, TILT], [18, 12, TILT], [48, 16, TILT],
    [294, -172, TILT], [294, -206, TILT], [316, -172, TILT], [316, -206, TILT],
    [362, -174, TILT], [362, -198, TILT], [406, -168, TILT], [414, -210, TILT], [420, -255, TILT],
  ], 0.92, 0.35);

  // 16 Ornamental Flower Beds framing South Gate, Library Plaza, Dining Hall & Kunyu Lake
  placeProp(flowerG.scene, [
    [-312, 492, TILT], [-280, 496, TILT],
    [-268, 40, TILT], [-218, 34, TILT], [-274, 14, TILT], [-212, 8, TILT],
    [-204, 108, TILT], [-198, 56, TILT],
    [-8, 18, TILT], [60, 24, TILT],
    [288, -166, TILT], [288, -212, TILT], [308, -166, TILT], [308, -212, TILT],
    [368, -168, TILT], [368, -202, TILT],
  ], 0.72, 0.85);
}

function spawnCampusVehicles(vehs) {
  if (!vehs) return;
  const TILT = -0.1152; // Campus -6.6 deg road alignment (Three.js Y-up)

  function placeGroup(srcModel, spots, targetHeight, colRadius) {
    if (!srcModel || !spots.length) return;
    srcModel.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(srcModel);
    const rawSize = new THREE.Vector3();
    const rawCenter = new THREE.Vector3();
    rawBox.getSize(rawSize);
    rawBox.getCenter(rawCenter);
    const scale = (targetHeight && rawSize.y > 0.01) ? (targetHeight / rawSize.y) : 1.0;

    const parts = [];
    srcModel.traverse((o) => {
      if (o.isMesh && o.geometry) {
        const g = o.geometry.clone();
        g.applyMatrix4(o.matrixWorld);
        g.translate(-rawCenter.x, -rawBox.min.y, -rawCenter.z);
        g.scale(scale, scale, scale);
        parts.push({ geo: g, mat: o.material });
      }
    });

    const dummy = new THREE.Object3D();
    const matrices = spots.map(([wx, wz, yaw]) => {
      const gy = sampleWalkableHeight(wx, wz, 2.5);
      dummy.position.set(wx, gy, wz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      if (colRadius > 0) {
        registerInstCollider(wx, wz, colRadius);
        if (colRadius >= 1.0) {
          const off = colRadius * 1.1;
          registerInstCollider(wx + Math.sin(yaw) * off, wz + Math.cos(yaw) * off, colRadius * 0.85);
          registerInstCollider(wx - Math.sin(yaw) * off, wz - Math.cos(yaw) * off, colRadius * 0.85);
        }
      }
      return dummy.matrix.clone();
    });

    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geo, part.mat, matrices.length);
      im.castShadow = !isMobileDevice;
      im.receiveShadow = true;
      im.frustumCulled = false;
      for (let i = 0; i < matrices.length; i++) im.setMatrixAt(i, matrices[i]);
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
    }
  }

  // 12 Hatchback cars neatly parked along campus main roads & avenues
  const hatchSpots = [
    [-204, 155, TILT], [-201, 128, TILT + Math.PI],
    [-192, 42, TILT],  [-188, -18, TILT + Math.PI],
    [-312, 85, TILT],  [-306, -45, TILT + Math.PI],
    [-318, -225, TILT],[-292, -355, TILT],
    [-12, 26, TILT + Math.PI / 2], [28, 32, TILT - Math.PI / 2],
    [168, -28, TILT + Math.PI / 2], [268, -115, TILT],
  ];
  placeGroup(vehs.hatch, hatchSpots, 1.52, 1.15);

  // 12 Saloon sedans neatly parked along campus main roads & avenues
  const saloonSpots = [
    [-206, 185, TILT + Math.PI], [-196, 72, TILT],
    [-185, -75, TILT],           [-178, -145, TILT + Math.PI],
    [-316, 145, TILT + Math.PI], [-302, -98, TILT],
    [-325, -280, TILT],          [-275, -390, TILT + Math.PI],
    [56, 36, TILT + Math.PI / 2],[95, 18, TILT],
    [270, -245, TILT + Math.PI], [412, -110, TILT],
  ];
  placeGroup(vehs.saloon, saloonSpots, 1.48, 1.25);

  // ONLY 3 Box Delivery Trucks ("卡车模型少加点") — realistic campus logistics zones
  const truckSpots = [
    [68, -42, TILT],                   // Kunyu Dining Hall logistics side
    [-152, -165, TILT + Math.PI],      // Research & Teaching service avenue
    [418, -265, TILT],                 // East Dormitory logistics road
  ];
  placeGroup(vehs.truck, truckSpots, 2.85, 1.65);

  // 8 Parked Messenger Bicycles near Library, Dining Hall, Teaching & Kunyu Lake
  const bikeSpots = [
    [-254, 18, TILT + 0.4],  [-252, 19, TILT + 0.5],
    [-226, 22, TILT - 0.3],  [-195, 92, TILT + 1.2],
    [18, 14, TILT + 0.2],    [21, 14, TILT + 0.3],
    [288, -168, TILT - 0.8], [291, -169, TILT - 0.6],
  ];
  placeGroup(vehs.bike, bikeSpots, 1.05, 0.50);
}

function setupCampusScene(campusRoot) {
  const walkSubstrings = [
    'Ground', 'Plaza', 'Pave', 'Road', 'Sidewalk', 'Asphalt', 'Crosswalk', 'Dashes',
    'Step', 'EntranceTerrace', 'Bridge', 'Deck', 'Brick', 'Approach', 'Pathway',
    'Terrace', 'Apron', 'Lawn', 'Track', 'GardenPath', 'Island', 'Promenade',
    'BuffSteps', 'BaseCurb', 'GraniteStructure', 'EastLink', 'GraniteGrid',
  ];

  const seenMats = new Set();
  campusRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    const nm = obj.name || '';
    // Hide all legacy built-in cars so ONLY the user's new hatchback/saloon/truck models appear!
    if (nm.startsWith('V2_Cars_') || nm.startsWith('V5Real_Car_')) {
      obj.visible = false;
      return;
    }
    const isGroundLike = nm.includes('Ground') || nm.includes('Road') || nm.includes('Plaza') || nm.includes('Lawn') || nm.includes('Promenade') || nm.includes('Sidewalk') || nm.includes('Crosswalk');
    obj.receiveShadow = true;
    obj.castShadow = !isGroundLike && !nm.includes('Water') && !nm.includes('Dashes') && !nm.includes('Crosswalk') && !nm.startsWith('CityBlock_');

    if (nm.includes('Water')) {
      waterMeshes.push(obj);
      walkableMeshes.push(obj);
    } else if (nm.startsWith('Walkable_') || walkSubstrings.some((s) => nm.includes(s))) {
      walkableMeshes.push(obj);
      const wmats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const wm of wmats) {
        if (!wm) continue;
        wm.side = THREE.DoubleSide;
        // Anti-z-fighting polygonOffset on upper road/crosswalk/sidewalk layers!
        if (nm.includes('Crosswalk') || nm.includes('Dashes')) {
          wm.polygonOffset = true;
          wm.polygonOffsetFactor = -3;
          wm.polygonOffsetUnits = -3;
        } else if (nm.includes('Sidewalk')) {
          wm.polygonOffset = true;
          wm.polygonOffsetFactor = -2;
          wm.polygonOffsetUnits = -2;
        } else if (nm.includes('Road') || nm.includes('Asphalt')) {
          wm.polygonOffset = true;
          wm.polygonOffsetFactor = -1;
          wm.polygonOffsetUnits = -1;
        }
      }
    } else if (!nm.startsWith('CityBlock_') && !nm.startsWith('Decor_') && !nm.includes('Sign') && !nm.includes('Text') && !nm.includes('Flag')) {
      solidMeshes.push(obj);
    }

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m || seenMats.has(m)) continue;
      seenMats.add(m);
      if (m.map) {
        m.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        m.map.generateMipmaps = true;
        m.map.minFilter = THREE.LinearMipmapLinearFilter;
        m.map.needsUpdate = true;
      }
      const mlow = (m.name || '').toLowerCase();
      if (mlow.includes('water')) {
        m.color.setRGB(0.06, 0.26, 0.30);
        m.roughness = 0.05;
        m.metalness = 0.72;
        m.envMapIntensity = 1.65;
        m.transparent = true;
        m.opacity = 0.72;
        m.depthWrite = false;
        if (waterNormalTex) {
          m.normalMap = waterNormalTex;
          m.normalScale = new THREE.Vector2(0.18, 0.18);
        }
      } else if (mlow.includes('glass') && !mlow.includes('lamp')) {
        m.color.setRGB(0.14, 0.30, 0.46);
        m.roughness = 0.045;
        m.metalness = 0.86;
        m.envMapIntensity = 1.65;
      } else if (mlow.includes('silverdome') || mlow.includes('pooldome') || mlow.includes('diagrid')) {
        m.metalness = 0.72;
        m.roughness = 0.24;
        m.envMapIntensity = 1.35;
      } else if (mlow.includes('cityskyline') || mlow.includes('city_skyline')) {
        cityWindowMat = m;
        m.envMapIntensity = 0.55;
      } else {
        m.envMapIntensity = 0.75;
      }
      if (m.emissiveMap || (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b > 0.05))) {
        emissiveMaterials.push({ mat: m, baseIntensity: m.emissiveIntensity || 1.0 });
      }
    }
  });

  scene.add(campusRoot);
}

async function buildAllV5Instances(bundle) {
  const prototypes = { ...(bundle.prototypes || {}) };
  const instances = bundle.instances || {};

  // Override old bikes, lamps, benches, shrubs & white avenue trees with the user's 10 crisp new prop GLBs!
  const PROP_OVERRIDES = {
    bike_yellow: { url: './assets/v5/props/city-bicycle-5b67d1.glb', targetH: 1.05, stride: 6 },
    bike_blue:   { url: './assets/v5/props/city-bicycle-5b67d1.glb', targetH: 1.05, stride: 6 },
    bike_teal:   { url: './assets/v5/messenger_bike.glb',            targetH: 1.05, stride: 6 },
    bike_slate:  { url: './assets/v5/messenger_bike.glb',            targetH: 1.05, stride: 6 },
    lamp_real:   { url: './assets/v5/props/campus-lamp-post-579291.glb', targetH: 6.8, stride: 2 },
    bench_real:  { url: './assets/v5/props/campus-bench-0d6036.glb',     targetH: 0.85, stride: 2 },
    shrub_a:     { url: './assets/v5/props/round-bush-cd2ac0.glb',       targetH: 1.15, stride: 4 },
    shrub_b:     { url: './assets/v5/props/round-bush-cd2ac0.glb',       targetH: 1.15, stride: 4 },
    shrub_c:     { url: './assets/v5/props/round-bush-cd2ac0.glb',       targetH: 1.15, stride: 4 },
    tree_ave_a:  { url: './assets/v5/props/tree-in-pit-grate-ea8010.glb',       targetH: 10.5, stride: 2 },
    tree_ave_b:  { url: './assets/v5/props/broad-canopy-shade-tree-e7c4a2.glb', targetH: 11.8, stride: 2 },
    tree_ave_c:  { url: './assets/v5/props/tree-in-pit-grate-ea8010.glb',       targetH: 11.0, stride: 2 },
  };

  const keys = Object.keys(prototypes);
  const loadedCache = new Map();
  const loadOnce = async (url) => {
    if (!loadedCache.has(url)) {
      loadedCache.set(url, gltfLoader.loadAsync(url + '?v=11').then((g) => g.scene).catch((e) => { console.warn('Skip', url, e); return null; }));
    }
    return loadedCache.get(url);
  };

  const loaded = await Promise.all(
    keys.map(async (k) => {
      const ov = PROP_OVERRIDES[k];
      const sceneObj = await loadOnce(ov ? ov.url : prototypes[k]);
      return [k, sceneObj, ov || null];
    })
  );

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();

  for (const [key, protoScene, ov] of loaded) {
    const rawList = instances[key];
    if (!protoScene || !rawList || !rawList.length) continue;
    const stride = (ov && ov.stride) ? ov.stride : 1;
    const list = stride > 1 ? rawList.filter((_, idx) => idx % stride === 0) : rawList;

    // If overridden with a new GLB, compute exact normalization scale & ground offset!
    let normScale = 1.0;
    let groundOffset = new THREE.Vector3(0, 0, 0);
    if (ov && ov.targetH) {
      const b = new THREE.Box3().setFromObject(protoScene);
      const sz = new THREE.Vector3();
      const ct = new THREE.Vector3();
      b.getSize(sz);
      b.getCenter(ct);
      normScale = sz.y > 0.01 ? ov.targetH / sz.y : 1.0;
      groundOffset.set(-ct.x * normScale, -b.min.y * normScale, -ct.z * normScale);
    }

    const parts = [];
    protoScene.updateMatrixWorld(true);
    protoScene.traverse((o) => {
      if (o.isMesh) {
        const gClone = o.geometry.clone();
        if (ov) {
          gClone.applyMatrix4(o.matrixWorld);
          gClone.scale(normScale, normScale, normScale);
          gClone.translate(groundOffset.x, groundOffset.y, groundOffset.z);
        }
        parts.push({ geo: gClone, mat: o.material });
      }
    });

    const isTree = key.startsWith('tree_');
    const isLamp = key === 'lamp_real';
    const isTinyProp = key.startsWith('bike_') || key.startsWith('shrub_') || key === 'drain' || key === 'manhole' || key.startsWith('dorm_win');
    const meshesForKey = [];

    for (const part of parts) {
      if (part.mat) {
        part.mat.envMapIntensity = isTree ? 0.55 : 0.75;
        if (isLamp && part.mat.emissive && (part.mat.emissive.r + part.mat.emissive.g + part.mat.emissive.b > 0.1)) {
          emissiveMaterials.push({ mat: part.mat, baseIntensity: part.mat.emissiveIntensity || 1.5 });
        }
      }
      const im = new THREE.InstancedMesh(part.geo, part.mat, list.length);
      im.castShadow = isTree;
      im.receiveShadow = !isTinyProp;
      im.frustumCulled = false;

      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        pos.set(t[0], t[1], t[2]);
        quat.set(t[3], t[4], t[5], t[6]);
        if (ov) {
          scl.set(1, 1, 1);
        } else {
          scl.set(t[7], t[8], t[9]);
        }
        mat4.compose(pos, quat, scl);
        im.setMatrixAt(i, mat4);
      }
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
      meshesForKey.push(im);
    }
    instancedGroupsByKey[key] = meshesForKey;

    let colR = 0;
    if (key.startsWith('tree_')) colR = 0.42;
    else if (key === 'lamp_real') colR = 0.24;
    else if (key === 'bench_real') colR = 0.85;
    else if (key.startsWith('shrub_')) colR = 0.58;
    else if (key.startsWith('bike_')) colR = 0.46;
    else if (key === 'arched_fence') colR = 0.78;
    if (colR > 0) {
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (t[1] < 2.2) registerInstCollider(t[0], t[2], colR);
      }
    }
  }
}

function applyQualityTier() {
  isHighQuality = qualityTier === 'high' || qualityTier === 'ultra';
  const maxDpr = qualityTier === 'ultra'
    ? 2.0
    : (qualityTier === 'high'
      ? (isMobileDevice ? mobileDynDpr : 2.0)
      : (qualityTier === 'medium' ? Math.min(1.5, mobileDynDpr) : 1.1));
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));

  const useShadows = qualityTier !== 'low';
  renderer.shadowMap.enabled = useShadows;
  sunLight.castShadow = useShadows;
  if (useShadows) {
    const sSize = qualityTier === 'ultra' ? 2048 : (qualityTier === 'high' ? 2048 : 1024);
    const sBox = qualityTier === 'ultra' ? 75 : (qualityTier === 'high' ? 60 : 40);
    sunLight.shadow.mapSize.set(sSize, sSize);
    sunLight.shadow.camera.left = -sBox;
    sunLight.shadow.camera.right = sBox;
    sunLight.shadow.camera.top = sBox;
    sunLight.shadow.camera.bottom = -sBox;
    sunLight.shadow.camera.updateProjectionMatrix();
  }
  if (sunLight.shadow.map) {
    sunLight.shadow.map.dispose();
    sunLight.shadow.map = null;
  }

  const propFactor = qualityTier === 'ultra' ? 1.0 : (qualityTier === 'high' ? 1.0 : (qualityTier === 'medium' ? 0.72 : 0.42));
  for (const [k, meshes] of Object.entries(instancedGroupsByKey)) {
    if (k.startsWith('bike_') || k === 'drain' || k === 'manhole' || k.startsWith('shrub_')) {
      for (const im of meshes) {
        if (!im.userData.fullCount) im.userData.fullCount = im.count;
        im.count = Math.max(1, Math.ceil(im.userData.fullCount * propFactor));
      }
    }
  }

  const tierNames = { low: '低画质', medium: '中画质', high: '高画质', ultra: '极致画质' };
  const lbl = document.getElementById('lbl-quality');
  if (lbl) lbl.textContent = `${tierNames[qualityTier] || '高画质'}${userLockedQuality ? ' (手动)' : ''}`;
  document.querySelectorAll('.q-tier-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tier === qualityTier);
  });

  const gpuEl = document.getElementById('gpu-info');
  const tipEl = document.getElementById('gpu-tip');
  if (gpuEl) gpuEl.textContent = `GPU: ${detectedGpuName}`;
  if (tipEl) {
    const isIgpu = /intel|uhd|iris|radeon\(tm\) graphics|radeon \d{3}m|780m|680m|vega|swiftshader|microsoft basic/i.test(detectedGpuName) && !/rtx|gtx|rx \d{4}/i.test(detectedGpuName);
    tipEl.classList.toggle('hidden', !isIgpu);
  }
}

function setQualityTierManual(tier) {
  qualityTier = tier;
  userLockedQuality = true;
  qualityStatusNote = '手动锁定';
  applyQualityTier();
  const names = { low: '低画质', medium: '中画质', high: '高画质', ultra: '极致画质' };
  showEmoteToast(`✨ 已手动锁定【${names[tier]}】（不会自动降档）`);
}

function toggleQuality() {
  const order = ['low', 'medium', 'high', 'ultra'];
  const next = order[(order.indexOf(qualityTier) + 1) % order.length];
  setQualityTierManual(next);
}

function buildInstancedTrees(protoScene, transforms) {
  if (!transforms || !transforms.length) return;
  const parts = [];
  protoScene.traverse((o) => {
    if (o.isMesh) parts.push({ geo: o.geometry, mat: o.material });
  });
  const dummy = new THREE.Object3D();
  for (const part of parts) {
    part.mat.envMapIntensity = 0.65;
    const im = new THREE.InstancedMesh(part.geo, part.mat, transforms.length);
    im.castShadow = true;
    im.receiveShadow = true;
    for (let i = 0; i < transforms.length; i++) {
      const [x, y, z, rz, s] = transforms[i];
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rz, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    scene.add(im);
  }
}

function buildInstancedLamps(lamps) {
  if (!lamps || !lamps.length) return;
  const poleGeo = new THREE.CylinderGeometry(0.07, 0.11, 6.2, 8);
  poleGeo.translate(0, 3.1, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.4, metalness: 0.7 });
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lamps.length);

  const bulbGeo = new THREE.SphereGeometry(0.24, 10, 8);
  bulbGeo.translate(0, 6.25, 0);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff2d6,
    emissive: new THREE.Color(0xffbe5c),
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  lampBulbsMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, lamps.length);

  const dummy = new THREE.Object3D();
  for (let i = 0; i < lamps.length; i++) {
    const [x, y, z, rz, s] = lamps[i];
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rz, 0);
    dummy.scale.setScalar(Math.max(0.75, Math.min(1.3, s || 1.0)));
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    lampBulbsMesh.setMatrixAt(i, dummy.matrix);
  }
  poles.instanceMatrix.needsUpdate = true;
  lampBulbsMesh.instanceMatrix.needsUpdate = true;
  scene.add(poles);
  scene.add(lampBulbsMesh);
}

function buildInstancedCitySkyline(blocks) {
  if (!blocks || !blocks.length) return;
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  cityWindowMat = new THREE.MeshStandardMaterial({
    color: 0x262b3a,
    roughness: 0.75,
    emissive: new THREE.Color(0x3b2c1a),
    emissiveIntensity: 0.45,
  });
  const im = new THREE.InstancedMesh(boxGeo, cityWindowMat, blocks.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < blocks.length; i++) {
    const [x, y, z, sx, sy, sz, rz] = blocks[i];
    const cy = y < sy * 0.25 ? sy * 0.5 : y;
    dummy.position.set(x, cy, z);
    dummy.rotation.set(0, rz, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    im.setMatrixAt(i, dummy.matrix);
  }
  im.instanceMatrix.needsUpdate = true;
  scene.add(im);
}

// --- Atmosphere Mode (Dusk Golden-Hour <-> Sunny Daytime) ---
function applyAtmosphereMode() {
  if (isDusk) {
    scene.background = duskSkyTexture || duskEnvTexture;
    scene.environment = duskEnvTexture;
    daySkyDome.visible = false;
    scene.fog.color.setHex(0x524652);
    scene.fog.density = 0.00058;
    sunLight.color.setHex(0xffb672);
    sunLight.intensity = 2.95;
    hemiLight.color.setHex(0xb4c8f0);
    hemiLight.groundColor.setHex(0x4a3b32);
    hemiLight.intensity = 0.95;
    renderer.toneMappingExposure = 1.08;
    for (const item of emissiveMaterials) item.mat.emissiveIntensity = item.baseIntensity * 1.15;
    if (lampBulbsMesh) lampBulbsMesh.material.emissiveIntensity = 2.4;
  } else {
    scene.background = null;
    scene.environment = duskEnvTexture;
    daySkyDome.visible = true;
    scene.fog.color.setHex(0xc8e0fb);
    scene.fog.density = 0.00042;
    sunLight.color.setHex(0xfff6e5);
    sunLight.intensity = 3.25;
    hemiLight.color.setHex(0xd6ebff);
    hemiLight.groundColor.setHex(0x5d6852);
    hemiLight.intensity = 1.25;
    renderer.toneMappingExposure = 1.02;
    for (const item of emissiveMaterials) item.mat.emissiveIntensity = 0.0;
    if (lampBulbsMesh) lampBulbsMesh.material.emissiveIntensity = 0.0;
  }
}

function toggleTimeOfDay() {
  isDusk = !isDusk;
  applyAtmosphereMode();
  const btn = document.getElementById('btn-time');
  const lbl = document.getElementById('lbl-time');
  const ico = btn ? btn.querySelector('.icon') : null;
  if (ico) ico.textContent = isDusk ? '🌇' : '☀️';
  if (lbl) lbl.textContent = isDusk ? '黄昏暮色' : '晴朗白天';
  if (btn) btn.classList.toggle('active', isDusk);
}

function toggleScooter() {
  isScooter = !isScooter;
  if (bikeRig.root) bikeRig.root.visible = isScooter;
  const btn = document.getElementById('btn-scooter');
  const lbl = document.getElementById('lbl-scooter');
  lbl.textContent = isScooter ? '骑行自行车' : '步行漫游';
  btn.classList.toggle('active', isScooter);
}

function toggleCameraMode() {
  isFreeFly = !isFreeFly;
  if (sportsCar.driving) {
    // Hidden Sports Car Arcade Driving Mode!
    sportsCar.update(dt, player.pos, inFwd, inSide, Boolean(keys['Space']));
    player.pos.copy(sportsCar.pos);
    player.yaw = sportsCar.yaw;
    player.speed = Math.abs(sportsCar.speed);
    blobShadow.visible = false;

    const chaseDist = 8.4;
    const backX = sportsCar.pos.x - Math.sin(sportsCar.yaw) * chaseDist;
    const backZ = sportsCar.pos.z - Math.cos(sportsCar.yaw) * chaseDist;
    camera.position.lerp(new THREE.Vector3(backX, sportsCar.pos.y + 3.2, backZ), Math.min(1, dt * 6.5));
    camCtrl.smoothLook.lerp(new THREE.Vector3(sportsCar.pos.x, sportsCar.pos.y + 1.35, sportsCar.pos.z), Math.min(1, dt * 10));
    camera.lookAt(camCtrl.smoothLook);
    sunLight.target.position.copy(sportsCar.pos);
    sunLight.position.copy(sportsCar.pos).add(isDusk ? new THREE.Vector3(-95, 78, 88) : new THREE.Vector3(-70, 145, 95));
  } else if (isFreeFly) {
    camCtrl.freePos.copy(camera.position);
    camCtrl.freePos.y = Math.max(camCtrl.freePos.y, player.pos.y + 28);
  }
  const btn = document.getElementById('btn-camera');
  const lbl = document.getElementById('lbl-camera');
  const ico = btn ? btn.querySelector('.icon') : null;
  if (ico) ico.textContent = isFreeFly ? '🦅' : '🎥';
  if (lbl) lbl.textContent = isFreeFly ? '自由鸟瞰' : '第三人称';
  if (btn) btn.classList.toggle('active', isFreeFly);
}

// --- Collision & Ground Raycasting (Climb 26-step Library Stairs & Kunyu Lake Bridge!) ---
const downRay = new THREE.Raycaster();
const DOWN_VEC = new THREE.Vector3(0, -1, 0);
const rayOrigin = new THREE.Vector3();

function isRoadMeshName(nm) {
  return (
    nm.includes('Asphalt') ||
    nm.includes('Sidewalk') ||
    nm.includes('Crosswalk') ||
    nm.includes('Dashes') ||
    nm.startsWith('Road_') ||
    nm.startsWith('Main_Xueyuan') ||
    nm.startsWith('Main_Qiyi')
  );
}

function sampleSurfaceInfo(x, z, refY) {
  if (!walkableMeshes.length) return { y: 0.22, isWater: false, isRoad: false };
  rayOrigin.set(x, refY + 2.6, z);
  downRay.set(rayOrigin, DOWN_VEC);
  downRay.far = 18.0;
  const hits = downRay.intersectObjects(walkableMeshes, false);
  let bestY = -999;
  let bestIsWater = false;
  let onRoad = false;
  for (const h of hits) {
    if (h.point.y <= refY + 1.05) {
      const nm = h.object.name || '';
      const isW = nm.includes('Water');
      if (!isW && isRoadMeshName(nm)) {
        onRoad = true;
      }
      // Prefer slightly higher walkable deck/bridge/step over water, with 6cm tolerance
      if (h.point.y > bestY + 0.06 || (Math.abs(h.point.y - bestY) <= 0.06 && !isW)) {
        bestY = h.point.y;
        bestIsWater = isW;
      }
    }
  }
  return bestY > -100 ? { y: bestY, isWater: bestIsWater && bestY < 0.48, isRoad: onRoad } : { y: 0.20, isWater: false, isRoad: false };
}

function sampleWalkableHeight(x, z, refY) {
  return sampleSurfaceInfo(x, z, refY).y;
}

const horizRay = new THREE.Raycaster();
const horizOrigin = new THREE.Vector3();
const horizDir = new THREE.Vector3();

function resolveHorizontalCollisions(pos, prevPos, radius, blockAllWater = false) {
  if (!campusData) return false;
  let wasBlocked = false;

  // Keep within campus outer perimeter smoothly
  const b = campusData.bounds;
  const cxClamped = Math.max(b.minX, Math.min(b.maxX, pos.x));
  const czClamped = Math.max(b.minZ, Math.min(b.maxZ, pos.z));
  if (cxClamped !== pos.x || czClamped !== pos.z) wasBlocked = true;
  pos.x = cxClamped;
  pos.z = czClamped;

  const pFoot = pos.y + 0.32;
  const pHead = pos.y + 1.72;

  // LAYER 1: Exact Solid OBB Rigid-Body Colliders (ALL buildings, walls, pillars, statues, cars)
  // Run 2 iterations so corner sliding never penetrates!
  if (campusData.collidersOBB) {
    for (let iter = 0; iter < 2; iter++) {
      for (const obb of campusData.collidersOBB) {
        const [cx, cz, hw, hd, yaw, yMin, yMax] = obb;
        if (yMin !== undefined && (pHead < yMin || pFoot > yMax)) continue;
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const maxR = hw + hd + radius + 0.8;
        if (dx * dx + dz * dz > maxR * maxR) continue;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        // Project into OBB local frame (ax_x = (cos, sin), ax_z = (-sin, cos))
        let u = dx * c + dz * s;
        let v = -dx * s + dz * c;
        const ex = hw + radius;
        const ez = hd + radius;
        if (Math.abs(u) < ex && Math.abs(v) < ez) {
          wasBlocked = true;
          if (ex - Math.abs(u) < ez - Math.abs(v)) u = u >= 0 ? ex : -ex;
          else v = v >= 0 ? ez : -ez;
          pos.x = cx + (u * c - v * s);
          pos.z = cz + (u * s + v * c);
        }
      }
    }
  }

  // LAYER 1.5: Rotated OBB Rigid-Body Collider for the Hidden Red Sports Car (walking/biking player CANNOT pass through car!)
  if (!blockAllWater && sportsCar && !sportsCar.driving) {
    const carObb = sportsCar.getOBB();
    if (carObb) {
      const dx = pos.x - carObb.cx;
      const dz = pos.z - carObb.cz;
      const c = Math.cos(carObb.yaw);
      const s = Math.sin(carObb.yaw);
      // Car local axes: right = (c, -s), forward = (s, c)
      let u = dx * c - dz * s;
      let v = dx * s + dz * c;
      const ex = carObb.hw + radius;
      const ez = carObb.hd + radius;
      if (Math.abs(u) < ex && Math.abs(v) < ez) {
        wasBlocked = true;
        if (ex - Math.abs(u) < ez - Math.abs(v)) u = u >= 0 ? ex : -ex;
        else v = v >= 0 ? ez : -ez;
        pos.x = carObb.cx + (u * c + v * s);
        pos.z = carObb.cz + (-u * s + v * c);
      }
    }
  }

  // LAYER 2: Fast 16m Spatial-Hash Rigid-Body Colliders for ALL Instanced Props (trees, lamps, benches, shrubs, bikes, fences)
  const gx0 = Math.floor(pos.x / GRID_CELL);
  const gz0 = Math.floor(pos.z / GRID_CELL);
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const cell = instColliderGrid.get(`${gx0 + ox},${gz0 + oz}`);
      if (!cell) continue;
      for (let i = 0; i < cell.length; i += 3) {
        const ix = cell[i], iz = cell[i + 1], ir = cell[i + 2];
        const dx = pos.x - ix;
        const dz = pos.z - iz;
        const minDist = ir + radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < minDist * minDist && d2 > 1e-6) {
          wasBlocked = true;
          const d = Math.sqrt(d2);
          const push = (minDist - d) / d;
          pos.x += dx * push;
          pos.z += dz * push;
        }
      }
    }
  }

  // LAYER 3: Exact Horizontal Mesh Raycast Guard along motion direction (prevents clipping into curved domes, columns, fences)
  const moveDx = pos.x - prevPos.x;
  const moveDz = pos.z - prevPos.z;
  const moveLen = Math.hypot(moveDx, moveDz);
  if (moveLen > 0.002 && solidMeshes.length) {
    horizDir.set(moveDx / moveLen, 0, moveDz / moveLen);
    horizOrigin.set(prevPos.x, prevPos.y + 0.95, prevPos.z);
    horizRay.set(horizOrigin, horizDir);
    horizRay.far = moveLen + radius + 0.12;
    const hits = horizRay.intersectObjects(solidMeshes, false);
    if (hits.length > 0 && hits[0].distance < moveLen + radius) {
      wasBlocked = true;
      const safeDist = Math.max(0, hits[0].distance - radius - 0.04);
      pos.x = prevPos.x + horizDir.x * safeDist;
      pos.z = prevPos.z + horizDir.z * safeDist;
    }
  }

  // Exact Curved 3D Lake Shoreline Protection (Kunyu Lake allows walking/swimming, but ALWAYS blocks cars!)
  const surf = sampleSurfaceInfo(pos.x, pos.z, pos.y);
  const inKunyuLakeArea = pos.x > 255 && pos.x < 430 && pos.z > -335 && pos.z < -45;
  if (surf.isWater && (blockAllWater || !inKunyuLakeArea)) {
    let bridgeAhead = false;
    if (!blockAllWater && moveLen > 0.002) {
      const aheadSurf = sampleSurfaceInfo(pos.x + (moveDx / moveLen) * 0.55, pos.z + (moveDz / moveLen) * 0.55, pos.y);
      if (!aheadSurf.isWater && aheadSurf.y > 0.55) {
        bridgeAhead = true;
      }
    }
    if (!bridgeAhead) {
      wasBlocked = true;
      const tryX = sampleSurfaceInfo(pos.x, prevPos.z, pos.y);
      const tryZ = sampleSurfaceInfo(prevPos.x, pos.z, pos.y);
      if (!tryX.isWater) {
        pos.z = prevPos.z;
      } else if (!tryZ.isWater) {
        pos.x = prevPos.x;
      } else {
        pos.x = prevPos.x;
        pos.z = prevPos.z;
      }
    }
  }
  return wasBlocked;
}

// --- 奶娃真实骨骼动画驱动（idle / walk / run / bike）+ 自行车车轮精确转动 ---
function switchNaiwaAction(nextState) {
  if (!naiwaRig.mixer || naiwaRig.currentState === nextState) return;
  const nextAct = naiwaRig.actions[nextState] || naiwaRig.actions.idle;
  const prevAct = naiwaRig.actions[naiwaRig.currentState];
  if (nextAct) {
    nextAct.reset().play();
    if (prevAct && prevAct !== nextAct) {
      prevAct.crossFadeTo(nextAct, 0.16, true);
    }
    naiwaRig.currentState = nextState;
  }
}

function animateStudentCharacter(dt, t) {
  const pv = naiwaRig.pivot;
  if (!pv) return;

  const spd = player.speed;
  let state = 'idle';
  if (player.isSwimming) {
    state = 'swim';
  } else if (isScooter) {
    state = 'bike';
  } else if (player.activeEmote && naiwaRig.actions[player.activeEmote]) {
    state = player.activeEmote;
  } else if (spd > 6.8) {
    state = 'run';
  } else if (spd > 0.12) {
    state = 'walk';
  }
  switchNaiwaAction(state);

  // Sync skeletal animation playback speed to real ground/swim speed so feet NEVER slide!
  if (naiwaRig.mixer) {
    const activeAct = naiwaRig.actions[naiwaRig.currentState];
    if (activeAct) {
      if (state === 'walk') activeAct.timeScale = Math.max(0.75, spd / 3.4);
      else if (state === 'run') activeAct.timeScale = Math.max(1.0, spd / 6.2);
      else if (state === 'bike') activeAct.timeScale = spd > 0.2 ? Math.max(0.45, spd / 7.5) : 0.08;
      else if (state === 'swim') activeAct.timeScale = spd > 0.2 ? Math.max(0.75, spd / 3.6) : 0.42;
      else activeAct.timeScale = 1.0;
    }
    naiwaRig.mixer.update(dt);
  }

  if (state === 'bike') {
    const bank = Math.max(-0.22, Math.min(0.22, -player.turnRate * 0.08));
    rig.group.rotation.z = THREE.MathUtils.lerp(rig.group.rotation.z, bank, Math.min(1, dt * 10));
    pv.position.y = THREE.MathUtils.lerp(pv.position.y, 0.48, Math.min(1, dt * 16));
    pv.position.z = THREE.MathUtils.lerp(pv.position.z, -0.08, Math.min(1, dt * 16));
    // 真实旋转前轮与后轮（wheel-front / wheel-rear 绕本地 X 轴滚转，半径 0.33m）
    const wheelSpin = (spd * dt) / 0.33;
    if (bikeRig.wheelF) bikeRig.wheelF.rotation.x += wheelSpin;
    if (bikeRig.wheelR) bikeRig.wheelR.rotation.x += wheelSpin;
    if (bikeRig.handle) {
      const steerTarget = Math.max(-0.36, Math.min(0.36, player.turnRate * 0.14));
      bikeRig.handle.rotation.y = THREE.MathUtils.lerp(bikeRig.handle.rotation.y, steerTarget, Math.min(1, dt * 10));
    }
  } else if (state === 'swim') {
    rig.group.rotation.z = THREE.MathUtils.lerp(rig.group.rotation.z, 0, Math.min(1, dt * 10));
    const bob = -0.32 + Math.sin(t * 3.4) * 0.04;
    pv.position.y = THREE.MathUtils.lerp(pv.position.y, bob, Math.min(1, dt * 12));
    pv.position.z = THREE.MathUtils.lerp(pv.position.z, 0, Math.min(1, dt * 12));
  } else {
    rig.group.rotation.z = THREE.MathUtils.lerp(rig.group.rotation.z, 0, Math.min(1, dt * 12));
    pv.position.y = THREE.MathUtils.lerp(pv.position.y, 0, Math.min(1, dt * 16));
    pv.position.z = THREE.MathUtils.lerp(pv.position.z, 0, Math.min(1, dt * 16));
  }
}

// --- UI, Quick Teleport, Proximity Intro & Radar Minimap ---
const markerEls = [];
let activeIntroId = null;

function buildUIAndMarkers() {
  // Top-right compact bar & mutually-exclusive popup panels
  const btnEmotes = document.getElementById('btn-emotes');
  const panelEmotes = document.getElementById('panel-emotes');
  if (btnEmotes && panelEmotes) {
    btnEmotes.addEventListener('click', (e) => { e.stopPropagation(); togglePanel('emotes', panelEmotes, btnEmotes); });
    panelEmotes.querySelectorAll('[data-emote]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerEmote(b.dataset.emote);
        closeAllPanels();
      });
    });
  }

  const btnMenu = document.getElementById('btn-menu');
  const panelMenu = document.getElementById('panel-menu');
  if (btnMenu && panelMenu) {
    btnMenu.addEventListener('click', (e) => { e.stopPropagation(); togglePanel('menu', panelMenu, btnMenu); });
  }

  const btnSprint = document.getElementById('btn-sprint');
  if (btnSprint) btnSprint.addEventListener('click', (e) => { e.stopPropagation(); toggleSprint(); });

  const btnFs = document.getElementById('btn-fullscreen');
  if (btnFs) btnFs.addEventListener('click', (e) => { e.stopPropagation(); toggleFullscreen(); });

  const btnMsgTop = document.getElementById('btn-msgboard');
  if (btnMsgTop) {
    btnMsgTop.addEventListener('click', () => {
      if (messageBoard.isOpen) closeAllPanels('msg');
    });
  }

  document.getElementById('btn-time').addEventListener('click', (e) => { e.stopPropagation(); toggleTimeOfDay(); });
  document.getElementById('btn-scooter').addEventListener('click', (e) => { e.stopPropagation(); clearEmote(); toggleScooter(); });
  document.getElementById('btn-camera').addEventListener('click', (e) => { e.stopPropagation(); toggleCameraMode(); });
  document.querySelectorAll('.q-tier-btn').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      setQualityTierManual(b.dataset.tier);
    });
  });

  const helpCard = document.getElementById('controls-card');
  const btnHelp = document.getElementById('btn-help');
  const btnHelpClose = document.getElementById('btn-help-close');
  if (btnHelp && helpCard) btnHelp.addEventListener('click', (e) => { e.stopPropagation(); togglePanel('help', helpCard, null); });
  if (btnHelpClose) btnHelpClose.addEventListener('click', (e) => { e.stopPropagation(); closeAllPanels(); });

  const btnLandDismiss = document.getElementById('btn-landscape-dismiss');
  if (btnLandDismiss) {
    btnLandDismiss.addEventListener('click', () => {
      const el = document.getElementById('landscape-hint');
      if (el) el.style.display = 'none';
    });
  }

  // Bottom-center collapsible teleport popover
  const btnTpToggle = document.getElementById('btn-teleport-toggle');
  const tpPopover = document.getElementById('teleport-popover');
  const btnTpClose = document.getElementById('btn-tp-close');
  if (btnTpToggle && tpPopover) {
    btnTpToggle.addEventListener('click', (e) => { e.stopPropagation(); togglePanel('teleport', tpPopover, btnTpToggle); });
  }
  if (btnTpClose) btnTpClose.addEventListener('click', (e) => { e.stopPropagation(); closeAllPanels(); });

  const tpList = document.getElementById('teleport-list');
  const markersWrap = document.getElementById('world-markers');

  for (const lm of campusData.landmarks) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tp-btn';
    btn.dataset.id = lm.id;
    btn.textContent = `${lm.num} ${lm.cn}`;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      teleportToLandmark(lm, true);
      closeAllPanels(); // Auto-collapse teleport list after selection!
    });
    tpList.appendChild(btn);

    // 3D floating world pin
    const pin = document.createElement('div');
    pin.className = 'world-pin';
    pin.innerHTML = `<div class="world-pin-label">${lm.cn}</div><div class="world-pin-stem"></div><div class="world-pin-dot"></div>`;
    pin.addEventListener('click', (e) => {
      e.stopPropagation();
      teleportToLandmark(lm, true);
      closeAllPanels();
    });
    markersWrap.appendChild(pin);
    markerEls.push({ lm, el: pin });
  }
  messageBoard.mountWorldPins(markersWrap);

  // Click on Top-Left Minimap to expand Big Map (showing full campus & ? shard markers!)
  const mmCanvas = document.getElementById('minimap-canvas');
  const bigModal = document.getElementById('bigmap-modal');
  const bigCanvas = document.getElementById('bigmap-canvas');
  const btnBigClose = document.getElementById('btn-bigmap-close');
  if (mmCanvas && bigModal) {
    mmCanvas.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePanel('bigmap', bigModal, null);
    });
  }
  if (btnBigClose) btnBigClose.addEventListener('click', (e) => { e.stopPropagation(); closeAllPanels(); });
  if (bigModal) {
    bigModal.addEventListener('click', (e) => {
      if (e.target === bigModal) closeAllPanels();
    });
  }
  if (bigCanvas) {
    bigCanvas.addEventListener('click', (e) => {
      e.stopPropagation();
      const rect = bigCanvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      const b = campusData.bounds;
      const wx = b.minX + nx * (b.maxX - b.minX);
      const wz = b.minZ + ny * (b.maxZ - b.minZ);
      let bestLm = null;
      let bestD = 120;
      for (const lm of campusData.landmarks) {
        const d = Math.hypot(lm.tx - wx, lm.tz - wz);
        if (d < bestD) { bestD = d; bestLm = lm; }
      }
      if (bestLm) {
        teleportToLandmark(bestLm, true);
      } else {
        player.pos.set(wx, 1.5, wz);
        player.groundY = sampleWalkableHeight(wx, wz, 4.0);
        player.pos.y = player.groundY;
        player.velY = 0;
      }
      closeAllPanels();
    });
  }
}

function teleportToLandmark(lm, showIntro = true) {
  if (isFreeFly) toggleCameraMode();
  player.pos.set(lm.sx, 1.0, lm.sz);
  const gy = sampleWalkableHeight(lm.sx, lm.sz, 3.0);
  player.groundY = gy;
  player.pos.y = gy;
  player.velY = 0;
  player.yaw = lm.yaw;

  // Position 3rd-person camera cleanly behind player with gentle upward tilt framing full landmark architecture!
  camCtrl.yaw = lm.yaw + Math.PI;
  camCtrl.pitch = 0.11;
  camCtrl.smoothLook.set(player.pos.x, player.pos.y + 1.65, player.pos.z);

  document.querySelectorAll('.tp-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.id === lm.id);
  });

  if (showIntro) triggerLandmarkIntro(lm);
}

function triggerLandmarkIntro(lm) {
  const box = document.getElementById('landmark-intro');
  if (!lm) {
    box.classList.add('hidden');
    activeIntroId = null;
    return;
  }
  if (activeIntroId === lm.id) return;
  activeIntroId = lm.id;
  document.getElementById('lm-num').textContent = lm.num;
  document.getElementById('lm-en').textContent = lm.en;
  document.getElementById('lm-cn').textContent = lm.cn;
  document.getElementById('lm-desc').textContent = lm.desc;
  box.classList.remove('hidden');
}

function updateProximityAndMarkers() {
  if (!campusData) return;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const proj = new THREE.Vector3();

  let nearest = null;
  let nearestDist = Infinity;

  for (const item of markerEls) {
    const { lm, el } = item;
    const distPlayer = Math.hypot(player.pos.x - lm.tx, player.pos.z - lm.tz);
    if (distPlayer < nearestDist) {
      nearestDist = distPlayer;
      nearest = lm;
    }

    proj.set(lm.tx, 26.0, lm.tz);
    const distCam = camera.position.distanceTo(proj);
    proj.project(camera);

    if (proj.z < 1.0 && distCam < 680 && proj.x > -0.92 && proj.x < 0.92 && proj.y > -0.82 && proj.y < 0.78) {
      const sx = (proj.x * 0.5 + 0.5) * W;
      const sy = (-proj.y * 0.5 + 0.5) * H;
      el.style.display = 'flex';
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.style.opacity = Math.max(0.28, Math.min(0.95, 1.15 - distCam / 650)).toFixed(2);
    } else {
      el.style.display = 'none';
    }
  }

  if (nearest) {
    document.getElementById('hud-zone-name').textContent = nearest.cn;
    if (nearestDist < 92) {
      triggerLandmarkIntro(nearest);
      document.querySelectorAll('.tp-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.id === nearest.id);
      });
    } else if (nearestDist > 118 && activeIntroId) {
      triggerLandmarkIntro(null);
    }
  }
  document.getElementById('hud-coords').textContent = `${Math.round(player.pos.x)}, ${Math.round(-player.pos.z)}`;
}

// --- Real-Time Campus Radar Minimap & Expandable Big Map ---
const mmCanvas = document.getElementById('minimap-canvas');
const mmCtx = mmCanvas.getContext('2d');
const bigMapModal = document.getElementById('bigmap-modal');
const bigMapCanvas = document.getElementById('bigmap-canvas');
const bigMapCtx = bigMapCanvas ? bigMapCanvas.getContext('2d') : null;

function renderMapToCanvas(ctx, W, H, isBig) {
  if (!campusData) return;
  const b = campusData.bounds;
  const toX = (wx) => ((wx - b.minX) / (b.maxX - b.minX)) * W;
  const toY = (wz) => ((wz - b.minZ) / (b.maxZ - b.minZ)) * H;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = isDusk ? '#121826' : '#dce6dc';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = isDusk ? '#1c4e66' : '#4fa3d1';
  for (const wz of campusData.waterZones) {
    ctx.save();
    ctx.translate(toX(wz.cx), toY(wz.cz));
    ctx.rotate(-wz.yaw);
    const rw = (wz.hw * 2 / (b.maxX - b.minX)) * W;
    const rh = (wz.hd * 2 / (b.maxZ - b.minZ)) * H;
    ctx.fillRect(-rw / 2, -rh / 2, rw, rh);
    ctx.restore();
  }

  ctx.fillStyle = isDusk ? 'rgba(214, 128, 96, 0.58)' : 'rgba(182, 82, 56, 0.68)';
  if (campusData.collidersOBB) {
    for (const obb of campusData.collidersOBB) {
      const [cx, cz, hw, hd, yaw] = obb;
      if (hw < 2.6 && hd < 2.6) continue;
      const rw = Math.max(1.5, (hw * 2 / (b.maxX - b.minX)) * W);
      const rh = Math.max(1.5, (hd * 2 / (b.maxZ - b.minZ)) * H);
      ctx.save();
      ctx.translate(toX(cx), toY(cz));
      ctx.rotate(-yaw);
      ctx.fillRect(-rw / 2, -rh / 2, rw, rh);
      ctx.restore();
    }
  }

  for (const lm of campusData.landmarks) {
    const lx = toX(lm.tx);
    const ly = toY(lm.tz);
    ctx.fillStyle = '#ffd26e';
    ctx.beginPath();
    ctx.arc(lx, ly, isBig ? 4.2 : 2.5, 0, Math.PI * 2);
    ctx.fill();
    if (isBig) {
      ctx.fillStyle = '#eef3fc';
      ctx.font = '11px sans-serif';
      ctx.fillText(lm.cn, lx + 7, ly + 4);
    }
  }

  // Quest ? shard markers / ★ Senior marker (NEVER shows hidden sports car!)
  if (questSystem) questSystem.drawMapMarkers(ctx, toX, toY, isBig);

  const px = toX(isFreeFly ? camCtrl.freePos.x : player.pos.x);
  const py = toY(isFreeFly ? camCtrl.freePos.z : player.pos.z);
  const lookAngle = Math.atan2(-Math.sin(camCtrl.yaw), -Math.cos(camCtrl.yaw));

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(lookAngle - Math.PI / 2);
  ctx.fillStyle = 'rgba(102, 224, 255, 0.26)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, isBig ? 34 : 18, -0.45, 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#4ef2ff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = isBig ? 2.2 : 1.5;
  ctx.beginPath();
  ctx.arc(px, py, isBig ? 6.5 : 4.0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawMinimap() {
  if (!campusData) return;
  renderMapToCanvas(mmCtx, mmCanvas.width, mmCanvas.height, false);
  if (bigMapModal && !bigMapModal.classList.contains('hidden') && bigMapCtx) {
    renderMapToCanvas(bigMapCtx, bigMapCanvas.width, bigMapCanvas.height, true);
  }
}

// --- Main Physics, Camera & Render Loop ---
const clock = new THREE.Clock();
const moveVec = new THREE.Vector3();
const camForward = new THREE.Vector3();
const camRight = new THREE.Vector3();

function updateLoop() {
  requestAnimationFrame(updateLoop);
  const dt = Math.min(0.05, clock.getDelta());
  const elapsed = clock.elapsedTime;

  // Input Axes (Keyboard WASD/Arrows + Touch Joystick) — paused while typing in message board
  let inFwd = 0;
  let inSide = 0;
  if (!messageBoard.isTyping()) {
    if (keys['KeyW'] || keys['ArrowUp']) inFwd += 1;
    if (keys['KeyS'] || keys['ArrowDown']) inFwd -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) inSide += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) inSide -= 1;
  }
  if (Math.abs(joyInput.x) > 0.05 || Math.abs(joyInput.y) > 0.05) {
    inSide += joyInput.x;
    inFwd -= joyInput.y;
  }

  // Camera horizontal basis
  camForward.set(-Math.sin(camCtrl.yaw), 0, -Math.cos(camCtrl.yaw)).normalize();
  camRight.set(Math.cos(camCtrl.yaw), 0, -Math.sin(camCtrl.yaw)).normalize();

  if (sportsCar.driving) {
    // Hidden Sports Car Arcade Driving Mode!
    sportsCar.update(dt, player.pos, inFwd, inSide, Boolean(keys['Space']));
    player.pos.copy(sportsCar.pos);
    player.yaw = sportsCar.yaw;
    player.speed = Math.abs(sportsCar.speed);
    blobShadow.visible = false;

    const chaseDist = 8.4;
    const backX = sportsCar.pos.x - Math.sin(sportsCar.yaw) * chaseDist;
    const backZ = sportsCar.pos.z - Math.cos(sportsCar.yaw) * chaseDist;
    camera.position.lerp(new THREE.Vector3(backX, sportsCar.pos.y + 3.2, backZ), Math.min(1, dt * 6.5));
    camCtrl.smoothLook.lerp(new THREE.Vector3(sportsCar.pos.x, sportsCar.pos.y + 1.35, sportsCar.pos.z), Math.min(1, dt * 10));
    camera.lookAt(camCtrl.smoothLook);
    sunLight.target.position.copy(sportsCar.pos);
    sunLight.position.copy(sportsCar.pos).add(isDusk ? new THREE.Vector3(-95, 78, 88) : new THREE.Vector3(-70, 145, 95));
  } else if (isFreeFly) {
    // Free-Fly Aerial Overview Mode
    const flySpd = (keys['ShiftLeft'] || keys['ShiftRight']) ? 95.0 : 42.0;
    const look3D = new THREE.Vector3(
      -Math.sin(camCtrl.yaw) * Math.cos(camCtrl.pitch),
      -Math.sin(camCtrl.pitch),
      -Math.cos(camCtrl.yaw) * Math.cos(camCtrl.pitch)
    ).normalize();
    if (inFwd !== 0) camCtrl.freePos.addScaledVector(look3D, inFwd * flySpd * dt);
    if (inSide !== 0) camCtrl.freePos.addScaledVector(camRight, inSide * flySpd * dt);
    if (keys['Space'] || keys['KeyE']) camCtrl.freePos.y += flySpd * 0.7 * dt;
    if (keys['KeyQ'] || keys['ControlLeft']) camCtrl.freePos.y -= flySpd * 0.7 * dt;
    camCtrl.freePos.y = Math.max(3.0, Math.min(480.0, camCtrl.freePos.y));

    camera.position.copy(camCtrl.freePos);
    camera.lookAt(camCtrl.freePos.clone().add(look3D));
    player.speed = 0;
  } else {
    // 3rd-Person Character Roaming Mode
    moveVec.set(0, 0, 0);
    moveVec.addScaledVector(camForward, inFwd);
    moveVec.addScaledVector(camRight, inSide);
    const inputMag = Math.min(1.0, moveVec.length());

    const sprinting = isSprinting || keys['ShiftLeft'] || keys['ShiftRight'];
    const maxSpeed = player.isSwimming
      ? (sprinting ? 6.8 : 4.2)
      : (isScooter ? (sprinting ? 22.0 : 15.5) : (sprinting ? 9.8 : 4.9));

    const prevPos = player.pos.clone();
    if (inputMag > 0.02) {
      if (player.activeEmote) clearEmote();
      moveVec.normalize();
      const targetYaw = Math.atan2(moveVec.x, moveVec.z);
      let diff = targetYaw - player.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turnLerp = Math.min(1.0, dt * (isScooter ? 8.5 : 13.5));
      player.turnRate = diff / Math.max(0.008, dt);
      player.yaw += diff * turnLerp;

      const targetSpd = maxSpeed * inputMag;
      player.speed = THREE.MathUtils.lerp(player.speed, targetSpd, Math.min(1, dt * 10));
      player.pos.x += moveVec.x * player.speed * dt;
      player.pos.z += moveVec.z * player.speed * dt;
    } else {
      player.speed = THREE.MathUtils.lerp(player.speed, 0, Math.min(1, dt * 14));
      player.turnRate = THREE.MathUtils.lerp(player.turnRate, 0, Math.min(1, dt * 10));
    }

    // Resolve building-only OBB collisions & detect Kunyu Lake auto-swimming!
    resolveHorizontalCollisions(player.pos, prevPos, 0.28);
    const curSurf = sampleSurfaceInfo(player.pos.x, player.pos.z, player.pos.y);
    player.groundY = curSurf.y;

    const inKunyuWater = curSurf.isWater && player.pos.x > 255 && player.pos.x < 430 && player.pos.z > -335 && player.pos.z < -45;
    if (inKunyuWater && !player.isSwimming) {
      player.isSwimming = true;
      clearEmote();
      if (isScooter) toggleScooter();
      showEmoteToast('🏊 已进入坤舆湖，自动切换游泳模式');
    } else if (!inKunyuWater && player.isSwimming) {
      player.isSwimming = false;
      showEmoteToast('🚶 已上岸，恢复步行');
    }

    // Gravity & smooth stair climbing
    if (!player.onGround) {
      player.velY -= 18.5 * dt;
      player.pos.y += player.velY * dt;
      if (player.pos.y <= player.groundY) {
        player.pos.y = player.groundY;
        player.velY = 0;
        player.onGround = true;
      }
    } else {
      // Smoothly step up/down stairs & bridge arch, or fall off edges cleanly
      if (player.pos.y - player.groundY > 0.75) {
        player.onGround = false;
      } else {
        player.pos.y = THREE.MathUtils.lerp(player.pos.y, player.groundY, Math.min(1, dt * 22));
      }
    }

    blobShadow.visible = true;
    // Update character transform & blob shadow
    rig.group.position.copy(player.pos);
    rig.group.rotation.y = player.yaw;
    blobShadow.position.set(player.pos.x, player.groundY + 0.025, player.pos.z);
    const airScale = Math.max(0.45, 1.0 - (player.pos.y - player.groundY) * 0.25);
    blobShadow.scale.setScalar(isScooter ? 1.25 * airScale : airScale);

    // Smooth 3rd-Person Follow Camera (or Choreographed Cinema Camera during Grand Firework Show!)
    if (fireworkShow.active) {
      const tShow = fireworkShow.elapsed;
      const orbitAng = player.yaw + Math.sin(tShow * 0.35) * 0.28;
      const pullDist = 13.5 + Math.min(8.0, tShow * 1.1);
      const lookH = tShow < 1.3 ? (16.0 + tShow * 34.0) : 52.0;
      const skyTarget = new THREE.Vector3(fireworkLaunchSpot.x, fireworkLaunchSpot.y + lookH, fireworkLaunchSpot.z);
      camCtrl.smoothLook.lerp(skyTarget, Math.min(1, dt * 2.6));
      const desiredCam = new THREE.Vector3(
        player.pos.x - Math.sin(orbitAng) * pullDist,
        player.pos.y + 3.8,
        player.pos.z - Math.cos(orbitAng) * pullDist
      );
      camera.position.lerp(desiredCam, Math.min(1, dt * 2.6));
      if (fireworkShow.shakeAmount > 0.005) {
        camera.position.x += (Math.random() - 0.5) * fireworkShow.shakeAmount;
        camera.position.y += (Math.random() - 0.5) * fireworkShow.shakeAmount;
      }
      camera.lookAt(camCtrl.smoothLook);
    } else {
      camCtrl.dist = THREE.MathUtils.lerp(camCtrl.dist, camCtrl.targetDist, Math.min(1, dt * 10));
      const headTarget = new THREE.Vector3(player.pos.x, player.pos.y + 1.48, player.pos.z);
      camCtrl.smoothLook.lerp(headTarget, Math.min(1, dt * 16));

      const horizDist = camCtrl.dist * Math.cos(camCtrl.pitch);
      const camX = camCtrl.smoothLook.x + Math.sin(camCtrl.yaw) * horizDist;
      const camZ = camCtrl.smoothLook.z + Math.cos(camCtrl.yaw) * horizDist;
      let camY = camCtrl.smoothLook.y + Math.sin(camCtrl.pitch) * camCtrl.dist;

      const camFloor = sampleWalkableHeight(camX, camZ, player.pos.y + 1.0);
      camY = Math.max(camFloor + 0.45, camY);

      camera.position.set(camX, camY, camZ);
      camera.lookAt(camCtrl.smoothLook);
    }

    // Move shadow-casting directional sun target along with player for razor-sharp shadows everywhere on 1.3km campus!
    const sunOff = isDusk ? new THREE.Vector3(-95, 78, 88) : new THREE.Vector3(-70, 145, 95);
    sunLight.target.position.set(player.pos.x, player.pos.y, player.pos.z);
    sunLight.position.copy(sunLight.target.position).add(sunOff);
  }

  animateStudentCharacter(dt, elapsed);

  // Subtle animated breeze ripples on Kunyu Lake & Library Lake
  if (waterNormalTex) {
    waterNormalTex.offset.x = (elapsed * 0.015) % 1;
    waterNormalTex.offset.y = (elapsed * 0.011) % 1;
  }
  for (const wm of waterMeshes) {
    if (wm.material) {
      wm.material.roughness = 0.038 + Math.sin(elapsed * 1.6) * 0.01;
    }
  }

  if (!sportsCar.driving) {
    sportsCar.update(dt, player.pos, 0, 0, false);
  }
  fireworkShow.update(dt);
  questSystem.update(dt, elapsed, player.pos, camera, _msgProjVec);

  updateProximityAndMarkers();
  messageBoard.updateWorldPins(camera, player.pos, _msgProjVec);
  drawMinimap();
  renderer.render(scene, camera);

  // Live FPS + Draw Calls readout & Conservative Auto-Downgrade (NEVER overrides manual user choice!)
  fpsFrames += 1;
  fpsAccum += dt;
  if (fpsAccum >= 1.25) {
    const avgFps = Math.round(fpsFrames / fpsAccum);
    const dc = renderer.info.render.calls;
    const trisK = Math.round(renderer.info.render.triangles / 1000);
    const perfEl = document.getElementById('perf-stats');
    if (perfEl) {
      perfEl.textContent = `${avgFps} FPS · ${dc} DrawCalls · ${trisK}K Tris · ${qualityStatusNote}`;
    }
    if (worldLoaded && !userLockedQuality && !fireworkShow.active) {
      if (avgFps < 25) {
        lowFpsSecs += fpsAccum;
        if (lowFpsSecs >= 5.0) {
          lowFpsSecs = 0;
          if (isMobileDevice && mobileDynDpr > 1.15) {
            mobileDynDpr = Math.max(1.1, mobileDynDpr - 0.2);
            qualityStatusNote = `动态分辨率(${mobileDynDpr.toFixed(1)}x)`;
            applyQualityTier();
          } else if (qualityTier !== 'low') {
            qualityTier = qualityTier === 'ultra' ? 'high' : (qualityTier === 'high' ? 'medium' : 'low');
            qualityStatusNote = `自动降档(持续5s<25帧)`;
            applyQualityTier();
            showEmoteToast(`⚡ 帧率持续低于25帧，已自动降一档（可在菜单手动切换）`);
          }
        }
      } else {
        lowFpsSecs = 0;
      }
    }
    fpsFrames = 0;
    fpsAccum = 0;
  }
}

let fpsFrames = 0;
let fpsAccum = 0;
let lowFpsSecs = 0;

function syncViewportSize() {
  const { w, h } = getViewportSize();
  document.documentElement.style.setProperty('--app-h', `${h}px`);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const maxDpr = qualityTier === 'high' ? 2.0 : (qualityTier === 'medium' ? 1.5 : 1.15);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(w, h);
}

window.__campusDebug = { triggerEmote, messageBoard, player, naiwaRig, camCtrl, closeAllPanels, syncViewportSize, questSystem, fireworkShow, sportsCar };

window.addEventListener('resize', syncViewportSize);
window.addEventListener('orientationchange', () => setTimeout(syncViewportSize, 120));
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncViewportSize);
  window.visualViewport.addEventListener('scroll', syncViewportSize);
}
document.addEventListener('fullscreenchange', () => { updateFullscreenLabel(); syncViewportSize(); });
document.addEventListener('webkitfullscreenchange', () => { updateFullscreenLabel(); syncViewportSize(); });

syncViewportSize();
initWorld();
updateLoop();
