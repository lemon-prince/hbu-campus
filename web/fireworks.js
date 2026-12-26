import * as THREE from './lib/three.module.js';

// ============================================================================
// Web Audio Lightweight Synthesizer (Zero Large Audio Files!)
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
    const notes = [659.25, 880.0, 1318.5];
    notes.forEach((freq, idx) => {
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

  playWhistle(duration = 1.15) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1950, now + duration * 0.85);
    osc.frequency.exponentialRampToValueAtTime(1400, now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  }

  playBoom(isGrand = false) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Deep sub-bass punch
    const osc = ctx.createOscillator();
    const gOsc = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isGrand ? 115 : 135, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + (isGrand ? 0.65 : 0.42));
    gOsc.gain.setValueAtTime(isGrand ? 0.38 : 0.24, now);
    gOsc.gain.exponentialRampToValueAtTime(0.001, now + (isGrand ? 0.72 : 0.48));
    osc.connect(gOsc).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.75);

    // Filtered noise burst
    const bufLen = Math.floor(ctx.sampleRate * (isGrand ? 0.9 : 0.55));
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufLen, 1.8);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(isGrand ? 1100 : 850, now);
    filt.frequency.exponentialRampToValueAtTime(140, now + (isGrand ? 0.85 : 0.50));
    const gNoise = ctx.createGain();
    gNoise.gain.setValueAtTime(isGrand ? 0.32 : 0.20, now);
    gNoise.gain.exponentialRampToValueAtTime(0.001, now + (isGrand ? 0.88 : 0.52));
    noise.connect(filt).connect(gNoise).connect(ctx.destination);
    noise.start(now);
  }

  playCrackle() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let k = 0; k < 7; k++) {
      const t = now + Math.random() * 1.1;
      const bufLen = Math.floor(ctx.sampleRate * 0.045);
      const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800 + Math.random() * 1400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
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
// Multi-Stage Grand Fireworks Show (Trails, Gravity, Twinkle, Flash & Lake Glow)
// ============================================================================
const COLOR_PALETTES = [
  [0xffd564, 0xff4655, 0x4db8ff, 0xff77c8], // Gold / Red / Blue / Pink (Classic)
  [0xffe078, 0xff7b29, 0x5ef2d6, 0xc77dff], // Sunset Gold / Coral / Mint / Violet
  [0xffdf6b, 0xff3b7f, 0x56c8ff, 0xfff4d6], // Festive Rose / Sky / Champagne
  [0xffb84d, 0xff5252, 0x7ef29d, 0x6ba6ff], // New Year Rainbow
];

function createGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,244,210,0.9)');
  g.addColorStop(0.62, 'rgba(255,200,120,0.28)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class GrandFireworkShow {
  constructor(scene) {
    this.scene = scene;
    this.active = false;
    this.elapsed = 0;
    this.duration = 10.8;
    this.origin = new THREE.Vector3();
    this.schedule = [];
    this.rockets = [];
    this.bursts = [];
    this.paletteIdx = 0;
    this.shakeAmount = 0;
    this.onComplete = null;
    this.glowTex = createGlowTexture();

    // Dynamic explosion flash light illuminating surrounding buildings & ground!
    this.flashLight = new THREE.PointLight(0xffd288, 0, 220, 1.4);
    this.scene.add(this.flashLight);

    // Kunyu Lake water reflection halo disc (visible when launching near Kunyu Lake!)
    const reflGeo = new THREE.PlaneGeometry(96, 96);
    const reflMat = new THREE.MeshBasicMaterial({
      map: this.glowTex,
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

  start(launchPos, qualityTier = 'high', onComplete = null) {
    if (this.active) return false;
    this.active = true;
    this.elapsed = 0;
    this.origin.copy(launchPos);
    this.onComplete = onComplete;
    this.qualityTier = qualityTier;
    this.nearLake = Math.hypot(launchPos.x - 342, launchPos.z - (-188)) < 155;
    this.lakeGlow.visible = this.nearLake;

    const pal = COLOR_PALETTES[this.paletteIdx % COLOR_PALETTES.length];
    this.paletteIdx += 1;

    // Multi-stage 10.5s choreography (height 56–74m, well above the 38m Library roof!)
    this.schedule = [
      { t: 0.0,  done: false, type: 'rocket', ox: 0,   oz: 0,   h: 64, col: pal[0], sec: pal[1], size: 1.35, grand: true },
      { t: 2.3,  done: false, type: 'rocket', ox: -22, oz: -14, h: 56, col: pal[1], sec: 0xffe49e, size: 1.05, grand: false },
      { t: 3.3,  done: false, type: 'rocket', ox: 24,  oz: -10, h: 60, col: pal[2], sec: 0xffffff, size: 1.10, grand: false },
      { t: 4.3,  done: false, type: 'rocket', ox: -14, oz: 18,  h: 58, col: pal[3], sec: pal[0],  size: 1.05, grand: false },
      { t: 5.3,  done: false, type: 'rocket', ox: 18,  oz: 16,  h: 66, col: pal[0], sec: pal[2],  size: 1.15, grand: false },
      // Grand Finale triple-burst + Golden Willow Rain!
      { t: 6.4,  done: false, type: 'rocket', ox: -20, oz: 0,   h: 68, col: pal[1], sec: pal[0],  size: 1.25, grand: true },
      { t: 6.6,  done: false, type: 'rocket', ox: 20,  oz: 0,   h: 68, col: pal[2], sec: pal[3],  size: 1.25, grand: true },
      { t: 6.8,  done: false, type: 'rocket', ox: 0,   oz: -6,  h: 74, col: 0xffd866, sec: 0xfff3c4, size: 1.55, grand: true, willow: true },
    ];
    return true;
  }

  _spawnRocket(ev) {
    soundFX.playWhistle(1.1);
    const startPos = new THREE.Vector3(this.origin.x + ev.ox * 0.35, this.origin.y + 0.5, this.origin.z + ev.oz * 0.35);
    const targetPos = new THREE.Vector3(this.origin.x + ev.ox, this.origin.y + ev.h, this.origin.z + ev.oz);
    const trailLen = 14;
    const posArr = new Float32Array(trailLen * 3);
    for (let i = 0; i < trailLen; i++) {
      posArr[i * 3] = startPos.x;
      posArr[i * 3 + 1] = startPos.y;
      posArr[i * 3 + 2] = startPos.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    const mat = new THREE.PointsMaterial({
      size: 2.2,
      map: this.glowTex,
      color: ev.col,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);

    this.rockets.push({
      ev,
      startPos,
      targetPos,
      age: 0,
      flightDur: 1.25,
      pts,
      trail: Array.from({ length: trailLen }, () => startPos.clone()),
    });
  }

  _spawnBurst(center, ev) {
    soundFX.playBoom(ev.grand);
    if (ev.willow || ev.grand) {
      setTimeout(() => soundFX.playCrackle(), 420);
    }

    // Flash illumination + camera micro-shake + Kunyu Lake glow
    this.flashLight.position.copy(center);
    this.flashLight.color.setHex(ev.col);
    this.flashLight.intensity = ev.grand ? 18.0 : 10.0;
    this.shakeAmount = Math.max(this.shakeAmount, ev.grand ? 0.32 : 0.16);
    if (this.nearLake) {
      this.lakeGlow.material.color.setHex(ev.col);
      this.lakeGlow.material.opacity = Math.min(0.85, (this.lakeGlow.material.opacity || 0) + 0.55);
    }

    const tierScale = this.qualityTier === 'low' ? 0.38 : (this.qualityTier === 'medium' ? 0.58 : 1.0);
    const sparkCount = Math.round((ev.willow ? 260 : (ev.grand ? 190 : 130)) * tierScale);
    const trailSteps = this.qualityTier === 'low' ? 3 : 4;
    const totalPts = sparkCount * trailSteps;

    const positions = new Float32Array(totalPts * 3);
    const colors = new Float32Array(totalPts * 3);
    const vels = [];
    const baseColors = [];
    const c1 = new THREE.Color(ev.col);
    const c2 = new THREE.Color(ev.sec);

    for (let i = 0; i < sparkCount; i++) {
      // Uniform spherical shell distribution with slight organic jitter
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const speed = (ev.willow ? 26 : 22) * ev.size * (0.72 + Math.random() * 0.45);
      const vx = Math.sin(phi) * Math.cos(theta) * speed;
      const vy = Math.cos(phi) * speed + (ev.willow ? 4.5 : 2.0);
      const vz = Math.sin(phi) * Math.sin(theta) * speed;
      vels.push(new THREE.Vector3(vx, vy, vz));

      const col = Math.random() < 0.7 ? c1 : c2;
      baseColors.push(col);
      for (let s = 0; s < trailSteps; s++) {
        const idx = (i * trailSteps + s) * 3;
        positions[idx] = center.x;
        positions[idx + 1] = center.y;
        positions[idx + 2] = center.z;
        const fade = 1.0 - s * 0.22;
        colors[idx] = col.r * fade;
        colors[idx + 1] = col.g * fade;
        colors[idx + 2] = col.b * fade;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: ev.willow ? 3.4 : 2.9,
      map: this.glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);

    this.bursts.push({
      pts,
      sparkCount,
      trailSteps,
      vels,
      baseColors,
      age: 0,
      maxAge: ev.willow ? 3.8 : 2.6,
      gravity: ev.willow ? 10.5 : 9.2,
      drag: ev.willow ? 0.962 : 0.968,
      willow: Boolean(ev.willow),
    });
  }

  update(dt) {
    if (!this.active) return;
    this.elapsed += dt;

    // Trigger scheduled rockets
    for (const ev of this.schedule) {
      if (!ev.done && this.elapsed >= ev.t) {
        ev.done = true;
        this._spawnRocket(ev);
      }
    }

    // Update rising rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      const u = Math.min(1.0, r.age / r.flightDur);
      const ease = 1 - Math.pow(1 - u, 2.1);
      const cur = new THREE.Vector3().lerpVectors(r.startPos, r.targetPos, ease);
      cur.x += Math.sin(r.age * 16) * 0.35;
      r.trail.pop();
      r.trail.unshift(cur);
      const arr = r.pts.geometry.attributes.position.array;
      for (let k = 0; k < r.trail.length; k++) {
        arr[k * 3] = r.trail[k].x;
        arr[k * 3 + 1] = r.trail[k].y;
        arr[k * 3 + 2] = r.trail[k].z;
      }
      r.pts.geometry.attributes.position.needsUpdate = true;

      if (u >= 1.0) {
        this.scene.remove(r.pts);
        r.pts.geometry.dispose();
        r.pts.material.dispose();
        this._spawnBurst(r.targetPos, r.ev);
        this.rockets.splice(i, 1);
      }
    }

    // Update exploding bursts with trails, gravity droop, twinkle & fade-out
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      const life = b.age / b.maxAge;
      const posArr = b.pts.geometry.attributes.position.array;
      const colArr = b.pts.geometry.attributes.color.array;
      const dragPow = Math.pow(b.drag, dt * 60);

      for (let s = 0; s < b.sparkCount; s++) {
        const vel = b.vels[s];
        vel.multiplyScalar(dragPow);
        vel.y -= b.gravity * dt;

        // Shift trail history backward
        for (let t = b.trailSteps - 1; t > 0; t--) {
          const dst = (s * b.trailSteps + t) * 3;
          const src = (s * b.trailSteps + t - 1) * 3;
          posArr[dst] = posArr[src];
          posArr[dst + 1] = posArr[src + 1];
          posArr[dst + 2] = posArr[src + 2];
        }
        const head = s * b.trailSteps * 3;
        posArr[head] += vel.x * dt;
        posArr[head + 1] += vel.y * dt;
        posArr[head + 2] += vel.z * dt;

        // Twinkle/flicker during late willow rain!
        const twinkle = life > 0.45 ? (0.55 + 0.45 * Math.sin(b.age * 28 + s * 3.1)) : 1.0;
        const bc = b.baseColors[s];
        for (let t = 0; t < b.trailSteps; t++) {
          const ci = (s * b.trailSteps + t) * 3;
          const f = (1.0 - t * 0.23) * twinkle;
          colArr[ci] = bc.r * f;
          colArr[ci + 1] = bc.g * f;
          colArr[ci + 2] = bc.b * f;
        }
      }
      b.pts.geometry.attributes.position.needsUpdate = true;
      b.pts.geometry.attributes.color.needsUpdate = true;
      b.pts.material.opacity = Math.max(0, 1.0 - Math.pow(life, 1.8));

      if (b.age >= b.maxAge) {
        this.scene.remove(b.pts);
        b.pts.geometry.dispose();
        b.pts.material.dispose();
        this.bursts.splice(i, 1);
      }
    }

    // Decay flash light, camera shake & Kunyu Lake glow
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 24.0);
    this.shakeAmount = Math.max(0, this.shakeAmount - dt * 1.4);
    if (this.nearLake) {
      this.lakeGlow.material.opacity = Math.max(0, this.lakeGlow.material.opacity - dt * 0.55);
    }

    if (this.elapsed >= this.duration && this.rockets.length === 0 && this.bursts.length === 0) {
      this.active = false;
      this.flashLight.intensity = 0;
      this.lakeGlow.visible = false;
      if (this.onComplete) this.onComplete();
    }
  }
}
