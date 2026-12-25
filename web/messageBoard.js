import { SUPABASE_CONFIG } from './config.js';

// ============================================================================
// 河北大学七一路校区 — 5 大地标独立实时留言板（Supabase REST + Realtime WS）
// ============================================================================

export const MESSAGE_BUILDINGS = [
  { id: 'library',     name: '新区图书馆',   short: '图书馆',     x: -243, y: 5.5, z: 22,   desc: '四柱擎天，写下你的图书馆自习记忆' },
  { id: 'd1_teaching', name: 'D1 学院楼',    short: 'D1学院楼',   x: -188, y: 5.5, z: 100,  desc: '主教学楼群 D1 座，留下课堂与同窗祝福' },
  { id: 'south_gate',  name: '七一路校区校门', short: '校门',      x: -296, y: 5.5, z: 506,  desc: '实事求是 · 在河大南门打个卡吧' },
  { id: 'gym',         name: '多功能体育馆', short: '体育馆',     x: -316, y: 5.5, z: -395, desc: '挥洒汗水的青春主场，欢迎留言' },
  { id: 'kunyu_lake',  name: '坤舆湖',       short: '坤舆湖',     x: 306,  y: 4.5, z: -179, desc: '碧波晚霞与石拱桥，记录湖畔漫步心情' },
];

// 内置敏感词过滤表（前端即时拦截）
const SENSITIVE_WORDS = [
  '傻逼', '傻B', '煞笔', 'sb', '操你', '草泥马', 'cnm', '妈的', '他妈', '去死', '滚蛋', '智障', '废物', '垃圾学校',
  '法轮功', '反共', '台独', '港独', '藏独', '疆独', '恐怖分子', '自杀', '炸弹', '枪支', '毒品', '冰毒', '大麻',
  '色情', '嫖娼', '约炮', '裸聊', '赌博', '博彩', '六合彩', '代考', '代写论文', '刷单', '兼职加微', '加微信', 'vx:', 'v信',
  'fuck', 'shit', 'bitch', 'asshole', 'porn',
];

const RATE_LIMIT_KEY = 'hbu_msg_timestamps_v1';
const LIKED_IDS_KEY = 'hbu_msg_liked_ids_v1';
const MAX_PER_MINUTE = 3;
const MAX_CONTENT_LEN = 100;

function hasSensitiveWord(text) {
  const norm = text.toLowerCase().replace(/[\s\-_.*·,，。!！?？]/g, '');
  return SENSITIVE_WORDS.some((w) => norm.includes(w.toLowerCase()));
}

function getRecentPostTimestamps() {
  try {
    const arr = JSON.parse(localStorage.getItem(RATE_LIMIT_KEY) || '[]');
    const cutoff = Date.now() - 60000;
    return Array.isArray(arr) ? arr.filter((ts) => typeof ts === 'number' && ts > cutoff) : [];
  } catch {
    return [];
  }
}

function recordPostTimestamp() {
  const list = getRecentPostTimestamps();
  list.push(Date.now());
  try { localStorage.setItem(RATE_LIMIT_KEY, JSON.stringify(list)); } catch {}
}

function getLikedSet() {
  try {
    return new Set(JSON.parse(localStorage.getItem(LIKED_IDS_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function saveLikedSet(set) {
  try { localStorage.setItem(LIKED_IDS_KEY, JSON.stringify([...set].slice(-300))); } catch {}
}

function formatTime(iso) {
  if (!iso) return '刚刚';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '刚刚';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 45) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}-${day} ${hh}:${mm}`;
}

export class CampusMessageBoard {
  constructor() {
    this.url = (SUPABASE_CONFIG.url || '').replace(/\/+$/, '');
    this.key = SUPABASE_CONFIG.publishableKey || '';
    this.activeBuildingId = 'library';
    this.isOpen = false;
    this.messages = [];
    this.likedIds = getLikedSet();
    this.nearbyBuilding = null;
    this.pinElements = [];

    // Realtime WebSocket state
    this.ws = null;
    this.wsRef = 1;
    this.hbTimer = null;
    this.reconnectTimer = null;
    this.realtimeConnected = false;

    this._cacheDom();
    this._bindEvents();
    this._renderTabs();
    this._connectRealtime();
  }

  isConfigured() {
    return Boolean(this.url && this.key && !this.url.includes('YOUR_'));
  }

  isTyping() {
    if (!this.isOpen) return false;
    const ae = document.activeElement;
    return Boolean(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA'));
  }

  _headers(extra = {}) {
    return {
      apikey: this.key,
      Authorization: `Bearer ${this.key}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  _cacheDom() {
    this.drawer = document.getElementById('msg-drawer');
    this.btnOpenTop = document.getElementById('btn-msgboard');
    this.btnClose = document.getElementById('msg-close');
    this.tabsWrap = document.getElementById('msg-tabs');
    this.titleEl = document.getElementById('msg-building-title');
    this.descEl = document.getElementById('msg-building-desc');
    this.rtBadge = document.getElementById('msg-rt-badge');
    this.listEl = document.getElementById('msg-list');
    this.formEl = document.getElementById('msg-form');
    this.nickInput = document.getElementById('msg-nickname');
    this.contentInput = document.getElementById('msg-content');
    this.charCountEl = document.getElementById('msg-char-count');
    this.statusEl = document.getElementById('msg-status');
    this.submitBtn = document.getElementById('msg-submit');
    this.nearPrompt = document.getElementById('msg-near-prompt');
    this.nearPromptText = document.getElementById('msg-near-text');
  }

  _bindEvents() {
    if (this.btnOpenTop) {
      this.btnOpenTop.addEventListener('click', () => {
        if (this.isOpen) this.close();
        else this.open(this.nearbyBuilding ? this.nearbyBuilding.id : this.activeBuildingId);
      });
    }
    if (this.btnClose) {
      this.btnClose.addEventListener('click', () => this.close());
    }
    if (this.nearPrompt) {
      this.nearPrompt.addEventListener('click', () => {
        if (this.nearbyBuilding) this.open(this.nearbyBuilding.id);
      });
    }
    if (this.contentInput) {
      this.contentInput.addEventListener('input', () => {
        const len = this.contentInput.value.length;
        this.charCountEl.textContent = `${len}/${MAX_CONTENT_LEN}`;
        this.charCountEl.classList.toggle('over', len >= MAX_CONTENT_LEN);
      });
    }
    if (this.formEl) {
      this.formEl.addEventListener('submit', (e) => {
        e.preventDefault();
        this._handleSubmit();
      });
    }
    // Restore saved nickname
    try {
      const savedNick = localStorage.getItem('hbu_msg_nickname');
      if (savedNick && this.nickInput) this.nickInput.value = savedNick;
    } catch {}
  }

  _renderTabs() {
    if (!this.tabsWrap) return;
    this.tabsWrap.innerHTML = '';
    for (const b of MESSAGE_BUILDINGS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'msg-tab-btn';
      btn.dataset.bid = b.id;
      btn.textContent = b.short;
      btn.addEventListener('click', () => this.selectBuilding(b.id));
      this.tabsWrap.appendChild(btn);
    }
  }

  mountWorldPins(containerEl) {
    if (!containerEl) return;
    for (const b of MESSAGE_BUILDINGS) {
      const el = document.createElement('div');
      el.className = 'msg-world-pin';
      el.innerHTML = `<span class="mwp-ico">💬</span><span class="mwp-txt">${b.short}留言板</span>`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.open(b.id);
      });
      containerEl.appendChild(el);
      this.pinElements.push({ building: b, el });
    }
  }

  updateWorldPins(camera, playerPos, projVec) {
    let bestB = null;
    let bestD = 58;
    for (const item of this.pinElements) {
      const { building, el } = item;
      const distPlayer = Math.hypot(playerPos.x - building.x, playerPos.z - building.z);
      if (distPlayer < bestD) {
        bestD = distPlayer;
        bestB = building;
      }
      projVec.set(building.x, building.y, building.z);
      const distCam = camera.position.distanceTo(projVec);
      projVec.project(camera);
      if (projVec.z < 1 && distCam < 320 && Math.abs(projVec.x) < 1.05 && Math.abs(projVec.y) < 1.05) {
        const sx = (projVec.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-projVec.y * 0.5 + 0.5) * window.innerHeight;
        el.style.display = 'flex';
        el.style.left = `${sx}px`;
        el.style.top = `${sy}px`;
        el.style.opacity = Math.max(0.45, Math.min(0.98, 1.15 - distCam / 320)).toFixed(2);
      } else {
        el.style.display = 'none';
      }
    }

    this.nearbyBuilding = bestB;
    if (this.nearPrompt) {
      if (bestB && !this.isOpen) {
        this.nearPrompt.classList.remove('hidden');
        this.nearPromptText.textContent = `按 E 打开【${bestB.name}】留言板`;
      } else {
        this.nearPrompt.classList.add('hidden');
      }
    }
  }

  open(buildingId) {
    this.isOpen = true;
    if (this.drawer) this.drawer.classList.remove('hidden');
    if (this.btnOpenTop) this.btnOpenTop.classList.add('active');
    if (this.nearPrompt) this.nearPrompt.classList.add('hidden');
    this.selectBuilding(buildingId || this.activeBuildingId);
  }

  close() {
    this.isOpen = false;
    if (this.drawer) this.drawer.classList.add('hidden');
    if (this.btnOpenTop) this.btnOpenTop.classList.remove('active');
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
  }

  toggleNearby() {
    if (this.isOpen) {
      this.close();
    } else {
      this.open(this.nearbyBuilding ? this.nearbyBuilding.id : this.activeBuildingId);
    }
  }

  selectBuilding(buildingId) {
    const info = MESSAGE_BUILDINGS.find((b) => b.id === buildingId) || MESSAGE_BUILDINGS[0];
    this.activeBuildingId = info.id;
    if (this.titleEl) this.titleEl.textContent = `${info.name} · 留言板`;
    if (this.descEl) this.descEl.textContent = info.desc;
    if (this.tabsWrap) {
      this.tabsWrap.querySelectorAll('.msg-tab-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.bid === info.id);
      });
    }
    this._setStatus('');
    this.loadMessages();
  }

  _setStatus(text, type = 'info') {
    if (!this.statusEl) return;
    this.statusEl.textContent = text;
    this.statusEl.className = `msg-status ${type}`;
  }

  async loadMessages() {
    if (!this.isConfigured()) {
      this.listEl.innerHTML = `<div class="msg-empty">尚未配置 Supabase 密钥，请在 <code>web/config.js</code> 中填写 URL 与 Publishable Key。</div>`;
      return;
    }
    this.listEl.innerHTML = `<div class="msg-empty">正在读取最新留言...</div>`;
    try {
      const endpoint = `${this.url}/rest/v1/messages?building_id=eq.${encodeURIComponent(this.activeBuildingId)}&order=created_at.desc&limit=80`;
      const res = await fetch(endpoint, { headers: this._headers() });
      if (!res.ok) {
        const errTxt = await res.text();
        if (res.status === 404 || errTxt.includes('relation') || errTxt.includes('messages')) {
          this.listEl.innerHTML = `<div class="msg-empty">数据表 <code>messages</code> 尚未初始化。<br/>请先在 Supabase SQL Editor 运行 <code>web/supabase_setup.sql</code>。</div>`;
          return;
        }
        throw new Error(errTxt || `HTTP ${res.status}`);
      }
      this.messages = await res.json();
      this._renderList();
    } catch (err) {
      console.warn('[MessageBoard] load failed:', err);
      this.listEl.innerHTML = `<div class="msg-empty">暂时无法连接留言板服务，请检查网络或确认已运行 <code>supabase_setup.sql</code>。</div>`;
    }
  }

  _renderList() {
    if (!this.listEl) return;
    if (!this.messages.length) {
      this.listEl.innerHTML = `<div class="msg-empty">这里还没有人留言，快来抢沙发留下第一条足迹吧 ✨</div>`;
      return;
    }
    this.listEl.innerHTML = '';
    for (const msg of this.messages) {
      const card = document.createElement('div');
      card.className = 'msg-card';
      card.dataset.id = msg.id;

      const head = document.createElement('div');
      head.className = 'msg-card-head';
      const nick = document.createElement('span');
      nick.className = 'msg-nick';
      nick.textContent = msg.nickname || '河大同学';
      const time = document.createElement('span');
      time.className = 'msg-time';
      time.textContent = formatTime(msg.created_at);
      head.append(nick, time);

      const body = document.createElement('div');
      body.className = 'msg-body';
      body.textContent = msg.content || '';

      const foot = document.createElement('div');
      foot.className = 'msg-card-foot';
      const likeBtn = document.createElement('button');
      likeBtn.type = 'button';
      const alreadyLiked = this.likedIds.has(msg.id);
      likeBtn.className = `msg-like-btn${alreadyLiked ? ' liked' : ''}`;
      likeBtn.innerHTML = `<span class="heart">${alreadyLiked ? '❤️' : '🤍'}</span> <span class="cnt">${msg.likes || 0}</span>`;
      likeBtn.addEventListener('click', () => this._handleLike(msg, likeBtn));
      foot.appendChild(likeBtn);

      card.append(head, body, foot);
      this.listEl.appendChild(card);
    }
  }

  async _handleSubmit() {
    const nickname = (this.nickInput?.value || '').trim();
    const content = (this.contentInput?.value || '').trim();

    if (!nickname) {
      this._setStatus('请先填写你的昵称哦~', 'error');
      return;
    }
    if (nickname.length > 20) {
      this._setStatus('昵称最多 20 个字', 'error');
      return;
    }
    if (!content) {
      this._setStatus('留言内容不能为空哦~', 'error');
      return;
    }
    if (content.length > MAX_CONTENT_LEN) {
      this._setStatus(`留言内容不能超过 ${MAX_CONTENT_LEN} 字`, 'error');
      return;
    }
    if (hasSensitiveWord(nickname) || hasSensitiveWord(content)) {
      this._setStatus('包含敏感词，请文明发言哦~', 'error');
      return;
    }

    const recent = getRecentPostTimestamps();
    if (recent.length >= MAX_PER_MINUTE) {
      const waitSec = Math.max(1, Math.ceil((recent[0] + 60000 - Date.now()) / 1000));
      this._setStatus(`发言太快啦，每分钟最多 3 条，请 ${waitSec} 秒后再试`, 'error');
      return;
    }

    try { localStorage.setItem('hbu_msg_nickname', nickname); } catch {}
    this.submitBtn.disabled = true;
    this._setStatus('正在发送...', 'info');

    try {
      const res = await fetch(`${this.url}/rest/v1/messages`, {
        method: 'POST',
        headers: this._headers({ Prefer: 'return=representation' }),
        body: JSON.stringify({
          building_id: this.activeBuildingId,
          nickname,
          content,
          likes: 0,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const msg = errData.message || `发送失败 (${res.status})`;
        if (msg.includes('RATE_LIMIT')) {
          this._setStatus('同一 IP 每分钟最多发送 3 条留言，请稍后再试~', 'error');
        } else {
          this._setStatus(msg, 'error');
        }
        return;
      }
      const inserted = await res.json();
      recordPostTimestamp();
      if (this.contentInput) {
        this.contentInput.value = '';
        this.charCountEl.textContent = `0/${MAX_CONTENT_LEN}`;
        this.charCountEl.classList.remove('over');
      }
      if (Array.isArray(inserted) && inserted[0]) {
        this._upsertMessage(inserted[0], true);
      }
      this._setStatus('留言发布成功 ✨', 'ok');
    } catch (err) {
      console.warn('[MessageBoard] post failed:', err);
      this._setStatus('网络异常，请稍后重试', 'error');
    } finally {
      this.submitBtn.disabled = false;
    }
  }

  async _handleLike(msg, btn) {
    if (this.likedIds.has(msg.id)) return;
    this.likedIds.add(msg.id);
    saveLikedSet(this.likedIds);

    const nextLikes = (msg.likes || 0) + 1;
    msg.likes = nextLikes;
    btn.classList.add('liked');
    btn.innerHTML = `<span class="heart">❤️</span> <span class="cnt">${nextLikes}</span>`;

    try {
      const res = await fetch(`${this.url}/rest/v1/messages?id=eq.${encodeURIComponent(msg.id)}`, {
        method: 'PATCH',
        headers: this._headers({ Prefer: 'return=minimal' }),
        body: JSON.stringify({ likes: nextLikes }),
      });
      if (!res.ok) {
        console.warn('[MessageBoard] like update error:', res.status);
      }
    } catch (err) {
      console.warn('[MessageBoard] like failed:', err);
    }
  }

  _upsertMessage(record, prepend = false) {
    if (!record || record.building_id !== this.activeBuildingId) return;
    const idx = this.messages.findIndex((m) => m.id === record.id);
    if (idx >= 0) {
      this.messages[idx] = { ...this.messages[idx], ...record };
    } else if (prepend) {
      this.messages.unshift(record);
    } else {
      this.messages.push(record);
    }
    this._renderList();
  }

  // Native Supabase Realtime (Phoenix Channels) WebSocket — zero external CDN needed!
  _connectRealtime() {
    if (!this.isConfigured()) return;
    const wsUrl = `${this.url.replace(/^http/i, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(this.key)}&vsn=1.0.0`;
    try {
      this.ws = new WebSocket(wsUrl);
    } catch {
      return;
    }

    this.ws.onopen = () => {
      this.realtimeConnected = true;
      if (this.rtBadge) {
        this.rtBadge.textContent = '● 实时同步中';
        this.rtBadge.classList.add('online');
      }
      // Subscribe to postgres_changes on public.messages
      this._wsSend('realtime:public:messages', 'phx_join', {
        config: {
          broadcast: { self: false },
          presence: { key: '' },
          postgres_changes: [
            { event: 'INSERT', schema: 'public', table: 'messages' },
            { event: 'UPDATE', schema: 'public', table: 'messages' },
          ],
        },
        access_token: this.key,
      });

      clearInterval(this.hbTimer);
      this.hbTimer = setInterval(() => {
        this._wsSend('phoenix', 'heartbeat', {});
      }, 25000);
    };

    this.ws.onmessage = (ev) => {
      try {
        const pkt = JSON.parse(ev.data);
        if (pkt.event === 'postgres_changes' && pkt.payload && pkt.payload.data) {
          const d = pkt.payload.data;
          if (d.type === 'INSERT' && d.record) {
            this._upsertMessage(d.record, true);
          } else if (d.type === 'UPDATE' && d.record) {
            this._upsertMessage(d.record, false);
          }
        }
      } catch {}
    };

    this.ws.onclose = () => {
      this.realtimeConnected = false;
      clearInterval(this.hbTimer);
      if (this.rtBadge) {
        this.rtBadge.textContent = '○ 重连中...';
        this.rtBadge.classList.remove('online');
      }
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this._connectRealtime(), 6000);
    };

    this.ws.onerror = () => {
      try { this.ws.close(); } catch {}
    };
  }

  _wsSend(topic, event, payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ topic, event, payload, ref: String(this.wsRef++) }));
    }
  }
}
