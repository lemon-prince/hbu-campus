import * as THREE from './lib/three.module.js';
import { soundFX } from './fireworks.js';

// ============================================================================
// 河北大学七一路校区 — 藏宝图烟花任务状态机 + 保安/学姐动画 NPC + 6 碎片收集
// ============================================================================

const SESSION_STORAGE_KEY = 'hbu_firework_quest_session_v2';
const LEGACY_LOCAL_KEY = 'hbu_firework_quest_v1';

// 9 verified walkable ground spots -> each new login/replay semi-randomly draws 6 (keeping core landmarks!)
export const ALL_SHARD_CANDIDATES = [
  { id: 's1', name: '校门花坛',     x: -286, z: 484 },
  { id: 's2', name: '图书馆台阶',   x: -243, z: 12 },
  { id: 's3', name: 'D1学院楼前',   x: -188, z: 98 },
  { id: 's4', name: '体育馆旁',     x: -318, z: -386 },
  { id: 's5', name: '坤舆湖边',     x: 306,  z: -174 },
  { id: 's6', name: '食堂门口',     x: 16,   z: 14 },
  { id: 's7', name: '游泳馆广场',   x: -308, z: -268 },
  { id: 's8', name: '科研楼林荫道', x: -176, z: -116 },
  { id: 's9', name: '坤舆湖东岸',   x: 364,  z: -184 },
];

function pickSixShards() {
  const must = [ALL_SHARD_CANDIDATES[0], ALL_SHARD_CANDIDATES[4]];
  const pool = ALL_SHARD_CANDIDATES.filter((s) => s.id !== 's1' && s.id !== 's5');
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return [...must, ...pool.slice(0, 4)].map((s) => s.id);
}

export const NPC_SPOTS = {
  guard:  { id: 'guard',  name: '校门保安',   avatar: '👮', x: -292, z: 506, baseYaw: 0.0 },
  senior: { id: 'senior', name: '图书馆学姐', avatar: '🎓', x: -234, z: 24,  baseYaw: 0.0 },
};

// Open areas suitable for launching the Grand Firework Show
const OPEN_LAUNCH_ZONES = [
  { name: '坤舆湖畔',   x: 320,  z: -182, r: 95 },
  { name: '南门广场',   x: -295, z: 502,  r: 58 },
  { name: '图书馆广场', x: -243, z: 34,   r: 52 },
  { name: '主体育场',   x: -445, z: -365, r: 78 },
];

function compassDir(dx, dz) {
  // In Three.js campus: -Z is North, +Z is South, +X is East, -X is West
  const ang = Math.atan2(dx, -dz) * (180 / Math.PI);
  const dirs = ['正北', '东北', '正东', '东南', '正南', '西南', '正西', '西北'];
  const idx = Math.round(((ang + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export class CampusQuestSystem {
  constructor(deps) {
    this.scene = deps.scene;
    this.gltfLoader = deps.gltfLoader;
    this.sampleGround = deps.sampleGround;
    this.showToast = deps.showToast;
    this.onLaunchFirework = deps.onLaunchFirework;
    this.isDrivingCar = deps.isDrivingCar || (() => false);

    this.state = this._loadState();
    this.npcs = {};
    this.shards = [];
    this.nearbyNpc = null;
    this.dialogueOpen = false;
    this.activeTalkNpc = null;
    this.lastLaunchTs = 0;
    this.drivePickupHintTs = 0;

    this._cacheDom();
    this._bindEvents();
    this._updateQuestHUD();
  }

  _defaultState() {
    return {
      stage: 'unstarted', // 'unstarted' | 'collecting' | 'ready_craft' | 'ready_launch' | 'completed'
      activeIds: pickSixShards(),
      collected: [],
      launchedCount: 0,
    };
  }

  _loadState() {
    // Clear legacy permanent localStorage save so every fresh login/visit can replay the treasure hunt!
    try { localStorage.removeItem(LEGACY_LOCAL_KEY); } catch {}
    try {
      const raw = JSON.parse(sessionStorage.getItem(SESSION_STORAGE_KEY) || 'null');
      if (raw && typeof raw.stage === 'string' && Array.isArray(raw.collected)) {
        if (!Array.isArray(raw.activeIds) || raw.activeIds.length !== 6) {
          raw.activeIds = pickSixShards();
        }
        return raw;
      }
    } catch {}
    return this._defaultState();
  }

  _saveState() {
    try { sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(this.state)); } catch {}
  }

  _getActiveSpots() {
    const ids = this.state.activeIds || [];
    return ALL_SHARD_CANDIDATES.filter((s) => ids.includes(s.id));
  }

  resetQuest() {
    this.state = this._defaultState();
    this._saveState();
    this.closeDialogue();
    this._syncShardVisibility();
    this._updateQuestHUD();
    this.showToast('🔄 藏宝图任务已重置，去校门口找保安重新接任务吧！');
  }

  _cacheDom() {
    this.questBar = document.getElementById('quest-tracker');
    this.questText = document.getElementById('quest-text');
    this.questBadge = document.getElementById('quest-badge');
    this.btnLaunch = document.getElementById('btn-firework-launch');
    this.npcPromptBtn = document.getElementById('npc-talk-prompt');
    this.npcPromptTxt = document.getElementById('npc-talk-text');
    this.dlgBox = document.getElementById('npc-dialogue');
    this.dlgAvatar = document.getElementById('dlg-avatar');
    this.dlgName = document.getElementById('dlg-name');
    this.dlgText = document.getElementById('dlg-text');
    this.dlgChoices = document.getElementById('dlg-choices');
    this.worldMarkers = document.getElementById('world-markers');
  }

  _bindEvents() {
    if (this.npcPromptBtn) {
      this.npcPromptBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.nearbyNpc) this.openDialogue(this.nearbyNpc);
      });
    }
    if (this.btnLaunch) {
      this.btnLaunch.addEventListener('click', (e) => {
        e.stopPropagation();
        this.tryLaunchFirework();
      });
    }
    const btnReset = document.getElementById('btn-reset-quest');
    if (btnReset) {
      btnReset.addEventListener('click', (e) => {
        e.stopPropagation();
        this.resetQuest();
      });
    }
  }

  async initModels() {
    // Load animated Security Guard & Senior Sister NPCs + create 6 glowing shards
    const [guardGltf, seniorGltf] = await Promise.all([
      this.gltfLoader.loadAsync('./assets/v5/npc_guard.glb?v=18').catch(() => null),
      this.gltfLoader.loadAsync('./assets/v5/npc_senior.glb?v=18').catch(() => null),
    ]);

    this._mountNpc('guard', NPC_SPOTS.guard, guardGltf);
    this._mountNpc('senior', NPC_SPOTS.senior, seniorGltf);
    this._createShardMeshes();
    this._syncShardVisibility();
  }

  _mountNpc(key, spec, gltf) {
    const group = new THREE.Group();
    const gy = this.sampleGround(spec.x, spec.z, 2.5);
    group.position.set(spec.x, gy, spec.z);
    group.rotation.y = spec.baseYaw;

    let mixer = null;
    const actions = {};
    if (gltf && gltf.scene) {
      gltf.scene.traverse((o) => {
        if (o.isMesh || o.isSkinnedMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.frustumCulled = false;
        }
      });
      group.add(gltf.scene);
      if (gltf.animations && gltf.animations.length) {
        mixer = new THREE.AnimationMixer(gltf.scene);
        for (const clip of gltf.animations) {
          const act = mixer.clipAction(clip);
          act.setLoop(THREE.LoopRepeat, Infinity);
          actions[clip.name.toLowerCase()] = act;
        }
        if (actions.idle) actions.idle.play();
      }
    }
    this.scene.add(group);

    // Floating overhead badge (! or 💬)
    const pin = document.createElement('div');
    pin.className = 'npc-world-badge';
    pin.innerHTML = `<span class="npc-mark">!</span><span class="npc-lbl">${spec.name}</span>`;
    pin.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openDialogue(key);
    });
    if (this.worldMarkers) this.worldMarkers.appendChild(pin);

    this.npcs[key] = {
      key,
      spec,
      group,
      mixer,
      actions,
      currentAnim: 'idle',
      pin,
      targetYaw: spec.baseYaw,
    };
  }

  _setNpcAnim(npc, name) {
    if (!npc || !npc.mixer || npc.currentAnim === name) return;
    const next = npc.actions[name] || npc.actions.idle;
    const prev = npc.actions[npc.currentAnim];
    if (next) {
      next.reset().play();
      if (prev && prev !== next) prev.crossFadeTo(next, 0.2, true);
      npc.currentAnim = name;
    }
  }

  _createShardMeshes() {
    const tubeGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.85, 10);
    const capGeo = new THREE.ConeGeometry(0.32, 0.36, 10);
    const starGeo = new THREE.OctahedronGeometry(0.36, 0);
    const beamGeo = new THREE.CylinderGeometry(0.18, 0.55, 18.0, 12, 1, true);

    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0xff4040,
      emissive: 0xff6a1a,
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xffdc64,
      emissive: 0xffb824,
      emissiveIntensity: 1.8,
      metalness: 0.5,
      roughness: 0.2,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffd564,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (const sp of ALL_SHARD_CANDIDATES) {
      const gy = this.sampleGround(sp.x, sp.z, 2.5);
      const root = new THREE.Group();
      root.position.set(sp.x, gy + 1.15, sp.z);

      const core = new THREE.Group();
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      const cap = new THREE.Mesh(capGeo, goldMat);
      cap.position.y = 0.58;
      const star = new THREE.Mesh(starGeo, goldMat);
      star.position.y = 1.05;
      core.add(tube, cap, star);
      root.add(core);

      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.y = 8.4;
      root.add(beam);

      root.visible = false;
      this.scene.add(root);
      this.shards.push({ spec: sp, root, core, baseY: gy + 1.15 });
    }
  }

  _syncShardVisibility() {
    const show = this.state.stage === 'collecting';
    const activeSet = new Set(this.state.activeIds || []);
    for (const sh of this.shards) {
      sh.root.visible = show && activeSet.has(sh.spec.id) && !this.state.collected.includes(sh.spec.id);
    }
  }

  _updateQuestHUD() {
    const st = this.state.stage;
    const cnt = this.state.collected.length;
    if (this.questBar) {
      if (st === 'unstarted') {
        this.questText.textContent = '去南门找保安领取藏宝图';
      } else if (st === 'collecting') {
        this.questText.textContent = `烟花碎片 ${cnt}/6`;
      } else if (st === 'ready_craft') {
        this.questText.textContent = '去图书馆找学姐合成烟花';
      } else if (st === 'ready_launch') {
        this.questText.textContent = '找个开阔处点燃大烟花';
      } else {
        this.questText.textContent = '任务完成，新年快乐！';
      }
    }
    if (this.questBadge) {
      this.questBadge.classList.toggle('hidden', st !== 'completed');
    }
    if (this.btnLaunch) {
      const canLaunch = st === 'ready_launch' || st === 'completed';
      this.btnLaunch.classList.toggle('hidden', !canLaunch);
    }
  }

  openDialogue(npcKey) {
    const npc = this.npcs[npcKey];
    if (!npc || !this.dlgBox) return;
    this.dialogueOpen = true;
    this.activeTalkNpc = npcKey;
    this._setNpcAnim(npc, 'wave');

    this.dlgAvatar.textContent = npc.spec.avatar;
    this.dlgName.textContent = npc.spec.name;
    this.dlgChoices.innerHTML = '';

    const addChoice = (label, primary, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlg-choice-btn${primary ? ' primary' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
      this.dlgChoices.appendChild(btn);
    };

    if (npcKey === 'guard') {
      if (this.state.stage === 'unstarted') {
        this.dlgText.textContent = '同学，跨年烟花碎片昨晚被风吹散到校园各处了，一共 6 片。集齐了去图书馆找学姐，她能帮你合成一支大烟花。';
        addChoice('接下藏宝图', true, () => {
          this.state.stage = 'collecting';
          this._saveState();
          this._syncShardVisibility();
          this._updateQuestHUD();
          this.closeDialogue();
          this.showToast('🗺️ 已接下藏宝图！地图上出现了 6 处问号标记');
        });
        addChoice('等会儿再说', false, () => this.closeDialogue());
      } else if (this.state.stage === 'collecting') {
        const rem = this._getActiveSpots().filter((s) => !this.state.collected.includes(s.id));
        const guardPos = NPC_SPOTS.guard;
        let nearest = rem[0];
        let bestD = Infinity;
        for (const s of rem) {
          const d = Math.hypot(s.x - guardPos.x, s.z - guardPos.z);
          if (d < bestD) { bestD = d; nearest = s; }
        }
        const dir = nearest ? compassDir(nearest.x - guardPos.x, nearest.z - guardPos.z) : '校园内';
        this.dlgText.textContent = `同学，还差 ${rem.length} 片烟花碎片没找到呢！最近的一片大概在「${dir}」方向，看看小地图上的黄色问号吧。`;
        addChoice('这就去找', true, () => this.closeDialogue());
      } else if (this.state.stage === 'ready_craft') {
        this.dlgText.textContent = '6 片全都集齐啦！快去新区图书馆台阶前找学姐，她帮你合成大烟花！';
        addChoice('好嘞，这就去', true, () => this.closeDialogue());
      } else {
        this.dlgText.textContent = '跨年快乐！风又吹散了一批新烟花碎片，想不想再玩一轮新的藏宝图寻宝？';
        addChoice('再玩一轮藏宝图', true, () => {
          this.state = {
            stage: 'collecting',
            activeIds: pickSixShards(),
            collected: [],
            launchedCount: this.state.launchedCount || 0,
          };
          this._saveState();
          this._syncShardVisibility();
          this._updateQuestHUD();
          this.closeDialogue();
          this.showToast('🗺️ 新一轮藏宝图已开启！地图刷新了 6 处新问号');
        });
        addChoice('先放烟花逛逛', false, () => this.closeDialogue());
      }
    } else if (npcKey === 'senior') {
      if (this.state.stage === 'ready_craft') {
        this.dlgText.textContent = '6 片都集齐啦？来，我帮你合成——这支可是全校最大的一支，找个开阔地方点。';
        addChoice('合成大烟花！', true, () => {
          this.state.stage = 'ready_launch';
          this._saveState();
          this._updateQuestHUD();
          soundFX.playPickupChime();
          this.closeDialogue();
          this.showToast('🎆 获得「全校最大烟花」！去坤舆湖边或广场点击顶部「大烟花」点燃吧');
        });
      } else if (this.state.stage === 'unstarted') {
        this.dlgText.textContent = '同学你好呀～听说跨年烟花碎片被风吹散了，你可以先去校门口找保安叔叔拿藏宝图哦！';
        addChoice('好的学姐', true, () => this.closeDialogue());
      } else if (this.state.stage === 'collecting') {
        const rem = 6 - this.state.collected.length;
        this.dlgText.textContent = `还差 ${rem} 片烟花碎片呢，集齐 6 片就来图书馆找我帮你合成全校最大的一支烟花！`;
        addChoice('马上集齐', true, () => this.closeDialogue());
      } else {
        this.dlgText.textContent = '大烟花随时可以重复点燃（冷却 10 秒），每次配色都会变哦！新年快乐～';
        addChoice('新年快乐！', true, () => this.closeDialogue());
      }
    }

    this.dlgBox.classList.remove('hidden');
  }

  closeDialogue() {
    this.dialogueOpen = false;
    if (this.activeTalkNpc && this.npcs[this.activeTalkNpc]) {
      this._setNpcAnim(this.npcs[this.activeTalkNpc], 'idle');
    }
    this.activeTalkNpc = null;
    if (this.dlgBox) this.dlgBox.classList.add('hidden');
  }

  _spawnFlyStar() {
    const star = document.createElement('div');
    star.className = 'shard-fly-star';
    star.textContent = '✨';
    document.body.appendChild(star);
    setTimeout(() => star.remove(), 750);
  }

  isOpenLaunchSpot(pos) {
    return OPEN_LAUNCH_ZONES.some((z) => Math.hypot(pos.x - z.x, pos.z - z.z) <= z.r);
  }

  tryLaunchFirework(playerPos) {
    if (this.state.stage !== 'ready_launch' && this.state.stage !== 'completed') return;
    const now = Date.now();
    const waitSec = Math.ceil((10000 - (now - this.lastLaunchTs)) / 1000);
    if (this.lastLaunchTs > 0 && waitSec > 0) {
      this.showToast(`⏳ 烟花冷却中，${waitSec} 秒后可再次点燃`);
      return;
    }
    const pos = playerPos || this._lastPlayerPos;
    if (!pos || !this.isOpenLaunchSpot(pos)) {
      this.showToast('⚠️ 这里太窄啦，去坤舆湖边、图书馆广场或南门广场点吧！');
      return;
    }
    this.lastLaunchTs = now;
    if (this.onLaunchFirework) {
      this.onLaunchFirework(pos, () => {
        this.state.stage = 'completed';
        this.state.launchedCount = (this.state.launchedCount || 0) + 1;
        this._saveState();
        this._updateQuestHUD();
        this.showToast('🏆 任务完成，新年快乐！已解锁「跨年烟花大师」徽章');
      });
    }
  }

  update(dt, elapsed, playerPos, camera, projVec) {
    this._lastPlayerPos = playerPos;

    // 1. Update NPC animations, facing toward player when talking, & overhead ! markers
    let bestNpc = null;
    let bestNpcDist = 6.2;
    for (const key of Object.keys(this.npcs)) {
      const npc = this.npcs[key];
      if (npc.mixer) npc.mixer.update(dt);

      const d = Math.hypot(playerPos.x - npc.spec.x, playerPos.z - npc.spec.z);
      if (d < bestNpcDist) {
        bestNpcDist = d;
        bestNpc = key;
      }

      // Face player smoothly when nearby or talking
      if (this.activeTalkNpc === key || d < 7.0) {
        npc.targetYaw = Math.atan2(playerPos.x - npc.spec.x, playerPos.z - npc.spec.z);
      } else {
        npc.targetYaw = npc.spec.baseYaw;
      }
      let diff = npc.targetYaw - npc.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      npc.group.rotation.y += diff * Math.min(1, dt * 6);

      // Show overhead ! mark ONLY when NPC has active quest step, else subtle name tag when close
      const hasExclaim =
        (key === 'guard' && this.state.stage === 'unstarted') ||
        (key === 'senior' && this.state.stage === 'ready_craft');
      const markEl = npc.pin.querySelector('.npc-mark');
      if (markEl) {
        markEl.textContent = hasExclaim ? '!' : '💬';
        markEl.classList.toggle('exclaim', hasExclaim);
      }

      projVec.set(npc.spec.x, npc.group.position.y + 2.35, npc.spec.z);
      const distCam = camera.position.distanceTo(projVec);
      projVec.project(camera);
      if (projVec.z < 1 && distCam < (hasExclaim ? 220 : 55) && Math.abs(projVec.x) < 1.05 && Math.abs(projVec.y) < 1.05) {
        npc.pin.style.display = 'flex';
        npc.pin.style.left = `${(projVec.x * 0.5 + 0.5) * window.innerWidth}px`;
        npc.pin.style.top = `${(-projVec.y * 0.5 + 0.5) * window.innerHeight}px`;
      } else {
        npc.pin.style.display = 'none';
      }
    }

    this.nearbyNpc = bestNpc;
    if (this.npcPromptBtn) {
      if (bestNpc && !this.dialogueOpen && !this.isDrivingCar()) {
        this.npcPromptBtn.classList.remove('hidden');
        this.npcPromptTxt.textContent = `与${this.npcs[bestNpc].spec.name}对话 (E)`;
      } else {
        this.npcPromptBtn.classList.add('hidden');
      }
    }

    // 2. Animate & auto-collect 6 Firework Shards (ONLY when stage === 'collecting')
    if (this.state.stage === 'collecting') {
      for (const sh of this.shards) {
        if (!sh.root.visible) continue;
        sh.core.rotation.y = elapsed * 2.4;
        sh.root.position.y = sh.baseY + Math.sin(elapsed * 3.0 + sh.spec.x) * 0.24;

        const d = Math.hypot(playerPos.x - sh.spec.x, playerPos.z - sh.spec.z);
        if (d < 3.0) {
          if (this.isDrivingCar()) {
            const now = Date.now();
            if (now - this.drivePickupHintTs > 3500) {
              this.drivePickupHintTs = now;
              this.showToast('🚗 开车不能拾取碎片哦，请先下车走近拾取！');
            }
            continue;
          }
          sh.root.visible = false;
          this.state.collected.push(sh.spec.id);
          soundFX.playPickupChime();
          this._spawnFlyStar();
          if (this.state.collected.length >= 6) {
            this.state.stage = 'ready_craft';
            this.showToast('✨ 6/6 碎片全部集齐！快去图书馆找学姐合成大烟花！');
          } else {
            this.showToast(`✨ 拾取【${sh.spec.name}】烟花碎片 (${this.state.collected.length}/6)`);
          }
          this._saveState();
          this._updateQuestHUD();
        }
      }
    }
  }

  // Draw prominent ? markers (collecting) or ★ Senior marker (6/6) on BOTH minimap & big map!
  drawMapMarkers(ctx, toX, toY, isBigMap = false) {
    const r = isBigMap ? 12 : 6.5;
    const fontSz = isBigMap ? 14 : 9.5;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (this.state.stage === 'unstarted') {
      const gx = toX(NPC_SPOTS.guard.x);
      const gy = toY(NPC_SPOTS.guard.z);
      ctx.fillStyle = '#ffbe3b';
      ctx.beginPath();
      ctx.arc(gx, gy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#181205';
      ctx.font = `bold ${fontSz}px sans-serif`;
      ctx.fillText('!', gx, gy + 0.5);
    } else if (this.state.stage === 'collecting') {
      for (const sp of this._getActiveSpots()) {
        if (this.state.collected.includes(sp.id)) continue;
        const sx = toX(sp.x);
        const sy = toY(sp.z);
        ctx.fillStyle = '#ffcf48';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = isBigMap ? 2 : 1.2;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1c1204';
        ctx.font = `bold ${fontSz}px sans-serif`;
        ctx.fillText('?', sx, sy + 0.5);
      }
    } else if (this.state.stage === 'ready_craft') {
      const sx = toX(NPC_SPOTS.senior.x);
      const sy = toY(NPC_SPOTS.senior.z);
      ctx.fillStyle = '#ff6b9d';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isBigMap ? 2 : 1.2;
      ctx.beginPath();
      ctx.arc(sx, sy, r + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${fontSz}px sans-serif`;
      ctx.fillText('★', sx, sy + 0.5);
    }
    ctx.restore();
  }
}
