import * as THREE from './lib/three.module.js';
import { soundFX } from './fireworks.js';

// ============================================================================
// 图书馆侧边路隐藏红色跑车彩蛋（懒加载 + 独立四轮转动 + 前轮转向 + 街机驾驶）
// ============================================================================

const EGG_KEY = 'hbu_sports_car_egg_v1';

// Parked tucked behind trees/corner on the Library East side road, nose pointing outward!
export const CAR_SPAWN = {
  x: -199.0,
  z: -48.0,
  yaw: 0.42, // Facing slightly southeast-outward so it's hidden from Library front yet easy to drive out!
};

export class HiddenSportsCar {
  constructor(deps) {
    this.scene = deps.scene;
    this.gltfLoader = deps.gltfLoader;
    this.sampleGround = deps.sampleGround;
    this.resolveCollisions = deps.resolveCollisions;
    this.showToast = deps.showToast;
    this.isDuskFn = deps.isDuskFn;

    this.loaded = false;
    this.loading = false;
    this.driving = false;

    this.root = new THREE.Group();
    this.pos = new THREE.Vector3(CAR_SPAWN.x, 0.25, CAR_SPAWN.z);
    this.yaw = CAR_SPAWN.yaw;
    this.speed = 0;
    this.steerAngle = 0;

    this.wheels = [];     // [wheel_fl, wheel_fr, wheel_rl, wheel_rr]
    this.steerPivots = []; // [steer_fl, steer_fr]
    this.headMat = null;
    this.tailMat = null;
    this.headBeam = null;

    this._cacheDom();
    this._bindEvents();
  }

  _cacheDom() {
    this.btnEnter = document.getElementById('car-enter-btn');
    this.driveHud = document.getElementById('car-drive-hud');
    this.btnExit = document.getElementById('btn-car-exit');
    this.btnHorn = document.getElementById('btn-car-horn');
    this.btnReset = document.getElementById('btn-car-reset');
    this.speedLbl = document.getElementById('car-speed-lbl');
  }

  _bindEvents() {
    if (this.btnEnter) {
      this.btnEnter.addEventListener('click', (e) => {
        e.stopPropagation();
        this.enterCar();
      });
    }
    if (this.btnExit) {
      this.btnExit.addEventListener('click', (e) => {
        e.stopPropagation();
        this.exitCar();
      });
    }
    if (this.btnHorn) {
      this.btnHorn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.honk();
      });
    }
    if (this.btnReset) {
      this.btnReset.addEventListener('click', (e) => {
        e.stopPropagation();
        this.resetToSpawn();
      });
    }
  }

  async _lazyLoad() {
    if (this.loaded || this.loading) return;
    this.loading = true;
    try {
      const gltf = await this.gltfLoader.loadAsync('./assets/v5/sports_car.glb?v=18');
      const model = gltf.scene;
      model.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
        const nm = (o.name || '').toLowerCase();
        if (nm.startsWith('wheel_')) this.wheels.push(o);
        if (nm.startsWith('steer_')) this.steerPivots.push(o);
        if (nm.includes('headlight') && o.isMesh && o.material) {
          this.headMat = o.material;
          this.headMat.emissive = new THREE.Color(0xfff4d6);
          this.headMat.emissiveIntensity = 0.0; // OFF while parked!
        }
        if (nm.includes('taillight') && o.isMesh && o.material) {
          this.tailMat = o.material;
          this.tailMat.emissive = new THREE.Color(0xff1810);
          this.tailMat.emissiveIntensity = 0.0;
        }
      });

      this.root.add(model);

      // Subtle night headlight cone (only lit when driving at dusk/night!)
      this.headBeam = new THREE.SpotLight(0xfff0cc, 0, 48, Math.PI / 4, 0.55, 1.4);
      this.headBeam.position.set(0, 0.72, 2.0);
      const tgt = new THREE.Object3D();
      tgt.position.set(0, 0.25, 16.0);
      this.root.add(tgt);
      this.headBeam.target = tgt;
      this.root.add(this.headBeam);

      const gy = this.sampleGround(CAR_SPAWN.x, CAR_SPAWN.z, 2.5);
      this.pos.set(CAR_SPAWN.x, gy, CAR_SPAWN.z);
      this.root.position.copy(this.pos);
      this.root.rotation.y = this.yaw;
      this.scene.add(this.root);
      this.loaded = true;
    } catch (err) {
      console.warn('[SportsCar] lazy load failed:', err);
    } finally {
      this.loading = false;
    }
  }

  enterCar() {
    if (!this.loaded || this.driving) return false;
    this.driving = true;
    this.speed = 0;
    if (this.btnEnter) this.btnEnter.classList.add('hidden');
    if (this.driveHud) this.driveHud.classList.remove('hidden');

    // One-time Easter Egg unlock toast!
    let seen = false;
    try { seen = localStorage.getItem(EGG_KEY) === '1'; } catch {}
    if (!seen) {
      try { localStorage.setItem(EGG_KEY, '1'); } catch {}
      this.showToast('🏎️ 隐藏彩蛋解锁，跑车归你开了！');
    }
    return true;
  }

  exitCar() {
    if (!this.driving) return null;
    this.driving = false;
    this.speed = 0;
    if (this.driveHud) this.driveHud.classList.add('hidden');
    if (this.headMat) this.headMat.emissiveIntensity = 0.0;
    if (this.tailMat) this.tailMat.emissiveIntensity = 0.0;
    if (this.headBeam) this.headBeam.intensity = 0.0;

    // Place player cleanly beside the left driver door
    const exitX = this.pos.x - Math.cos(this.yaw) * 2.1;
    const exitZ = this.pos.z + Math.sin(this.yaw) * 2.1;
    const gy = this.sampleGround(exitX, exitZ, this.pos.y + 1.0);
    return new THREE.Vector3(exitX, gy, exitZ);
  }

  resetToSpawn() {
    const gy = this.sampleGround(CAR_SPAWN.x, CAR_SPAWN.z, 2.5);
    this.pos.set(CAR_SPAWN.x, gy, CAR_SPAWN.z);
    this.yaw = CAR_SPAWN.yaw;
    this.speed = 0;
    this.steerAngle = 0;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.showToast('🔧 跑车已复位至图书馆侧边路');
  }

  honk() {
    soundFX.playHorn();
  }

  // Exact rotated OBB for rigid-body player-vs-car collision (hw=1.08m, hd=2.32m)
  getOBB() {
    if (!this.loaded) return null;
    return { cx: this.pos.x, cz: this.pos.z, hw: 1.08, hd: 2.32, yaw: this.yaw };
  }

  update(dt, playerPos, inputFwd, inputSteer, isBraking) {
    // Lazy-load ONLY once player comes near Library area (< 145m)!
    if (!this.loaded && !this.loading) {
      if (Math.hypot(playerPos.x - CAR_SPAWN.x, playerPos.z - CAR_SPAWN.z) < 145) {
        this._lazyLoad();
      }
      return;
    }
    if (!this.loaded) return;

    if (!this.driving) {
      const dist = Math.hypot(playerPos.x - this.pos.x, playerPos.z - this.pos.z);
      if (this.btnEnter) {
        this.btnEnter.classList.toggle('hidden', dist > 5.2);
      }
      return;
    }

    // Arcade Sports Car Physics
    const accel = 18.0;
    const maxFwd = 26.0;
    const maxRev = -9.5;
    const braking = isBraking || (inputFwd < -0.1 && this.speed > 0.5);

    if (isBraking) {
      this.speed = THREE.MathUtils.lerp(this.speed, 0, Math.min(1, dt * 8.0));
    } else if (Math.abs(inputFwd) > 0.05) {
      this.speed += inputFwd * accel * dt;
      this.speed = Math.max(maxRev, Math.min(maxFwd, this.speed));
    } else {
      this.speed = THREE.MathUtils.lerp(this.speed, 0, Math.min(1, dt * 2.4));
      if (Math.abs(this.speed) < 0.08) this.speed = 0;
    }

    const targetSteer = -inputSteer * 0.44;
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, targetSteer, Math.min(1, dt * 10));

    if (Math.abs(this.speed) > 0.15) {
      const dirSign = this.speed >= 0 ? 1 : -1;
      const turnRate = this.steerAngle * 2.4 * Math.min(1.0, Math.abs(this.speed) / 5.5) * dirSign;
      this.yaw += turnRate * dt;
    }

    const prevPos = this.pos.clone();
    this.pos.x += Math.sin(this.yaw) * this.speed * dt;
    this.pos.z += Math.cos(this.yaw) * this.speed * dt;

    // Solid multi-point collision (front/rear bumper + center) against buildings, trees, lamps, Kunyu Lake & bounds!
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const blockedCenter = this.resolveCollisions(this.pos, prevPos, 1.35, true);
    const frontTest = new THREE.Vector3(this.pos.x + sinY * 1.45, this.pos.y, this.pos.z + cosY * 1.45);
    const prevFront = new THREE.Vector3(prevPos.x + sinY * 1.45, prevPos.y, prevPos.z + cosY * 1.45);
    const blockedFront = this.resolveCollisions(frontTest, prevFront, 0.95, true);
    if (blockedFront) {
      this.pos.x += (frontTest.x - (this.pos.x + sinY * 1.45));
      this.pos.z += (frontTest.z - (this.pos.z + cosY * 1.45));
    }
    if (blockedCenter || blockedFront) {
      this.speed = 0; // Crisp solid stop on wall/tree/lake edge — zero penetration!
    }

    const gy = this.sampleGround(this.pos.x, this.pos.z, this.pos.y + 0.5);
    this.pos.y = THREE.MathUtils.lerp(this.pos.y, gy, Math.min(1, dt * 18));

    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;

    // Spin ALL 4 wheels independently + steer front wheels!
    const wheelDelta = (this.speed * dt) / 0.34;
    for (const w of this.wheels) {
      w.rotation.x += wheelDelta;
    }
    for (const st of this.steerPivots) {
      st.rotation.y = this.steerAngle;
    }

    // Dynamic Night Headlights & Brake Taillights!
    const duskOn = this.isDuskFn ? this.isDuskFn() : true;
    if (this.headMat) this.headMat.emissiveIntensity = duskOn ? 3.5 : 0.4;
    if (this.headBeam) this.headBeam.intensity = duskOn ? 14.0 : 0.0;
    if (this.tailMat) this.tailMat.emissiveIntensity = braking || inputFwd < -0.1 ? 5.0 : (duskOn ? 1.4 : 0.2);

    if (this.speedLbl) {
      this.speedLbl.textContent = `${Math.round(Math.abs(this.speed) * 3.6)} km/h`;
    }
  }
}
