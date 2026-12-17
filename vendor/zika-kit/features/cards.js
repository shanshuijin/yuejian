/*
 * zika-kit / features/cards.js
 * 字卡库数据层:卡片增删改、一级分组、拍一拍动作池、查重、milk 兼容导入导出。
 *
 * 这一层只碰数据,不画界面(壳的 Library 直接调这些方法)。
 *
 * 分组约定:
 *   - 普通分组 id 随机;未分组用 group:'' 表示(不另建"未分组"组)。
 *   - 保留分组 '__poke'(special:'poke') 是拍一拍动作池的入口,不可删除;
 *     池里的句子存在独立键 'pokes',不混进聊天抽卡的卡片池。
 *
 * 删分组两条路(照客单29 第41单口径):
 *   removeGroup(id, 'move')   默认 —— 组内卡片移进未分组,不丢
 *   removeGroup(id, 'delete') 显式选择 —— 分组和组内卡片一起删
 * 默认必须是 move,不许把删除改成默认。
 */
(function (global) {
  'use strict';
  var Z = global.ZikaKit;

  var POKE_ID = '__poke';
  var POKE_NAME = '拍一拍';

  var createCards = function () {
    var ctx = null;

    function normalizeCard(c) {
      if (!c || typeof c !== 'object') return null;
      var text = String(c.text == null ? '' : c.text).trim();
      if (!text) return null;
      return {
        id: String(c.id || Z.uid()),
        text: text,
        group: String(c.group || ''),
        ts: Number(c.ts) || Z.now()
      };
    }

    function load() {
      var d = ctx.store.get('cards', null);
      var changed = false;
      if (!d || typeof d !== 'object') { d = { groups: [], cards: [] }; changed = true; }
      if (!Array.isArray(d.groups)) { d.groups = []; changed = true; }
      if (!Array.isArray(d.cards)) { d.cards = []; changed = true; }
      var seen = {};
      d.groups = d.groups.filter(function (g) {
        if (!g || typeof g !== 'object') return false;
        if (!g.id || !g.name) return false;
        if (seen[g.id]) return false;
        seen[g.id] = true;
        return true;
      }).map(function (g) {
        var o = { id: String(g.id), name: String(g.name) };
        if (g.special) o.special = String(g.special);
        return o;
      });
      var cards = [];
      d.cards.forEach(function (c) {
        var n = normalizeCard(c);
        if (n) cards.push(n);
        if (!n || n.text !== c.text || n.group !== (c.group || '')) changed = true;
      });
      d.cards = cards;
      var hasPoke = d.groups.some(function (g) { return g.id === POKE_ID || g.special === 'poke'; });
      if (!hasPoke) {
        d.groups.push({ id: POKE_ID, name: POKE_NAME, special: 'poke' });
        changed = true;
      }
      /* 兜底:拍一拍分组永远是 special */
      d.groups.forEach(function (g) { if (g.id === POKE_ID) g.special = 'poke'; });
      if (changed) ctx.store.set('cards', d);
      return d;
    }
    function save(d) { ctx.store.set('cards', d); }

    function groupOf(d, gid) {
      for (var i = 0; i < d.groups.length; i++) if (d.groups[i].id === gid) return d.groups[i];
      return null;
    }

    /* ---------- 拍一拍动作池 ---------- */
    function pokes() {
      var p = ctx.store.get('pokes', []);
      if (!Array.isArray(p)) p = [];
      return p.filter(function (x) { return typeof x === 'string' && x.trim(); }).map(function (x) { return x.trim(); });
    }
    function savePokes(list) { ctx.store.set('pokes', list); }
    function addPoke(text) {
      var s = String(text || '').trim();
      if (!s) return false;
      var p = pokes();
      if (p.indexOf(s) >= 0) return false;
      p.push(s);
      savePokes(p);
      return true;
    }
    function updatePoke(i, text) {
      var s = String(text || '').trim();
      var p = pokes();
      if (!s || i < 0 || i >= p.length) return false;
      if (p.indexOf(s) >= 0 && p[i] !== s) return false;
      p[i] = s;
      savePokes(p);
      return true;
    }
    function removePoke(i) {
      var p = pokes();
      if (i < 0 || i >= p.length) return false;
      p.splice(i, 1);
      savePokes(p);
      return true;
    }

    /* ---------- 卡片 ---------- */
    function cards(opts) {
      opts = opts || {};
      var d = load();
      var list = d.cards.slice();
      if (opts.group != null) list = list.filter(function (c) { return c.group === opts.group; });
      return list;
    }
    function add(text, gid) {
      text = String(text || '').trim();
      if (!text) return null;
      var d = load();
      if (d.cards.some(function (c) { return c.text === text; })) return null;
      var g = gid ? groupOf(d, gid) : null;
      if (g && g.special === 'poke') return null;
      var c = { id: Z.uid(), text: text, group: g ? g.id : '', ts: Z.now() };
      d.cards.push(c);
      save(d);
      return c;
    }
    function addMany(texts, gid) {
      var d = load();
      var seen = {};
      d.cards.forEach(function (c) { seen[c.text] = true; });
      var g = gid ? groupOf(d, gid) : null;
      if (g && g.special === 'poke') g = null;
      var added = 0;
      (texts || []).forEach(function (t) {
        var s = String(t == null ? '' : t).trim();
        if (!s || seen[s]) return;
        seen[s] = true;
        d.cards.push({ id: Z.uid(), text: s, group: g ? g.id : '', ts: Z.now() });
        added++;
      });
      if (added) save(d);
      return added;
    }
    function update(id, text, gid) {
      var d = load();
      var c = null;
      for (var i = 0; i < d.cards.length; i++) if (d.cards[i].id === id) { c = d.cards[i]; break; }
      if (!c) return false;
      var s = String(text || '').trim();
      if (!s) return false;
      if (d.cards.some(function (x) { return x.id !== id && x.text === s; })) return false;
      var g = gid ? groupOf(d, gid) : null;
      if (g && g.special === 'poke') g = null;
      c.text = s;
      c.group = g ? g.id : '';
      c.ts = Z.now();
      save(d);
      return true;
    }
    function remove(id) {
      var d = load();
      var before = d.cards.length;
      d.cards = d.cards.filter(function (c) { return c.id !== id; });
      if (d.cards.length === before) return false;
      save(d);
      return true;
    }
    function moveCard(id, gid) {
      var d = load();
      var c = null;
      for (var i = 0; i < d.cards.length; i++) if (d.cards[i].id === id) { c = d.cards[i]; break; }
      if (!c) return false;
      var g = gid ? groupOf(d, gid) : null;
      if (g && g.special === 'poke') return false;
      c.group = g ? g.id : '';
      save(d);
      return true;
    }

    /* ---------- 分组 ---------- */
    function groups() { return load().groups.slice(); }
    function addGroup(name) {
      name = String(name || '').trim();
      if (!name) return null;
      var d = load();
      if (d.groups.some(function (g) { return g.name === name; })) return null;
      var g = { id: Z.uid(), name: name };
      d.groups.push(g);
      save(d);
      return g;
    }
    function renameGroup(id, name) {
      name = String(name || '').trim();
      if (!name) return false;
      var d = load();
      var g = groupOf(d, id);
      if (!g || g.special === 'poke') return false;
      if (d.groups.some(function (x) { return x.id !== id && x.name === name; })) return false;
      g.name = name;
      save(d);
      return true;
    }
    /* mode: 'move'(默认,放进未分组) | 'delete'(连卡一起删) */
    function removeGroup(id, mode) {
      var d = load();
      var g = groupOf(d, id);
      if (!g || g.special === 'poke' || id === POKE_ID) return { ok: false, reason: 'special' };
      var inside = d.cards.filter(function (c) { return c.group === id; });
      if (mode === 'delete') {
        d.cards = d.cards.filter(function (c) { return c.group !== id; });
      } else {
        d.cards.forEach(function (c) { if (c.group === id) c.group = ''; });
      }
      d.groups = d.groups.filter(function (x) { return x.id !== id; });
      save(d);
      return { ok: true, mode: mode === 'delete' ? 'delete' : 'move', cards: inside.length };
    }

    /* ---------- 查重 ---------- */
    function findDuplicates() {
      var d = load();
      var map = {};
      var order = [];
      d.cards.forEach(function (c) {
        var k = c.text.trim();
        if (!map[k]) { map[k] = []; order.push(k); }
        map[k].push(c);
      });
      return order.map(function (k) { return [k, map[k]]; }).filter(function (g) { return g[1].length > 1; });
    }
    function mergeDuplicates() {
      var d = load();
      var keep = {};
      var dupTexts = {};
      findDuplicates().forEach(function (g) {
        keep[g[1][0].id] = true;
        dupTexts[g[0]] = true;
      });
      var before = d.cards.length;
      d.cards = d.cards.filter(function (c) {
        var k = c.text.trim();
        return !dupTexts[k] || keep[c.id];
      });
      save(d);
      return before - d.cards.length;
    }

    /* ---------- milk 兼容导出 ---------- */
    function exportText() {
      var d = load();
      var pokeGroupIds = {};
      d.groups.forEach(function (g) { if (g.special === 'poke') pokeGroupIds[g.id] = true; });
      var normal = d.cards.filter(function (c) { return !pokeGroupIds[c.group]; });
      var data = {
        app: '月笺',
        version: 2,
        exportDate: new Date().toISOString(),
        modules: ['replies', 'groups', 'pokes'],
        customReplies: normal.map(function (c) { return c.text; }),
        customReplyGroups: d.groups.filter(function (g) { return !g.special; }).map(function (g) {
          return {
            name: g.name,
            items: normal.filter(function (c) { return c.group === g.id; }).map(function (c) { return c.text; })
          };
        }),
        customPokeActions: pokes()
      };
      return JSON.stringify(data, null, 2);
    }

    function parseFlexible(text) {
      text = String(text || '').replace(/^\uFEFF/, '');
      try { return JSON.parse(text); } catch (e) {}
      var repaired = text.replace(/,\s*([}\]])/g, '$1');
      try { return JSON.parse(repaired); } catch (e2) {}
      var repaired2 = repaired.replace(/("(?:[^"\\]|\\.)*")\s*\n(\s*")/g, '$1,\n$2');
      try { return JSON.parse(repaired2); } catch (e3) {}
      throw new Error('bad json');
    }
    function toText(x) {
      if (x == null) return '';
      if (typeof x === 'string') return x;
      if (typeof x === 'object') return x.text || x.content || x.value || '';
      return String(x);
    }

    function importText(text, mode) {
      var data = parseFlexible(text);
      if (!data || typeof data !== 'object') throw new Error('bad file');
      if (Array.isArray(data)) data = { customReplies: data };
      var d = load();
      if (mode === 'overwrite') {
        d.groups = d.groups.filter(function (g) { return g.special === 'poke'; });
        d.cards = [];
        savePokes([]);
      }
      var out = { cards: 0, groups: 0, pokes: 0 };
      var seen = {};
      d.cards.forEach(function (c) { seen[c.text] = true; });
      var groupId = {};
      d.groups.forEach(function (g) { groupId[g.name] = g.id; });
      var groupItems = {};
      if (Array.isArray(data.customReplyGroups)) {
        data.customReplyGroups.forEach(function (g) {
          if (!g || typeof g !== 'object' || !g.name) return;
          var name = String(g.name).trim();
          if (!name || name === POKE_NAME) return;
          var id = groupId[name];
          if (!id) {
            id = Z.uid();
            groupId[name] = id;
            d.groups.push({ id: id, name: name });
            out.groups++;
          }
          groupItems[id] = (Array.isArray(g.items) ? g.items : []).map(toText);
        });
      }
      function push(t, gid) {
        var s = String(t == null ? '' : t).trim();
        if (!s || seen[s]) return;
        seen[s] = true;
        d.cards.push({ id: Z.uid(), text: s, group: gid || '', ts: Z.now() });
        out.cards++;
      }
      if (Array.isArray(data.customReplies)) data.customReplies.forEach(function (x) { push(toText(x), ''); });
      Object.keys(groupItems).forEach(function (gid) {
        groupItems[gid].forEach(function (t) {
          var s = String(t || '').trim();
          if (!s) return;
          if (seen[s]) {
            for (var i = 0; i < d.cards.length; i++) {
              if (d.cards[i].text === s) { if (!d.cards[i].group) d.cards[i].group = gid; break; }
            }
            return;
          }
          push(s, gid);
        });
      });
      save(d);
      var pokeIn = data.customPokeActions || data.pokes || data.customPokeGroups;
      if (Array.isArray(pokeIn)) {
        var list = pokes();
        pokeIn.forEach(function (x) {
          var s = String(toText(x) == null ? '' : toText(x)).trim();
          if (!s || list.indexOf(s) >= 0) return;
          list.push(s);
          out.pokes++;
        });
        savePokes(list);
      }
      return out;
    }

    function stats() {
      var d = load();
      return { cards: d.cards.length, groups: d.groups.filter(function (g) { return !g.special; }).length, pokes: pokes().length };
    }

    return {
      id: 'cards',
      label: '字卡库',
      icon: '',
      mount: function (appCtx) { ctx = appCtx; load(); return this; },
      unmount: function () {},
      refresh: function () { load(); },
      POKE_ID: POKE_ID,
      cards: cards,
      groups: groups,
      pokes: pokes,
      add: add,
      addMany: addMany,
      update: update,
      remove: remove,
      moveCard: moveCard,
      addGroup: addGroup,
      renameGroup: renameGroup,
      removeGroup: removeGroup,
      addPoke: addPoke,
      updatePoke: updatePoke,
      removePoke: removePoke,
      findDuplicates: findDuplicates,
      mergeDuplicates: mergeDuplicates,
      exportText: exportText,
      importText: importText,
      stats: stats
    };
  };

  global.ZikaKitCards = createCards;
})(window);
