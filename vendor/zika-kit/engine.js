/*
 * zika-kit / engine.js
 * 积木式字卡网站核心引擎:存储、事件总线、每日确定性调度、工具。
 * 不依赖任何框架,不触碰任何 DOM/UI。
 *
 * 使用: <script src="engine.js"></script>
 * 之后所有积木通过 window.ZikaKit 取用能力。
 */
(function (global) {
  'use strict';

  /* ---------- 工具 ---------- */
  var uid = function () {
    return Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
  };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var fmtDate = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var fmtTime = function (d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  var fmtDateTime = function (d) { return fmtDate(d) + ' ' + fmtTime(d); };
  var rand = function (min, max) { return min + Math.random() * (max - min); };
  var randInt = function (min, max) { return Math.floor(rand(min, max + 1)); };
  var pick = function (arr) { return arr[Math.floor(Math.random() * arr.length)]; };
  var now = function () { return Date.now(); };
  var esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  /* 每天固定、跨天变化的种子随机(FNV-1a + mulberry32) */
  var hashSeed = function (str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  };
  var mulberry32 = function (a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  /* seedRandom(seedKey) -> { rnd(), randInt(min,max), pick(arr) } 同一天内稳定 */
  var seedRandom = function (seedKey) {
    var rnd = mulberry32(hashSeed(seedKey + ':' + fmtDate(new Date())));
    return {
      rnd: rnd,
      randInt: function (min, max) { return Math.floor(rnd() * (max - min + 1)) + min; },
      pick: function (arr) { return arr[Math.floor(rnd() * arr.length)]; }
    };
  };

  /* ---------- Store:localStorage 封装(自动 JSON 序列化) ---------- */
  var Store = function (ns) {
    this.ns = ns || 'zk_';
  };
  Store.prototype._k = function (k) { return this.ns + k; };
  Store.prototype.get = function (k, def) {
    try {
      var raw = localStorage.getItem(this._k(k));
      return raw == null ? def : JSON.parse(raw);
    } catch (e) { return def; }
  };
  Store.prototype.set = function (k, v) {
    try { localStorage.setItem(this._k(k), JSON.stringify(v)); return true; }
    catch (e) { return false; }
  };
  Store.prototype.del = function (k) {
    try { localStorage.removeItem(this._k(k)); } catch (e) {}
  };

  /* ---------- Bus:事件总线(积木间唯一通信通道) ---------- */
  var Bus = function () { this._map = {}; };
  Bus.prototype.on = function (ev, fn) {
    (this._map[ev] = this._map[ev] || []).push(fn);
    return this;
  };
  Bus.prototype.off = function (ev, fn) {
    if (!fn) { delete this._map[ev]; return this; }
    var list = this._map[ev];
    if (list) this._map[ev] = list.filter(function (f) { return f !== fn; });
    return this;
  };
  Bus.prototype.emit = function (ev, data) {
    var list = this._map[ev];
    if (!list) return this;
    /* 拷贝一份,避免监听器内部增删影响本次派发 */
    list.slice().forEach(function (fn) {
      try { fn(data); } catch (e) { console.error('[zk] event', ev, e); }
    });
    return this;
  };

  /* ---------- Scheduler:行为调度(判断+执行,不做离线补算) ----------
   * engine.tick() 由应用每分钟调用一次;
   * scheduleDaily(key, opts): 每天在随机时刻确定性触发 n 次,统一走 handleDaily。
   * opts: { min, max, windowStart=7, windowEnd=23, handler(items) }
   */
  var Scheduler = function (store, bus) {
    this.store = store;
    this.bus = bus;
    this.jobs = [];
    this._timer = null;
  };
  Scheduler.prototype.scheduleDaily = function (key, opts) {
    this.jobs.push({
      key: key,
      opts: opts,
      usedKey: 'zk_sched_' + key
    });
  };
  /* 每分钟心跳 */
  Scheduler.prototype.tick = function () {
    var self = this;
    var today = fmtDate(new Date());
    var minute = new Date().getHours() * 60 + new Date().getMinutes();
    this.jobs.forEach(function (job) {
      var used = self.store.get(job.usedKey, {});
      var day = used.day;
      /* 全新一天:按种子生成今日触发时间点 */
      if (day !== today) {
        day = today;
        used = { day: today, times: [] };
        var sr = seedRandom(job.key);
        var n = sr.randInt(job.opts.min, job.opts.max);
        var ws = job.opts.windowStart != null ? job.opts.windowStart : 7;
        var we = job.opts.windowEnd != null ? job.opts.windowEnd : 23;
        var minutes = [];
        for (var i = 0; i < n; i++) minutes.push(sr.randInt(ws * 60, we * 60 - 1));
        minutes.sort(function (a, b) { return a - b; });
        used.times = minutes;
        self.store.set(job.usedKey, used);
      }
      /* 到点且未触发过,触发一次 */
      used.times.forEach(function (t, i) {
        if (t === minute && used.fired !== t) {
          used.fired = t;
          self.store.set(job.usedKey, used);
          try { job.opts.handler(i, used.times.length); } catch (e) { console.error('[zk] daily job', job.key, e); }
        }
      });
    });
    this.bus.emit('sched:tick');
  };
  Scheduler.prototype.start = function (tickMs) {
    var self = this;
    if (this._timer) return;
    this.tick();
    this._timer = setInterval(function () { self.tick(); }, tickMs || 60000);
    return this;
  };

  /* ---------- 应用上下文工厂 ---------- */
  /* 角色/会话模型:
   *   opts.partners: [{id,name,avatar,motto,cardPool?}]  1v1 伙伴,可多个
   *   opts.groups:   [{id,name,avatar,members:[{id,name,avatar}],cardPool?}]  群聊
   *   ctx.cur(): 当前会话对象,统一形状 {type:'p'|'g', id,name,avatar,motto,members?,cardPool?}
   *   ctx.activate(id): 切换会话,广播 'session:switch' {id}
   * 兼容: opts.partner 仍可用(=单伙伴快捷方式);ctx.partner 指向第一个伙伴(deprecated)
   */
  var createApp = function (opts) {
    opts = opts || {};
    var store = new Store('zk_');
    var bus = new Bus();
    var sched = new Scheduler(store, bus);
    var partners;
    var groups;
    var dynamic;
    var resolveMembers = function (ids) {
      return [].concat(ids || []).map(function (id) {
        for (var i = 0; i < partners.length; i++) {
          if (partners[i].id === id) return { id: id, name: partners[i].name, avatar: partners[i].avatar };
        }
        return null;
      }).filter(Boolean);
    };
    if ((opts.partners && opts.partners.length) || opts.partner) {
      partners = [].concat(opts.partners || []).map(function (p, i) {
        return { type: 'p', id: p.id || ('p' + (i + 1)), name: p.name || ('伙伴' + (i + 1)),
          avatar: p.avatar || '\u{1F90D}', motto: p.motto || '', cardPool: p.cardPool };
      });
      if (opts.partner && !partners.length) {
        partners.push({ type: 'p', id: 'p1', name: opts.partner.name || 'TA', avatar: opts.partner.avatar || '\u{1F90D}',
          motto: opts.partner.motto || '', cardPool: opts.partner.cardPool });
      }
      groups = [].concat(opts.groups || []).map(function (g, i) {
        return { type: 'g', id: g.id || ('g' + (i + 1)), name: g.name || ('群聊' + (i + 1)),
          avatar: g.avatar || '\u{1F465}', motto: g.motto || (g.members || []).length + ' 人',
          members: g.members || [], cardPool: g.cardPool };
      });
      dynamic = false;
    } else {
      /* 动态管理模式:联系人/群组存 localStorage,可在页面里增删改 */
      var fromStore = function (key, def) {
        var d = store.get(key, null);
        if (!d || !Array.isArray(d)) { d = def; store.set(key, d); }
        return d;
      };
      partners = fromStore('contacts', [
        { id: 'p1', name: '梦角', avatar: '\u{1FAB3}', motto: '字有尽 言无穷' },
        { id: 'p2', name: '星落', avatar: '\u2728', motto: '今晚月色真美' }
      ]).map(function (p, i) {
        return { type: 'p', id: p.id || ('p' + (i + 1)), name: p.name || ('伙伴' + (i + 1)),
          avatar: p.avatar || '\u{1F90D}', motto: p.motto || '', cardPool: p.cardPool };
      });
      groups = fromStore('groups', [
        { id: 'g1', name: '三人群', avatar: '\u{1F465}', memberIds: ['p1', 'p2'] }
      ]).map(function (g, i) {
        return { type: 'g', id: g.id || ('g' + (i + 1)), name: g.name || ('群聊' + (i + 1)),
          avatar: g.avatar || '\u{1F465}', motto: g.motto || '', memberIds: g.memberIds || [], members: [] };
      });
      groups.forEach(function (g) {
        g.members = resolveMembers(g.memberIds);
        if (!g.motto) g.motto = g.members.length ? g.members.length + ' 人' : '空群';
      });
      dynamic = true;
    }
    var activeId = partners[0] ? partners[0].id : (groups[0] ? groups[0].id : null);
    var cur = function () {
      var all = partners.concat(groups);
      for (var i = 0; i < all.length; i++) if (all[i].id === activeId) return all[i];
      return all[0] || null;
    };
    var ctx = {
      store: store,
      bus: bus,
      sched: sched,
      partner: partners[0] || null, /* deprecated,新积木用 cur() */
      partners: partners,
      groups: groups,
      cardPool: opts.cardPool || [], /* 全局兜底字卡池(文本数组) */
      me: opts.me || { name: '我', avatar: '\u{1F9D0}' },
      toast: opts.toast || function (msg) { console.log('[toast]', msg); },
      activeId: activeId,
      cur: cur,
      activate: function (id) {
        var all = partners.concat(groups);
        for (var i = 0; i < all.length; i++) {
          if (all[i].id === id) {
            activeId = id;
            ctx.activeId = id;
            ctx.bus.emit('session:switch', { id: id });
            return true;
          }
        }
        return false;
      },
      /* 主内容容器:聊天页占用的根元素 */
      chatHost: null,
      chat: null, /* 由 chat 积木挂载时填充 */
      features: []
    };
    /* ---------- 动态联系人/群组管理 API ---------- */
    var persist = function () {
      if (!dynamic) return;
      store.set('contacts', partners.map(function (p) {
        return { id: p.id, name: p.name, avatar: p.avatar, motto: p.motto, cardPool: p.cardPool };
      }));
      store.set('groups', groups.map(function (g) {
        return { id: g.id, name: g.name, avatar: g.avatar, motto: g.motto,
          memberIds: g.memberIds || g.members.map(function (m) { return m.id; }) };
      }));
    };
    var uid = function (pre) {
      return pre + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
    };
    var emitChanged = function () { ctx.bus.emit('partners:changed', {}); };
    var findP = function (id) { for (var i = 0; i < partners.length; i++) if (partners[i].id === id) return partners[i]; return null; };
    var findG = function (id) { for (var i = 0; i < groups.length; i++) if (groups[i].id === id) return groups[i]; return null; };
    var firstId = function () { return partners[0] ? partners[0].id : (groups[0] ? groups[0].id : null); };
    ctx.partnerList = function () {
      return partners.map(function (p) {
        return { id: p.id, name: p.name, avatar: p.avatar, motto: p.motto, cardPool: p.cardPool };
      });
    };
    ctx.groupList = function () {
      return groups.map(function (g) {
        return { id: g.id, name: g.name, avatar: g.avatar, motto: g.motto,
          members: g.members.map(function (m) { return { id: m.id, name: m.name, avatar: m.avatar }; }) };
      });
    };
    ctx.addPartner = function (p) {
      p = p || {};
      var np = { type: 'p', id: p.id || uid('p'), name: p.name || '新伙伴',
        avatar: p.avatar || '\u{1F90D}', motto: p.motto || '', cardPool: p.cardPool };
      partners.push(np);
      persist(); emitChanged();
      return np.id;
    };
    ctx.updatePartner = function (id, patch) {
      var p = findP(id);
      if (!p) return false;
      patch = patch || {};
      if (patch.name !== undefined) p.name = patch.name;
      if (patch.avatar !== undefined) p.avatar = patch.avatar;
      if (patch.motto !== undefined) p.motto = patch.motto;
      if (patch.cardPool !== undefined) p.cardPool = patch.cardPool;
      if (patch.name !== undefined) groups.forEach(function (g) {
        g.members.forEach(function (m) { if (m.id === id) m.name = p.name; });
      });
      persist(); emitChanged();
      return true;
    };
    ctx.removePartner = function (id) {
      var i = 0;
      while (i < partners.length && partners[i].id !== id) i++;
      if (i >= partners.length) return false;
      partners.splice(i, 1);
      groups.forEach(function (g) {
        g.members = g.members.filter(function (m) { return m.id !== id; });
        g.memberIds = g.members.map(function (m) { return m.id; });
        if (!g.memberIds.length) g.motto = '空群';
      });
      if (activeId === id) { var f = firstId(); if (f) ctx.activate(f); else { activeId = null; ctx.activeId = null; } }
      persist(); emitChanged();
      return true;
    };
    ctx.addGroup = function (g) {
      g = g || {};
      var ng = { type: 'g', id: g.id || uid('g'), name: g.name || '新群',
        avatar: g.avatar || '\u{1F465}', motto: '', memberIds: g.memberIds || [], members: [] };
      ng.members = resolveMembers(ng.memberIds);
      ng.motto = ng.members.length ? ng.members.length + ' 人' : '空群';
      groups.push(ng);
      persist(); emitChanged();
      return ng.id;
    };
    ctx.updateGroup = function (id, patch) {
      var g = findG(id);
      if (!g) return false;
      patch = patch || {};
      if (patch.name !== undefined) g.name = patch.name;
      if (patch.avatar !== undefined) g.avatar = patch.avatar;
      if (patch.memberIds !== undefined) {
        g.memberIds = [].concat(patch.memberIds);
        g.members = resolveMembers(g.memberIds);
        g.motto = g.members.length ? g.members.length + ' 人' : '空群';
      }
      if (patch.motto !== undefined) g.motto = patch.motto;
      persist(); emitChanged();
      return true;
    };
    ctx.removeGroup = function (id) {
      var i = 0;
      while (i < groups.length && groups[i].id !== id) i++;
      if (i >= groups.length) return false;
      groups.splice(i, 1);
      if (activeId === id) { var f = firstId(); if (f) ctx.activate(f); }
      persist(); emitChanged();
      return true;
    };

    ctx.use = function (feature) {
      ctx.features.push(feature);
      if (feature.onConfig) feature.onConfig(ctx);
      return ctx;
    };
    ctx.mount = function (tickMs) {
      ctx.features.forEach(function (f) { if (f.mount) f.mount(ctx); });
      sched.start(tickMs);
      return ctx;
    };
    return ctx;
  };

  global.ZikaKit = {
    uid: uid, pad: pad, fmtDate: fmtDate, fmtTime: fmtTime, fmtDateTime: fmtDateTime,
    rand: rand, randInt: randInt, pick: pick, now: now, esc: esc,
    seedRandom: seedRandom, Store: Store, Bus: Bus, Scheduler: Scheduler,
    createApp: createApp
  };
})(window);