/* =========================================================================
 * 月笺 · 字卡小屋  —  shell 装配
 * -------------------------------------------------------------------------
 * 这一层只做四件事:装配 zika-kit 积木、画四个 dock 页(聊天/字卡/应用/设置)
 * 与应用里的链接测试/自由组句、把数据落进 IndexedDB、给聊天底盘提供宿主接缝。
 *
 * 接线区(后续接后端)放在文件顶部:
 *   1) 数据都走 zika-kit 的 Store(ctx.store),换后端时替换 store 即可
 *   2) 事件总线已开放:chat:user-msg / chat:ta-msg / chat:card-click / chat:poke / sched:tick
 *   3) 页面注册表 PAGES:新增功能 = 加一段 HTML + 在 PAGES 里登记 + 加一个 dock 按钮
 *   4) 想直接挂一个新积木:app.use(ZikaKitXxx()) 一行即可
 * ========================================================================= */
(function () {
  'use strict';

  var Z = window.ZikaKit;
  var ZIDB = window.ZikaKitIDB;
  var Media = window.ZikaKitMedia;
  var LKChart = window.ZikaKitLinkChart;
  var SayCore = window.ZikaKitSayCore;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = Z.esc;

  var DEFAULT_POKES = [
    '戳了戳', '拍了拍', '轻轻碰了碰', '用猫爪按了按', '揉了揉头发', '戳了戳脸颊',
    '拉了拉衣角', '弹了一下脑门', '拍了拍肩膀', '碰了碰手背', '捏了捏脸', '敲了敲额头',
    '抱了一下', '点了点鼻尖', '顺了顺头发', '用指尖点了点'
  ];
  var DEFAULTS = {
    skin: 'paper', motion: true,
    myName: '我',
    readNoP: 12,
    quoteProb: 30,
    recallProb: 10,
    recShow: true,
    pokeOn: true,
    pokeBack: 40,
    pokeReplyProb: 20,
    pokeMsgProb: 20,
    autoMsgOn: false,
    joinMax: 2,
    sayOn: true,
    sayJoinP: 60,
    sayKeepP: 80,
    sayRetry: 20,
    saySubjMax: 2,
    sayObjMax: 2,
    sayModMax: 2,
    sayConjP: 20,
    sayConjMax: 1,
    sayMoodP: 30,
    sayDeP: 60,
    sayDiP: 40,
    sayDeiP: 40,
    sayDynP: 30
  };

  var CHATBASE_ROWS = [
    { k: 'pokeBack', label: '回拍概率', hint: '我拍 TA 之后，TA 回拍我的概率' },
    { k: 'pokeReplyProb', label: '回复变拍', hint: 'TA 回话时，整条变成一拍的概率' },
    { k: 'pokeMsgProb', label: '主动变拍', hint: 'TA 主动找你时，整条变成一拍的概率' },
    { k: 'readNoP', label: '已读不回', hint: 'TA 只读不回的概率' },
    { k: 'quoteProb', label: '引用我', hint: 'TA 回话时，引用我上一句的概率' },
    { k: 'recallProb', label: '说完又撤回', hint: 'TA 发出 5 秒后收回的概率' }
  ];

  var SAY_LIMITS = {
    sayJoinP: [0, 100], sayKeepP: [0, 100], sayRetry: [1, 60],
    saySubjMax: [1, 3], sayObjMax: [1, 3], sayModMax: [1, 3],
    sayConjP: [0, 100], sayConjMax: [1, 2], sayMoodP: [0, 100],
    sayDeP: [0, 100], sayDiP: [0, 100], sayDeiP: [0, 100], sayDynP: [0, 100]
  };
  var SAY_ROWS = [
    { k: 'sayKeepP', label: '每个位置留空的概率', hint: '越高，句子越短', min: 0, max: 100, step: 5, suffix: '%' },
    { k: 'sayRetry', label: '语法不过重试次数', hint: '整句重来，最多几次', min: 1, max: 60, step: 1, suffix: ' 次' },
    { k: 'saySubjMax', label: '主语最多几个词', hint: '并列名词用「和 / 或 / 、」连', min: 1, max: 3, step: 1, suffix: ' 个' },
    { k: 'sayObjMax', label: '宾语最多几个词', min: 1, max: 3, step: 1, suffix: ' 个' },
    { k: 'sayModMax', label: '定 / 状语最多几个词', min: 1, max: 3, step: 1, suffix: ' 个' },
    { k: 'sayConjP', label: '句首连词的概率', min: 0, max: 100, step: 5, suffix: '%' },
    { k: 'sayConjMax', label: '连词上限', hint: '只在句首，最多两个', min: 1, max: 2, step: 1, suffix: ' 个' },
    { k: 'sayMoodP', label: '语气词的概率', hint: '最多一个，句首或句尾', min: 0, max: 100, step: 5, suffix: '%' },
    { k: 'sayDeP', label: '定语用「的」的概率', min: 0, max: 100, step: 5, suffix: '%' },
    { k: 'sayDiP', label: '状语用「地」的概率', min: 0, max: 100, step: 5, suffix: '%' },
    { k: 'sayDeiP', label: '补语用「得」的概率', min: 0, max: 100, step: 5, suffix: '%' },
    { k: 'sayDynP', label: '动态助词的概率', hint: '着 / 了 / 过', min: 0, max: 100, step: 5, suffix: '%' }
  ];

  /* ------------------------------------------------------------------ *
   * 链接测试：口径照 reuse-hub features/link-test + sources/47_link-chart.js
   * 你出题、设标准答案；TA 完全随机作答；分数只说明这一回猜中多少。
   * ------------------------------------------------------------------ */
  var LK_LABEL = { link: '心神相会', warm: '感应明亮', drift: '若即若离', blur: '有些模糊', lost: '暂时失联' };
  var LK_MAX_O = 6;
  var LK_MAX_Q = 30;
  var LK_MAX_HIST = 200;
  var LK_SEED = [
    { q: '我最喜欢在什么时候写字卡？', opts: ['清晨', '傍晚', '睡不着的时候'], ans: 2 },
    { q: '我最想和你一起做什么？', opts: ['听歌', '看月亮', '写卡片'], ans: 1 },
    { q: '我最容易因为什么开心？', opts: ['一句晚安', '一张字卡', '一场小雨'], ans: 0 }
  ];

  var settings = {};
  var app = null;
  var cardsFeature = null;
  var chatFeature = null;
  var storageInfo = null;
  var needSeedCards = false;
  var PAGES = {};
  var current = 'chat';

  /* ------------------------------------------------------------------ *
   * 小工具
   * ------------------------------------------------------------------ */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function clampNum(v, min, max, def) {
    var n = Number(v);
    if (!isFinite(n)) return def;
    return Math.max(min, Math.min(max, n));
  }

  var toastEl, toastTimer;
  function toast(msg) {
    if (!toastEl) toastEl = $('#toast');
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2200);
  }

  var modalRoot;
  function dialog(opts) {
    if (!modalRoot) modalRoot = $('#modalRoot');
    var scrim = document.createElement('div');
    scrim.className = 'scrim';
    scrim.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-label="' + esc(opts.title) + '">' +
      '<h3>' + esc(opts.title) + '</h3>' + (opts.body || '') + '<div class="acts"></div></div>';
    var box = scrim.querySelector('.dlg');
    var acts = scrim.querySelector('.acts');
    (opts.actions || []).forEach(function (a) {
      var b = document.createElement('button');
      b.className = 'btn' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : '');
      b.textContent = a.label;
      b.addEventListener('click', function () { a.onClick(close, scrim, b); });
      acts.appendChild(b);
    });
    modalRoot.appendChild(scrim);
    var lastFocus = document.activeElement;

    function onKey(e) {
      if (e.key === 'Escape') { close(); return; }
      if (e.key !== 'Tab') return;
      var f = scrim.querySelectorAll('button,input,select,textarea,[href]');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    function close() {
      document.removeEventListener('keydown', onKey);
      if (scrim.parentNode) scrim.parentNode.removeChild(scrim);
      if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (err) {} }
      if (opts.onClose) opts.onClose();
    }
    document.addEventListener('keydown', onKey);
    scrim.addEventListener('click', function (e) { if (e.target === scrim) close(); });
    var first = scrim.querySelector('textarea,input,select,button');
    if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 40);
    return { el: scrim, box: box, close: close, q: function (s) { return scrim.querySelector(s); } };
  }

  /* ------------------------------------------------------------------ *
   * 设置:加载 / 保存 / 应用
   * ------------------------------------------------------------------ */
  function normalizeSaySettings() {
    Object.keys(SAY_LIMITS).forEach(function (k) {
      var lim = SAY_LIMITS[k];
      settings[k] = Math.round(clampNum(settings[k], lim[0], lim[1], DEFAULTS[k]));
    });
    settings.sayOn = (settings.sayOn === false || Number(settings.sayOn) === 0) ? 0 : 1;
  }

  function loadSettings() {
    var st = new Z.Store('zk_');
    var old = st.get('ui', null) || {};
    var saved = st.get('settings', null) || {};
    settings = clone(DEFAULTS);
    Object.keys(DEFAULTS).forEach(function (k) {
      if (old[k] !== undefined) settings[k] = old[k];
      if (saved[k] !== undefined) settings[k] = saved[k];
    });
    if (['paper', 'mist', 'night'].indexOf(settings.skin) < 0) settings.skin = 'paper';
    settings.motion = settings.motion !== false;
    settings.recShow = settings.recShow !== false;
    settings.pokeOn = settings.pokeOn !== false;
    CHATBASE_ROWS.forEach(function (row) {
      settings[row.k] = Math.round(clampNum(settings[row.k], 0, 100, DEFAULTS[row.k]));
    });
    settings.joinMax = Math.round(clampNum(settings.joinMax, 1, 3, DEFAULTS.joinMax));
    normalizeSaySettings();
    settings.myName = String(settings.myName || '我').trim().slice(0, 12) || '我';
    if (!st.get('settings', null)) saveSettings();
  }
  function saveSettings() {
    new Z.Store('zk_').set('settings', settings);
  }

  function themeColor() {
    return settings.skin === 'night' ? '#1C1D26' : (settings.skin === 'mist' ? '#F7F9FA' : '#FDFCFB');
  }

  function applySettings() {
    document.documentElement.dataset.skin = settings.skin;
    document.body.classList.toggle('calm', !settings.motion);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', themeColor());
    var wall = Media ? Media.get('wallChat') : '';
    document.documentElement.style.setProperty('--chat-wall', wall ? 'url("' + wall + '")' : 'none');
    document.body.classList.toggle('has-wall', !!wall);
    syncSettingsUI();
  }

  function syncSettingsUI() {
    var cur = app ? app.cur() : null;
    var my = $('#setMyName'), name = $('#setName'), motto = $('#setMotto');
    if (my && document.activeElement !== my) my.value = settings.myName;
    if (name && cur && document.activeElement !== name) name.value = cur.name || '';
    if (motto && cur && document.activeElement !== motto) motto.value = cur.motto || '';
    $$('#skinPick .skin').forEach(function (b) {
      var on = b.getAttribute('data-skin') === settings.skin;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var m = $('#setMotion'), p = $('#setPoke'), rs = $('#setRecShow'), am = $('#setAutoMsg'), say = $('#setSayOn');
    if (am) am.setAttribute('aria-checked', settings.autoMsgOn ? 'true' : 'false');
    if (say) say.setAttribute('aria-checked', settings.sayOn ? 'true' : 'false');
    if (m) m.setAttribute('aria-checked', settings.motion ? 'true' : 'false');
    if (p) p.setAttribute('aria-checked', settings.pokeOn ? 'true' : 'false');
    if (rs) rs.setAttribute('aria-checked', settings.recShow ? 'true' : 'false');
    $$('[data-set]').forEach(function (input) {
      var k = input.getAttribute('data-set');
      var v = settings[k];
      if (document.activeElement !== input) input.value = v;
      var out = input.parentNode.querySelector('output');
      var suffix = input.getAttribute('data-suffix');
      if (suffix === null) suffix = '%';
      if (out) out.textContent = v + suffix;
    });
    var cc = $('#setCardCount');
    if (cc && cardsFeature) cc.textContent = cardsFeature.cards().length;
    paintMedia();
    if (chatFeature) chatFeature.renderChrome();
  }

  function paintMedia() {
    var pairs = [['#avMePrev', 'avatarMe', settings.myName || '我'], ['#avTaPrev', 'avatarTa', (app && app.cur() ? app.cur().avatar : 'TA')]];
    pairs.forEach(function (p) {
      var box = $(p[0]);
      if (!box) return;
      var url = Media ? Media.get(p[1]) : '';
      box.innerHTML = url
        ? '<img src="' + esc(url) + '" alt="">'
        : '<span>' + esc(String(p[2] || '我').slice(0, 1)) + '</span>';
    });
    var wall = $('#wallPrev');
    if (wall) {
      var w = Media ? Media.get('wallChat') : '';
      wall.style.backgroundImage = w ? 'url("' + w + '")' : '';
      wall.classList.toggle('has', !!w);
      wall.textContent = w ? '' : '无';
    }
  }

  function setSettings(patch) {
    Object.keys(patch || {}).forEach(function (k) { settings[k] = patch[k]; });
    normalizeSaySettings();
    saveSettings();
    applySettings();
  }

  /* ------------------------------------------------------------------ *
   * 首屏种子数据(只在第一次打开时写入;此时 IDB 已 hydrate 完)
   * ------------------------------------------------------------------ */
  function seed() {
    var store = new Z.Store('zk_');

    /* 只有第一次打开(没有字卡记录)才铺示例卡;用户清空后刷新不应再长回来 */
    if (!store.get('cards', null)) needSeedCards = true;

    if (!store.get('contacts', null)) {
      store.set('contacts', [{
        id: 'p1', name: '梦角', avatar: '眠', motto: '把想说的话，写成一张卡'
      }]);
    }
    if (!store.get('groups', null)) store.set('groups', []);

    if (!store.get('chat', null)) {
      var t0 = Z.now();
      /* TA 的每一句都来自字卡库；只有用户的句子与系统提示是普通 text。 */
      var M = [
        [1, 'ta', '晚安，把梦借我一半', 'card'],
        [2, 'me', '那第一张就写给你。'],
        [3, 'ta', '灯关了，留一盏给你', 'card'],
        [4, 'me', '今天累吗'],
        [5, 'ta', '在忙的话，晚点回我也没关系', 'card'],
        [6, 'me', '那就把这句话收进字卡里。'],
        [7, 'sys', '你们把这句话收进了今晚'],
        [8, 'ta', '星星在收网，你早点睡', 'card']
      ];
      store.set('chat', M.map(function (m, i) {
        var kind = m[3] === 'card' ? 'card' : 'text';
        var rec = {
          id: 'seed' + i, who: m[1], kind: kind, text: m[2],
          ts: t0 - (8 - m[0]) * 3600 * 1000, sid: 'p1', read: true
        };
        if (kind === 'card') {
          rec.cardType = 'zika';
          rec.payload = { cards: [m[2]] };
        }
        return rec;
      }));
    }

    if (store.get('pokes', null) == null) store.set('pokes', DEFAULT_POKES.slice());

    /* 链接测试第一次打开铺三道示例题；用户删空后不会再长回来 */
    if (store.get('lq', null) == null) {
      store.set('lq', {
        p1: {
          qs: LK_SEED.map(function (q) { return { q: q.q, opts: q.opts.slice(), ans: q.ans }; }),
          hist: []
        }
      });
    }

    /* 自由组句：词库按 cid 分桶；首次只铺出厂 13 组，用户删空某组后归一化会回落出厂 */
    if (SayCore && store.get('say', null) == null) {
      var saySeed = {};
      saySeed[(app && app.activeId) || 'p1'] = SayCore.normalize(null);
      store.set('say', saySeed);
    }
  }

  function seedCards() {
    if (!needSeedCards || !cardsFeature) return;
    needSeedCards = false;
    if (cardsFeature.cards().length) return;
    var g1 = cardsFeature.addGroup('睡前');
    var g2 = cardsFeature.addGroup('想念');
    var g3 = cardsFeature.addGroup('问答');
    var nights = ['晚安，把梦借我一半', '灯关了，留一盏给你', '明天醒来第一件事，是想起你'];
    var miss = ['今天的风替我说了想你', '路过你喜欢的店，停了三秒', '月亮很薄，像一张没写完的卡'];
    var ask = ['今天累吗', '吃饭了吗'];
    var rest = ['星星在收网，你早点睡', '我把月亮折好放进你的口袋', '在忙的话，晚点回我也没关系', '一切都会好起来的'];
    nights.forEach(function (t) { cardsFeature.add(t, g1 ? g1.id : ''); });
    miss.forEach(function (t) { cardsFeature.add(t, g2 ? g2.id : ''); });
    ask.forEach(function (t) { cardsFeature.add(t, g3 ? g3.id : ''); });
    rest.forEach(function (t) { cardsFeature.add(t, ''); });
  }

  function drawCards(n) {
    var list = cardsFeature ? cardsFeature.cards() : [];
    var pool = list.slice();
    var out = [];
    while (out.length < n && pool.length) {
      out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0].text);
    }
    return out;
  }

  function avHTML(who) {
    var kind = who === 'me' ? 'avatarMe' : 'avatarTa';
    var url = Media ? Media.get(kind) : '';
    if (url) return '<img src="' + esc(url) + '" alt="">';
    var raw = who === 'me'
      ? (settings.myName || '我')
      : (app && app.cur() ? (app.cur().avatar || app.cur().name || 'TA') : 'TA');
    var ch = String(raw || '').trim().slice(0, 1) || (who === 'me' ? '我' : 'TA');
    return '<span class="av-txt">' + esc(ch) + '</span>';
  }

  /* ------------------------------------------------------------------ *
   * 主动消息:每天至多一次(9:00—23:00),默认关闭
   * 命中 pokeMsgProb 时整条变成一拍;否则只发自由组句或字卡库里的卡。
   * 两者都没有就不发 —— 不再用固定兜底句子。
   * ------------------------------------------------------------------ */
  function taAutoMessage() {
    if (!settings.autoMsgOn || !chatFeature || !app) return false;
    var sid = app.activeId;
    var sent = false;
    var p = Math.round(clampNum(settings.pokeMsgProb, 0, 100, 20));
    if (settings.pokeOn !== false && p > 0 && Math.random() * 100 < p) {
      chatFeature.poke('ta', sid);
      sent = true;
    } else {
      var line = SayApp ? SayApp.line() : '';
      if (line) {
        chatFeature.insert({ who: 'ta', kind: 'card', cardType: 'zika', text: line, payload: { cards: [{ id: Z.uid(), text: line, say: 1 }] }, sid: sid });
        sent = true;
      } else {
        var cards = drawCards(1);
        if (cards.length) {
          chatFeature.insert({ who: 'ta', kind: 'card', cardType: 'zika', text: cards[0], payload: { cards: cards }, sid: sid });
          sent = true;
        }
      }
    }
    if (!sent) return false;
    if (current !== 'chat') toast((app.cur() ? app.cur().name : 'TA') + ' 给你留了一句');
    return true;
  }

  /* ------------------------------------------------------------------ *
   * 启动 + 装配
   * ------------------------------------------------------------------ */
  function buildApp() {
    app = Z.createApp({
      me: { name: settings.myName, avatar: '我' },
      cardPool: [],
      toast: toast
    });
    app.chatHost = $('#chatHost');
    app.cardsHost = $('#cardsHost');

    app.settings = function () { return settings; };
    app.later = {
      after: function (ms, fn) {
        var id = setTimeout(fn, ms);
        return { cancel: function () { clearTimeout(id); } };
      }
    };
    app.avHTML = avHTML;
    app.drawCards = drawCards;
    app.sayLine = function () { return SayApp ? SayApp.line() : ''; };
    app.pokePool = function () { return cardsFeature ? cardsFeature.pokes() : []; };

    app.sched.scheduleDaily('ta-auto', {
      min: 1, max: 1, windowStart: 9, windowEnd: 23,
      handler: function () { taAutoMessage(); }
    });

    app.use(ZikaKitCards());
    app.use(ZikaKitChat());

    cardsFeature = app.features.filter(function (f) { return f.id === 'cards'; })[0];
    chatFeature = app.features.filter(function (f) { return f.id === 'chat'; })[0];

    app.mount();
    app.me.name = settings.myName;

    /* 图片层任何一处改动都同步到预览与聊天头像 */
    if (Media && Media.onChange) Media.onChange(function (kind) {
      paintMedia();
      if (kind === 'wallChat') applySettings();
      if (app && app.bus) app.bus.emit('profile:changed', {});
    });
  }

  /* ------------------------------------------------------------------ *
   * 页面切换
   * ------------------------------------------------------------------ */
  function definePages() {
    PAGES = {
      chat: {
        title: '聊天',
        onEnter: function () {
          setTimeout(function () {
            var m = $('#page-chat .zk-msgs');
            if (m) m.scrollTop = m.scrollHeight;
          }, 30);
        }
      },
      cards: { title: '字卡库', onEnter: function () { Library.render(); } },
      apps: { title: '应用', onEnter: function () { Apps.render(); } },
      link: { title: '链接测试', dock: 'apps', onEnter: function () { LinkTest.enter(); }, onLeave: function () { LinkTest.cancel(); } },
      say: { title: '自由组句', dock: 'apps', onEnter: function () { SayApp.enter(); } },
      settings: { title: '设置', onEnter: function () { Settings.refresh(); } }
    };
  }

  function go(id, silent) {
    if (!PAGES[id]) return;
    if (current !== id && PAGES[current] && PAGES[current].onLeave) {
      try { PAGES[current].onLeave(); } catch (e) {}
    }
    current = id;
    var dockId = PAGES[id].dock || id;
    $$('.page').forEach(function (p) { p.classList.toggle('on', p.id === 'page-' + id); });
    $$('.dock-item').forEach(function (b) {
      var on = b.getAttribute('data-go') === dockId;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (chatFeature && chatFeature.closeMenu) chatFeature.closeMenu();
    if (PAGES[id].onEnter) PAGES[id].onEnter();
    if (!silent) {
      try { history.replaceState(null, '', '#' + id); } catch (e) {}
    }
  }

  function bindNav() {
    $$('.dock-item').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-go')); });
    });
    $$('[data-back]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-back')); });
    });
    window.addEventListener('hashchange', function () {
      var id = (location.hash || '#chat').slice(1);
      if (PAGES[id] && id !== current) go(id);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        var input = document.activeElement;
        if (input && input.closest && input.closest('#page-chat')) {
          var btn = $('#page-chat .zk-send');
          if (btn) btn.click();
        }
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 设置页
   * ------------------------------------------------------------------ */
  function buildChatbaseRows() {
    var host = $('#chatbaseRows');
    if (!host) return;
    host.innerHTML = CHATBASE_ROWS.map(function (row) {
      return '<div class="row row-range">' +
        '<span><b>' + esc(row.label) + '</b><small>' + esc(row.hint) + '</small></span>' +
        '<div class="range"><input type="range" min="0" max="100" step="5" data-set="' + row.k + '" aria-label="' + esc(row.label) + '">' +
        '<output data-out="' + row.k + '">' + settings[row.k] + '%</output></div>' +
        '</div>';
    }).join('');
  }

  function buildSayRows() {
    var host = $('#sayRows');
    if (!host) return;
    host.innerHTML = SAY_ROWS.map(function (row) {
      var v = settings[row.k];
      var hint = row.hint ? '<small>' + esc(row.hint) + '</small>' : '';
      return '<div class="row row-range">' +
        '<span><b>' + esc(row.label) + '</b>' + hint + '</span>' +
        '<div class="range"><input type="range" min="' + row.min + '" max="' + row.max + '" step="' + row.step + '"' +
          ' data-set="' + row.k + '" data-min="' + row.min + '" data-max="' + row.max + '" data-suffix="' + esc(row.suffix) + '"' +
          ' aria-label="' + esc(row.label) + '"><output data-out="' + row.k + '">' + v + esc(row.suffix) + '</output></div>' +
        '</div>';
    }).join('');
  }

  function pickImage(kind, after) {
    Media.pick(kind).then(function (url) {
      if (!url) return;
      paintMedia();
      if (after) after();
      toast('换好了');
    }).catch(function (e) {
      toast((e && e.message) || '这张图没换成功');
    });
  }

  function resetImage(kind, after) {
    Media.clear(kind).then(function () {
      paintMedia();
      if (after) after();
      toast('恢复默认了');
    }).catch(function () { toast('恢复失败了'); });
  }

  var Settings = {
    init: function () {
      var self = this;
      buildChatbaseRows();
      buildSayRows();

      $('#setMyName').addEventListener('change', function () {
        var v = String(this.value || '').trim().slice(0, 12) || '我';
        settings.myName = v;
        saveSettings();
        app.me.name = v;
        app.bus.emit('profile:changed', {});
        paintMedia();
        toast('记住这个名字了');
      });
      $('#setName').addEventListener('change', function () {
        var v = String(this.value || '').trim();
        if (!v) { this.value = app.cur().name; return; }
        app.updatePartner(app.cur().id, { name: v });
        app.bus.emit('profile:changed', {});
        self.refresh();
        toast('名字换好了');
      });
      $('#setMotto').addEventListener('change', function () {
        app.updatePartner(app.cur().id, { motto: String(this.value || '').trim() });
        app.bus.emit('profile:changed', {});
        toast('签名换好了');
      });

      $('#avMePick').addEventListener('click', function () {
        pickImage('avatarMe', function () { app.bus.emit('profile:changed', {}); });
      });
      $('#avMeReset').addEventListener('click', function () {
        resetImage('avatarMe', function () { app.bus.emit('profile:changed', {}); });
      });
      $('#avTaPick').addEventListener('click', function () {
        pickImage('avatarTa', function () { app.bus.emit('profile:changed', {}); });
      });
      $('#avTaReset').addEventListener('click', function () {
        resetImage('avatarTa', function () { app.bus.emit('profile:changed', {}); });
      });
      $('#wallPick').addEventListener('click', function () {
        pickImage('wallChat', function () { applySettings(); });
      });
      $('#wallReset').addEventListener('click', function () {
        resetImage('wallChat', function () { applySettings(); });
      });

      $$('#skinPick .skin').forEach(function (b) {
        b.addEventListener('click', function () {
          settings.skin = b.getAttribute('data-skin');
          saveSettings();
          applySettings();
        });
      });
      $('#setMotion').addEventListener('click', function () {
        settings.motion = !settings.motion;
        saveSettings(); applySettings();
        toast(settings.motion ? '动效打开了' : '安静下来了');
      });
      $('#setPoke').addEventListener('click', function () {
        settings.pokeOn = !settings.pokeOn;
        saveSettings(); applySettings();
        toast(settings.pokeOn ? '拍一拍打开了' : '拍一拍关掉了');
      });
      $('#setAutoMsg').addEventListener('click', function () {
        settings.autoMsgOn = !settings.autoMsgOn;
        saveSettings(); applySettings();
        toast(settings.autoMsgOn ? 'TA 会偶尔来找你' : '先安静着，等你想说话');
      });
      $('#setSayOn').addEventListener('click', function () {
        settings.sayOn = settings.sayOn ? 0 : 1;
        saveSettings(); applySettings();
        toast(settings.sayOn ? 'TA 会用自由组句说话了' : '自由组句关上了，只走字卡');
      });
      $('#setRecShow').addEventListener('click', function () {
        settings.recShow = !settings.recShow;
        saveSettings(); applySettings();
        if (chatFeature) chatFeature.render();
        toast(settings.recShow ? '撤回后会显示原文' : '撤回后只留一行提示');
      });

      $$('[data-set]').forEach(function (input) {
        input.addEventListener('input', function () {
          var k = input.getAttribute('data-set');
          var minAttr = input.getAttribute('data-min');
          var maxAttr = input.getAttribute('data-max');
          var min = minAttr === null ? 0 : Number(minAttr);
          var max = maxAttr === null ? 100 : Number(maxAttr);
          if (!isFinite(min)) min = 0;
          if (!isFinite(max)) max = 100;
          settings[k] = Math.round(clampNum(input.value, min, max, DEFAULTS[k] || 0));
          var out = input.parentNode.querySelector('output');
          var suffix = input.getAttribute('data-suffix');
          if (suffix === null) suffix = '%';
          if (out) out.textContent = settings[k] + suffix;
          saveSettings();
        });
      });

      $('#exportCards').addEventListener('click', function () {
        var text = cardsFeature.exportText();
        download(text, '月笺字卡-' + Z.fmtDate(new Date()) + '.json', '字卡导出来了');
      });
      $('#importCards').addEventListener('click', function () { self.importCards(); });
      $('#clearCards').addEventListener('click', function () {
        dialog({
          title: '清空字卡库',
          body: '<p>字卡会一张不剩地消失，分组和聊天记录不受影响。确定吗？</p>',
          actions: [
            { label: '留着', onClick: function (close) { close(); } },
            { label: '清空', danger: true, onClick: function (close) {
              cardsFeature.cards().forEach(function (c) { cardsFeature.remove(c.id); });
              close();
              Library.render();
              self.refresh();
              toast('字卡库空了');
            } }
          ]
        });
      });
    },
    importCards: function () {
      var fi = document.createElement('input');
      fi.type = 'file';
      fi.accept = '.json,application/json';
      fi.addEventListener('change', function () {
        var file = fi.files && fi.files[0];
        if (!file) return;
        var r = new FileReader();
        r.onload = function () {
          try {
            var out = cardsFeature.importText(r.result, 'merge');
            Library.render();
            Settings.refresh();
            toast('接住了 ' + out.cards + ' 张字卡、' + out.groups + ' 个分组');
          } catch (e) { toast('这份文件没读懂'); }
        };
        r.readAsText(file);
      });
      fi.click();
    },
    refresh: function () {
      syncSettingsUI();
      var cc = $('#setCardCount');
      if (cc) cc.textContent = cardsFeature.cards().length;
    }
  };

  /* 无打包器静态站的 Capacitor 里 `Capacitor.Plugins` 恒为空，只能走桥底层的 nativePromise。
     判「在壳里」看 nativePromise + isNativePlatform；浏览器里保持原来的 <a download>。 */
  function inAppShell() {
    var C = window.Capacitor;
    return !!(C && typeof C.nativePromise === 'function' &&
      (typeof C.isNativePlatform !== 'function' || C.isNativePlatform()));
  }

  function download(text, name, doneMsg) {
    if (inAppShell()) {
      var C = window.Capacitor;
      C.nativePromise('Filesystem', 'writeFile', {
        path: name, data: text, directory: 'CACHE', encoding: 'utf8', recursive: true
      }).then(function (res) {
        var uri = (res && (res.uri || res.path)) || '';
        if (!uri) throw new Error('没有拿到文件路径');
        /* url 已经是 file://，不要再同时传 files（手册 13.4：两个分支会各分享一次） */
        return C.nativePromise('Share', 'share', { title: name, text: '字卡备份', url: uri, dialogTitle: '导出字卡' });
      }).then(function () {
        if (doneMsg) toast(doneMsg);
      }).catch(function (err) {
        if (err && /Abort|cancel/i.test(String(err.message || ''))) return;
        toast('导出失败：' + ((err && err.message) || '未知错误'));
      });
      return;
    }
    var blob = new Blob([text], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
    if (doneMsg) toast(doneMsg);
  }

  /* ------------------------------------------------------------------ *
   * 字卡库
   * ------------------------------------------------------------------ */
  var ICON = {
    edit: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 19.5h4l10-10-4-4-10 10z"/><path d="M14.5 5.5l4 4"/></svg>',
    del: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 7h12M9.5 7V5h5v2M8 7l.7 12h6.6L16 7"/></svg>',
    plus: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5.5v13M5.5 12h13"/></svg>'
  };

  var Library = {
    q: '',
    gid: '',
    init: function () {
      var self = this;
      $('#cardSearch').addEventListener('input', function () {
        self.q = this.value.trim();
        self.render();
      });
      $('#cardAdd').addEventListener('click', function () {
        if (self.gid === (cardsFeature.POKE_ID)) {
          var inp = $('#pokeNew');
          if (inp) inp.focus();
          else self.render();
          return;
        }
        self.openCard(null);
      });
      $('#board').addEventListener('click', function (e) {
        var pokeDel = e.target.closest('[data-poke-del]');
        if (pokeDel) { self.deletePoke(parseInt(pokeDel.getAttribute('data-poke-del'), 10)); return; }
        var pokeEdit = e.target.closest('[data-poke-edit]');
        if (pokeEdit) { self.editPoke(parseInt(pokeEdit.getAttribute('data-poke-edit'), 10)); return; }
        if (e.target.closest('[data-poke-add]')) { self.addPokeFromInput(); return; }
        var op = e.target.closest('[data-op]');
        var pap = e.target.closest('.pap');
        if (!pap) return;
        var id = pap.getAttribute('data-id');
        if (op) {
          e.stopPropagation();
          var kind = op.getAttribute('data-op');
          if (kind === 'del') self.confirmDelete(id);
          else self.openCard(id);
          return;
        }
        self.openCard(id);
      });
      $('#board').addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target.id === 'pokeNew') { e.preventDefault(); self.addPokeFromInput(); }
      });
      $('#groupBar').addEventListener('click', function (e) {
        var r = e.target.closest('[data-g]');
        if (r) {
          var g = r.getAttribute('data-g');
          self.gid = (g === '__all__' || g === '__none__') ? g : g;
          self.render();
          return;
        }
        if (e.target.closest('[data-manage]')) self.manageGroups();
      });
      $('#libMore').addEventListener('click', function () { self.moreMenu(); });
      this.render();
    },
    activeGid: function () {
      if (this.gid === '__all__') return '';
      return this.gid;
    },
    render: function () {
      var all = cardsFeature.cards();
      var groups = cardsFeature.groups();
      var pokes = cardsFeature.pokes();
      var pokeId = cardsFeature.POKE_ID;
      var gid = this.gid === '__all__' ? '' : this.gid;
      if (gid && gid !== '__none__' && gid !== pokeId && !groups.some(function (g) { return g.id === gid; })) {
        gid = this.gid = '';
      }
      var q = this.q;
      var isPoke = gid === pokeId;

      /* ribbons:全部 / 未分组 / 普通分组 / 拍一拍 / 分组管理 */
      var ribs = [
        '<button class="ribbon' + (gid === '' || gid === '__all__' ? ' on' : '') + '" data-g="__all__">全部<span class="n">' + all.length + '</span></button>',
        '<button class="ribbon' + (gid === '__none__' ? ' on' : '') + '" data-g="__none__">未分组<span class="n">' + all.filter(function (c) { return !c.group; }).length + '</span></button>'
      ];
      groups.forEach(function (g) {
        if (g.special === 'poke') return;
        var n = all.filter(function (c) { return c.group === g.id; }).length;
        ribs.push('<button class="ribbon' + (gid === g.id ? ' on' : '') + '" data-g="' + esc(g.id) + '">' + esc(g.name) + '<span class="n">' + n + '</span></button>');
      });
      ribs.push('<button class="ribbon ribbon-poke' + (isPoke ? ' on' : '') + '" data-g="' + pokeId + '">拍一拍<span class="n">' + pokes.length + '</span></button>');
      ribs.push('<button class="ribbon ribbon-more" data-manage="1" aria-label="管理分组">分组 ⋯</button>');
      $('#groupBar').innerHTML = ribs.join('');

      $('#cardCount').textContent = all.length + ' 张';
      $('#cardAdd').setAttribute('aria-label', isPoke ? '加一条拍一拍' : '写一张字卡');
      $('#board').classList.toggle('poke-board', isPoke);

      if (isPoke) {
        this.renderPokes(pokes, q);
      } else {
        var list = all.filter(function (c) {
          if (gid === '__none__') { if (c.group) return false; }
          else if (gid && c.group !== gid) return false;
          if (q && c.text.indexOf(q) < 0) return false;
          return true;
        });
        var gname = {};
        groups.forEach(function (g) { gname[g.id] = g.name; });
        var rots = ['-1.2deg', '.9deg', '-.3deg', '1.3deg', '-.7deg', '.5deg'];
        $('#board').innerHTML = list.map(function (c, i) {
          return '<article class="pap" data-id="' + esc(c.id) + '" style="--r:' + rots[i % rots.length] + '">' +
            '<button class="pap-open" type="button" aria-label="编辑字卡：' + esc(c.text) + '">' +
              '<span class="pap-text">' + esc(c.text) + '</span>' +
              (c.group && gname[c.group] ? '<span class="pap-tag">' + esc(gname[c.group]) + '</span>' : '') +
            '</button>' +
            '<div class="pap-ops">' +
              '<button class="pap-op" data-op="edit" aria-label="改字卡">' + ICON.edit + '</button>' +
              '<button class="pap-op" data-op="del" aria-label="删字卡">' + ICON.del + '</button>' +
            '</div>' +
            '</article>';
        }).join('');
        $('#boardEmpty').hidden = list.length > 0;
        $('#boardEmpty').textContent = all.length ? '这一栏还是空的。' : '这里还是空的，写第一张字卡吧。';
      }
      if (current === 'settings') Settings.refresh();
    },
    renderPokes: function (pokes, q) {
      var list = pokes.map(function (t, i) { return { text: t, i: i }; }).filter(function (p) {
        return !q || p.text.indexOf(q) >= 0;
      });
      $('#board').innerHTML =
        '<div class="poke-panel">' +
          '<p class="poke-hint">这些句子用在「拍一拍」里：我拍 TA、TA 回拍，都会从这儿抽一条。</p>' +
          '<div class="poke-add"><input id="pokeNew" maxlength="40" placeholder="加一条，比如：捏了捏你的脸" aria-label="新的拍一拍动作">' +
          '<button class="mini" data-poke-add="1">加上</button></div>' +
          '<ul class="poke-list">' + (list.length ? list.map(function (p) {
            return '<li><span class="poke-t">' + esc(p.text) + '</span>' +
              '<button class="pap-op" data-poke-edit="' + p.i + '" aria-label="改这一条">' + ICON.edit + '</button>' +
              '<button class="pap-op" data-poke-del="' + p.i + '" aria-label="删这一条">' + ICON.del + '</button></li>';
          }).join('') : '<li class="poke-none">' + (pokes.length ? '没有匹配的动作。' : '还没有动作，加一条吧。') + '</li>') + '</ul>' +
        '</div>';
      $('#boardEmpty').hidden = true;
    },
    addPokeFromInput: function () {
      var inp = $('#pokeNew');
      if (!inp) return;
      var v = inp.value.trim();
      if (!v) { toast('还没写动作呢'); return; }
      if (!cardsFeature.addPoke(v)) { toast('这一条已经有了'); return; }
      inp.value = '';
      this.render();
      toast('加好了');
    },
    deletePoke: function (i) {
      var p = cardsFeature.pokes()[i];
      if (p == null) return;
      cardsFeature.removePoke(i);
      this.render();
      toast('删掉了');
    },
    editPoke: function (i) {
      var self = this;
      var p = cardsFeature.pokes()[i];
      if (p == null) return;
      dialog({
        title: '改一条拍一拍',
        body: '<input id="dPoke" type="text" maxlength="40" value="' + esc(p) + '">',
        actions: [
          { label: '算了', onClick: function (close) { close(); } },
          { label: '改', primary: true, onClick: function (close, scrim) {
            var v = scrim.querySelector('#dPoke').value.trim();
            if (!cardsFeature.updatePoke(i, v)) { toast('这个名字不行（空或重复）'); return; }
            close(); self.render(); toast('改好了');
          } }
        ]
      });
    },
    openCard: function (id) {
      var self = this;
      var card = id ? cardsFeature.cards().filter(function (c) { return c.id === id; })[0] : null;
      var groups = cardsFeature.groups().filter(function (g) { return g.special !== 'poke'; });
      var opts = '<option value="">未分组</option>' + groups.map(function (g) {
        return '<option value="' + esc(g.id) + '"' + (card && card.group === g.id ? ' selected' : '') + '>' + esc(g.name) + '</option>';
      }).join('');
      dialog({
        title: card ? '改一张字卡' : '写一张字卡',
        body: '<textarea id="dText" maxlength="300" placeholder="写一句想让她在某个时刻收到的话…">' + (card ? esc(card.text) : '') + '</textarea>' +
              '<select id="dGroup" aria-label="分组">' + opts + '</select>',
        actions: (card ? [{ label: '删掉', danger: true, onClick: function (close) { close(); self.confirmDelete(card.id); } }] : []).concat([
          { label: '算了', onClick: function (close) { close(); } },
          { label: card ? '保存' : '收好', primary: true, onClick: function (close, scrim) {
            var text = scrim.querySelector('#dText').value;
            var gid = scrim.querySelector('#dGroup').value;
            if (!String(text).trim()) { toast('还没写内容呢'); return; }
            var ok = card ? cardsFeature.update(card.id, text, gid) : cardsFeature.add(text, gid);
            if (!ok) { toast(card ? '这句和另一张重复了' : '这句已经在库里了'); return; }
            close();
            self.render();
            toast(card ? '改好了' : '收进字卡库了');
          } }
        ])
      });
    },
    confirmDelete: function (id) {
      var self = this;
      var card = cardsFeature.cards().filter(function (c) { return c.id === id; })[0];
      if (!card) return;
      dialog({
        title: '删掉这张卡',
        body: '<p>' + esc(card.text) + '</p>',
        actions: [
          { label: '留着', onClick: function (close) { close(); } },
          { label: '删掉', danger: true, onClick: function (close) {
            cardsFeature.remove(id);
            close();
            self.render();
            toast('删掉了');
          } }
        ]
      });
    },

    /* ---------- 分组管理 ---------- */
    manageGroups: function () {
      var self = this;
      var groups = cardsFeature.groups().filter(function (g) { return g.special !== 'poke'; });
      var all = cardsFeature.cards();
      var body = '<div class="g-list">' + (groups.length ? groups.map(function (g) {
        var n = all.filter(function (c) { return c.group === g.id; }).length;
        return '<div class="g-item" data-id="' + esc(g.id) + '"><span>' + esc(g.name) + '</span><small>' + n + ' 张</small>' +
          '<button class="mini" data-ren="' + esc(g.id) + '">改名</button>' +
          '<button class="mini" data-del="' + esc(g.id) + '">删</button></div>';
      }).join('') : '<p>还没有分组。分一分，找起来快些。</p>') + '</div>' +
      '<input id="dNewGroup" type="text" maxlength="16" placeholder="新分组名，比如 睡前">';
      var d = dialog({
        title: '字卡分组',
        body: body,
        actions: [
          { label: '关闭', onClick: function (close) { close(); } },
          { label: '新建分组', primary: true, onClick: function (close, scrim) {
            var name = scrim.querySelector('#dNewGroup').value.trim();
            if (!name) { toast('起个名字吧'); return; }
            var g = cardsFeature.addGroup(name);
            if (!g) { toast('这个名字已经有了'); return; }
            close(); self.render(); self.manageGroups();
          } }
        ]
      });
      d.el.addEventListener('click', function (e) {
        var ren = e.target.closest('[data-ren]');
        var del = e.target.closest('[data-del]');
        if (ren) {
          var gid = ren.getAttribute('data-ren');
          var g = groups.filter(function (x) { return x.id === gid; })[0];
          if (!g) return;
          d.close();
          dialog({
            title: '给分组改名',
            body: '<input id="dRename" type="text" maxlength="16" value="' + esc(g.name) + '">',
            actions: [
              { label: '算了', onClick: function (c) { c(); self.manageGroups(); } },
              { label: '改', primary: true, onClick: function (c, s) {
                if (!cardsFeature.renameGroup(g.id, s.querySelector('#dRename').value.trim())) { toast('这个名字不行'); return; }
                c(); self.render(); self.manageGroups();
              } }
            ]
          });
          return;
        }
        if (del) {
          var gid2 = del.getAttribute('data-del');
          var g2 = groups.filter(function (x) { return x.id === gid2; })[0];
          if (!g2) return;
          d.close();
          self.confirmDeleteGroup(g2);
        }
      });
    },
    confirmDeleteGroup: function (g) {
      var self = this;
      var n = cardsFeature.cards().filter(function (c) { return c.group === g.id; }).length;
      if (!n) {
        dialog({
          title: '删掉「' + g.name + '」',
          body: '<p>这个分组是空的，删掉不会影响任何字卡。</p>',
          actions: [
            { label: '留着', onClick: function (close) { close(); } },
            { label: '删掉', danger: true, onClick: function (close) {
              cardsFeature.removeGroup(g.id, 'move');
              close();
              if (self.gid === g.id) self.gid = '';
              self.render(); self.manageGroups();
              toast('分组删掉了');
            } }
          ]
        });
        return;
      }
      dialog({
        title: '「' + g.name + '」里还有 ' + n + ' 张字卡',
        body: '<p>选「只删分组」会把这 ' + n + ' 张移进「未分组」，不会丢；' +
              '选「连字卡一起删」则这 ' + n + ' 张一起消失，删掉就找不回来了。</p>',
        actions: [
          { label: '取消', onClick: function (close) { close(); } },
          { label: '只删分组', primary: true, onClick: function (close) {
            var r = cardsFeature.removeGroup(g.id, 'move');
            close();
            if (self.gid === g.id) self.gid = '';
            self.render(); self.manageGroups();
            toast(r.cards + ' 张进了未分组');
          } },
          { label: '连字卡一起删', danger: true, onClick: function (close) {
            var r = cardsFeature.removeGroup(g.id, 'delete');
            close();
            if (self.gid === g.id) self.gid = '';
            self.render(); self.manageGroups();
            toast('分组和组内 ' + r.cards + ' 张都删了');
          } }
        ]
      });
    },

    /* ---------- 更多 ---------- */
    moreMenu: function () {
      var self = this;
      dialog({
        title: '字卡库',
        body: '<div class="more-list">' +
          '<button type="button" class="more-btn" data-more="groups">分组管理（改名 / 删组）</button>' +
          '<button type="button" class="more-btn" data-more="dup">查重 · 合并重复的字卡</button>' +
          '<button type="button" class="more-btn" data-more="batch">批量添加（每行一张）</button>' +
          '<button type="button" class="more-btn" data-more="import">导入 milk 格式</button>' +
          '<button type="button" class="more-btn" data-more="export">导出（兼容 milk）</button>' +
          '</div>',
        actions: [{ label: '关闭', onClick: function (close) { close(); } }]
      }).el.addEventListener('click', function (e) {
        var b = e.target.closest('[data-more]');
        if (!b) return;
        var kind = b.getAttribute('data-more');
        var dlg = b.closest('.dlg');
        var closeBtn = dlg.querySelector('.acts .btn');
        if (closeBtn) closeBtn.click();
        if (kind === 'groups') self.manageGroups();
        else if (kind === 'dup') self.showDuplicates();
        else if (kind === 'batch') self.batchAdd();
        else if (kind === 'import') Settings.importCards();
        else if (kind === 'export') {
          download(cardsFeature.exportText(), '月笺字卡-' + Z.fmtDate(new Date()) + '.json', '字卡导出来了');
        }
      });
    },
    showDuplicates: function () {
      var self = this;
      var dups = cardsFeature.findDuplicates();
      if (!dups.length) { toast('没有重复的字卡'); return; }
      var rows = dups.map(function (g) {
        return '<div class="g-item"><span>' + esc(g[0]) + '</span><small>' + g[1].length + ' 张</small></div>';
      }).join('');
      dialog({
        title: '查重结果',
        body: '<p class="dlg-note">发现 ' + dups.length + ' 组重复，共 ' +
          dups.reduce(function (s, g) { return s + g[1].length; }, 0) + ' 张。合并后每组只留一张。</p>' +
          '<div class="g-list">' + rows + '</div>',
        actions: [
          { label: '算了', onClick: function (close) { close(); } },
          { label: '合并重复', primary: true, onClick: function (close) {
            var n = cardsFeature.mergeDuplicates();
            close(); self.render(); toast('删掉了 ' + n + ' 张重复字卡');
          } }
        ]
      });
    },
    batchAdd: function () {
      var self = this;
      var groups = cardsFeature.groups().filter(function (g) { return g.special !== 'poke'; });
      dialog({
        title: '批量添加字卡',
        body: '<textarea id="dBatch" placeholder="每行一张，重复的会自动跳过"></textarea>' +
          '<select id="dBatchGroup" aria-label="放进哪个分组"><option value="">未分组</option>' +
          groups.map(function (g) { return '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>'; }).join('') + '</select>',
        actions: [
          { label: '算了', onClick: function (close) { close(); } },
          { label: '加入', primary: true, onClick: function (close, scrim) {
            var text = scrim.querySelector('#dBatch').value;
            var gid = scrim.querySelector('#dBatchGroup').value;
            var n = cardsFeature.addMany(text.split('\n'), gid);
            if (!n) { toast('全是重复或空行'); return; }
            close(); self.render(); toast('加了 ' + n + ' 张');
          } }
        ]
      });
    }
  };

  /* ------------------------------------------------------------------ *
   * 链接测试(应用)  —— 你出题 / 梦角随机作答 / 同频曲线
   * 口径：reuse-hub features/link-test + sources/47_link-chart.js
   * ------------------------------------------------------------------ */
  var LK_ICON = {
    link: '<svg class="lk-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.4 14.6 14.6 9.4"/><path d="M10.4 7.4 12 5.8a3.6 3.6 0 0 1 5.1 5.1l-1.6 1.6"/><path d="M13.6 16.6 12 18.2a3.6 3.6 0 0 1-5.1-5.1l1.6-1.6"/></svg>'
  };

  function lkLinkFromPct(pct) {
    if (pct === 100) return 'link';
    if (pct >= 80) return 'warm';
    if (pct >= 60) return 'drift';
    if (pct >= 40) return 'blur';
    return 'lost';
  }
  function lkLabel(v) {
    return LK_LABEL[v] || LK_LABEL[lkLinkFromPct(Number(v) || 0)];
  }
  function lkRate(v) { return String(Math.round((Number(v) || 0) * 10) / 10); }
  function lkRowTime(ts) {
    var d = new Date(Number(ts) || Date.now());
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + Z.fmtTime(d);
  }
  function lkTaName() {
    return app && app.cur() ? (app.cur().name || 'TA') : 'TA';
  }

  /* 归一化只吃入参，不读全局（load 阶段 S 还没建好） */
  function lkNormQuiz(raw) {
    var r = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    var out = { qs: [], hist: [] };
    if (Array.isArray(r.qs)) {
      r.qs.forEach(function (x) {
        if (out.qs.length >= LK_MAX_Q) return;
        if (!x || typeof x !== 'object') return;
        var opts = (Array.isArray(x.opts) ? x.opts : [])
          .map(function (o) { return String(o == null ? '' : o).trim().slice(0, 60); })
          .filter(function (o) { return o !== ''; })
          .slice(0, LK_MAX_O);
        var q = String(x.q == null ? '' : x.q).trim().slice(0, 80);
        if (!q || opts.length < 2) return;
        var ans = parseInt(x.ans, 10);
        if (isNaN(ans) || ans < 0 || ans >= opts.length) ans = 0;
        out.qs.push({ q: q, opts: opts, ans: ans });
      });
    }
    if (Array.isArray(r.hist)) {
      r.hist.forEach(function (x) {
        if (!x || typeof x !== 'object') return;
        var pct = Math.max(0, Math.min(100, Math.round(Number(x.pct) || 0)));
        var rec = {
          ts: Number(x.ts) || 0,
          score: Number(x.score) || 0,
          total: Number(x.total) || 0,
          pct: pct,
          ta: Array.isArray(x.ta) ? x.ta.map(function (v) { return Number(v) || 0; }) : [],
          link: LK_LABEL[x.link] ? x.link : lkLinkFromPct(pct)
        };
        if (Array.isArray(x.details)) {
          rec.details = x.details.filter(function (d) { return d && typeof d === 'object'; }).map(function (d) {
            return {
              q: String(d.q == null ? '' : d.q),
              opts: (Array.isArray(d.opts) ? d.opts : []).map(function (o) { return String(o == null ? '' : o); }),
              ans: Number(d.ans) || 0,
              ta: Number(d.ta) || 0
            };
          });
        }
        if (Array.isArray(x.moods)) rec.moods = x.moods.map(function (m) { return String(m == null ? '' : m); }).filter(Boolean);
        out.hist.push(rec);
      });
      out.hist.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
      if (out.hist.length > LK_MAX_HIST) out.hist = out.hist.slice(out.hist.length - LK_MAX_HIST);
    }
    return out;
  }
  function lkNormAll(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    if (Array.isArray(raw.qs)) return { p1: lkNormQuiz(raw) };
    Object.keys(raw).forEach(function (k) { out[String(k)] = lkNormQuiz(raw[k]); });
    return out;
  }
  function lkReadAll() { return lkNormAll(new Z.Store('zk_').get('lq', null)); }
  function lkWriteAll(all) { new Z.Store('zk_').set('lq', all); }
  function lkBucket() {
    var all = lkReadAll();
    var cid = String((app && app.activeId) || 'p1');
    if (!all[cid]) all[cid] = { qs: [], hist: [] };
    return { all: all, b: all[cid], cid: cid };
  }

  /* 精确随机概率：逐题用**自己的**选项数做 DP；取整方式与成绩一致 */
  function lkRarity(rec) {
    var rows = rec && rec.details;
    var total = Number(rec && rec.total);
    if (!Array.isArray(rows) || !rows.length || !total) return null;
    var k = Number(rec.pct);
    if (!isFinite(k)) k = 0;
    var dist = { 0: 1 };
    for (var i = 0; i < rows.length; i++) {
      var n = (rows[i] && rows[i].opts) ? rows[i].opts.length : 0;
      if (n < 1) return null;
      var next = {};
      Object.keys(dist).forEach(function (raw) {
        var p = dist[raw], r = Number(raw);
        next[r] = (next[r] || 0) + p * (n - 1) / n;
        next[r + n] = (next[r + n] || 0) + p / n;
      });
      dist = next;
    }
    var probability = 0;
    Object.keys(dist).forEach(function (raw) {
      if (Math.round(Number(raw) / total * 100) >= k) probability += dist[raw];
    });
    probability = Math.max(0, Math.min(1, probability));
    return { probability: probability, rarity: 100 * (1 - probability) };
  }
  function lkRarityText(rec) {
    var r = lkRarity(rec);
    if (!r) return '这次没有保存题目明细，无法计算随机作答概率。';
    return '随机作答时，得到 ' + (Number(rec.pct) || 0) + ' 分或更高的概率为 ' +
      lkRate(r.probability * 100) + '% · 稀有度 ' + lkRate(r.rarity);
  }
  function lkPickMoods() {
    var list = cardsFeature ? cardsFeature.cards() : [];
    if (!list || !list.length) return ['字卡库还没有内容'];
    var pool = list.slice();
    var n = Math.min(pool.length, 2 + Math.floor(Math.random() * 2));
    var out = [];
    while (out.length < n && pool.length) {
      out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0].text);
    }
    return out;
  }

  var LinkTest = {
    view: 'run',
    range: 'week',
    cur: null,
    runData: null,
    runToken: 0,
    _runTimer: null,

    init: function () {
      var self = this;
      var add = $('#lkAdd');
      if (add) add.addEventListener('click', function () { self.addQuestion(); });
      var tabs = $('#lkTabs');
      if (tabs) tabs.addEventListener('click', function (e) {
        var b = e.target.closest('[data-lkview]');
        if (!b) return;
        self.view = b.getAttribute('data-lkview') === 'hist' ? 'hist' : 'run';
        self.cur = null;
        self.render();
        self.scrollTop();
      });
      var body = $('#linkBody');
      if (!body) return;
      body.addEventListener('click', function (e) {
        var t = e.target.closest('[data-act]');
        if (!t) return;
        var act = t.getAttribute('data-act');
        if (act === 'lk-add') self.addQuestion();
        else if (act === 'lk-run') self.run();
        else if (act === 'lk-cancel') { self.cancel(); self.render(); toast('这次先不记了'); }
        else if (act === 'lk-del') self.askDelete(parseInt(t.getAttribute('data-i'), 10));
        else if (act === 'lk-tab') {
          self.view = t.getAttribute('data-v') === 'hist' ? 'hist' : 'run';
          self.cur = null;
          self.render();
          self.scrollTop();
        } else if (act === 'lk-report') self.openReport(parseInt(t.getAttribute('data-i'), 10));
        else if (act === 'lk-report-back') {
          self.view = 'hist';
          self.cur = null;
          self.render();
          self.scrollTop();
        } else if (act === 'lk-range') {
          var v = t.getAttribute('data-v') === 'day' ? 'day' : 'week';
          if (v !== self.range) { self.range = v; self.paintChart(); }
        }
      });
    },

    enter: function () {
      this.cancel();
      this.view = 'run';
      this.cur = null;
      this.range = 'week';
      this.render();
      this.scrollTop();
    },
    scrollTop: function () {
      var p = $('#page-link');
      if (p) p.scrollTop = 0;
    },
    stats: function () {
      var b = lkBucket().b;
      var last = b.hist.length ? b.hist[b.hist.length - 1] : null;
      return { qs: b.qs.length, hist: b.hist.length, last: last ? (Number(last.pct) || 0) : null };
    },
    render: function () {
      var bk = lkBucket();
      var run = this.runData;
      var sub = $('#lkSub');
      if (sub) {
        sub.textContent = run
          ? (run.n + ' 道题 · ' + (run.phase === 'intro' ? '正在翻开题本' : '正在做第 ' + (run.step + 1) + ' / ' + run.n + ' 题'))
          : (bk.b.qs.length + ' 道题 · 测过 ' + bk.b.hist.length + ' 次');
      }
      var cnt = $('#lkHistCount');
      if (cnt) cnt.textContent = bk.b.hist.length;
      var add = $('#lkAdd');
      if (add) add.disabled = !!run;
      var view = this.view;
      var tabs = $('#lkTabs');
      if (tabs) {
        tabs.hidden = view === 'report' || !!run;
        $$('#lkTabs [data-lkview]').forEach(function (b) {
          var on = b.getAttribute('data-lkview') === view;
          b.classList.toggle('on', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
      }
      var body = $('#linkBody');
      if (!body) return;
      if (view === 'report') body.innerHTML = this.reportBody(this.cur);
      else if (view === 'hist') body.innerHTML = this.histBody(bk.b);
      else if (run) body.innerHTML = this.runnerBody();
      else body.innerHTML = this.runBody(bk.b);
    },

    chartHTML: function (hist) {
      var LC = LKChart;
      if (!LC) return '<div class="lk-chart" id="lkChart"></div>';
      var range = this.range === 'day' ? 'day' : 'week';
      var s = LC.stats(hist, range, Z.now());
      var pts = LC.points(hist, range, Z.now());
      var st = LC.statText(s);
      var text = LC.rangeText(range, s);
      var btns = LC.RANGES.map(function (r) {
        var on = r[0] === range;
        return '<button type="button" class="lk-rbtn' + (on ? ' on' : '') + '" data-act="lk-range" data-v="' + r[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + r[1] + '</button>';
      }).join('');
      return '<div class="lk-chart" id="lkChart">' +
        '<div class="lk-chart-head"><span class="lk-chart-title">同频曲线</span><div class="lk-range">' + btns + '</div></div>' +
        '<div class="lk-readings">' +
          '<span><b>' + st.avg + '</b><i>平均</i></span>' +
          '<span><b>' + st.max + '</b><i>最高</i></span>' +
          '<span><b>' + st.count + '</b><i>次数</i></span>' +
        '</div>' +
        '<div class="lk-chart-svg">' + LC.svg(pts, text) + '</div>' +
        '<p class="lk-chart-cap">' + esc(text) + '</p>' +
        (!s.count ? '<p class="lk-chart-empty">暂无测试记录</p>' : '') +
      '</div>';
    },
    paintChart: function () {
      var host = $('#lkChart');
      if (!host) return;
      host.outerHTML = this.chartHTML(lkBucket().b.hist);
    },

    runnerBody: function () {
      var st = this.runData;
      if (!st) return '';
      var ta = lkTaName();
      var n = Math.max(1, st.n);
      var step = Math.min(st.step, n - 1);
      var answered = st.phase === 'picked' ? st.step + 1 : st.step;
      /* 正在想的时候也给一点进度，别让第一题停在 0 像没开始 */
      var shown = st.phase === 'intro' ? 0 : (st.step + (st.phase === 'picked' ? 1 : 0.25));
      var pct = Math.round(shown / n * 1000) / 10;
      var h = '<div class="lk-runner" id="lkRunner" aria-live="polite">' +
        '<div class="lk-runner-head"><span>' + esc(ta) + ' 正在做</span><span>' +
          (st.phase === 'intro' ? '准备中' : ('第 ' + (step + 1) + ' / ' + n + ' 题')) +
        '</span></div>' +
        '<div class="lk-progress" role="progressbar" aria-label="做题进度" aria-valuemin="0" aria-valuemax="' + n + '" aria-valuenow="' + answered + '"><i style="width:' + pct + '%"></i></div>';
      if (st.phase === 'intro') {
        h += '<p class="lk-runner-intro">正在翻开题本' + this.thinkHTML() + '</p>';
      } else {
        var q = st.qs[st.step] || { q: '', opts: [] };
        var picked = st.phase === 'picked' ? st.picked : -1;
        h += '<div class="lk-runner-q"><span class="lk-qix">' + (st.step + 1) + '</span><b>' + esc(q.q) + '</b></div>' +
          '<div class="lk-runner-opts">' + q.opts.map(function (o, i) {
            return '<span class="lk-ropt' + (i === picked ? ' picked' : '') + '">' + esc(o) + '</span>';
          }).join('') + '</div>' +
          '<div class="lk-runner-foot"><span class="lk-runner-state">' + (st.phase === 'picked' ? '选好了，下一题…' : '正在想…') + '</span>' +
            (st.phase === 'picked' ? '' : this.thinkHTML()) + '</div>';
      }
      h += '<button type="button" class="lk-run-cancel" data-act="lk-cancel">先不做了</button>' +
        '<p class="lk-note lk-runner-note">' + esc(ta) + ' 一道一道做，做完才会存这一回。</p>' +
      '</div>';
      return h;
    },
    thinkHTML: function () {
      return '<span class="lk-think" aria-hidden="true"><i></i><i></i><i></i></span>';
    },

    runBody: function (b) {
      var ta = lkTaName();
      var h = '<p class="lk-hint">你出题、设标准答案；' + esc(ta) + ' 随机作答，答对越多说明这一回链接越稳。点右上角「加题」。</p>';
      if (!b.qs.length) {
        h += '<div class="lk-empty">' + LK_ICON.link + '<b>还没有题目</b><small>先加一道只有你知道答案的问题。</small></div>';
        h += '<div class="lk-actions"><button type="button" class="btn primary" data-act="lk-add">加一道题</button></div>';
      } else {
        h += '<div class="lk-qlist">' + b.qs.map(function (q, i) {
          return '<button type="button" class="lk-qcard" data-act="lk-del" data-i="' + i + '" aria-label="删除第 ' + (i + 1) + ' 题">' +
            '<span class="lk-qix">' + (i + 1) + '</span>' +
            '<span class="lk-qmain"><b>' + esc(q.q) + '</b><small>' + q.opts.length + ' 个选项 · 标准答案：' + esc(q.opts[q.ans] || '') + '</small></span>' +
            '<span class="lk-qdel">点一下删</span></button>';
        }).join('') + '</div>';
        h += '<div class="lk-actions">' +
          '<button type="button" class="btn primary" data-act="lk-run">让 ' + esc(ta) + ' 做一遍</button>' +
          '<button type="button" class="btn" data-act="lk-tab" data-v="hist">往期结果（' + b.hist.length + '）</button>' +
        '</div>';
      }
      h += this.chartHTML(b.hist);
      h += '<p class="lk-note">' + esc(ta) + ' 是完全随机作答的，没有 AI、没有偏好，也没有「关系越好越准」的隐藏加成；选项越多，猜中越值钱。每次点都会存一条新记录。</p>';
      return h;
    },

    histBody: function (b) {
      var h = this.chartHTML(b.hist);
      if (!b.hist.length) {
        return h + '<div class="lk-empty">' + LK_ICON.link + '<b>还没有测试记录</b><small>回到「测试」让 ' + esc(lkTaName()) + ' 做一遍。</small></div>' +
          '<div class="lk-actions"><button type="button" class="btn" data-act="lk-tab" data-v="run">去测试</button></div>';
      }
      h += '<div class="lk-hd"><span>时间</span><span>结果</span><span>链接</span></div>';
      for (var i = b.hist.length - 1; i >= 0; i--) {
        var r = b.hist[i] || {};
        h += '<button type="button" class="lk-row" data-act="lk-report" data-i="' + i + '" aria-label="回看这次结果">' +
          '<span class="lk-row-t">' + esc(lkRowTime(r.ts)) + '</span>' +
          '<span class="lk-row-r">' + (Number(r.score) || 0) + '/' + (Number(r.total) || 0) + '（' + (Number(r.pct) || 0) + '）</span>' +
          '<span class="lk-row-l">' + esc(lkLabel(r.link || lkLinkFromPct(r.pct))) + '</span></button>';
      }
      return h;
    },

    reportBody: function (rec) {
      if (!rec) {
        return '<div class="lk-empty">' + LK_ICON.link + '<b>这次结果找不到了</b><small>回到往期结果重新点一条。</small></div>' +
          '<div class="lk-actions"><button type="button" class="btn" data-act="lk-report-back">‹ 返回往期结果</button></div>';
      }
      var pct = Number(rec.pct) || 0;
      var label = lkLabel(rec.link || lkLinkFromPct(pct));
      var det = Array.isArray(rec.details) ? rec.details : null;
      var moods = (Array.isArray(rec.moods) && rec.moods.length) ? rec.moods : lkPickMoods();
      var h = '<button type="button" class="lk-back" data-act="lk-report-back">‹ 返回往期结果</button>';
      h += '<div class="lk-score">' +
        '<span class="lk-score-lab">' + esc(lkTaName()) + ' 的本次成绩</span>' +
        '<b class="lk-score-n">' + pct + '</b>' +
        '<p class="lk-score-meta">' + (Number(rec.score) || 0) + ' / ' + (Number(rec.total) || 0) + ' · ' + esc(label) + '</p>' +
        '<p class="lk-rarity">' + esc(lkRarityText(rec)) + '</p>' +
      '</div>';
      h += '<div class="lk-sec"><h3>这次抽到的感受<span>' + moods.length + ' 张</span></h3>' +
        '<div class="lk-moods">' + moods.map(function (m) { return '<span class="lk-mood">' + esc(m) + '</span>'; }).join('') + '</div></div>';
      h += '<div class="lk-sec"><h3>逐题明细<span>' + (det ? (det.length + ' 题') : '未保存') + '</span></h3>';
      if (!det || !det.length) {
        h += '<p class="lk-note">这次没有保存逐题明细，但分数和当时的链接感受还在这里。</p>';
      } else {
        h += '<div class="lk-qcmps">' + det.map(function (d, i) {
          var same = Number(d.ans) === Number(d.ta);
          var opts = Array.isArray(d.opts) ? d.opts : [];
          return '<div class="lk-qcmp' + (same ? ' same' : '') + '">' +
            '<div class="lk-qcmp-h"><span class="lk-qix">' + (i + 1) + '</span><b>' + esc(d.q || '未命名题目') + '</b>' +
              '<span class="lk-status ' + (same ? 'ok' : 'no') + '">' + (same ? '答对' : '答错') + '</span></div>' +
            '<div class="lk-qcmp-row"><span>标准答案</span><b>' + esc(opts[d.ans] || '未保存') + '</b></div>' +
            '<div class="lk-qcmp-row"><span>' + esc(lkTaName()) + ' 选了</span><b>' + esc(opts[d.ta] || '未作答') + '</b></div>' +
          '</div>';
        }).join('') + '</div>';
      }
      h += '</div>';
      return h;
    },

    addQuestion: function () {
      var self = this;
      dialog({
        title: '加一道题',
        body: '<label class="field"><span>题目</span><input id="lkQ" maxlength="60" placeholder="如：我最喜欢在什么时候写字卡？"></label>' +
          '<label class="field"><span>选项（每行一个，最多 6 个）</span><textarea id="lkOpts" rows="4" placeholder="清晨&#10;傍晚&#10;睡不着的时候"></textarea></label>' +
          '<label class="field"><span>标准答案（第几行，从 1 开始）</span><input id="lkAns" type="number" min="1" max="6" step="1" placeholder="如：3"></label>',
        actions: [
          { label: '取消', onClick: function (close) { close(); } },
          { label: '加进去', primary: true, onClick: function (close, scrim) {
            var q = String(scrim.querySelector('#lkQ').value || '').trim();
            if (!q) { toast('写个题目吧'); return; }
            var opts = String(scrim.querySelector('#lkOpts').value || '').split(/\r?\n/)
              .map(function (s) { return s.trim().slice(0, 60); })
              .filter(function (s) { return s !== ''; });
            if (opts.length < 2) { toast('至少两个选项'); return; }
            if (opts.length > LK_MAX_O) opts.length = LK_MAX_O;   /* 超 6 个静默截断 */
            var ans = parseInt(scrim.querySelector('#lkAns').value, 10) - 1;  /* 界面 1 基 → 存档 0 基 */
            if (isNaN(ans) || ans < 0 || ans >= opts.length) { toast('标准答案填 1~' + opts.length); return; }
            var bk = lkBucket();
            if (bk.b.qs.length >= LK_MAX_Q) { toast('最多 ' + LK_MAX_Q + ' 道题'); return; }
            bk.b.qs.push({ q: q.slice(0, 80), opts: opts, ans: ans });
            lkWriteAll(bk.all);
            close();
            self.view = 'run';
            self.cur = null;
            self.render();
            setTimeout(function () {
              var p = $('#page-link');
              if (p) p.scrollTop = p.scrollHeight;
            }, 30);
            toast('加好了');
          } }
        ]
      });
    },
    askDelete: function (i) {
      var self = this;
      var bk = lkBucket();
      var q = bk.b.qs[i];
      if (!q) return;
      dialog({
        title: '删掉这道题',
        body: '<p>' + esc(q.q) + '</p><p class="dlg-note">已经测过的往期结果不受影响（它们是快照）。</p>',
        actions: [
          { label: '留着', onClick: function (close) { close(); } },
          { label: '删掉', danger: true, onClick: function (close) {
            var bk2 = lkBucket();
            if (!bk2.b.qs[i]) { close(); return; }
            bk2.b.qs.splice(i, 1);
            lkWriteAll(bk2.all);
            close();
            self.cur = null;
            if (self.view === 'report') self.view = 'run';
            self.render();
            toast('删掉了');
          } }
        ]
      });
    },
    run: function () {
      var bk = lkBucket();
      if (!bk.b.qs.length) { toast('先加一道题'); return null; }
      if (this.runData) return null;
      var self = this;
      var qs = bk.b.qs.map(function (q) { return { q: q.q, opts: q.opts.slice(), ans: q.ans }; });
      var answers = qs.map(function (q) { return Math.floor(Math.random() * q.opts.length); });
      var n = qs.length;
      var per = Math.max(260, Math.min(1000, Math.round(3000 / n)));
      var think = Math.max(180, Math.round(per * 0.62));
      var hold = Math.max(120, per - think);
      var state = { token: ++this.runToken, qs: qs, answers: answers, n: n, step: 0, phase: 'intro', picked: -1, per: per };
      this.runData = state;
      this.cur = null;
      this.view = 'run';
      this.render();
      this.scrollTop();

      function alive() {
        return !!self.runData && self.runData.token === state.token && self.runToken === state.token;
      }
      function ask() {
        if (!alive()) return;
        state.phase = 'think';
        state.picked = -1;
        self.render();
        self._runTimer = setTimeout(function () {
          if (!alive()) return;
          state.phase = 'picked';
          state.picked = state.answers[state.step];
          self.render();
          self._runTimer = setTimeout(function () {
            if (!alive()) return;
            state.step += 1;
            if (state.step >= n) { self.finish(state); return; }
            ask();
          }, hold);
        }, think);
      }
      this._runTimer = setTimeout(function () { if (alive()) ask(); }, 550);
      return state;
    },
    cancel: function () {
      if (this._runTimer) { clearTimeout(this._runTimer); this._runTimer = null; }
      if (this.runData) {
        this.runData = null;
        this.runToken += 1;
      }
    },
    finish: function (state) {
      if (!state || !this.runData || this.runData.token !== state.token) return null;
      if (this._runTimer) { clearTimeout(this._runTimer); this._runTimer = null; }
      var details = [], ta = [], score = 0, total = 0;
      state.qs.forEach(function (q, i) {
        var r = Math.max(0, Math.min(q.opts.length - 1, Number(state.answers[i]) || 0));
        ta.push(r);
        details.push({ q: q.q, opts: q.opts.slice(), ans: q.ans, ta: r });
        var w = q.opts.length;
        total += w;
        if (r === q.ans) score += w;
      });
      var pct = total ? Math.round(score / total * 100) : 0;
      var rec = {
        ts: Z.now(), score: score, total: total, pct: pct, ta: ta,
        link: lkLinkFromPct(pct), details: details, moods: lkPickMoods()
      };
      var bk = lkBucket();
      bk.b.hist.push(rec);
      if (bk.b.hist.length > LK_MAX_HIST) bk.b.hist = bk.b.hist.slice(bk.b.hist.length - LK_MAX_HIST);
      lkWriteAll(bk.all);
      this.runToken += 1;
      this.runData = null;
      this.view = 'report';
      this.cur = rec;
      this.render();
      this.scrollTop();
      return rec;
    },
    openReport: function (i) {
      var bk = lkBucket();
      var rec = bk.b.hist[i];
      if (!rec) return false;
      this.view = 'report';
      this.cur = rec;
      this.render();
      this.scrollTop();
      return true;
    },
    _debug: {
      linkFromPct: lkLinkFromPct,
      label: lkLabel,
      rarity: lkRarity,
      rarityText: lkRarityText,
      norm: lkNormQuiz,
      readAll: lkReadAll
    }
  };

  /* ------------------------------------------------------------------ *
   * 自由组句：13 类词 / 七位模板 / 每张回复各自掷 sayJoinP
   * 口径照 reuse-hub features/say + sources/47_say-core.js；UI 用 50 的纸面。
   * ------------------------------------------------------------------ */
  var SAY_ICON = {
    close: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>'
  };

  function sayCid() { return (app && app.activeId) || 'p1'; }

  function sayNormAll(raw) {
    var out = {};
    if (!SayCore) return out;
    if (Array.isArray(raw) || (raw && Array.isArray(raw.groups))) {
      out[sayCid()] = SayCore.normalize(raw);
      return out;
    }
    if (raw && typeof raw === 'object') {
      Object.keys(raw).forEach(function (cid) {
        if (!cid || raw[cid] == null) return;
        out[cid] = SayCore.normalize(raw[cid]);
      });
    }
    if (!out[sayCid()]) out[sayCid()] = SayCore.normalize(null);
    return out;
  }
  function sayReadAll() {
    return sayNormAll(new Z.Store('zk_').get('say', null));
  }
  function sayWriteAll(all) {
    new Z.Store('zk_').set('say', all);
  }
  function sayBucket() {
    var all = sayReadAll();
    var cid = sayCid();
    if (!all[cid]) all[cid] = SayCore ? SayCore.normalize(null) : [];
    return { all: all, lib: all[cid] };
  }

  var SayApp = {
    group: 'pron',
    tryText: '',

    init: function () {
      var self = this;
      var add = $('#sayAdd');
      if (add) add.addEventListener('click', function () { self.openAdd(self.group); });
      var body = $('#sayBody');
      if (!body) return;
      body.addEventListener('click', function (e) {
        var t = e.target.closest('[data-act]');
        if (!t) return;
        var act = t.getAttribute('data-act');
        if (act === 'say-tab') {
          self.group = t.getAttribute('data-k');
          self.tryText = '';
          self.render();
        } else if (act === 'say-try') {
          self.tryIt();
        } else if (act === 'say-add') {
          self.openAdd(t.getAttribute('data-k'));
        } else if (act === 'say-del') {
          self.delWord(t.getAttribute('data-k'), t.getAttribute('data-w'));
        }
      });
    },

    enter: function () {
      this.group = 'pron';
      this.tryText = '';
      this.render();
      var p = $('#page-say');
      if (p) p.scrollTop = 0;
    },

    lib: function () { return sayBucket().lib; },
    stats: function () {
      var lib = this.lib();
      var st = SayCore ? SayCore.stats(lib) : { groups: 0, total: 0 };
      return { groups: st.groups, total: st.total, on: !!settings.sayOn, joinP: Math.round(clampNum(settings.sayJoinP, 0, 100, 60)) };
    },
    line: function () {
      if (!SayCore) return '';
      return SayCore.maybeSpeak(settings, this.lib(), Math.random);
    },

    render: function () {
      if (!SayCore) {
        var empty = $('#sayBody');
        if (empty) empty.innerHTML = '<div class="lk-empty"><b>自由组句没有加载</b><small>检查 features/say-core.js 是否在 app.js 之前引入。</small></div>';
        return;
      }
      var body = $('#sayBody');
      if (!body) return;
      var lib = this.lib();
      var st = SayCore.stats(lib);
      var cur = SayCore.groupOf(lib, this.group) || lib[0];
      if (!cur) { body.innerHTML = '<div class="lk-empty"><b>词库空了</b><small>刷新一下，内置词会回来。</small></div>'; return; }
      this.group = cur.k;

      var sub = $('#saySub');
      if (sub) sub.textContent = st.groups + ' 类词 · 共 ' + st.total + ' 个';

      var h = '<div class="say-try">' +
        '<div class="say-try-head"><span>试一句</span><button type="button" class="mini say-try-btn" data-act="say-try">换一句</button></div>' +
        '<p class="say-try-line' + (this.tryText ? '' : ' is-empty') + '">' + esc(this.tryText || '点「换一句」，看看这些词能拼出什么。') + '</p>' +
        '<p class="say-hint">这一句只在这里试，不发出去；聊天里每张回复按「设置 → 自由组句」的概率决定造句还是普通字卡。</p>' +
      '</div>';

      h += '<div class="say-tabs" role="tablist" aria-label="词性分类">' + lib.map(function (g) {
        var on = g.k === cur.k;
        return '<button type="button" class="say-tab' + (on ? ' on' : '') + '" role="tab" aria-selected="' + on + '" data-act="say-tab" data-k="' + esc(g.k) + '">' +
          '<span>' + esc(g.nm) + '</span><i>' + g.words.length + '</i></button>';
      }).join('') + '</div>';

      h += '<div class="say-group">' +
        '<div class="say-group-head"><span class="say-group-name">' + esc(cur.nm) + ' · ' + cur.words.length + ' 个</span>' +
          '<button type="button" class="mini say-add-btn" data-act="say-add" data-k="' + esc(cur.k) + '">＋ 加词</button></div>' +
        '<div class="say-words">' + cur.words.map(function (w) {
          return '<span class="say-word">' + esc(w) +
            '<button type="button" class="say-word-del" data-act="say-del" data-k="' + esc(cur.k) + '" data-w="' + esc(w) + '" aria-label="删掉「' + esc(w) + '」">' + SAY_ICON.close + '</button></span>';
        }).join('') + '</div>' +
      '</div>';

      h += '<p class="say-note">词按词性分成 13 类；每组至少留一个词，删到最后一个会提示。空词库没试过的组会用内置词兜底。造句是模板生成的，不是 AI。</p>';
      body.innerHTML = h;
    },

    tryIt: function () {
      this.tryText = (SayCore && SayCore.make(settings, this.lib(), Math.random)) || '这次没拼出来，再点一次。';
      this.render();
    },

    openAdd: function (k) {
      var self = this;
      if (!SayCore) return;
      var lib = this.lib();
      var options = lib.map(function (g) {
        return '<option value="' + esc(g.k) + '"' + (g.k === (k || self.group) ? ' selected' : '') + '>' + esc(g.nm) + '（' + g.words.length + '）</option>';
      }).join('');
      dialog({
        title: '加一个词',
        body: '<label class="field"><span>词条（最多 20 字）</span><input id="sayWord" maxlength="20" autocomplete="off" placeholder="如：窗边"></label>' +
          '<label class="field"><span>放进哪一类</span><select id="sayPos">' + options + '</select></label>',
        actions: [
          { label: '取消', onClick: function (close) { close(); } },
          { label: '加进去', primary: true, onClick: function (close, scrim) {
            var word = String(scrim.querySelector('#sayWord').value || '').trim().slice(0, 20);
            var cid = scrim.querySelector('#sayPos').value || self.group;
            if (!word) { toast('先写一个词吧'); return; }
            var bk = sayBucket();
            var g = SayCore.groupOf(bk.lib, cid);
            if (!g) return;
            if (g.words.indexOf(word) >= 0) { toast('这一类里已经有「' + word + '」了'); return; }
            var name = g.nm;
            g.words.push(word);
            sayWriteAll(bk.all);
            close();
            self.group = cid;
            self.render();
            toast('已加进「' + name + '」。');
          } }
        ]
      });
    },

    delWord: function (k, w) {
      if (!SayCore) return;
      var bk = sayBucket();
      var g = SayCore.groupOf(bk.lib, k);
      if (!g) return;
      if (g.words.length <= 1) { toast('这一类至少留一个词'); return; }
      g.words = g.words.filter(function (x) { return x !== w; });
      sayWriteAll(bk.all);
      this.render();
      toast('删掉了「' + w + '」');
    },

    _debug: {
      core: SayCore,
      norm: sayNormAll,
      readAll: sayReadAll,
      writeAll: sayWriteAll,
      bucket: sayBucket,
      stats: function () {
        var st = SayApp.stats();
        return st;
      }
    }
  };

  /* ------------------------------------------------------------------ *
   * 应用入口
   * ------------------------------------------------------------------ */
  var Apps = {
    init: function () {
      var page = $('#page-apps');
      if (!page) return;
      page.addEventListener('click', function (e) {
        var b = e.target.closest('[data-app]');
        if (!b) return;
        var v = b.getAttribute('data-app');
        if (v === 'link') go('link');
        else if (v === 'say') go('say');
      });
    },
    render: function () {
      var st = LinkTest.stats();
      var sub = $('#appLinkSub');
      if (sub) {
        sub.textContent = st.qs
          ? (st.qs + ' 道题 · ' + (st.hist ? ('测过 ' + st.hist + ' 次' + (st.last !== null ? ' · 最近 ' + st.last : '')) : '还没测过'))
          : '还没有题目';
      }
      var ss = SayApp.stats();
      var ssub = $('#appSaySub');
      if (ssub) ssub.textContent = ss.on
        ? (ss.groups + ' 类词 · ' + ss.total + ' 个 · 造句 ' + ss.joinP + '%')
        : '关着 · 只走字卡';
      var cnt = $('#appCount');
      if (cnt) cnt.textContent = '2 个';
    }
  };

  /* ------------------------------------------------------------------ *
   * 报头时间 / 尘点
   * ------------------------------------------------------------------ */
  function clock() {
    var d = new Date();
    var p = function (n) { return ('0' + n).slice(-2); };
    $('#clock').textContent = p(d.getHours()) + ':' + p(d.getMinutes());
    $('#dateText').textContent = p(d.getMonth() + 1) + '.' + p(d.getDate());
  }

  function dust() {
    var box = $('#dust');
    if (!box || box.children.length) return;
    var frag = document.createDocumentFragment();
    for (var i = 0; i < 14; i++) {
      var s = document.createElement('i');
      s.style.left = (6 + Math.random() * 88) + '%';
      s.style.top = (10 + Math.random() * 80) + '%';
      s.style.animationDelay = (-Math.random() * 22) + 's';
      s.style.animationDuration = (16 + Math.random() * 16) + 's';
      frag.appendChild(s);
    }
    box.appendChild(frag);
  }

  /* ------------------------------------------------------------------ *
   * 安卓返回键（打包成 App 后才挂得上；浏览器里整段空转）
   * Capacitor 8 的 BridgeActivity 不处理返回键，不接管就是按一下直接退出。
   * 静态站里 Capacitor.Plugins 为空，走桥上通用的 addListener。
   * ------------------------------------------------------------------ */
  function shellBack() {
    var scrims = document.querySelectorAll('.scrim');
    if (scrims.length) { scrims[scrims.length - 1].click(); return true; }
    if (document.querySelector('#page-chat .zk-sheet')) {
      if (chatFeature && chatFeature.closeMenu) chatFeature.closeMenu();
      return true;
    }
    var qbar = document.querySelector('#page-chat .zk-qbar');
    if (qbar && !qbar.hidden) {
      var qx = qbar.querySelector('[data-op="q-cancel"]');
      if (qx) { qx.click(); return true; }
    }
    if (current === 'link') {
      if (LinkTest.runData) { LinkTest.cancel(); LinkTest.render(); return true; }
      if (LinkTest.cur) { LinkTest.view = 'hist'; LinkTest.cur = null; LinkTest.render(); LinkTest.scrollTop(); return true; }
      if (LinkTest.view === 'hist') { LinkTest.view = 'run'; LinkTest.render(); LinkTest.scrollTop(); return true; }
      go('apps'); return true;
    }
    if (current === 'say') { go('apps'); return true; }
    if (current !== 'chat') { go('chat'); return true; }
    return false;
  }
  window.shellBack = shellBack;

  function armBack(n) {
    var C = window.Capacitor;
    if (C && typeof C.addListener === 'function') {
      C.addListener('App', 'backButton', function () {
        if (shellBack()) return;
        if (typeof C.nativePromise === 'function') C.nativePromise('App', 'exitApp');
      });
      return;
    }
    if (n < 30) setTimeout(function () { armBack(n + 1); }, 300);
  }

  /* ------------------------------------------------------------------ *
   * 启动
   * ------------------------------------------------------------------ */
  function boot() {
    loadSettings();
    seed();
    buildApp();
    seedCards();
    definePages();
    bindNav();
    Settings.init();
    Library.init();
    Apps.init();
    LinkTest.init();
    SayApp.init();
    applySettings();

    clock();
    setInterval(clock, 20000);
    dust();
    go((location.hash || '#chat').slice(1) || 'chat', true);
    setTimeout(function () {
      var m = $('#page-chat .zk-msgs');
      if (m) m.scrollTop = m.scrollHeight;
    }, 260);

    window.MonthNote = {
      app: app,
      Z: Z,
      storage: ZIDB,
      media: Media,
      pages: PAGES,
      go: go,
      toast: toast,
      dialog: dialog,
      settings: function () { return settings; },
      setSettings: setSettings,
      autoMsg: taAutoMessage,
      cards: function () { return cardsFeature; },
      chat: function () { return chatFeature; },
      link: LinkTest,
      linkChart: LKChart,
      say: SayApp,
      sayCore: SayCore,
      apps: Apps,
      library: Library,
      settingsPage: Settings,
      boot: storageInfo,
      ready: true,
      refreshAll: function () { Library.render(); Settings.refresh(); Apps.render(); }
    };
    armBack(0);
  }

  ZIDB.boot().then(function (info) {
    storageInfo = info;
    boot();
  }).catch(function (e) {
    /* boot() 自己不会 reject;这里只兜底异常,仍需把页面点亮 */
    console.error('[月笺] 启动失败', e);
    storageInfo = { mode: 'error', error: String(e && e.message || e) };
    try { boot(); } catch (e2) { console.error('[月笺] 二次启动失败', e2); }
  });
})();
