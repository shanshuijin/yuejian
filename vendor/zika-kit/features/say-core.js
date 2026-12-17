/* 月笺 · 自由组句纯逻辑
   来源：reuse-hub sources/47_say-core.js（客单18 第194/196/197/198/202/203/206 单的「自由造句」）。
   13 类词（11 类词性 + 结构助词/动态助词）、七位模板（定语/主语/状语/谓语/补语/定语/宾语）、
   语法校验不通就整句重来；TA 的每张回复按 sayJoinP 概率决定“这张是造句还是普通字卡”，可以混着来。
   词库由 app.js 按 cid 分桶存 zk_say；13 个固定分组，可增删词条，分组本身不可增删改名。 */
(function (root) {
  'use strict';

  var POS = [
    { k: 'pron', nm: '代词' }, { k: 'noun', nm: '名词' }, { k: 'adj', nm: '形容词' },
    { k: 'adv', nm: '副词' }, { k: 'verb', nm: '动词' }, { k: 'prep', nm: '介词' },
    { k: 'num', nm: '数量词' }, { k: 'time', nm: '时间词' }, { k: 'place', nm: '地点词' },
    { k: 'conj', nm: '连词' }, { k: 'mood', nm: '语气词' },
    { k: 'struct', nm: '结构助词' }, { k: 'dyn', nm: '动态助词' }
  ];
  var SLOTS = [
    { k: 'det', nm: '定语', allow: ['pron', 'noun', 'adj', 'num', 'time', 'place', 'verb'] },
    { k: 'subj', nm: '主语', allow: ['noun', 'pron', 'verb', 'place'], must: true },
    { k: 'adv', nm: '状语', allow: ['adv', 'adj', 'time', 'place', 'prep'] },
    { k: 'pred', nm: '谓语', allow: ['verb', 'adj'], must: true },
    { k: 'comp', nm: '补语', allow: ['adj', 'verb', 'adv', 'num'] },
    { k: 'det2', nm: '定语', allow: ['pron', 'noun', 'adj', 'num', 'time', 'place', 'verb'] },
    { k: 'obj', nm: '宾语', allow: ['noun', 'pron', 'num', 'time', 'place'] }
  ];
  var DEF = {
    pron: ['我', '你', '我们', '他', '她', '大家', '自己', '这个', '那个', '你们', '他们', '她们', '咱们', '别人', '有人', '谁', '什么', '哪个人', '每个人', '彼此', '对方', '这边', '那边', '我这边', '你那边', '所有人', '没有人', '某个人', '这个人', '那个人'],
    noun: ['风', '雨', '夜色', '月亮', '咖啡', '书', '信', '小猫', '街道', '影子', '光', '梦', '窗', '云', '星星', '海', '潮声', '树叶', '花', '路灯', '车站', '房间', '厨房', '沙发', '杯子', '手机', '钥匙', '外套', '围巾', '脚步声', '清晨', '黄昏', '晚风', '雨声', '心跳', '呼吸', '名字', '照片', '日记', '远方'],
    adj: ['温柔', '安静', '缓慢', '明亮', '凉的', '轻轻的', '旧的', '很远', '干净', '坏掉的', '柔软的', '细碎的', '潮湿的', '暖的', '冷的', '安静的', '明亮的', '模糊的', '清楚的', '陌生的', '熟悉的', '空的', '满的', '沉沉的', '亮亮的', '淡淡的', '浓浓的', '小小的', '长长的', '短短的', '宽阔的', '狭窄的', '热闹的', '孤单的', '安静的夜', '微凉的'],
    adv: ['慢慢', '忽然', '安静地', '有点', '一直', '偶尔', '轻轻', '忽然之间', '大概', '渐渐', '悄悄', '突然', '仍然', '还在', '已经', '刚刚', '马上', '终于', '总是', '常常', '很少', '几乎', '差不多', '一起', '独自', '重新', '继续', '慢慢儿', '轻轻地', '静静地', '远远地', '紧紧地', '慢慢地', '悄悄地', '忽然又', '又一次'],
    verb: ['走了', '想起', '看着', '合上', '抱住', '等着', '经过', '笑起来', '睡着', '忘记', '听见', '看见', '走过', '停下', '回头', '低头', '抬头', '打开', '关上', '放下', '拿起', '写下', '读完', '说出', '回答', '等待', '陪伴', '离开', '回来', '遇见', '寻找', '藏着', '记得', '数着', '听着', '望着', '靠着', '坐在', '躺在', '醒来'],
    prep: ['在', '把', '被', '从', '对', '跟', '向', '给', '和', '与', '往', '朝', '沿着', '穿过', '除了', '关于', '为了', '像'],
    num: ['一盏', '两杯', '三颗', '很多', '一点点', '半句', '整夜', '几片', '一朵', '两朵', '三片', '几颗', '一些', '许多', '少许', '一半', '整个', '满屋', '两行', '三页', '几声', '几遍', '很久', '一会儿', '一阵', '一层', '一双', '一只', '一群', '几滴'],
    time: ['今晚', '刚才', '很久以前', '明天', '深夜', '清晨', '后来', '下午', '昨天', '前天', '今天', '明天晚上', '早上', '中午', '傍晚', '夜里', '凌晨', '黄昏', '那一年', '小时候', '从前', '最近', '这几天', '周末', '春天', '夏天', '秋天', '冬天', '雨停的时候', '天快亮时', '某个下午', '很多年后', '现在', '那一刻'],
    place: ['窗边', '街角', '车站', '房间里', '楼下', '很远的地方', '海边', '阳台', '门口', '厨房', '客厅', '卧室', '书桌前', '路灯下', '桥上', '河边', '公园', '咖啡店', '电影院', '书店', '楼顶', '走廊', '楼梯口', '小区门口', '十字路口', '长椅上', '树下', '院子里', '天台', '地铁站', '路边', '梦里'],
    conj: ['然后', '可是', '所以', '于是', '如果', '因为', '不过', '而且', '或者', '虽然', '但是', '要是', '只要', '除非', '等到', '接着', '另一方面', '要不然', '因此', '然而'],
    mood: ['啊', '呢', '吧', '呀', '算了', '大概吧', '对吧', '嗯', '哦', '嘛', '啦', '哇', '唉', '罢了', '就好', '也行', '也好', '不是吗', '好不好', '对不对', '大概', '也许', '说不定', '反正', '而已', '似的', '一般', '一样', '来着', '算了呗'],
    struct: ['的', '地', '得'],
    dyn: ['着', '了', '过']
  };
  /* 旧版出厂词库：只用于把「从没改过」的旧档平滑升级到上面这版，用户改过的分组原样保留 */
  var OLD_DEF = {
    pron: ['我', '你', '我们', '他', '她', '大家', '自己', '这个', '那个'],
    noun: ['风', '雨', '夜色', '月亮', '咖啡', '书', '信', '小猫', '街道', '影子', '光', '梦'],
    adj: ['温柔', '安静', '缓慢', '明亮', '凉的', '轻轻的', '旧的', '很远', '干净', '坏掉的'],
    adv: ['慢慢', '忽然', '安静地', '有点', '一直', '偶尔', '轻轻', '忽然之间', '大概'],
    verb: ['走了', '想起', '看着', '合上', '抱住', '等着', '经过', '笑起来', '睡着', '忘记'],
    prep: ['在', '把', '被', '从', '对', '跟', '向'],
    num: ['一盏', '两杯', '三颗', '很多', '一点点', '半句', '整夜', '几片'],
    time: ['今晚', '刚才', '很久以前', '明天', '深夜', '清晨', '后来', '下午'],
    place: ['窗边', '街角', '车站', '房间里', '楼下', '很远的地方', '海边', '阳台'],
    conj: ['然后', '可是', '所以', '于是', '如果', '因为'],
    mood: ['啊', '呢', '吧', '呀', '算了', '大概吧', '对吧', '嗯'],
    struct: ['的', '地', '得'],
    dyn: ['着', '了', '过']
  };
  var MAX_WORD = 20;
  var DEFAULTS = {
    sayOn: 1, sayJoinP: 60, sayKeepP: 80, sayRetry: 20,
    saySubjMax: 2, sayObjMax: 2, sayModMax: 2,
    sayConjP: 20, sayConjMax: 1, sayMoodP: 30,
    sayDeP: 60, sayDiP: 40, sayDeiP: 40, sayDynP: 30
  };

  function isRecord(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function sameDefault(words, old) {
    if (!old || words.length !== old.length) return false;
    for (var i = 0; i < old.length; i += 1) if (words[i] !== old[i]) return false;
    return true;
  }
  function clamp(v, lo, hi, fb) {
    var n = Math.round(Number(v));
    if (!isFinite(n)) n = fb;
    return Math.min(hi, Math.max(lo, n));
  }
  function randInt(lo, hi, rnd) {
    return lo + Math.floor((typeof rnd === 'function' ? rnd : Math.random)() * (hi - lo + 1));
  }
  function switchOn(v) {
    if (v === undefined || v === null) return true;
    return !(v === false || v === 0 || v === '0');
  }

  /* ---------- 归一化：13 个固定分组，组内去重、限长；空组回落出厂那一撮 ---------- */
  function normalize(raw) {
    var src = Array.isArray(raw) ? raw : (isRecord(raw) && Array.isArray(raw.groups) ? raw.groups : []);
    return POS.map(function (p) {
      var group = null;
      src.forEach(function (x) { if (isRecord(x) && x.k === p.k) group = x; });
      var words = [];
      if (group && Array.isArray(group.words)) {
        group.words.forEach(function (w) {
          if (typeof w !== 'string') return;
          var s = w.trim().slice(0, MAX_WORD);
          if (!s || words.indexOf(s) >= 0) return;
          words.push(s);
        });
      }
      /* 一组被清空 = 这一类永远造不出字，用户看到的会是「分类在却没词」；照 18 回落出厂。
         旧档里「原封未动」的出厂分组平滑升级到扩容版；用户改过的分组原样保留。 */
      if (!words.length) words = (DEF[p.k] || []).slice();
      else if (sameDefault(words, OLD_DEF[p.k])) words = (DEF[p.k] || []).slice();
      return { k: p.k, nm: p.nm, words: words };
    });
  }
  function groupOf(lib, k) {
    var list = Array.isArray(lib) ? lib : [];
    for (var i = 0; i < list.length; i += 1) if (list[i] && list[i].k === k) return list[i];
    return null;
  }
  function wordsOf(lib, k) { var g = groupOf(lib, k); return (g && Array.isArray(g.words)) ? g.words : []; }
  function word(lib, k, rnd) {
    var ws = wordsOf(lib, k);
    if (!ws.length) return '';
    return ws[Math.min(ws.length - 1, Math.floor((typeof rnd === 'function' ? rnd : Math.random)() * ws.length))];
  }
  function pickWords(lib, k, n, rnd) {
    var out = [];
    for (var i = 0; i < n; i += 1) {
      var w = word(lib, k, rnd);
      if (w && out.indexOf(w) < 0) out.push(w);
    }
    return out;
  }
  function roll(settings, key, fallback, rnd) {
    var s = settings || {};
    var v = s[key] === undefined || s[key] === null ? fallback : Number(s[key]);
    if (!isFinite(v)) v = fallback;
    v = Math.max(0, Math.min(100, Math.round(v)));
    return (typeof rnd === 'function' ? rnd : Math.random)() * 100 < v;
  }
  function settingsOf(settings) {
    var s = settings || {}, out = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      var n = Number(s[k]);
      if (!isFinite(n)) n = DEFAULTS[k];
      if (k === 'sayOn') out[k] = n ? 1 : 0;
      else if (k === 'sayRetry') out[k] = clamp(n, 1, 60, DEFAULTS[k]);
      else if (k === 'saySubjMax' || k === 'sayObjMax' || k === 'sayModMax') out[k] = clamp(n, 1, 3, DEFAULTS[k]);
      else if (k === 'sayConjMax') out[k] = clamp(n, 1, 2, DEFAULTS[k]);
      else out[k] = clamp(n, 0, 100, DEFAULTS[k]);
    });
    return out;
  }

  /* ---------- 语法校验（照 18 的六条收窄版；生成器本身按结构排，校验是最后一道门） ---------- */
  function isAdj(lib, w) { return wordsOf(lib, 'adj').indexOf(String(w || '')) >= 0; }
  function nominal(lib, w) {
    w = String(w || '');
    if (!w) return false;
    return ['noun', 'pron', 'num', 'time', 'place'].some(function (k) { return wordsOf(lib, k).indexOf(w) >= 0; });
  }
  function check(lib, settings, parts) {
    if (!parts) return '无结构';
    var subj = parts.subj || [], pred = parts.pred || [], obj = parts.obj || [];
    var comp = parts.comp || [], det2 = parts.det2 || [], conj = parts.conj || [];
    var moodHead = parts.moodHead || [], moodTail = parts.moodTail || [], adv = parts.adv || [];
    if (!subj.length) return '主语必填';
    if (!pred.length) return '谓语必填';
    var adjPred = pred.length === 1 && isAdj(lib, pred[0]);
    if (adjPred && obj.length) return '形容词作谓语不能带宾语';
    if (adjPred && comp.length) return '形容词作谓语不能带补语';
    if (!obj.length && det2.length) return '宾语空时宾前定语要留空';
    if (conj.length > settings.sayConjMax) return '连词超过上限';
    if (moodHead.length + moodTail.length > 1) return '语气词最多一个';
    var prepTable = wordsOf(lib, 'prep');
    for (var i = 0; i < adv.length; i += 1) {
      if (prepTable.indexOf(String(adv[i])) >= 0) return '介词后面没词';
    }
    return null;
  }

  /* ---------- 渲染：定/主/状/谓/补/定/宾；的/地/得/着/了/过按位置插 ---------- */
  function render(lib, parts, rnd, withPunc) {
    var s = typeof rnd === 'function' ? rnd : Math.random;
    var usedHe = false;
    var out = '';
    function glueNominal(a, b) {
      a = String(a || ''); b = String(b || '');
      if (!a || !b) return '';
      var bothNominal = nominal(lib, a) && nominal(lib, b);
      var bothTime = wordsOf(lib, 'time').indexOf(a) >= 0 && wordsOf(lib, 'time').indexOf(b) >= 0;
      if (!bothNominal) return '';
      if (!usedHe && s() < 0.6) { usedHe = true; return '和'; }
      return bothTime ? '或' : '、';
    }
    function joinNominal(words) {
      if (!words || !words.length) return '';
      var text = String(words[0]);
      for (var i = 1; i < words.length; i += 1) {
        text += glueNominal(words[i - 1], words[i]) + String(words[i]);
      }
      return text;
    }
    function joinDet(words) {
      return (words || []).map(function (w) {
        w = String(w || '');
        return w + (w.slice(-1) === '的' ? '' : '的');
      }).join('、');
    }
    if ((parts.conj || []).length) out += parts.conj[0] + (s() < 0.5 ? '，' : '');
    if ((parts.moodHead || []).length) {
      var HM = ['，', '、', '！', '…'];
      out += parts.moodHead[0] + HM[Math.floor(s() * HM.length)];
    }
    if ((parts.det || []).length) out += joinDet(parts.det);
    if ((parts.subj || []).length) out += joinNominal(parts.subj);
    if ((parts.adv || []).length) {
      out += (parts.adv || []).join('');
      /* 「地」只跟在副词/形容词块后面；状语里最后一块是时间/地点/介词块时不能加（否则读出「深夜地」） */
      var lastAdv = String(parts.adv[parts.adv.length - 1] || '');
      var adverbish = wordsOf(lib, 'adv').indexOf(lastAdv) >= 0 || wordsOf(lib, 'adj').indexOf(lastAdv) >= 0;
      if (parts._mark && parts._mark.di && adverbish && out.slice(-1) !== '地') out += '地';
    }
    if ((parts.pred || []).length) out += (parts.pred || []).join('、');
    if (parts._mark && parts._mark.dyn && !(parts.comp || []).length) {
      var dyn = word(lib, 'dyn', s);
      if (dyn) out += dyn;
    }
    if ((parts.comp || []).length) {
      if (parts._mark && parts._mark.dei && out.slice(-1) !== '得') out += '得';
      out += (parts.comp || []).join('、');
    }
    if ((parts.det2 || []).length) out += joinDet(parts.det2);
    if ((parts.obj || []).length) out += joinNominal(parts.obj);
    if ((parts.moodTail || []).length) out += parts.moodTail[0];
    if (withPunc !== false && !/[。！？…～]$/.test(out)) {
      var P = ['。', '～', '…', '！', '？'];
      out += P[Math.floor(s() * P.length)];
    }
    return out;
  }

  /* ---------- 生成：逐位填充，校验不过整句重来 ---------- */
  function make(settings, lib, rnd) {
    var st = settingsOf(settings);
    var r = typeof rnd === 'function' ? rnd : Math.random;
    var tries = 0;
    while (tries++ < st.sayRetry) {
      var keep = function () { return r() * 100 < st.sayKeepP; };
      var used = { time: false, place: false };
      var markUsed = function (words) {
        (words || []).forEach(function (w) {
          if (wordsOf(lib, 'time').indexOf(w) >= 0) used.time = true;
          if (wordsOf(lib, 'place').indexOf(w) >= 0) used.place = true;
        });
      };
      var filter = function (list) {
        return list.filter(function (k) { return !(used[k] && (k === 'time' || k === 'place')); });
      };
      var p = { det: [], subj: [], adv: [], pred: [], comp: [], det2: [], obj: [], conj: [], moodHead: [], moodTail: [] };
      if (keep()) {
        var detPool = filter(SLOTS[0].allow);
        p.det = pickWords(lib, detPool[Math.floor(r() * detPool.length)], 1 + randInt(0, st.sayModMax - 1, r), r);
        markUsed(p.det);
      }
      var subjPlural = r() < 0.5;
      var subjPool = filter(['noun', 'pron', 'verb', 'place']);
      p.subj = pickWords(lib, subjPool[Math.floor(r() * subjPool.length)], 1 + (subjPlural ? randInt(1, st.saySubjMax - 1, r) : 0), r);
      markUsed(p.subj);
      if (!p.subj.length) continue;
      if (keep()) {
        var blocks = [];
        var tWord = used.time ? null : word(lib, 'time', r);
        var pWord = used.place ? null : word(lib, 'place', r);
        if (r() < 0.45 && tWord) blocks.push(tWord);
        if (r() < 0.35 && pWord) blocks.push(pWord);
        if (r() < 0.3) {
          var prep = word(lib, 'prep', r);
          var tail = word(lib, r() < 0.5 ? 'place' : 'time', r);
          if (prep && tail) blocks.push(prep + tail);
        }
        if (r() < 0.7) {
          var mod = word(lib, r() < 0.6 ? 'adv' : 'adj', r);
          if (mod) blocks.push(mod);
        }
        p.adv = blocks;
        markUsed(p.adv);
      }
      p.pred = pickWords(lib, r() < 0.7 ? 'verb' : 'adj', 1, r);
      var adjPred = p.pred.length === 1 && isAdj(lib, p.pred[0]);
      if (!adjPred && keep()) {
        p.comp = pickWords(lib, ['adj', 'verb', 'adv', 'num'][Math.floor(r() * 4)], 1, r);
        markUsed(p.comp);
      }
      if (!adjPred && !p.comp.length && keep()) {
        var objPool = filter(['noun', 'pron', 'num', 'time', 'place']);
        p.obj = pickWords(lib, objPool[Math.floor(r() * objPool.length)],
          1 + ((!subjPlural && p.subj.length < 2) ? randInt(1, st.sayObjMax - 1, r) : 0), r);
        markUsed(p.obj);
        if (p.obj.length && keep()) {
          var det2Pool = filter(SLOTS[5].allow);
          p.det2 = pickWords(lib, det2Pool[Math.floor(r() * det2Pool.length)], 1 + randInt(0, st.sayModMax - 1, r), r);
          markUsed(p.det2);
        }
      }
      if (r() * 100 < st.sayConjP) {
        var conj = word(lib, 'conj', r);
        if (conj) p.conj = [conj].slice(0, st.sayConjMax);
      }
      if (r() * 100 < st.sayMoodP) {
        var mood = word(lib, 'mood', r);
        if (mood) { if (r() < 0.5) p.moodHead = [mood]; else p.moodTail = [mood]; }
      }
      if (!p.subj.length || !p.pred.length) continue;
      p._mark = {
        de: (p.det.length > 0 || p.det2.length > 0) && roll(settings, 'sayDeP', DEFAULTS.sayDeP, r),
        di: p.adv.length > 0 && p.pred.length > 0 && roll(settings, 'sayDiP', DEFAULTS.sayDiP, r),
        dei: p.pred.length > 0 && p.comp.length > 0 && roll(settings, 'sayDeiP', DEFAULTS.sayDeiP, r),
        dyn: p.pred.length > 0 && !p.comp.length && roll(settings, 'sayDynP', DEFAULTS.sayDynP, r)
      };
      if (check(lib, st, p)) continue;
      var text = render(lib, p, r, true);
      if (text) return text;
    }
    return '';
  }

  /* 每张回复掷一次：开 + 概率命中才造句；造不出来返回 ''，调用方回落普通字卡 */
  function maybeSpeak(settings, lib, rnd) {
    var st = settingsOf(settings);
    if (!switchOn(st.sayOn)) return '';
    var r = typeof rnd === 'function' ? rnd : Math.random;
    if (r() * 100 >= st.sayJoinP) return '';
    return make(settings, lib, r);
  }

  function stats(lib) {
    var list = Array.isArray(lib) ? lib : [];
    var total = 0;
    list.forEach(function (g) { total += (g.words || []).length; });
    return { groups: list.length, total: total };
  }

  var api = {
    POS: POS, SLOTS: SLOTS, DEF: DEF, DEFAULTS: DEFAULTS, MAX_WORD: MAX_WORD,
    normalize: normalize, groupOf: groupOf, wordsOf: wordsOf, word: word,
    make: make, maybeSpeak: maybeSpeak, check: check, stats: stats, switchOn: switchOn,
    settingsOf: settingsOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ZikaKitSayCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
