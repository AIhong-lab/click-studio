/* 按一下工作室｜會員系統前台（v1）
   會員專區（/member/）和之後的會員文章頁共用這一支。
   後台是 Rick 的 GAS 網頁應用程式，網址寫在 assets/member-config.js；還沒填就顯示「會員登入準備中」。
   Google 用戶端 ID 和 LIFF ID 不寫在這裡，開頁時向 GAS 要（存在 GAS 的指令碼屬性）。
   後台回來的文章是一段一段的資料，這裡一律用 textContent 放字，不把任何東西當 HTML 執行。 */
(function () {
  'use strict';

  var GAS = String(window.CLICK_MEMBER_GAS || '').trim();
  var SESSION_KEY = 'cm_session';
  var RETURN_KEY = 'cm_return';
  var GOOGLE_SDK = 'https://accounts.google.com/gsi/client';
  var LIFF_SDK = 'https://static.line-scdn.net/liff/edge/versions/2.31.1/sdk.js';
  // 登入後只回到官網自己的頁面（GitHub Pages 版在 /click-studio/ 底下，Vercel 版在網域根目錄）
  var RETURN_RE = /\.github\.io$/.test(location.hostname) ? /^\/click-studio\/[a-z0-9\-\/]*$/ : /^\/(?!\/)[a-z0-9\-\/]*$/;   // 不收 // 開頭（會跳到別的網站）

  var MESSAGES = {
    login_required: '登入已經過期，請再登入一次。',
    login_failed: '登入沒有成功，請再試一次。',
    blocked: '這個帳號目前停用，有問題請寄信給按一下工作室。',
    not_allowed: '這篇是付費內容，你的帳號還沒開通。',
    not_found: '找不到這篇內容。',
    busy: '現在登入的人比較多，請過幾分鐘再試。',
    bad_request: '送出的資料有問題，請重新整理頁面再試。',
    server: '後台暫時有問題，請稍後再試。',
    network: '連不上會員系統，請檢查網路後再試。'
  };
  var PROVIDER = { google: 'Google', line: 'LINE' };

  var config = null;
  var liffReady = false;

  // ── 和後台溝通 ─────────────────────────────
  function api(action, data) {
    var body = Object.assign({ action: action }, data || {});
    // 用 text/plain 送 JSON：瀏覽器不會先送預檢請求，GAS 才收得到（和問卷頁同一種做法）
    return fetch(GAS, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: 'network' }; });
  }
  function msgOf(r) { return MESSAGES[(r && r.error) || 'server'] || MESSAGES.server; }

  function getSession() { try { return sessionStorage.getItem(SESSION_KEY) || ''; } catch (e) { return ''; } }
  function setSession(s) { try { s ? sessionStorage.setItem(SESSION_KEY, s) : sessionStorage.removeItem(SESSION_KEY); } catch (e) {} }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src; s.async = true; s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function getConfig() {
    if (config) return Promise.resolve(config);
    return api('config').then(function (r) { if (r && r.ok) config = r; return config; });
  }

  // ── 登入 ───────────────────────────────────
  function login(provider, idToken) {
    return api('login', { provider: provider, idToken: idToken }).then(function (r) {
      if (r && r.ok) setSession(r.session);
      return r;
    });
  }

  function logout() {
    var s = getSession();
    setSession('');
    try { if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect(); } catch (e) {}
    try { if (liffReady && window.liff && liff.isLoggedIn()) liff.logout(); } catch (e) {}
    return s ? api('logout', { session: s }) : Promise.resolve({ ok: true });
  }

  /** 放 Google 登入按鈕 */
  function mountGoogle(box, onToken) {
    if (!config || !config.googleClientId || !box) return Promise.resolve(false);
    return loadScript(GOOGLE_SDK).then(function () {
      google.accounts.id.initialize({
        client_id: config.googleClientId,
        callback: function (resp) { if (resp && resp.credential) onToken('google', resp.credential); },
        auto_select: false
      });
      google.accounts.id.renderButton(box, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular', locale: 'zh-TW', width: Math.min(320, box.clientWidth || 320) });
      return true;
    }).catch(function () { return false; });
  }

  /** 準備 LINE 登入；從 LINE 登入回來時，順手把身分交給後台 */
  function prepareLine(onToken) {
    if (!config || !config.liffId) return Promise.resolve(false);
    return loadScript(LIFF_SDK).then(function () {
      return liff.init({ liffId: config.liffId });
    }).then(function () {
      liffReady = true;
      if (liff.isLoggedIn() && !getSession()) {
        var t = liff.getIDToken();
        if (t) onToken('line', t);
      }
      return true;
    }).catch(function () { return false; });
  }

  function startLineLogin() {
    if (!liffReady) return;
    liff.login({ redirectUri: location.href.split('#')[0] });
  }

  // ── 小工具 ─────────────────────────────────
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }
  function $(id) { return document.getElementById(id); }
  function show(id, on) { var e = $(id); if (e) e.hidden = !on; }

  /** 後台回來的文章段落 → 網頁元素。全部用 textContent，連結只接受 http/https。 */
  function renderBlocks(blocks, into) {
    into.textContent = '';
    var list = null, listType = '';
    (blocks || []).forEach(function (b) {
      if (b.t === 'ul' || b.t === 'ol') {
        if (!list || listType !== b.t) { list = el(b.t); listType = b.t; into.appendChild(list); }
        var li = el('li'); fillRuns(li, b.runs); list.appendChild(li); return;
      }
      list = null; listType = '';
      if (b.t === 'h2' || b.t === 'h3' || b.t === 'h4' || b.t === 'p') {
        var e = el(b.t); fillRuns(e, b.runs); into.appendChild(e);
      } else if (b.t === 'img' && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+\/=]+$/.test(b.src || '')) {
        var img = el('img', { src: b.src, alt: String(b.alt || ''), loading: 'lazy', decoding: 'async' });
        into.appendChild(img);
      } else if (b.t === 'table' && Array.isArray(b.rows)) {
        var wrap = el('div', { 'class': 'cm-table' }); var table = el('table');
        b.rows.forEach(function (row) { var tr = el('tr'); row.forEach(function (c) { tr.appendChild(el('td', null, String(c))); }); table.appendChild(tr); });
        wrap.appendChild(table); into.appendChild(wrap);
      }
    });
  }
  function fillRuns(node, runs) {
    (runs || []).forEach(function (r) {
      var text = String(r.x || '');
      var piece;
      if (r.a && /^https?:\/\//i.test(r.a)) { piece = el('a', { href: r.a, target: '_blank', rel: 'noopener nofollow' }, text); }
      else piece = document.createTextNode(text);
      if (r.b) { var strong = el('strong'); strong.appendChild(piece); piece = strong; }
      node.appendChild(piece);
    });
  }

  // ── 會員專區頁 ─────────────────────────────
  function initMemberPage() {
    var msg = $('cm-msg');
    function say(t) { if (msg) msg.textContent = t || ''; }

    // 登入後要回去的頁面（例如從文章頁來）：只接受官網自己的路徑
    var ret = new URLSearchParams(location.search).get('return') || '';
    if (RETURN_RE.test(ret)) { try { sessionStorage.setItem(RETURN_KEY, ret); } catch (e) {} }

    if (!GAS) { show('cm-loading', false); show('cm-soon', true); return; }

    function afterLogin(r) {
      if (!r || !r.ok) { say(msgOf(r)); return; }
      var back = '';
      try { back = sessionStorage.getItem(RETURN_KEY) || ''; sessionStorage.removeItem(RETURN_KEY); } catch (e) {}
      if (RETURN_RE.test(back)) { location.assign(back); return; }
      say('');
      showIn(r.member, []);
      refreshMe();
    }
    function onToken(provider, token) { say('登入中…'); login(provider, token).then(afterLogin); }

    function showOut() {
      show('cm-loading', false); show('cm-in', false); show('cm-data', false); show('cm-out', true);
    }
    function showIn(member, grants) {
      show('cm-loading', false); show('cm-out', false); show('cm-in', true);
      $('cm-name').textContent = member.name || '會員';
      $('cm-provider').textContent = PROVIDER[member.provider] || member.provider;
      $('cm-status').textContent = member.status || '';
      var ul = $('cm-grants'); ul.textContent = '';
      if (!grants || !grants.length) { ul.appendChild(el('li', null, '目前沒有開通付費內容。會員文章登入就能看。')); }
      else grants.forEach(function (g) {
        var label = g.target === '全部' ? '全部付費內容' : g.target.indexOf('系列:') === 0 ? '系列：' + g.target.slice(3) : '文章：' + g.target;
        ul.appendChild(el('li', null, label + (g.end ? '（到 ' + g.end.slice(0, 10) + '）' : '')));
      });
    }
    function refreshMe() {
      var s = getSession();
      if (!s) { showOut(); return Promise.resolve(); }
      return api('me', { session: s }).then(function (r) {
        if (r && r.ok) showIn(r.member, r.grants);
        else { setSession(''); showOut(); if (r && r.error !== 'login_required') say(msgOf(r)); }
      });
    }

    getConfig().then(function (cfg) {
      if (!cfg) { show('cm-loading', false); show('cm-soon', true); say(MESSAGES.network); return; }
      var googleOn = !!cfg.googleClientId, lineOn = !!cfg.liffId;
      show('cm-google-wrap', googleOn); show('cm-line-wrap', lineOn);
      if (!googleOn && !lineOn) { show('cm-loading', false); show('cm-soon', true); return; }
      return refreshMe().then(function () {
        if (googleOn) mountGoogle($('cm-google'), onToken);
        if (lineOn) prepareLine(onToken);
      });
    });

    var lineBtn = $('cm-line');
    if (lineBtn) lineBtn.addEventListener('click', function () { if (liffReady) startLineLogin(); else say('LINE 登入還在準備，請等一下再按。'); });

    $('cm-logout').addEventListener('click', function () {
      logout().then(function () { show('cm-data', false); showOut(); say('已經登出。'); });
    });

    var lastData = null;
    $('cm-show-data').addEventListener('click', function () {
      var s = getSession(); if (!s) { showOut(); return; }
      say('讀取中…');
      api('mydata', { session: s }).then(function (r) {
        if (!r || !r.ok) { say(msgOf(r)); if (r && r.error === 'login_required') { setSession(''); showOut(); } return; }
        say(''); lastData = r; renderMyData(r); show('cm-data', true);
        $('cm-data').scrollIntoView({ block: 'start' });
      });
    });
    $('cm-download').addEventListener('click', function () {
      if (!lastData) return;
      var out = { member: lastData.member, grants: lastData.grants, logs: lastData.logs, exportedAt: new Date().toISOString() };
      var blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
      var a = el('a', { href: URL.createObjectURL(blob), download: '我的會員資料.json' });
      document.body.appendChild(a); a.click(); a.remove();
    });

    var confirmBox = $('cm-confirm'), delBtn = $('cm-delete');
    confirmBox.addEventListener('input', function () { delBtn.disabled = confirmBox.value.trim() !== '刪除'; });
    delBtn.addEventListener('click', function () {
      if (confirmBox.value.trim() !== '刪除') return;
      if (!window.confirm('確定要刪除你的會員資料嗎？刪除後沒辦法復原。')) return;
      var s = getSession(); if (!s) { showOut(); return; }
      delBtn.disabled = true; say('刪除中…');
      api('deleteme', { session: s, confirm: '刪除' }).then(function (r) {
        if (!r || !r.ok) { delBtn.disabled = false; say(msgOf(r)); return; }
        setSession('');
        try { if (liffReady && liff.isLoggedIn()) liff.logout(); } catch (e) {}
        confirmBox.value = '';
        show('cm-data', false); showOut();
        say('你的會員資料、閱讀權限和讀取紀錄都刪除了。');
      });
    });
  }

  function renderMyData(r) {
    var dl = $('cm-data-list'); dl.textContent = '';
    var m = r.member || {};
    [['會員代號', m.key], ['登入方式', PROVIDER[m.provider] || m.provider], ['Email', m.email || '（沒有）'], ['名字', m.name || '（沒有）'],
      ['狀態', m.status], ['第一次登入', m.firstLogin], ['最近登入', m.lastLogin]].forEach(function (p) {
      var row = el('div'); row.appendChild(el('dt', null, p[0])); row.appendChild(el('dd', null, String(p[1] == null ? '' : p[1]))); dl.appendChild(row);
    });
    var gl = $('cm-data-grants'); gl.textContent = '';
    if (!(r.grants || []).length) gl.appendChild(el('li', null, '沒有'));
    (r.grants || []).forEach(function (g) { gl.appendChild(el('li', null, g.target + (g.start ? '，' + g.start.slice(0, 10) + ' 起' : '') + (g.end ? '，到 ' + g.end.slice(0, 10) : ''))); });
    var ll = $('cm-data-logs'); ll.textContent = '';
    var logs = (r.logs || []).slice(-50).reverse();
    if (!logs.length) ll.appendChild(el('li', null, '沒有'));
    logs.forEach(function (l) { ll.appendChild(el('li', null, l.time + '　' + l.action + (l.slug ? '　' + l.slug : '') + '　' + l.result)); });
    $('cm-data-count').textContent = '共 ' + (r.logs || []).length + ' 筆，畫面只列最近 50 筆，下載的檔案有全部。';
  }

  // ── 文章頁：會員和付費內容（之後文章頁接上時用）────
  /**
   * 在文章頁放 <div data-member-article="文章代號"></div>，這裡會去後台拿全文放進去；
   * 沒登入或沒開通，就顯示登入或開通的說明。
   */
  function initArticleBoxes() {
    var boxes = document.querySelectorAll('[data-member-article]');
    if (!boxes.length) return;
    Array.prototype.forEach.call(boxes, function (box) {
      var slug = box.getAttribute('data-member-article') || '';
      var note = el('p', { 'class': 'cm-note' });
      box.appendChild(note);
      if (!GAS) { note.textContent = '會員內容準備中。'; return; }
      note.textContent = '讀取中…';
      api('article', { slug: slug, session: getSession() }).then(function (r) {
        if (r && r.ok) { renderBlocks(r.blocks, box); return; }
        note.textContent = msgOf(r);
        if (r && (r.error === 'login_required')) {
          if (r.error === 'login_required') setSession('');
          var path = location.pathname;
          var a = el('a', { 'class': 'btn go', href: '/click-studio/member/' + (RETURN_RE.test(path) ? '?return=' + encodeURIComponent(path) : '') }, '登入看全文');
          box.appendChild(a);
        }
      });
    });
  }

  window.ClickMember = { renderBlocks: renderBlocks, logout: logout };

  document.addEventListener('DOMContentLoaded', function () {
    if (document.getElementById('cm-root')) initMemberPage();
    initArticleBoxes();
  });
})();
