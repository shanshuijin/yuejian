/*
 * zika-kit / idb-store.js
 * 存档层:IndexedDB 主存储 + localStorage 兜底。
 *
 * 为什么换掉 localStorage:存档里会塞头像/聊天背景的 data URL,localStorage 只有 ~5MB,
 * 几张图就顶满;IndexedDB 配额通常是它的几十倍。
 *
 * 对上层保持同步接口:ZikaKit.Store 的 get/set 立即返回,写盘走合并队列。
 * 启动必须 await ZikaKitIDB.boot();在它 resolve 之前任何 Store 读取都返回默认值,
 * 也不允许落盘(否则会用播种默认值盖掉真实存档)。
 *
 * 契约:
 *   ZikaKitIDB.boot()        Promise<{mode:'idb'|'ls', migrated, saved}>
 *   ZikaKitIDB.mode()        'idb' | 'ls'
 *   ZikaKitIDB.saveNow()     Promise<boolean>   把队列写完
 *   ZikaKitIDB.getRaw(key)   同步读原始键(media: 等非 Store 键)
 *   ZikaKitIDB.setRaw(key,v) 同步写内存 + 排队落盘
 *   ZikaKitIDB.delRaw(key)
 *   ZikaKitIDB.keys(prefix)  同步列出内存里的键
 *   ZikaKitIDB.snapshot()    同步整份内存快照(导出/验收用)
 *   ZikaKitIDB.estimate()    Promise
 *   ZikaKitIDB.reset()       Promise  删库(必须重新载入页面)
 */
(function (global) {
  'use strict';
  var Z = global.ZikaKit;

  var DB = 'yuejian-db';
  var STORE = 'kv';
  var VERSION = 1;

  var mem = Object.create(null);       /* 键 -> 值(整份存档在内存里) */
  var ops = Object.create(null);       /* 键 -> 'put' | 'del',待落盘 */
  var mode = 'ls';                     /* 启动前按兜底算 */
  var dbp = null;
  var bootPromise = null;
  var hydrated = false;
  var chain = Promise.resolve();
  var saveTimer = null;
  var dirtyCount = 0;
  var lastError = null;

  var LS = {
    get: Z.Store.prototype.get,
    set: Z.Store.prototype.set,
    del: Z.Store.prototype.del
  };

  function openDB() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      var req;
      try { req = indexedDB.open(DB, VERSION); }
      catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('indexedDB open failed')); };
      req.onblocked = function () { reject(new Error('indexedDB blocked')); };
    });
    dbp.catch(function () { dbp = null; });
    return dbp;
  }

  function dumpAll() {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try { tx = db.transaction(STORE, 'readonly'); }
        catch (e) { reject(e); return; }
        var st = tx.objectStore(STORE);
        var keysReq = st.getAllKeys();
        var valsReq = st.getAll();
        tx.oncomplete = function () {
          var keys = keysReq.result || [];
          var vals = valsReq.result || [];
          var out = Object.create(null);
          for (var i = 0; i < keys.length; i++) out[keys[i]] = vals[i];
          resolve(out);
        };
        tx.onerror = function () { reject(tx.error || new Error('read failed')); };
        tx.onabort = function () { reject(tx.error || new Error('read aborted')); };
      });
    });
  }

  function clone(v) {
    if (v == null || typeof v !== 'object') return v;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }

  function collectLegacy() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || (k.indexOf('zk_') !== 0 && k.indexOf('media:') !== 0)) continue;
        var raw = localStorage.getItem(k);
        if (raw == null) continue;
        var val;
        try { val = JSON.parse(raw); } catch (e) { continue; }
        out.push({ k: k, val: val });
      }
    } catch (e) { /* 隐私模式等:没有老档可迁 */ }
    return out;
  }

  function doFlush() {
    if (mode !== 'idb') { ops = Object.create(null); return Promise.resolve(false); }
    var keys = Object.keys(ops);
    if (!keys.length) return Promise.resolve(true);
    var batch = {};
    keys.forEach(function (k) { batch[k] = ops[k]; delete ops[k]; });
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try { tx = db.transaction(STORE, 'readwrite'); }
        catch (e) { reject(e); return; }
        var st = tx.objectStore(STORE);
        Object.keys(batch).forEach(function (k) {
          if (batch[k] === 'del') st.delete(k);
          else st.put(mem[k], k);
        });
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('write failed')); };
        tx.onabort = function () { reject(tx.error || new Error('write aborted')); };
      });
    }).catch(function (e) {
      lastError = e;
      Object.keys(batch).forEach(function (k) { if (!ops[k]) ops[k] = batch[k]; });
      console.warn('[store] 落盘失败,已留在队列里', e);
      return false;
    }).then(function (ok) {
      if (ok) lastError = null;
      return ok;
    });
  }

  function flush() {
    if (mode === 'ls') return Promise.resolve(lastError == null);
    chain = chain.then(doFlush, doFlush);
    return chain;
  }

  function schedule() {
    if (!hydrated) return;              /* hydrate 之前不许落盘 */
    dirtyCount++;
    if (saveTimer) return;
    saveTimer = setTimeout(function () {
      saveTimer = null;
      dirtyCount = 0;
      flush();
    }, 70);
  }

  /* ---------- 给上层用的同步接口 ---------- */
  function getRaw(key) {
    return key in mem ? mem[key] : undefined;
  }
  function setRaw(key, value) {
    mem[key] = value;
    if (mode === 'ls') {
      /* 兜底模式(file:// 下 IDB 不可用时):图片键直接进 localStorage */
      try { localStorage.setItem(key, JSON.stringify(value)); lastError = null; return true; }
      catch (e) { lastError = e; return false; }
    }
    ops[key] = 'put';
    schedule();
    return true;
  }
  function delRaw(key) {
    delete mem[key];
    if (mode === 'ls') {
      try { localStorage.removeItem(key); lastError = null; return true; }
      catch (e) { lastError = e; return false; }
    }
    ops[key] = 'del';
    schedule();
    return true;
  }
  function keys(prefix) {
    var out = [];
    Object.keys(mem).forEach(function (k) {
      if (!prefix || k.indexOf(prefix) === 0) out.push(k);
    });
    return out;
  }
  function snapshot() { return clone(mem); }

  function estimate() {
    try {
      if (navigator.storage && navigator.storage.estimate) return navigator.storage.estimate();
    } catch (e) {}
    return Promise.resolve(null);
  }

  function reset() {
    return new Promise(function (resolve) {
      try {
        if (dbp) dbp.then(function (db) { try { db.close(); } catch (e) {} });
        var req = indexedDB.deleteDatabase(DB);
        req.onsuccess = function () { resolve(true); };
        req.onerror = function () { resolve(false); };
        req.onblocked = function () { resolve(false); };
        dbp = null;
      } catch (e) { resolve(false); }
    });
  }

  /* ---------- 启动:读盘 -> 迁移老 localStorage -> 放行 ---------- */
  function boot() {
    if (bootPromise) return bootPromise;
    bootPromise = openDB().then(dumpAll).then(function (data) {
      mem = data;
      var legacy = collectLegacy();
      legacy.forEach(function (item) {
        if (!(item.k in mem)) {
          mem[item.k] = item.val;
          ops[item.k] = 'put';
        }
      });
      mode = 'idb';
      return flush().then(function (ok) {
        hydrated = true;
        if (ok) {
          legacy.forEach(function (item) {
            try { localStorage.removeItem(item.k); } catch (e) {}
          });
        }
        return { mode: 'idb', migrated: legacy.length, saved: ok };
      });
    }).catch(function (e) {
      console.warn('[store] IndexedDB 不可用,回退 localStorage', e);
      mode = 'ls';
      hydrated = true;
      /* 兜底模式下把图片键读回内存,刷新后头像/背景仍在 */
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (!k || k.indexOf('media:') !== 0) continue;
          try { mem[k] = JSON.parse(localStorage.getItem(k)); } catch (e2) {}
        }
      } catch (e3) {}
      return { mode: 'ls', error: String((e && e.message) || e || 'unavailable') };
    });
    return bootPromise;
  }

  /* ---------- 覆盖 ZikaKit.Store(同步读内存,写内存 + 队列) ---------- */
  Z.Store.prototype.get = function (k, def) {
    if (mode === 'ls') return LS.get.call(this, k, def);
    if (!hydrated) return def;
    var key = this._k(k);
    return key in mem ? clone(mem[key]) : def;
  };
  Z.Store.prototype.set = function (k, v) {
    if (mode === 'ls') return LS.set.call(this, k, v);
    var key = this._k(k);
    mem[key] = clone(v);
    ops[key] = 'put';
    schedule();
    return true;
  };
  Z.Store.prototype.del = function (k) {
    if (mode === 'ls') return LS.del.call(this, k);
    var key = this._k(k);
    delete mem[key];
    ops[key] = 'del';
    schedule();
  };

  /* 离开页面尽量把队列送出去(IDB 事务在 pagehide 里仍可能完成) */
  global.addEventListener('pagehide', function () { if (mode === 'idb') flush(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && mode === 'idb') flush();
  });

  global.ZikaKitIDB = {
    boot: boot,
    ready: function () { return bootPromise; },
    mode: function () { return mode; },
    hydrated: function () { return hydrated; },
    saveNow: function () { return flush(); },
    dirty: function () { return Object.keys(ops).length; },
    lastError: function () { return lastError; },
    getRaw: getRaw,
    setRaw: setRaw,
    delRaw: delRaw,
    keys: keys,
    snapshot: snapshot,
    estimate: estimate,
    reset: reset,
    DB: DB,
    STORE: STORE
  };
})(window);
