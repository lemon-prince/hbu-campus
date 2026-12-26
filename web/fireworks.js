import * as THREE from './lib/three.module.js';

// ============================================================================
// Web Audio Lightweight Synthesizer (Whistle, Deep Boom, Crackle, Chime, Horn)
// ============================================================================
class CampusSoundFX {
  constructor() {
    this.ctx = null;
  }

  _ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playPickupChime() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [659.25, 880.0, 1318.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.30);
    });
  }

  playWhistle(duration = 1.05) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(2100, now + duration * 0.85);
    osc.frequency.exponentialRampToValueAtTime(1450, now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.10);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  }

  playBoom(isGrand = false) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gOsc = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isGrand ? 118 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + (isGrand ? 0.65 : 0.42));
    gOsc.gain.setValueAtTime(isGrand ? 0.38 : 0.24, now);
    gOsc.gain.exponentialRampToValueAtTime(0.001, now + (isGrand ? 0.72 : 0.48));
    osc.connect(gOsc).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.75);

    const bufLen = Math.floor(ctx.sampleRate * (isGrand ? 0.88 : 0.52));
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufLen, 1.8);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(isGrand ? 1200 : 900, now);
    filt.frequency.exponentialRampToValueAtTime(150, now + (isGrand ? 0.85 : 0.48));
    const gNoise = ctx.createGain();
    gNoise.gain.setValueAtTime(isGrand ? 0.30 : 0.19, now);
    gNoise.gain.exponentialRampToValueAtTime(0.001, now + (isGrand ? 0.86 : 0.50));
    noise.connect(filt).connect(gNoise).connect(ctx.destination);
    noise.start(now);
  }

  playCrackle() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let k = 0; k < 9; k++) {
      const t = now + Math.random() * 1.15;
      const bufLen = Math.floor(ctx.sampleRate * 0.04);
      const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2100 + Math.random() * 1600;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
      src.connect(hp).connect(g).connect(ctx.destination);
      src.start(t);
    }
  }

  playHorn() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const freq of [415, 523.25]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.02);
      gain.gain.setValueAtTime(0.11, now + 0.26);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(lp).connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    }
  }
}

export const soundFX = new CampusSoundFX();

// ============================================================================
// Crisp Line-Trail Fireworks Show (Batched LineSegments + Hard-Core Sparks + "HBU")
// ============================================================================
const COLOR_PALETTES = [
  [0xffc83d, 0xff2e4c, 0x2ea8ff, 0xff5ec4], // Vivid Gold / Crimson / Sapphire / Rose
  [0xffd54f, 0xff6d24, 0x36e6c8, 0xc36bff], // Amber / Tangerine / Mint / Violet
  [0xffe066, 0xff3864, 0x38b6ff, 0xfff0b8], // Festive Gold / Ruby / Sky / Champagne
];

// Hard-edge tiny spark core texture (NO blurry giant blobs!)
function createSharpSparkTexture() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 14);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.18)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Generate crisp 2D point cloud spelling "HBU" for the signature campus sky burst!
function buildHbuLetterPoints() {
  const pts = [];
  const addSeg = (x0, y0, x1, y1, n) => {
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    }
  };
  // 'H' (x: -1.45..-0.85)
  addSeg(-1.45, -0.6, -1.45, 0.6, 10);
  addSeg(-0.85, -0.6, -0.85, 0.6, 10);
  addSeg(-1.45,  0.0, -0.85, 0.0, 6);
  // 'B' (x: -0.35..0.30)
  addSeg(-0.35, -0.6, -0.35, 0.6, 10);
  addSeg(-0.35,  0.6,  0.15, 0.6, 5);
  addSeg(-0.35,  0.0,  0.15, 0.0, 5);
  addSeg(-0.35, -0.6,  0.18,-0.6, 5);
  addSeg( 0.15,  0.6,  0.28, 0.3, 4);
  addSeg( 0.28,  0.3,  0.15, 0.0, 4);
  addSeg( 0.15,  0.0,  0.30,-0.3, 4);
  addSeg( 0.30, -0.3,  0.18,-0.6, 4);
  // 'U' (x: 0.80..1.45)
  addSeg( 0.80,  0.6,  0.80,-0.35, 9);
  addSeg( 1.45,  0.6,  1.45,-0.35, 9);
  addSeg( 0.80, -0.35, 1.00,-0.60, 4);
  addSeg( 1.00, -0.60, 1.25,-0.60, 4);
  addSeg( 1.25, -0.60, 1.45,-0.35, 4);
  return pts;
}
const HBU_POINTS = buildHbuLetterPoints();

export class GrandFireworkShow {
  constructor(scene) {
    this.scene = scene;
    this.active = false;
    this.elapsed = 0;
    this.duration = 11.2;
    this.origin = new THREE.Vector3();
    this.facingYaw = 0;
    this.schedule = [];
    this.rockets = [];
    this.bursts = [];
    this.paletteIdx = 0;
    this.shakeAmount = 0;
    this.onComplete = null;
    this.sparkTex = createSharpSparkTexture();

    this.flashLight = new THREE.PointLight(0xffd288, 0, 240, 1.35);
    this.scene.add(this.flashLight);

    const reflGeo = new THREE.PlaneGeometry(110, 110);
    const reflMat = new THREE.MeshBasicMaterial({
      map: this.sparkTex,
      color: 0xffc864,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lakeGlow = new THREE.Mesh(reflGeo, reflMat);
    this.lakeGlow.rotation.x = -Math.PI / 2;
    this.lakeGlow.position.set(342, 0.36, -188);
    this.lakeGlow.visible = false;
    this.scene.add(this.lakeGlow);
  }

  start(launchPos, qualityTier = 'high', onComplete = null, facingYaw = 0) {
    if (this.active) return false;
    this.active = true;
    this.elapsed = 0;
    this.origin.copy(launchPos);
    this.facingYaw = facingYaw;
    this.onComplete = onComplete;
    this.qualityTier = qualityTier;
    this.nearLake = Math.hypot(launchPos.x - 342, launchPos.z - (-188)) < 165;
    this.lakeGlow.visible = this.nearLake;

    const pal = COLOR_PALETTES[this.paletteIdx % COLOR_PALETTES.length];
    this.paletteIdx += 1;

    // Choreographed 11s Animation Timeline:
    // 0.0s Main Gold-Crimson Sphere -> 2.0s Multi-color Volley -> 3.8s "HBU" Sky Signature
    // -> 5.4s Golden Willow Droop + Crackle -> 6.8s Grand Finale Triple Burst!
    this.schedule = [
      { t: 0.0, done: false, ox: 0,   oz: 0,   h: 64, col: pal[0], sec: pal[1], size: 1.30, grand: true,  shape: 'sphere' },
      { t: 1.9, done: false, ox: -24, oz: -10, h: 56, col: pal[2], sec: 0xffffff, size: 1.05, grand: false, shape: 'sphere' },
      { t: 2.5, done: false, ox: 24,  oz: -10, h: 58, col: pal[3], sec: pal[0],  size: 1.05, grand: false, shape: 'sphere' },
      { t: 3.6, done: false, ox: 0,   oz: -4,  h: 68, col: 0xffd84d, sec: 0xfff5cc, size: 1.25, grand: true, shape: 'hbu' },
      { t: 5.2, done: false, ox: -18, oz: 12,  h: 62, col: pal[0], sec: pal[1], size: 1.20, grand: false, shape: 'willow', crackle: true },
      { t: 5.7, done: false, ox: 18,  oz: 12,  h: 64, col: pal[1], sec: pal[0], size: 1.20, grand: false, shape: 'willow', crackle: true },
      // Grand Finale Triple Burst + Cascading Willow Rain
      { t: 6.9, done: false, ox: -22, oz: 0,   h: 66, col: pal[2], sec: pal[3], size: 1.25, grand: true,  shape: 'sphere', crackle: true },
      { t: 7.1, done: false, ox: 22,  oz: 0,   h: 66, col: pal[1], sec: pal[0], size: 1.25, grand: true,  shape: 'sphere', crackle: true },
      { t: 7.3, done: false, ox: 0,   oz: -6,  h: 74, col: 0xffd24c, sec: 0xfff0b8, size: 1.55, grand: true, shape: 'willow', crackle: true },
    ];
    return true;
  }

  _spawnRocket(ev) {
    soundFX.playWhistle(1.0);
    const startPos = new THREE.Vector3(this.origin.x + ev.ox * 0.3, this.origin.y + 0.5, this.origin.z + ev.oz * 0.3);
    const targetPos = new THREE.Vector3(this.origin.x + ev.ox, this.origin.y + ev.h, this.origin.z + ev.oz);
    // Crisp thin streak line for ascending rocket!
    const segs = 10;
    const linePos = new Float32Array(segs * 2 * 3);
    const lineCol = new Float32Array(segs * 2 * 3);
    const c = new THREE.Color(ev.col);
    for (let i = 0; i < segs; i++) {
      const f0 = 1.0 - i / segs;
      const f1 = 1.0 - (i + 1) / segs;
      lineCol[i * 6] = c.r * f0; lineCol[i * 6 + 1] = c.g * f0; lineCol[i * 6 + 2] = c.b * f0;
      lineCol[i * 6 + 3] = c.r * f1; lineCol[i * 6 + 4] = c.g * f1; lineCol[i * 6 + 5] = c.b * f1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(lineCol, 3));
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const line = new THREE.LineSegments(geo, mat);
    line.frustumCulled = false;
    this.scene.add(line);

    this.rockets.push({
      ev,
      startPos,
      targetPos,
      age: 0,
      flightDur: 1.15,
      line,
      history: Array.from({ length: segs + 1 }, () => startPos.clone()),
    });
  }

  _spawnBurst(center, ev, isSubCrackle = false) {
    if (!isSubCrackle) {
      soundFX.playBoom(ev.grand);
      if (ev.crackle) setTimeout(() => soundFX.playCrackle(), 650);
      this.flashLight.position.copy(center);
      this.flashLight.color.setHex(ev.col);
      this.flashLight.intensity = ev.grand ? 16.0 : 9.0;
      this.shakeAmount = Math.max(this.shakeAmount, ev.grand ? 0.28 : 0.14);
      if (this.nearLake) {
        this.lakeGlow.material.color.setHex(ev.col);
        this.lakeGlow.material.opacity = Math.min(0.75, (this.lakeGlow.material.opacity || 0) + 0.45);
      }
    }

    // Performance scaling (mobile halves particle count while keeping exact line-trail structure!)
    const tierMul = this.qualityTier === 'low' ? 0.45 : (this.qualityTier === 'medium' ? 0.65 : 1.0);
    const trailNodes = this.qualityTier === 'low' ? 5 : 7; // 4..6 connected line segments per spark!
    const segsPerSpark = trailNodes - 1;

    const vels = [];
    const baseColors = [];
    const c1 = new THREE.Color(ev.col);
    const c2 = new THREE.Color(ev.sec);

    if (ev.shape === 'hbu' && !isSubCrackle) {
      // Screen-right vector when facing (sin(yaw), cos(yaw)) is (-cos(yaw), +sin(yaw)) so "HBU" reads left-to-right!
      const rightX = -Math.cos(this.facingYaw);
      const rightZ = Math.sin(this.facingYaw);
      for (const [lx, ly] of HBU_POINTS) {
        const vx = rightX * lx * 16.0 + (Math.random() - 0.5) * 1.2;
        const vy = ly * 16.0 + 3.0 + (Math.random() - 0.5) * 1.2;
        const vz = rightZ * lx * 16.0 + (Math.random() - 0.5) * 1.2;
        vels.push(new THREE.Vector3(vx, vy, vz));
        baseColors.push(Math.random() < 0.78 ? c1 : c2);
      }
    } else {
      const baseN = isSubCrackle ? 14 : (ev.shape === 'willow' ? 210 : (ev.grand ? 180 : 125));
      const count = Math.max(10, Math.round(baseN * tierMul));
      for (let i = 0; i < count; i++) {
        const u = Math.random();
        const v = Math.random();
        const theta = u * Math.PI * 2;
        const phi = Math.acos(2 * v - 1);
        const spd = (isSubCrackle ? 8.5 : (ev.shape === 'willow' ? 26 : 24) * ev.size) * (0.76 + Math.random() * 0.36);
        vels.push(new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta) * spd,
          Math.cos(phi) * spd + (ev.shape === 'willow' ? 5.0 : 2.0),
          Math.sin(phi) * Math.sin(theta) * spd
        ));
        baseColors.push(Math.random() < 0.72 ? c1 : c2);
      }
    }

    const sparkCount = vels.length;
    // History buffer per spark for smooth curved line trails!
    const histories = Array.from({ length: sparkCount }, () =>
      Array.from({ length: trailNodes }, () => center.clone())
    );

    // 1. Batched LineSegments (thin crisp streaking firework tails!)
    const linePos = new Float32Array(sparkCount * segsPerSpark * 2 * 3);
    const lineCol = new Float32Array(sparkCount * segsPerSpark * 2 * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
    lineGeo.setAttribute('color', new THREE.BufferAttribute(lineCol, 3));
    const lineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const lineMesh = new THREE.LineSegments(lineGeo, lineMat);
    lineMesh.frustumCulled = false;
    this.scene.add(lineMesh);

    // 2. Crisp small spark tips (high saturation, zero blurry white blob!)
    const tipPos = new Float32Array(sparkCount * 3);
    const tipCol = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      tipPos[i * 3] = center.x; tipPos[i * 3 + 1] = center.y; tipPos[i * 3 + 2] = center.z;
      tipCol[i * 3] = baseColors[i].r; tipCol[i * 3 + 1] = baseColors[i].g; tipCol[i * 3 + 2] = baseColors[i].b;
    }
    const tipGeo = new THREE.BufferGeometry();
    tipGeo.setAttribute('position', new THREE.BufferAttribute(tipPos, 3));
    tipGeo.setAttribute('color', new THREE.BufferAttribute(tipCol, 3));
    const tipMat = new THREE.PointsMaterial({
      size: isSubCrackle ? 0.9 : 1.35,
      map: this.sparkTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const tipMesh = new THREE.Points(tipGeo, tipMat);
    tipMesh.frustumCulled = false;
    this.scene.add(tipMesh);

    this.bursts.push({
      lineMesh,
      tipMesh,
      sparkCount,
      trailNodes,
      segsPerSpark,
      histories,
      vels,
      baseColors,
      age: 0,
      maxAge: isSubCrackle ? 0.85 : (ev.shape === 'willow' ? 3.5 : (ev.shape === 'hbu' ? 2.9 : 2.4)),
      gravity: isSubCrackle ? 8.0 : (ev.shape === 'hbu' ? 2.6 : (ev.shape === 'willow' ? 11.2 : 9.4)),
      drag: ev.shape === 'hbu' ? 0.925 : (ev.shape === 'willow' ? 0.958 : 0.962),
      canCrackle: Boolean(ev.crackle) && !isSubCrackle,
      crackled: false,
      ev,
    });
  }

  update(dt) {
    if (!this.active) return;
    this.elapsed += dt;

    for (const ev of this.schedule) {
      if (!ev.done && this.elapsed >= ev.t) {
        ev.done = true;
        this._spawnRocket(ev);
      }
    }

    // Update thin rising rocket streaks
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      const u = Math.min(1.0, r.age / r.flightDur);
      const ease = 1 - Math.pow(1 - u, 2.0);
      const cur = new THREE.Vector3().lerpVectors(r.startPos, r.targetPos, ease);
      cur.x += Math.sin(r.age * 18) * 0.25;
      r.history.pop();
      r.history.unshift(cur);

      const arr = r.line.geometry.attributes.position.array;
      const segs = r.history.length - 1;
      for (let s = 0; s < segs; s++) {
        const a = r.history[s];
        const b = r.history[s + 1];
        arr[s * 6] = a.x; arr[s * 6 + 1] = a.y; arr[s * 6 + 2] = a.z;
        arr[s * 6 + 3] = b.x; arr[s * 6 + 4] = b.y; arr[s * 6 + 5] = b.z;
      }
      r.line.geometry.attributes.position.needsUpdate = true;

      if (u >= 1.0) {
        this.scene.remove(r.line);
        r.line.geometry.dispose();
        r.line.material.dispose();
        this._spawnBurst(r.targetPos, r.ev, false);
        this.rockets.splice(i, 1);
      }
    }

    // Update line-trail bursts + secondary crackle pops
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      const life = b.age / b.maxAge;
      const dragPow = Math.pow(b.drag, dt * 60);

      const lPos = b.lineMesh.geometry.attributes.position.array;
      const lCol = b.lineMesh.geometry.attributes.color.array;
      const tPos = b.tipMesh.geometry.attributes.position.array;
      const tCol = b.tipMesh.geometry.attributes.color.array;

      // Trigger secondary crackle micro-bursts at 55% life!
      if (b.canCrackle && !b.crackled && life > 0.52) {
        b.crackled = true;
        const pops = this.qualityTier === 'low' ? 3 : 6;
        for (let p = 0; p < pops; p++) {
          const idx = Math.floor((p / pops) * b.sparkCount);
          const pos = b.histories[idx][0].clone();
          this._spawnBurst(pos, { col: 0xffe484, sec: 0xffffff, size: 0.45, grand: false, shape: 'sphere' }, true);
        }
      }

      for (let s = 0; s < b.sparkCount; s++) {
        const vel = b.vels[s];
        vel.multiplyScalar(dragPow);
        vel.y -= b.gravity * dt;

        const hist = b.histories[s];
        const nextHead = hist[0].clone();
        nextHead.x += vel.x * dt;
        nextHead.y += vel.y * dt;
        nextHead.z += vel.z * dt;
        hist.pop();
        hist.unshift(nextHead);

        const twinkle = life > 0.48 ? (0.45 + 0.55 * Math.abs(Math.sin(b.age * 32 + s * 2.7))) : 1.0;
        const bc = b.baseColors[s];

        tPos[s * 3] = nextHead.x; tPos[s * 3 + 1] = nextHead.y; tPos[s * 3 + 2] = nextHead.z;
        tCol[s * 3] = bc.r * twinkle; tCol[s * 3 + 1] = bc.g * twinkle; tCol[s * 3 + 2] = bc.b * twinkle;

        for (let k = 0; k < b.segsPerSpark; k++) {
          const a = hist[k];
          const c = hist[k + 1];
          const base = (s * b.segsPerSpark + k) * 6;
          lPos[base] = a.x; lPos[base + 1] = a.y; lPos[base + 2] = a.z;
          lPos[base + 3] = c.x; lPos[base + 4] = c.y; lPos[base + 5] = c.z;

          const f0 = (1.0 - k / b.segsPerSpark) * twinkle;
          const f1 = (1.0 - (k + 1) / b.segsPerSpark) * twinkle;
          lCol[base] = bc.r * f0; lCol[base + 1] = bc.g * f0; lCol[base + 2] = bc.b * f0;
          lCol[base + 3] = bc.r * f1; lCol[base + 4] = bc.g * f1; lCol[base + 5] = bc.b * f1;
        }
      }

      b.lineMesh.geometry.attributes.position.needsUpdate = true;
      b.lineMesh.geometry.attributes.color.needsUpdate = true;
      b.tipMesh.geometry.attributes.position.needsUpdate = true;
      b.tipMesh.geometry.attributes.color.needsUpdate = true;

      const fade = Math.max(0, 1.0 - Math.pow(life, 1.75));
      b.lineMesh.material.opacity = fade * 0.96;
      b.tipMesh.material.opacity = fade * 0.92;

      if (b.age >= b.maxAge) {
        this.scene.remove(b.lineMesh);
        this.scene.remove(b.tipMesh);
        b.lineMesh.geometry.dispose();
        b.lineMesh.material.dispose();
        b.tipMesh.geometry.dispose();
        b.tipMesh.material.dispose();
        this.bursts.splice(i, 1);
      }
    }

    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 22.0);
    this.shakeAmount = Math.max(0, this.shakeAmount - dt * 1.4);
    if (this.nearLake) {
      this.lakeGlow.material.opacity = Math.max(0, this.lakeGlow.material.opacity - dt * 0.5);
    }

    if (this.elapsed >= this.duration && this.rockets.length === 0 && this.bursts.length === 0) {
      this.active = false;
      this.flashLight.intensity = 0;
      this.lakeGlow.visible = false;
      if (this.onComplete) this.onComplete();
    }
  }
}
