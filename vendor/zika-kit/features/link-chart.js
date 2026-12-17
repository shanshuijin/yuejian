/*
 * zika-kit / features/link-chart.js
 * 链接测试的「同频曲线」:纯逻辑 + SVG 字符串,不碰 DOM。
 * 口径照 reuse-hub sources/47_link-chart.js(客单40 link-core/link.js 的同频曲线),
 * 颜色改由 styles.css 的 .lk-* 类决定,不写死源站的米色/玫红。
 *
 * 周 = 最近 7 个自然日,每天有测试就取当天平均一个点
 * 日 = 今天每一次测试各一个点
 */
(function (root) {
  'use strict';

  var RANGES = [['week', '周'], ['day', '日']];

  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function clampPct(v) { return Math.max(0, Math.min(100, Math.round(num(v, 0)))); }
  function dayKeyOf(ts) {
    var d = new Date(num(ts, 0));
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function hmOf(ts) {
    var d = new Date(num(ts, 0));
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function dateOf(ts) {
    var d = new Date(num(ts, 0));
    return (d.getMonth() + 1) + '/' + d.getDate();
  }
  function rangeStart(range, now) {
    var d = new Date(num(now, Date.now()));
    d.setHours(0, 0, 0, 0);
    if (range === 'day') return d.getTime();
    d.setDate(d.getDate() - 6);
    return d.getTime();
  }
  function filterRows(hist, range, now) {
    var from = rangeStart(range, now);
    var to = new Date(num(now, Date.now()));
    to.setHours(23, 59, 59, 999);
    return (Array.isArray(hist) ? hist : []).filter(function (r) {
      var ts = num(r && r.ts, 0);
      return ts >= from && ts <= to.getTime();
    });
  }
  function stats(hist, range, now) {
    var rows = filterRows(hist, range, now);
    var sum = 0, max = null;
    rows.forEach(function (r) {
      var p = clampPct(r && r.pct);
      sum += p;
      if (max === null || p > max) max = p;
    });
    return { count: rows.length, avg: rows.length ? Math.round(sum / rows.length) : null, max: max, rows: rows };
  }
  function points(hist, range, now) {
    var rows = filterRows(hist, range, now).slice().sort(function (a, b) { return num(a.ts, 0) - num(b.ts, 0); });
    if (!rows.length) return [];
    if (range === 'day') {
      return rows.map(function (r) {
        return { label: hmOf(r.ts), full: dateOf(r.ts) + ' ' + hmOf(r.ts), pct: clampPct(r.pct) };
      });
    }
    var order = [], byDay = {};
    rows.forEach(function (r) {
      var key = dayKeyOf(r.ts);
      if (!byDay[key]) {
        byDay[key] = { sum: 0, n: 0, ts: num(r.ts, 0) };
        order.push(key);
      }
      byDay[key].sum += clampPct(r.pct);
      byDay[key].n += 1;
      if (num(r.ts, 0) < byDay[key].ts) byDay[key].ts = num(r.ts, 0);
    });
    return order.map(function (key) {
      var b = byDay[key];
      return { label: dateOf(b.ts), full: dateOf(b.ts), pct: Math.round(b.sum / b.n) };
    });
  }
  function rangeText(range, s) {
    if (range === 'day') return s.count ? ('日视图 · 今天 ' + s.count + ' 次测试') : '日视图 · 等待今天的测试记录';
    return s.count ? ('周视图 · 近 7 天 ' + s.count + ' 次测试') : '周视图 · 等待每日记录';
  }
  function statText(s) {
    return {
      avg: s.avg === null ? '—' : String(s.avg),
      max: s.max === null ? '—' : String(s.max),
      count: String(s.count)
    };
  }
  function safe(s) { return String(s == null ? '' : s).replace(/[<>&"']/g, ''); }

  function svg(pts, label) {
    var grid = '<g class="lk-grid">' +
      '<path d="M27 16h265M27 47h265M27 78h265"/>' +
      '</g>' +
      '<g class="lk-axis">' +
      '<text x="0" y="19">100</text><text x="7" y="50">50</text><text x="13" y="81">0</text>' +
      '</g>';
    var list = Array.isArray(pts) ? pts : [];
    if (!list.length) {
      return '<svg viewBox="0 0 300 96" role="img" aria-label="' + safe(label) + '，暂无测试记录">' + grid + '</svg>';
    }
    var n = list.length;
    function px(i) { return n <= 1 ? 159.5 : 27 + i * (265 / (n - 1)); }
    function py(pct) { return 16 + (100 - pct) * 0.62; }
    var coords = list.map(function (p, i) { return px(i) + ' ' + py(p.pct).toFixed(2); });
    var area = n > 1
      ? '<path class="lk-curve-area" d="M' + px(0).toFixed(2) + ' 78 L' + coords.join(' L') + ' L' + px(n - 1).toFixed(2) + ' 78 Z"/>'
      : '';
    var dots = list.map(function (p, i) {
      var r = n > 12 ? 1.7 : 2.5;
      return '<circle class="lk-dot" cx="' + px(i).toFixed(2) + '" cy="' + py(p.pct).toFixed(2) + '" r="' + r + '">' +
        '<title>' + safe(p.full || p.label) + ' · ' + p.pct + ' 分</title></circle>';
    }).join('');
    var ticks = list.map(function (p, i) {
      if (n > 8 && i % 2 && i !== n - 1) return '';
      return '<text x="' + px(i).toFixed(2) + '" y="93" text-anchor="middle">' + safe(p.label) + '</text>';
    }).join('');
    return '<svg viewBox="0 0 300 96" role="img" aria-label="' + safe(label) + '，共 ' + n + ' 个点">' +
      grid + area +
      '<polyline class="lk-curve" points="' + coords.join(' ') + '"/>' +
      dots +
      '<g class="lk-axis lk-ticks">' + ticks + '</g>' +
      '</svg>';
  }

  var api = {
    RANGES: RANGES,
    filterRows: filterRows,
    stats: stats,
    points: points,
    rangeText: rangeText,
    statText: statText,
    svg: svg
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ZikaKitLinkChart = api;
})(typeof window !== 'undefined' ? window : globalThis);
