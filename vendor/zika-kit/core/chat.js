/*
 * zika-kit / core/chat.js
 * 聊天底盘:消息流、字卡回复、引用/复制、双向撤回、拍一拍、已读不回。
 *
 * 底盘自带一份最小样式(挂在 .zk-chat 内部),壳可以整体覆盖 —— 删掉这份注入会让
 * 头像变方块、消息不分左右、气泡撑满整行,所以 <style> 必须保留。
 *
 * 事件:
 *   emit 'chat:user-msg'   {text, sid}
 *   emit 'chat:ta-msg'     {text, sid, who}
 *   emit 'chat:poke'       {who, text, sid}
 *   emit 'chat:card-click' {type, payload, msg}
 *   emit 'chat:fav-request'{msg, sid}
 *   on   'session:switch'  / 'chat:mark-read' / 'profile:changed'
 *
 * 宿主需要提供:
 *   ctx.store / ctx.bus / ctx.cur() / ctx.activeId / ctx.me
 *   ctx.settings()        当前设置(实时对象,改完立即生效)
 *   ctx.later.after(ms,fn)延迟通道(拍一拍回拍、TA 5 秒后撤回走这里)
 *   ctx.avHTML(who)       头像内层 HTML(<img> 或首字)
 *   ctx.drawCards(n)      从字卡库抽 n 张不重复的卡(文本数组)
 *   ctx.pokePool()        拍一拍动作池(字符串数组)
 *   ctx.toast(msg)
 */
(function (global) {
  'use strict';
  var Z = global.ZikaKit;

  var CSS = [
    '.zk-chat{position:relative;display:flex;flex-direction:column;height:100%;background:var(--zk-bg,#fff);color:var(--zk-text,#222);font-family:var(--zk-font,system-ui);border-radius:var(--zk-radius,14px);overflow:hidden;box-shadow:var(--zk-shadow,0 2px 12px rgba(0,0,0,.08));}',
    '.zk-chat *{box-sizing:border-box;}',
    '.zk-chat-header{display:flex;align-items:center;gap:10px;padding:12px 16px;background:var(--zk-card,#fafafa);border-bottom:1px solid var(--zk-border,#e8e8e8);}',
    '.zk-avatar{position:relative;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;background:var(--zk-accent,#f88f50);color:#fff;font-size:18px;flex:none;overflow:hidden;border:none;padding:0;}',
    '.zk-avatar img{width:100%;height:100%;object-fit:cover;display:block;}',
    '.zk-av-in{display:flex;align-items:center;justify-content:center;width:100%;height:100%;}',
    '.zk-av-txt{line-height:1;}',
    '.zk-hd-main{min-width:0;}',
    '.zk-chat-header b{font-size:15px;}.zk-chat-header small{display:block;color:var(--zk-muted,#999);font-size:11px;}',
    '.zk-msgs{flex:1;overflow-y:auto;padding:14px 14px 6px;display:flex;flex-direction:column;gap:10px;-webkit-overflow-scrolling:touch;background-image:var(--chat-wall,none);background-size:cover;background-position:center;}',
    '.zk-msg{max-width:82%;display:flex;gap:8px;align-items:flex-start;}',
    '.zk-msg .zk-avatar{width:28px;height:28px;font-size:14px;}',
    '.zk-msg.me{flex-direction:row-reverse;align-self:flex-end;}',
    '.zk-stack{display:flex;flex-direction:column;min-width:0;}',
    '.zk-msg.me .zk-stack{align-items:flex-end;}',
    '.zk-bubble{padding:9px 13px;border-radius:14px;background:var(--zk-card,#f2f2f2);font-size:14px;line-height:1.55;word-break:break-word;box-shadow:0 1px 2px rgba(0,0,0,.04);border:none;text-align:left;color:inherit;font:inherit;max-width:100%;cursor:pointer;}',
    '.zk-text{white-space:pre-wrap;}',
    '.zk-msg.me .zk-bubble{background:var(--zk-accent,#f88f50);color:#fff;border-bottom-right-radius:4px;}',
    '.zk-msg.ta .zk-bubble{border-bottom-left-radius:4px;}',
    '.zk-msg.sys{align-self:center;max-width:92%;}',
    '.zk-msg.sys .zk-bubble{background:transparent;box-shadow:none;color:var(--zk-muted,#999);font-size:12px;text-align:center;cursor:default;}',
    '.zk-msg .zk-time{font-size:10px;color:var(--zk-muted,#bbb);margin-top:2px;}',
    '.zk-typing{display:inline-flex;gap:4px;padding:2px 2px;cursor:default;}',
    '.zk-typing i{width:6px;height:6px;border-radius:50%;background:var(--zk-muted,#999);animation:zk-bounce 1s infinite;}',
    '.zk-typing i:nth-child(2){animation-delay:.15s;}.zk-typing i:nth-child(3){animation-delay:.3s;}',
    '@keyframes zk-bounce{0%,100%{transform:translateY(0);opacity:.4}50%{transform:translateY(-4px);opacity:1}}',
    '.zk-inputbar{display:flex;gap:8px;padding:10px 12px;background:var(--zk-bg,#fff);border-top:1px solid var(--zk-border,#eee);align-items:center;}',
    '.zk-inputbar input{flex:1;min-width:0;padding:10px 14px;border-radius:999px;border:1px solid var(--zk-border,#ddd);background:var(--zk-card,#f7f7f7);color:var(--zk-text,#222);font-size:14px;outline:none;}',
    '.zk-inputbar input:focus{border-color:var(--zk-accent,#f88f50);}',
    '.zk-btn{border:none;cursor:pointer;border-radius:999px;background:var(--zk-accent,#f88f50);color:#fff;padding:10px 18px;font-size:14px;transition:.15s;}',
    '.zk-btn:active{transform:scale(.95);}',
    '.zk-poke-btn{flex:none;width:34px;height:34px;border-radius:50%;border:1px solid var(--zk-border,#ddd);background:transparent;color:var(--zk-muted,#888);display:grid;place-items:center;padding:0;cursor:pointer;}',
    '.zk-poke-btn svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}',
    '.zk-poke-btn:hover{color:var(--zk-accent,#f88f50);border-color:var(--zk-accent,#f88f50);}',
    '.zk-special{border-bottom-right-radius:14px;border-bottom-left-radius:14px;}',
    '.zk-who{font-size:11px;color:var(--zk-muted,#999);margin-bottom:2px;padding-left:2px;}',
    '.zk-fav{font-size:12px;cursor:pointer;opacity:0;transition:.15s;align-self:flex-start;margin-top:14px;flex:none;}',
    '.zk-msg:hover .zk-fav{opacity:.6;}.zk-fav:hover{opacity:1!important;transform:scale(1.15);}',
    '.zk-card-holder{cursor:pointer;background:var(--zk-card,#fafafa);border:1px solid var(--zk-border,#e8e8e8);border-radius:12px;padding:10px 12px;font-size:13px;max-width:240px;color:var(--zk-text,#333);text-align:left;}',
    '.zk-card-lines{display:flex;flex-direction:column;gap:5px;}',
    '.zk-card-line{display:block;padding:7px 11px;border-radius:3px;background:rgba(255,255,255,.55);border:1px solid rgba(150,132,118,.22);font-size:13.5px;line-height:1.75;text-align:left;}',
    '.zk-msg.me .zk-card-line{background:rgba(255,255,255,.22);border-color:rgba(255,255,255,.35);color:inherit;}',
    '.zk-quote{display:block;width:100%;text-align:left;border:none;border-left:2px solid var(--zk-accent,#c48e99);background:rgba(127,127,127,.10);border-radius:2px;padding:5px 8px;margin:0 0 7px;font:inherit;cursor:pointer;color:inherit;}',
    '.zk-quote b{display:block;font-size:10.5px;font-weight:400;opacity:.75;}',
    '.zk-quote span{display:block;font-size:11.5px;line-height:1.55;opacity:.85;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}',
    '.zk-qbar{display:flex;align-items:center;gap:8px;padding:7px 12px;background:var(--zk-card,#fafafa);border-top:1px solid var(--zk-border,#eee);}',
    '.zk-qbar[hidden]{display:none;}',
    '.zk-qbar-main{flex:1;min-width:0;border-left:2px solid var(--zk-accent,#c48e99);padding-left:8px;display:flex;flex-direction:column;}',
    '.zk-qbar-main b{font-size:10.5px;font-weight:400;opacity:.7;}',
    '.zk-qbar-main span{font-size:11.5px;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.zk-qbar-x{flex:none;width:22px;height:22px;border-radius:50%;border:none;background:transparent;color:var(--zk-muted,#999);cursor:pointer;display:grid;place-items:center;}',
    '.zk-qbar-x:hover{background:rgba(127,127,127,.14);}',
    '.zk-qbar-x svg{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round}',
    '.zk-recall-line,.zk-poke-line{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--zk-muted,#999);line-height:1.7;max-width:100%;}',
    '.zk-poke-line svg,.zk-recall-line svg{width:13px;height:13px;flex:none;fill:none;stroke:currentColor;stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round}',
    '.zk-recall .zk-recall-line em{font-style:normal;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:70%;}',
    '.zk-poke-hit{animation:zk-poke-shake .5s ease-in-out;}',
    '@keyframes zk-poke-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-4px)}45%{transform:translateX(3px)}70%{transform:translateX(-2px)}}',
    '.zk-sheet{position:absolute;inset:0;z-index:40;display:flex;flex-direction:column;justify-content:flex-end;}',
    '.zk-sheet-bg{position:absolute;inset:0;background:rgba(40,32,30,.18);}',
    '.zk-sheet-card{position:relative;background:var(--zk-bg,#fff);border-top:1px solid var(--zk-border,#e8e8e8);border-radius:10px 10px 0 0;padding:8px 10px calc(10px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:2px;box-shadow:0 -12px 30px -24px rgba(60,40,35,.6);animation:zk-sheet-up .22s cubic-bezier(.22,1,.36,1);}',
    '@keyframes zk-sheet-up{from{transform:translateY(18px);opacity:.4}to{transform:none;opacity:1}}',
    '.zk-sheet-op{display:flex;align-items:center;gap:10px;width:100%;padding:11px 12px;border:none;border-radius:6px;background:transparent;color:var(--zk-text,#333);font:inherit;font-size:13.5px;text-align:left;cursor:pointer;}',
    '.zk-sheet-op:hover{background:rgba(127,127,127,.10);}',
    '.zk-sheet-op svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round;opacity:.8;}',
    '.zk-sheet-op.zk-danger{color:#a24f45;}',
    '.zk-sheet-cancel{margin-top:4px;padding:10px;border:none;border-top:1px solid var(--zk-border,#eee);background:transparent;color:var(--zk-muted,#888);font:inherit;font-size:12.5px;cursor:pointer;text-align:center;}',
    '.zk-sheet-note{margin:6px 10px 10px;font-size:11.5px;line-height:1.9;color:var(--zk-muted,#888);}',
    '.zk-sheet-row{display:flex;gap:8px;padding:0 10px 4px;}',
    '.zk-sheet-row button{flex:1;padding:10px;border-radius:6px;border:1px solid var(--zk-border,#e8e8e8);background:transparent;color:var(--zk-text,#333);font:inherit;font-size:13px;cursor:pointer;}',
    '.zk-sheet-row button.zk-danger{background:#a24f45;color:#fff;border-color:transparent;}',
    '.zk-empty{margin:auto 8px;text-align:center;font-size:12px;line-height:2;color:var(--zk-muted,#999);}',
    '.zk-msg.is-jump .zk-bubble{animation:zk-flash 1.1s ease-in-out 2;}',
    '@keyframes zk-flash{0%,100%{box-shadow:0 1px 2px rgba(0,0,0,.04)}50%{box-shadow:0 0 0 3px rgba(196,142,153,.45)}}'
  ].join('');

  var DEFAULT_POKES = ['戳了戳', '拍了拍', '轻轻碰了碰', '用猫爪按了按', '揉了揉头发', '戳了戳脸颊', '拉了拉衣角', '弹了一下脑门', '拍了拍肩膀', '碰了碰手背', '捏了捏脸', '敲了敲额头', '抱了一下', '点了点鼻尖', '顺了顺头发', '用指尖点了点'];
  var Q_POOL_N = 8;
  var Q_POOL_MS = 30 * 60 * 1000;
  var RECALL_DELAY = 5000;

  var ICON = {
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="8.5" width="10.5" height="10.5" rx="1.4"/><path d="M6 15.5H5.2A1.2 1.2 0 0 1 4 14.3V5.2A1.2 1.2 0 0 1 5.2 4h9.1A1.2 1.2 0 0 1 15.5 5.2V6"/></svg>',
    quote: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8.5h9M5 12h6"/><path d="M4.5 19.5v-9a4 4 0 0 1 4-4h10.5v9a4 4 0 0 1-4 4z"/><path d="M15.6 15.6 19 19"/></svg>',
    undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7 4.8 11.2 9 15.4"/><path d="M4.8 11.2h9.4a4.6 4.6 0 0 1 0 9.2h-2"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>',
    hand: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.3"/><path d="M12 3.2v2M12 18.8v2M3.2 12h2M18.8 12h2M5.8 5.8l1.4 1.4M16.8 16.8l1.4 1.4M18.2 5.8l-1.4 1.4M7.2 16.8l-1.4 1.4"/></svg>',
    recall: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7 4.8 11.2 9 15.4"/><path d="M4.8 11.2h9.4a4.6 4.6 0 0 1 0 9.2h-2"/></svg>'
  };

  var createChat = function () {
    var ctx = null;
    var host = null;
    var el = null;
    var msgList = null;
    var sheet = null;
    var cardRenderers = {};
    var pending = {};
    var typing = { on: false, sid: null };
    var quote = null;
    var lastQid = '';
    var switchHandler = null;
    var readHandler = null;
    var profileHandler = null;
    var feature = null;

    function q(sel, root) { return (root || el).querySelector(sel); }

    function settings() { return (ctx && ctx.settings) ? ctx.settings() : {}; }
    function sNum(k, d) { var v = Number(settings()[k]); return isFinite(v) ? v : d; }
    function sBool(k, d) { var v = settings()[k]; return v === undefined ? d : !!v; }
    function meName() { return (ctx.me && ctx.me.name) || '我'; }
    function taName() {
      var c = ctx.cur();
      return (c && c.name) || 'TA';
    }
    function toast(msg) { if (ctx && ctx.toast) ctx.toast(msg); }

    /* ---------- 消息存取 ---------- */
    function allMsgs() { return (ctx.store.get('chat', []) || []).slice(); }
    function sidNow() { return ctx.activeId; }
    function hostMsgs(sid) {
      sid = sid || sidNow();
      return allMsgs().filter(function (m) { return m && m.sid === sid; });
    }
    function findMsg(id, sid) {
      var list = allMsgs();
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) === String(id) && (!sid || list[i].sid === sid)) return list[i];
      }
      return null;
    }
    function persist(list) {
      if (list.length > 1000) list = list.slice(list.length - 1000);
      ctx.store.set('chat', list);
    }
    function addMsg(m) {
      if (!m.sid) m.sid = sidNow();
      var list = allMsgs();
      list.push(m);
      persist(list);
      if (m.sid === sidNow()) { render({ force: true }); }
      return m;
    }
    /* 旧版本内置的兜底句/种子散文/开场白：只在历史存档里出现过的 TA text 才清，
       避免误删用户或测试自己插入的旧记录。其余非卡片 TA 文字由 CSS 隐藏。 */
    var LEGACY_TA_TEXT = {
      '嗯，我在的。': 1, '你说，我听着呢。': 1, '今天也想和你说说话。': 1, '慢慢来，不着急。': 1,
      '我把这句收好了。': 1, '那就这样，待会儿再写给你。': 1, '唔，让我想一想。': 1,
      '你来了呀，今天想写哪一句？': 1,
      '今天的月亮薄薄的，像一张还没写字的卡。': 1, '唔，那我收下了。': 1,
      '有一点。风从窗缝里进来，像一句没说完的话。': 1, '晚安，把梦借我一半。': 1
    };
    function pruneTaText() {
      var list = allMsgs();
      var changed = false;
      for (var i = list.length - 1; i >= 0; i--) {
        var m = list[i];
        if (m && m.who === 'ta' && m.kind === 'text' && LEGACY_TA_TEXT[m.text]) {
          list.splice(i, 1); changed = true;
        }
      }
      if (changed) persist(list);
      return changed;
    }
    function markRead(sid) {
      sid = sid || sidNow();
      var list = allMsgs();
      var changed = false;
      list.forEach(function (m) {
        if (m.sid === sid && m.who === 'me' && !m.read) { m.read = true; changed = true; }
      });
      if (changed) {
        persist(list);
        if (sid === sidNow()) render();
      }
    }

    /* ---------- 渲染 ---------- */
    function avInner(who) {
      if (ctx.avHTML) {
        try { return ctx.avHTML(who); } catch (e) {}
      }
      var t = who === 'me'
        ? ((ctx.me && ctx.me.avatar) || '我')
        : ((ctx.cur() && ctx.cur().avatar) || 'TA');
      return '<span class="zk-av-txt">' + Z.esc(t) + '</span>';
    }
    function avatarHTML(who, poke) {
      var attrs = poke === false ? '' : ' data-poke="' + (who === 'me' ? 'me' : 'ta') + '" role="button" aria-label="拍一拍' + (who === 'me' ? '我' : '') + '"';
      return '<span class="zk-avatar"' + attrs + '>' + avInner(who) + '</span>';
    }
    /* 普通字卡是字符串；自由组句的伪卡是 {id,text,say:1}。两种都要能读写。 */
    function cardItem(c) {
      if (c && typeof c === 'object') return { text: String(c.text == null ? '' : c.text), say: !!c.say, id: c.id || '' };
      return { text: String(c == null ? '' : c), say: false, id: '' };
    }
    function cardLines(m) {
      if (m && m.payload && Array.isArray(m.payload.cards) && m.payload.cards.length) {
        return m.payload.cards.map(cardItem);
      }
      return (m && m.text) ? [cardItem(m.text)] : [];
    }
    function quoteBlockHTML(m) {
      if (!m.quote || !m.quote.text) return '';
      var name = m.quote.name || (m.qside === 'me' ? meName() : taName());
      return '<button type="button" class="zk-quote" data-qid="' + Z.esc(m.qid || '') + '" aria-label="跳到被引用的消息">' +
        '<b>' + Z.esc(name) + '</b><span>' + Z.esc(m.quote.text) + '</span></button>';
    }
    function bubbleHTML(m) {
      var inner = quoteBlockHTML(m);
      if (m.kind === 'card') {
        if (m.cardType && m.cardType !== 'zika' && cardRenderers[m.cardType]) {
          inner += '<div class="zk-card-holder" data-zk-card="' + Z.esc(m.cardType) + '" data-zk-id="' + Z.esc(m.id) + '">' +
            cardRenderers[m.cardType](m) + '</div>';
        } else {
          inner += '<div class="zk-card-lines">' + cardLines(m).map(function (item) {
            return item.say
              ? '<span class="zk-say-line">' + Z.esc(item.text) + '</span>'
              : '<span class="zk-card-line">' + Z.esc(item.text) + '</span>';
          }).join('') + '</div>';
        }
      } else {
        inner += '<span class="zk-text">' + Z.esc(m.text) + '</span>';
      }
      return '<div class="zk-bubble' + (m.kind === 'card' ? ' zk-bubble-card' : '') + '" role="button" tabindex="0" aria-label="点按打开消息操作">' + inner + '</div>';
    }
    function rowHTML(m) {
      if (m.rec) {
        var who = m.recBy === 'me' ? '我' : taName();
        var text = (sBool('recShow', true) && m.text) ? '<em>' + Z.esc(m.text) + '</em>' : '';
        return '<div class="zk-msg sys zk-recall" data-mid="' + Z.esc(m.id) + '"><span class="zk-recall-line">' +
          ICON.recall + '<span>' + Z.esc(who) + '撤回了一条消息</span>' + text + '</span></div>';
      }
      if (m.kind === 'poke') {
        return '<div class="zk-msg sys zk-poke" data-mid="' + Z.esc(m.id) + '"><span class="zk-poke-line">' +
          ICON.hand + '<span>' + Z.esc(m.text) + '</span></span></div>';
      }
      if (m.who === 'sys') {
        return '<div class="zk-msg sys" data-mid="' + Z.esc(m.id) + '"><div class="zk-bubble">' + Z.esc(m.text) + '</div></div>';
      }
      var isMe = m.who === 'me';
      var time = Z.fmtTime(new Date(m.ts));
      return '<div class="zk-msg ' + (isMe ? 'me' : 'ta') + (m.kind === 'card' ? ' has-card' : '') + '" data-mid="' + Z.esc(m.id) + '">' +
        avatarHTML(isMe ? 'me' : 'ta') +
        '<div class="zk-stack">' + bubbleHTML(m) +
          '<div class="zk-time">' + time + (isMe && m.read ? ' · 已读' : '') + '</div>' +
        '</div>' +
        (isMe ? '' : '<span class="zk-fav" data-fav-id="' + Z.esc(m.id) + '" title="收藏" role="button" tabindex="0">✦</span>') +
        '</div>';
    }
    function typingHTML() {
      return '<div class="zk-msg ta zk-typing-msg">' + avatarHTML('ta', false) +
        '<div class="zk-stack"><div class="zk-bubble zk-typing"><i></i><i></i><i></i></div></div></div>';
    }
    function render(opts) {
      if (!msgList) return;
      opts = opts || {};
      var nearBottom = msgList.scrollHeight - msgList.scrollTop - msgList.clientHeight < 110;
      var html = hostMsgs().map(rowHTML).join('');
      if (typing.on && typing.sid === sidNow()) html += typingHTML();
      if (!html) html = '<div class="zk-empty">还没有字句。写一句，或者从下面的字卡里挑一张。</div>';
      msgList.innerHTML = html;
      if (opts.force || nearBottom) scrollBottom();
    }
    function scrollBottom() {
      if (msgList) msgList.scrollTop = msgList.scrollHeight;
    }
    function renderChrome() {
      if (!el) return;
      var cur = ctx.cur() || {};
      var head = q('.zk-chat-header');
      head.innerHTML = '<button type="button" class="zk-avatar zk-hd-av" data-poke="ta" title="拍一拍" aria-label="拍一拍' + Z.esc(taName()) + '">' + avInner('ta') + '</button>' +
        '<div class="zk-hd-main"><b>' + Z.esc(cur.name || 'TA') + '</b>' +
        '<small>' + Z.esc(cur.motto || '在线 · 字卡传讯') + '</small></div>';
    }

    /* ---------- 菜单 / 引用条 ---------- */
    function closeSheet() {
      if (sheet && sheet.parentNode) sheet.parentNode.removeChild(sheet);
      sheet = null;
    }
    function openSheet(html) {
      closeSheet();
      sheet = document.createElement('div');
      sheet.className = 'zk-sheet';
      sheet.innerHTML = '<div class="zk-sheet-bg" data-op="close"></div><div class="zk-sheet-card" role="dialog" aria-modal="true" aria-label="消息操作">' + html + '</div>';
      el.appendChild(sheet);
      var card = sheet.querySelector('.zk-sheet-card');
      if (card) {
        card.setAttribute('tabindex', '-1');
        setTimeout(function () { try { card.focus(); } catch (e) {} }, 40);
      }
    }
    function copyText(m) {
      if (!m) return '';
      if (m.kind === 'card') return cardLines(m).map(function (x) { return x.text; }).join('\n');
      return String(m.text || '');
    }
    function quotable(m) {
      return !!m && !m.rec && (m.who === 'me' || m.who === 'ta') && (m.kind === 'text' || m.kind === 'card') && !!copyText(m).trim();
    }
    function openMenu(mid) {
      var m = findMsg(mid);
      if (!m) return;
      if (m.rec) { toast('这条已经撤回了'); return; }
      if (m.who === 'sys' || m.kind === 'poke') return;
      var own = m.who === 'me';
      var html = '';
      if (copyText(m)) html += '<button type="button" class="zk-sheet-op" data-op="copy" data-mid="' + Z.esc(m.id) + '">' + ICON.copy + '<span>复制</span></button>';
      if (quotable(m)) html += '<button type="button" class="zk-sheet-op" data-op="quote" data-mid="' + Z.esc(m.id) + '">' + ICON.quote + '<span>引用</span></button>';
      if (own) html += '<button type="button" class="zk-sheet-op zk-danger" data-op="recall" data-mid="' + Z.esc(m.id) + '">' + ICON.undo + '<span>撤回</span></button>';
      html += '<button type="button" class="zk-sheet-cancel" data-op="close">取消</button>';
      openSheet(html);
    }
    function askRecall(mid) {
      var m = findMsg(mid);
      if (!m) return;
      openSheet('<p class="zk-sheet-note">撤回后原消息会换成一行提示。正文仍留在这台设备上（「显示撤回了什么」要用它），记录条数不变。</p>' +
        '<div class="zk-sheet-row"><button type="button" class="zk-danger" data-op="recall-do" data-mid="' + Z.esc(mid) + '">撤回</button>' +
        '<button type="button" data-op="close">取消</button></div>');
    }
    function renderQbar() {
      var bar = q('.zk-qbar', el);
      if (!bar) return;
      if (!quote) { bar.hidden = true; bar.innerHTML = ''; return; }
      bar.hidden = false;
      bar.innerHTML = '<span class="zk-qbar-main"><b>引用 ' + Z.esc(quote.name) + '</b><span>' + Z.esc(quote.text) + '</span></span>' +
        '<button type="button" class="zk-qbar-x" data-op="q-cancel" aria-label="取消引用">' + ICON.close + '</button>';
    }
    function pickQuote(m) {
      quote = { id: m.id, side: m.who, name: (m.who === 'me' ? meName() : taName()), text: copyText(m) };
      renderQbar();
      closeSheet();
      var input = q('.zk-input');
      if (input) { try { input.focus(); } catch (e) {} }
      toast('引用了这条，接着写就好');
    }

    /* ---------- 复制 / 撤回 / 跳回 ---------- */
    function copyMsg(m) {
      var txt = copyText(m);
      if (!txt) { toast('这条没有可复制的文字'); return false; }
      function fallback() {
        var ok = false;
        try {
          var ta = document.createElement('textarea');
          ta.value = txt;
          ta.setAttribute('readonly', 'readonly');
          ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
          document.body.appendChild(ta);
          ta.select();
          ok = document.execCommand('copy');
          document.body.removeChild(ta);
        } catch (e) { ok = false; }
        toast(ok ? '已复制' : '这台设备不让用剪贴板，复制失败了');
        return ok;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function () { toast('已复制'); }, fallback);
        return true;
      }
      return fallback();
    }
    function recall(id) {
      var list = allMsgs();
      var m = null;
      for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) { m = list[i]; break; }
      if (!m) { toast('找不到那条消息'); return false; }
      if (m.who !== 'me') { toast('只能撤回自己发的消息'); return false; }
      if (m.rec) { toast('这条已经撤回了'); return false; }
      m.rec = 1; m.recBy = 'me'; m.recAt = Z.now();
      persist(list);
      closeSheet();
      if (m.sid === sidNow()) render();
      toast('已撤回');
      return true;
    }
    function taRecallMaybe(id, sid) {
      var p = sNum('recallProb', 10);
      if (!(p > 0)) return false;
      if (Math.random() * 100 >= p) return false;
      var later = ctx.later;
      var run = function () {
        var list = allMsgs();
        var m = null;
        for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) { m = list[i]; break; }
        if (!m || m.who !== 'ta' || m.rec || m.kind === 'poke' || m.who === 'sys') return;
        m.rec = 1; m.recBy = 'ta'; m.recAt = Z.now();
        persist(list);
        if (m.sid === sidNow()) render();
      };
      if (later && later.after) later.after(RECALL_DELAY, run);
      else setTimeout(run, RECALL_DELAY);
      return true;
    }
    function jumpTo(qid) {
      closeSheet();
      if (!qid) { toast('这条引用没有原文了'); return false; }
      var row = null;
      var all = msgList.querySelectorAll('[data-mid]');
      for (var i = 0; i < all.length; i++) {
        if (all[i].getAttribute('data-mid') === qid) { row = all[i]; break; }
      }
      if (!row) { toast('找不到原消息了'); return false; }
      try { row.scrollIntoView({ block: 'center' }); } catch (e) { try { row.scrollIntoView(); } catch (e2) {} }
      row.classList.remove('is-jump');
      void row.offsetWidth;
      row.classList.add('is-jump');
      setTimeout(function () { row.classList.remove('is-jump'); }, 2300);
      return true;
    }

    /* ---------- 拍一拍 ---------- */
    function pokePool() {
      /* 宿主接了动作池就以它为准(空 = 用户删光了,不再偷偷用内置的);没接才用内置兜底 */
      if (!ctx.pokePool) return DEFAULT_POKES;
      return ctx.pokePool() || [];
    }
    function pickPoke() {
      var p = pokePool();
      return p.length ? p[Math.floor(Math.random() * p.length)] : '';
    }
    function shakePoke(id) {
      if (!msgList) return;
      var rows = msgList.querySelectorAll('[data-mid]');
      var row = null;
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i].getAttribute('data-mid')) === String(id)) { row = rows[i]; break; }
      }
      if (!row) return;
      row.classList.remove('zk-poke-hit');
      void row.offsetWidth;
      row.classList.add('zk-poke-hit');
      setTimeout(function () { row.classList.remove('zk-poke-hit'); }, 520);
    }
    function poke(who, sid) {
      if (!sBool('pokeOn', true)) { toast('拍一拍已经关掉了'); return null; }
      sid = sid || sidNow();
      var name = taName();
      var act = pickPoke();
      var suffix = act ? ' · ' + act : '';
      if (who === 'me') {
        var m = addMsg({ id: Z.uid(), who: 'sys', kind: 'poke', text: '我 拍了拍 ' + name + suffix, ts: Z.now(), sid: sid });
        shakePoke(m.id);
        ctx.bus.emit('chat:poke', { who: 'me', text: m.text, sid: sid });
        var back = sNum('pokeBack', 40);
        if (Math.random() * 100 < back) {
          var later = ctx.later;
          var fire = function () {
            if (!sBool('pokeOn', true)) return;
            var a = pickPoke();
            addMsg({ id: Z.uid(), who: 'sys', kind: 'poke', text: name + ' 拍了拍 我' + (a ? ' · ' + a : ''), ts: Z.now(), sid: sid });
          };
          if (later && later.after) later.after(Z.randInt(700, 1800), fire);
          else setTimeout(fire, Z.randInt(700, 1800));
        }
        return m;
      }
      var m2 = addMsg({ id: Z.uid(), who: 'sys', kind: 'poke', text: name + ' 拍了拍 我' + suffix, ts: Z.now(), sid: sid });
      ctx.bus.emit('chat:poke', { who: 'ta', text: m2.text, sid: sid });
      return m2;
    }

    /* ---------- 回复流 ---------- */
    function clearPending(sid) {
      (pending[sid] || []).forEach(function (t) { clearTimeout(t); });
      pending[sid] = [];
    }
    function later(sid, ms, fn) {
      var t = setTimeout(fn, ms);
      (pending[sid] = pending[sid] || []).push(t);
      return t;
    }
    function qPool(sid) {
      var list = hostMsgs(sid);
      var from = Math.max(0, list.length - Q_POOL_N);
      var out = [];
      var now = Z.now();
      for (var i = from; i < list.length; i++) {
        var m = list[i];
        if (!m || m.who !== 'me') continue;
        if (!quotable(m)) continue;
        if (!m.ts || (now - m.ts) > Q_POOL_MS) continue;
        out.push(m);
      }
      return out;
    }
    function attachTaQuote(m, sid) {
      var p = sNum('quoteProb', 30);
      if (!(p > 0)) return m;
      if (Math.random() * 100 >= p) return m;
      var pool = qPool(sid);
      if (!pool.length) return m;
      var cand = pool.filter(function (x) { return x.id !== lastQid; });
      if (!cand.length) cand = pool;
      var hit = cand[Math.floor(Math.random() * cand.length)];
      if (!hit) return m;
      m.quote = { text: copyText(hit), name: meName() };
      m.qid = hit.id;
      m.qside = 'me';
      lastQid = hit.id;
      return m;
    }
    function drawFrom(pool, n) {
      var copy = pool.slice();
      var out = [];
      while (out.length < n && copy.length) {
        out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
      }
      return out;
    }
    function taReplyOnce(sid, forceCard) {
      var pokeP = sNum('pokeReplyProb', 20);
      if (sBool('pokeOn', true) && pokeP > 0 && Math.random() * 100 < pokeP) {
        poke('ta', sid);
        return;
      }
      /* TA 不生成兜底句子：字卡库空了就这一轮不回复。 */
      var cards = (ctx.drawCards && ctx.drawCards(10)) || [];
      if (!cards.length) return null;
      var count = forceCard ? 1 : Z.randInt(1, 2);
      var made = 0;
      function one() {
        var joinMax = Math.max(1, Math.min(3, Math.round(Number(settings().joinMax) || 1)));
        var n = (joinMax > 1 && Math.random() < 0.45) ? 2 : 1;
        var picked = drawFrom(cards, n);
        /* 自由组句：每张卡各自掷一次「造句 / 普通字卡」，能混着来。
           造句生成失败返回空串，保留原卡，绝不发空消息。 */
        var mixed = picked.map(function (t) {
          var line = (ctx.sayLine && ctx.sayLine()) || '';
          return line ? { id: Z.uid(), text: line, say: 1 } : t;
        });
        var m = {
          id: Z.uid(), who: 'ta', kind: 'card', cardType: 'zika',
          text: mixed.map(function (x) { return typeof x === 'string' ? x : (x && x.text) || ''; }).join(' / '),
          payload: { cards: mixed }, ts: Z.now(), sid: sid
        };
        if (made === 0) attachTaQuote(m, sid);
        addMsg(m);
        ctx.bus.emit('chat:ta-msg', { text: m.text, sid: sid, who: 'ta' });
        made++;
        if (made < count) later(sid, Z.randInt(600, 1100), one);
        else taRecallMaybe(m.id, sid);
        return m;
      }
      return one();
    }
    function scheduleReply(sid) {
      sid = sid || sidNow();
      clearPending(sid);
      var readAt = Z.randInt(500, 1400);
      later(sid, readAt, function () { markRead(sid); });
      var delay = Z.randInt(1200, 3000);
      later(sid, readAt + delay, function () {
        markRead(sid);
        var noReply = Math.random() * 100 < sNum('readNoP', 12);
        if (noReply) { toast(taName() + ' 已读，但没有回你'); return; }
        typing = { on: true, sid: sid };
        if (sid === sidNow()) render();
        later(sid, Z.randInt(1000, 2200), function () {
          typing = { on: false, sid: null };
          if (sid === sidNow()) render();
          taReplyOnce(sid);
        });
      });
    }

    /* ---------- 发送 / 外部插入 ---------- */
    function send(text) {
      text = String(text || '').trim();
      if (!text) return null;
      var m = { id: Z.uid(), who: 'me', kind: 'text', text: text, ts: Z.now(), sid: sidNow(), read: false };
      if (quote) {
        m.quote = { text: quote.text, name: quote.name };
        m.qid = quote.id;
        m.qside = quote.side;
        quote = null;
        renderQbar();
      }
      addMsg(m);
      ctx.bus.emit('chat:user-msg', { text: text, sid: m.sid });
      scheduleReply(m.sid);
      return m;
    }
    function insert(msg, opts) {
      opts = opts || {};
      var m = {
        id: Z.uid(), who: msg.who || 'sys', kind: msg.kind || 'text', text: msg.text || '',
        cardType: msg.cardType, payload: msg.payload || {}, ts: Z.now(),
        member: msg.member || null, sid: msg.sid || sidNow()
      };
      if (msg.quote !== undefined) m.quote = msg.quote;
      if (msg.qid !== undefined) m.qid = msg.qid;
      if (msg.qside !== undefined) m.qside = msg.qside;
      addMsg(m);
      if (opts.reply) scheduleReply(m.sid);
      return m;
    }
    function clear() {
      var rest = allMsgs().filter(function (m) { return m.sid !== sidNow(); });
      ctx.store.set('chat', rest);
      quote = null;
      renderQbar();
      render({ force: true });
    }
    function removeById(id) {
      var list = allMsgs();
      var rest = list.filter(function (m) { return String(m.id) !== String(id); });
      if (rest.length !== list.length) { ctx.store.set('chat', rest); render(); return true; }
      return false;
    }

    /* ---------- 绑定 ---------- */
    function sendInput() {
      var input = q('.zk-input');
      var text = input.value.trim();
      if (!text) return;
      input.value = '';
      send(text);
    }
    function bind() {
      q('.zk-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendInput(); }
      });
      q('.zk-send').addEventListener('click', sendInput);
      q('.zk-poke-btn').addEventListener('click', function () { poke('me'); });
      msgList.addEventListener('click', function (e) {
        var t = e.target;
        if (window.getSelection && String(window.getSelection()).length > 1) return;
        var quoteEl = t.closest('.zk-quote');
        if (quoteEl) { jumpTo(quoteEl.getAttribute('data-qid')); return; }
        var av = t.closest('[data-poke]');
        if (av) { poke('me'); return; }
        var fav = t.closest('.zk-fav');
        if (fav) {
          var fm = findMsg(fav.getAttribute('data-fav-id'));
          if (fm) ctx.bus.emit('chat:fav-request', { msg: fm, sid: sidNow() });
          return;
        }
        var holder = t.closest('[data-zk-card]');
        if (holder) {
          var hm = findMsg(holder.getAttribute('data-zk-id'));
          if (hm) ctx.bus.emit('chat:card-click', { type: hm.cardType, payload: hm.payload, msg: hm });
          return;
        }
        var row = t.closest('.zk-msg');
        if (!row || row.classList.contains('sys')) return;
        openMenu(row.getAttribute('data-mid'));
      });
      msgList.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var row = e.target.closest && e.target.closest('.zk-msg');
        if (!row || row.classList.contains('sys')) return;
        e.preventDefault();
        openMenu(row.getAttribute('data-mid'));
      });
      el.addEventListener('click', function (e) {
        var op = e.target.closest('[data-op]');
        if (!op) return;
        var kind = op.getAttribute('data-op');
        var mid = op.getAttribute('data-mid');
        if (kind === 'close') { closeSheet(); return; }
        if (kind === 'copy') { var m = findMsg(mid); closeSheet(); if (m) copyMsg(m); return; }
        if (kind === 'quote') { var m2 = findMsg(mid); if (m2) pickQuote(m2); return; }
        if (kind === 'recall') { closeSheet(); askRecall(mid); return; }
        if (kind === 'recall-do') { recall(mid); return; }
        if (kind === 'q-cancel') { quote = null; renderQbar(); return; }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && sheet) closeSheet();
      });
    }

    feature = {
      id: 'chat',
      label: '聊天',
      icon: '',
      mount: function (appCtx) {
        ctx = appCtx;
        host = appCtx.chatHost;
        ctx.chat = feature;
        el = document.createElement('div');
        el.className = 'zk-chat';
        el.innerHTML = [
          '<style>' + CSS + '</style>',
          '<div class="zk-chat-header"></div>',
          '<div class="zk-msgs" role="log" aria-live="polite"></div>',
          '<div class="zk-qbar" hidden></div>',
          '<div class="zk-inputbar">',
          '<button type="button" class="zk-poke-btn" aria-label="拍一拍" title="拍一拍">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.3"/><path d="M12 3.2v2M12 18.8v2M3.2 12h2M18.8 12h2M5.8 5.8l1.4 1.4M16.8 16.8l1.4 1.4M18.2 5.8l-1.4 1.4M7.2 16.8l-1.4 1.4"/></svg>' +
          '</button>',
          '<input class="zk-input" placeholder="写一句想说的话…" maxlength="500" aria-label="写消息">',
          '<button type="button" class="zk-btn zk-send">发送</button>',
          '</div>'
        ].join('');
        host.appendChild(el);
        msgList = q('.zk-msgs');
        renderChrome();
        bind();
        pruneTaText();
        render({ force: true });
        switchHandler = function () {
          quote = null;
          renderQbar();
          renderChrome();
          render({ force: true });
        };
        ctx.bus.on('session:switch', switchHandler);
        readHandler = function (d) { markRead(d && d.sid, d && d.ids); };
        ctx.bus.on('chat:mark-read', readHandler);
        profileHandler = function () { renderChrome(); render(); };
        ctx.bus.on('profile:changed', profileHandler);
        scrollBottom();
      },
      unmount: function () {
        Object.keys(pending).forEach(function (sid) {
          (pending[sid] || []).forEach(function (t) { clearTimeout(t); });
        });
        pending = {};
        closeSheet();
        if (switchHandler) ctx.bus.off('session:switch', switchHandler);
        if (readHandler) ctx.bus.off('chat:mark-read', readHandler);
        if (profileHandler) ctx.bus.off('profile:changed', profileHandler);
        if (el && el.parentNode) el.parentNode.removeChild(el);
        el = null;
      },
      send: send,
      insert: insert,
      clear: clear,
      removeById: removeById,
      markRead: markRead,
      onCard: function (type, renderer) { cardRenderers[type] = renderer; },
      poke: poke,
      recall: recall,
      openMenu: openMenu,
      closeMenu: closeSheet,
      jumpTo: jumpTo,
      quoteOf: function () { return quote ? { id: quote.id, side: quote.side, name: quote.name, text: quote.text } : null; },
      cancelQuote: function () { quote = null; renderQbar(); },
      render: render,
      renderChrome: renderChrome,
      _debug: {
        allMsgs: allMsgs,
        hostMsgs: hostMsgs,
        findMsg: findMsg,
        taReplyOnce: function (forceCard) { return taReplyOnce(sidNow(), !!forceCard); },
        copyText: copyText,
        quotable: quotable,
        qPool: qPool,
        typing: function () { return typing; },
        closeSheet: closeSheet,
        sheet: function () { return sheet; }
      }
    };
    return feature;
  };

  global.ZikaKitChat = createChat;
})(window);
