// 示範站「換成你的店名」
// 網址帶 ?shop=店名 就把頁面上的虛構店名換成那個店名；也可以再帶 s1～s3（場次或品項）和 f1～f3（費用，純數字）。
// 沒帶 shop，或帶進來的字不合規定，這支程式什麼都不做，頁面照舊。
// 網址帶進來的字只會放進文字（nodeValue、textContent），不會被當成標籤或程式執行。
// 用法：在示範頁的 body 結尾前加一個 script 標籤，src 指到這個檔案，
//   另外加 data-names="虛構店名全名|虛構店名簡稱"（頁面上出現過的寫法都列進去，用 | 分開）。
(function () {
  'use strict';
  var me = document.currentScript;
  if (!me) return;

  var MAX_SHOP = 20;     // 店名最多幾個字
  var MAX_ITEM = 16;     // 場次或品項名稱最多幾個字
  var MAX_ITEMS = 3;     // 最多帶幾個場次
  var NOTE = '店名照你填的排上去，其餘內容都是範例。';

  // 先讀 ?shop=，沒有再讀 #shop=（放在 # 後面的字不會送到伺服器）
  var fromHash = false;   // 店名是從 # 後面讀到的，帶去下一頁時也放在 # 後面
  function param(key) {
    try {
      var v = new URLSearchParams(window.location.search).get(key);
      if (v) return v;
      v = new URLSearchParams(window.location.hash.replace(/^#/, '')).get(key) || '';
      if (v && key === 'shop') fromHash = true;
      return v;
    } catch (e) { return ''; }
  }

  // 整理帶進來的字：拿掉看不見的控制字元和排版方向字元、拿掉拼網址和標籤會用到的符號、限制長度。
  // 看起來像網址的整段不用（回傳空字串），避免有人拿這一頁顯示別的網站位址。
  function clean(v, max) {
    var raw = String(v == null ? '' : v)
      .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '');
    // 像網址的樣子：http、www.，或「英數字.兩個以上英文字母」（例如 abc.tw、line.me/xx）
    if (/(https?|www\.|[a-z0-9-]\.[a-z]{2,})/i.test(raw)) return '';
    var s = raw.replace(/[<>{}\\\/@:]/g, '').replace(/\s+/g, ' ').trim();
    return Array.from(s).slice(0, max).join('');
  }

  function fee(v) {
    var d = String(v == null ? '' : v).replace(/[^0-9]/g, '').slice(0, 6);
    var n = Number(d);
    return d && n > 0 ? n : 0;
  }

  var shop = clean(param('shop'), MAX_SHOP);
  var names = String(me.getAttribute('data-names') || '').split('|')
    .filter(function (n) { return !!n; })
    .sort(function (a, b) { return b.length - a.length; });   // 先換最長的，才不會換一半
  if (!shop || !names.length) return;

  var items = [];
  for (var i = 1; i <= MAX_ITEMS; i++) {
    var name = clean(param('s' + i), MAX_ITEM);
    if (name) items.push({ name: name, fee: fee(param('f' + i)) });
  }
  // 給同一頁後面的程式用（例如老闆手機版的名單）
  window.DEMO_SHOP = { shop: shop, items: items };

  function swap(text) {
    names.forEach(function (n) { text = text.split(n).join(shop); });
    return text;
  }
  function hasName(text) {
    return names.some(function (n) { return text.indexOf(n) > -1; });
  }
  function money(n) {
    return 'NT$ ' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function run() {
    // 1. 換店名：只動文字節點
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var node, hits = [];
    while ((node = walker.nextNode())) {
      var tag = node.parentNode ? node.parentNode.nodeName : '';
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
      if (hasName(node.nodeValue)) hits.push(node);
    }
    hits.forEach(function (n) {
      // 「○○為虛構店名」那一句：換上真的店名後就不對了，整句改掉
      n.nodeValue = n.nodeValue.indexOf('虛構') > -1 ? '示範版：' + NOTE : swap(n.nodeValue);
    });
    document.title = swap(document.title);

    // 2. 最上面的示範站橫條：保留「示範站」標籤和回去的連結，中間那句改掉
    var bar = document.querySelector('.demo-bar');
    if (bar) {
      Array.prototype.slice.call(bar.childNodes).forEach(function (c) {
        if (c.nodeType === 3 && c.nodeValue.trim()) c.nodeValue = NOTE;
      });
    }

    // 3. 場次或品項：頁面上有標 data-s-* 的地方才換
    if (items.length) {
      var groups = document.querySelectorAll('[data-s-item]');
      Array.prototype.forEach.call(groups, function (g, idx) {
        var it = items[idx];
        if (!it) { g.hidden = true; return; }
        var t = g.querySelector('[data-s-title]');
        var d = g.querySelector('[data-s-desc]');
        var f = g.querySelector('[data-s-tag]');
        var x = g.querySelector('[data-s-extra]');
        if (t) t.textContent = it.name;
        if (d) d.textContent = '示範版：這裡放這一項的介紹，正式網站換成你的內容。';
        if (f) { if (it.fee) f.textContent = money(it.fee); else f.hidden = true; }
        if (x) x.hidden = true;
      });
      Array.prototype.forEach.call(document.querySelectorAll('select[data-s-select]'), function (sel) {
        var first = sel.options[0], last = sel.options[sel.options.length - 1];
        var keepLast = last && last !== first && last.hasAttribute('data-s-keep') ? last : null;
        while (sel.options.length > 1) sel.remove(1);
        items.forEach(function (it) {
          var o = document.createElement('option');
          o.textContent = it.name;
          sel.appendChild(o);
        });
        if (keepLast) sel.appendChild(keepLast);
      });
      Array.prototype.forEach.call(document.querySelectorAll('[data-s-cell]'), function (c, idx) {
        c.textContent = items[idx % items.length].name;
      });
    }

    // 4. 有標 data-keep 的連結（例如「老闆手機版」）：把整理過的店名和場次一起帶過去
    var q = new URLSearchParams();
    q.set('shop', shop);
    items.forEach(function (it, idx) {
      q.set('s' + (idx + 1), it.name);
      if (it.fee) q.set('f' + (idx + 1), String(it.fee));
    });
    Array.prototype.forEach.call(document.querySelectorAll('a[data-keep]'), function (a) {
      var href = a.getAttribute('href') || '';
      if (/^[a-z]+:/i.test(href) || href.indexOf('?') > -1 || href.indexOf('#') > -1) return;
      a.setAttribute('href', href + (fromHash ? '#' : '?') + q.toString());
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
