// 示範站「換成你的店名」
// 網址帶 ?shop=店名 就把頁面上的虛構店名換成那個店名；也可以再帶 s1～s3（課程或商品）和 f1～f3（費用，例如「每月 1,200 元」或 1200）。
// 項目只有頁面上標了 data-s-item／data-s-select／data-s-hide／data-s-head 的示範站會換（目前是美術教室）。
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
  var MAX_FEE = 12;      // 費用那格最多幾個字
  var MAX_ITEMS = 3;     // 最多帶幾個項目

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

  // 費用：畫面上照客人的講法顯示（例如「每月 1,200 元」）；只打數字的補上 NT$ 和千分位。
  // 另外取出第一段數字，給要算錢的地方用（例如老闆手機版）。沒有數字就當作沒填。
  function fee(v) {
    var label = clean(v, MAX_FEE);
    // 全形數字（１２００）也認得
    var half = label.replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
    var m = half.replace(/[,，]/g, '').match(/[0-9]{1,6}/);
    var n = m ? Number(m[0]) : 0;
    if (!n) return { n: 0, label: '' };
    if (/^[0-9,，]+$/.test(half)) label = 'NT$ ' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return { n: n, label: label };
  }

  var shop = clean(param('shop'), MAX_SHOP);
  var names = String(me.getAttribute('data-names') || '').split('|')
    .filter(function (n) { return !!n; })
    .sort(function (a, b) { return b.length - a.length; });   // 先換最長的，才不會換一半
  if (!shop || !names.length) return;

  var items = [];
  for (var i = 1; i <= MAX_ITEMS; i++) {
    var name = clean(param('s' + i), MAX_ITEM);
    if (name) { var f0 = fee(param('f' + i)); items.push({ name: name, fee: f0.n, label: f0.label, raw: f0.n ? clean(param('f' + i), MAX_FEE) : '' }); }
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
  // 收起一塊：有些示範站的樣式會蓋掉 hidden，所以連 display 一起設
  function hide(el) { el.hidden = true; el.style.display = 'none'; }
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
      n.nodeValue = n.nodeValue.indexOf('虛構') > -1 ? '這是示範版。' : swap(n.nodeValue);
      // 上方選單的店名不折行：店名比原本長的時候，手機上會撞到右邊的按鈕，所以放不下的字收成「…」
      var p = n.parentNode;
      if (p && p.classList && p.classList.contains('logo')) {
        var box = document.createElement('span');
        box.style.minWidth = '0'; box.style.overflow = 'hidden'; box.style.textOverflow = 'ellipsis';
        p.replaceChild(box, n); box.appendChild(n);
        p.style.minWidth = '0'; p.style.flex = '0 1 auto';
        for (var k = 0; k < p.children.length; k++) if (p.children[k] !== box) p.children[k].style.flex = 'none';
      }
    });
    document.title = swap(document.title);

    // 2. 最上面的示範站橫條：保留「示範站」標籤和回去的連結，中間那句改掉。
    //    這一頁有把項目換上去才說「店名和項目」，只換店名就只說店名。
    var showsItems = items.length > 0 && !!document.querySelector('[data-s-item]');
    var NOTE = showsItems ? '店名和項目照你填的，其他內容是範例。' : '店名照你填的，其他內容是範例。';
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
        if (!it) { hide(g); return; }
        var t = g.querySelector('[data-s-title]');
        var d = g.querySelector('[data-s-desc]');
        var f = g.querySelector('[data-s-tag]');
        var x = g.querySelector('[data-s-extra]');
        if (t) t.textContent = it.name;
        if (d) d.textContent = '介紹之後再補，先看版面就好。';
        if (f) { if (it.label) f.textContent = it.label; else hide(f); }
        if (x) hide(x);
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
      // 跟原本虛構店的課表綁在一起的區塊（例如上課時段表）：換了項目就對不上，整塊收起來
      Array.prototype.forEach.call(document.querySelectorAll('[data-s-hide]'), hide);
      // 寫著「三種課」這類的小標：換成不提數量的說法
      Array.prototype.forEach.call(document.querySelectorAll('[data-s-head]'), function (el) { el.textContent = '課程和費用'; });
    }

    // 4. 有標 data-keep 的連結（例如「老闆手機版」）：把整理過的店名和場次一起帶過去
    var q = new URLSearchParams();
    q.set('shop', shop);
    items.forEach(function (it, idx) {
      q.set('s' + (idx + 1), it.name);
      if (it.raw) q.set('f' + (idx + 1), it.raw);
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
