/*
 * zika-kit / media.js
 * 图片层:双方头像、聊天背景。图片本体存 IndexedDB 的独立键,文字存档里只留引用/存在性,
 * 避免把 base64 塞进消息状态(也不会在导出文字存档时被带走)。
 *
 * 契约:
 *   ZikaKitMedia.get('avatarMe'|'avatarTa'|'wallChat') -> dataURL | ''
 *   ZikaKitMedia.setFile(kind, File) -> Promise<dataURL>
 *   ZikaKitMedia.setDataUrl(kind, dataURL) -> Promise<dataURL>   (验收/导入用)
 *   ZikaKitMedia.clear(kind) -> Promise<boolean>
 *   ZikaKitMedia.pick(kind) -> Promise<dataURL|null>             (打开文件选择器)
 *   ZikaKitMedia.onChange(fn)
 *
 * 头像:居中方形裁切 + 缩到 256px;背景:等比缩放,长边不超过 1600px。
 * 写入后立刻读回比对,对不上就恢复旧图并抛错 —— 不静默丢图。
 */
(function (global) {
  'use strict';
  var ZIDB = global.ZikaKitIDB;

  var KEY = {
    avatarMe: 'media:avatar:me',
    avatarTa: 'media:avatar:ta',
    wallChat: 'media:wall:chat'
  };
  var listeners = [];

  function get(kind) {
    var v = ZIDB.getRaw(KEY[kind]);
    return typeof v === 'string' ? v : '';
  }

  function emit(kind) {
    listeners.forEach(function (fn) { try { fn(kind); } catch (e) {} });
  }

  function onChange(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error('没有选中文件')); return; }
      if (file.type && !/^image\//.test(file.type)) { reject(new Error('这不是一张图片')); return; }
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result || '')); };
      r.onerror = function () { reject(new Error('读不出这张图')); };
      r.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('这张图打不开')); };
      img.src = src;
    });
  }

  function fitCanvas(w, h, maxEdge, square) {
    var cw, ch, sx = 0, sy = 0, sw = w, sh = h;
    if (square) {
      var side = Math.min(w, h);
      sw = sh = side;
      sx = (w - side) / 2;
      sy = (h - side) / 2;
      cw = ch = Math.min(maxEdge, side) || 1;
      if (side < maxEdge) { cw = ch = side; }      /* 小图不放大 */
    } else {
      var scale = Math.min(1, maxEdge / Math.max(w, h));
      cw = Math.max(1, Math.round(w * scale));
      ch = Math.max(1, Math.round(h * scale));
    }
    return { cw: cw, ch: ch, sx: sx, sy: sy, sw: sw, sh: sh };
  }

  function render(img, opts) {
    var w = img.naturalWidth || img.width;
    var h = img.naturalHeight || img.height;
    if (!w || !h) throw new Error('这张图没有内容');
    var f = fitCanvas(w, h, opts.maxEdge, opts.square);
    var cv = document.createElement('canvas');
    cv.width = f.cw; cv.height = f.ch;
    var cx = cv.getContext('2d');
    if (opts.square || opts.fill) {
      cx.fillStyle = opts.bg || '#FDFCFB';
      cx.fillRect(0, 0, f.cw, f.ch);
    }
    cx.imageSmoothingEnabled = true;
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(img, f.sx, f.sy, f.sw, f.sh, 0, 0, f.cw, f.ch);
    var url = cv.toDataURL('image/jpeg', opts.quality);
    if (url.length > 3.2 * 1024 * 1024) url = cv.toDataURL('image/jpeg', Math.max(0.5, opts.quality - 0.2));
    return url;
  }

  function process(kind, src) {
    var isWall = kind === 'wallChat';
    return loadImage(src).then(function (img) {
      return render(img, isWall
        ? { maxEdge: 1600, square: false, quality: 0.86, fill: true, bg: '#FDFCFB' }
        : { maxEdge: 256, square: true, quality: 0.9, fill: true, bg: '#FDFCFB' });
    });
  }

  function store(kind, url) {
    var key = KEY[kind];
    var prev = get(kind);
    ZIDB.setRaw(key, url);
    return ZIDB.saveNow().then(function (ok) {
      var back = get(kind);
      if (!ok || back !== url) {
        /* 落盘失败 / 读回不一致:恢复旧图,绝不静默替换 */
        if (prev) ZIDB.setRaw(key, prev); else ZIDB.delRaw(key);
        ZIDB.saveNow();
        throw new Error('图片没存住');
      }
      emit(kind);
      return url;
    });
  }

  function setFile(kind, file) {
    if (!KEY[kind]) return Promise.reject(new Error('未知图片位'));
    return readFile(file).then(function (src) { return process(kind, src); }).then(function (url) {
      return store(kind, url);
    });
  }

  function setDataUrl(kind, url) {
    if (!KEY[kind]) return Promise.reject(new Error('未知图片位'));
    if (!/^data:image\//.test(String(url || ''))) return Promise.reject(new Error('不是图片数据'));
    return process(kind, url).then(function (out) { return store(kind, out); });
  }

  function clear(kind) {
    if (!KEY[kind]) return Promise.reject(new Error('未知图片位'));
    ZIDB.delRaw(KEY[kind]);
    return ZIDB.saveNow().then(function (ok) {
      emit(kind);
      return ok;
    });
  }

  var pendingInput = null;
  function pick(kind) {
    return new Promise(function (resolve, reject) {
      if (pendingInput) { try { pendingInput.remove(); } catch (e) {} pendingInput = null; }
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.className = 'media-file-input';
      input.setAttribute('data-kind', kind);
      input.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;';
      input.addEventListener('change', function () {
        var file = input.files && input.files[0];
        (function () { try { input.remove(); } catch (e) {} pendingInput = null; })();
        if (!file) { resolve(null); return; }
        setFile(kind, file).then(resolve, reject);
      });
      document.body.appendChild(input);
      pendingInput = input;
      input.click();
    });
  }

  global.ZikaKitMedia = {
    get: get,
    pick: pick,
    setFile: setFile,
    setDataUrl: setDataUrl,
    clear: clear,
    onChange: onChange,
    KEY: KEY
  };
})(window);
