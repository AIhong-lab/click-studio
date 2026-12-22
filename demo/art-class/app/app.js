// 小畫桌 報名收款（示範）— 老闆手機版
// 資料來源：同資料夾的 data.json（假資料）。正式版把 DATA_URL 換成店家 Apps Script 的網址。
// 畫面上所有文字都用 textContent 放進去，不用 innerHTML，資料裡有奇怪符號也不會變成程式。
(() => {
  'use strict';
  const DATA_URL = 'data.json';
  const KEY = 'xhz-demo-paid-v1';   // 示範用：這支手機上按過「標成已付」的名單
  const $ = (id) => document.getElementById(id);
  const fmt = new Intl.NumberFormat('zh-TW');
  let students = [];
  let filter = 'owe';

  const readMarks = () => {
    try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 200) : []; }
    catch { return []; }
  };
  const saveMarks = (m) => { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* 私密瀏覽可能存不了，畫面照常 */ } };

  const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0; };
  const txt = (v, max) => String(v == null ? '' : v).slice(0, max);

  function clean(raw) {
    const list = raw && Array.isArray(raw.students) ? raw.students.slice(0, 200) : [];
    const rows = list.map((s) => ({
      id: txt(s.id, 20), child: txt(s.child, 20), cls: txt(s.cls, 20),
      daysAgo: Math.min(num(s.daysAgo), 365), fee: num(s.fee), paid: num(s.paid),
    })).filter((s) => s.id);
    return useShopItems(rows);
  }

  // 網址帶了場次（shopname.js 整理過，放在 window.DEMO_SHOP）就把示範名單的班別換成那幾個場次。
  // 同一個原班別對到同一個場次；有帶費用的，學費跟著換，已付的金額照原本的比例算，畫面上才看得到付清、付一半、沒付三種。
  function useShopItems(rows) {
    const demo = window.DEMO_SHOP;
    const items = demo && Array.isArray(demo.items) ? demo.items.slice(0, 3) : [];
    if (!items.length) return rows;
    const seen = [];
    return rows.map((s) => {
      if (!seen.includes(s.cls)) seen.push(s.cls);
      const it = items[seen.indexOf(s.cls) % items.length];
      const fee = num(it.fee) || s.fee;
      const paid = s.fee > 0 ? Math.round(fee * (s.paid / s.fee)) : 0;
      return { ...s, cls: txt(it.name, 20), fee, paid };
    });
  }

  function effective(s, marks) { return marks.includes(s.id) ? { ...s, paid: s.fee, marked: true } : s; }

  function when(d) { return d === 0 ? '今天報名' : d === 1 ? '昨天報名' : d + ' 天前報名'; }

  function icon(paths) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'ic'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', paths); svg.appendChild(p);
    return svg;
  }
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function render() {
    const marks = readMarks();
    const all = students.map((s) => effective(s, marks));
    const owe = all.filter((s) => s.paid < s.fee);
    $('nToday').textContent = all.filter((s) => s.daysAgo === 0).length;
    $('nAll').textContent = '全部 ' + all.length + ' 筆';
    $('nOwe').textContent = owe.length;
    $('sumOwe').textContent = '共差 ' + fmt.format(owe.reduce((t, s) => t + (s.fee - s.paid), 0)) + ' 元';

    const ul = $('list');
    ul.replaceChildren();
    const rows = filter === 'owe' ? owe : all;
    if (!rows.length) {
      ul.appendChild(el('li', 'empty', filter === 'owe' ? '大家都付清了。' : '還沒有人報名。'));
      return;
    }
    rows.forEach((s) => {
      const li = el('li', 'row');
      const left = el('div');
      left.appendChild(el('p', 'who', s.child + '　' + s.cls));
      left.appendChild(el('p', 'meta', when(s.daysAgo)));
      const right = el('div', 'amt num');
      const isPaid = s.paid >= s.fee;
      const st = el('span', 'st ' + (isPaid ? 'paid' : 'owe'));
      st.appendChild(icon(isPaid ? 'M5 12l5 5 9-10' : 'M12 8v5M12 16h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z'));
      st.appendChild(document.createTextNode(isPaid ? '已付清' : (s.paid > 0 ? '還差 ' + fmt.format(s.fee - s.paid) + ' 元' : '未付 ' + fmt.format(s.fee) + ' 元')));
      right.appendChild(st);
      right.appendChild(el('p', 'meta', '學費 ' + fmt.format(s.fee) + ' 元'));
      li.append(left, right);

      if (!isPaid || s.marked) {
        const act = el('div', 'act');
        const b = el('button', 'btn', s.marked ? '改回未付' : '標成已付');
        b.type = 'button';
        b.setAttribute('aria-label', (s.marked ? '改回未付：' : '標成已付：') + s.child);
        b.addEventListener('click', () => {
          const m = readMarks();
          saveMarks(s.marked ? m.filter((x) => x !== s.id) : m.concat(s.id));
          render();
        });
        act.appendChild(b);
        li.appendChild(act);
      }
      ul.appendChild(li);
    });
  }

  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    filter = t.dataset.f === 'all' ? 'all' : 'owe';
    document.querySelectorAll('.tab').forEach((x) => x.setAttribute('aria-pressed', String(x === t)));
    render();
  }));

  const now = new Date();
  $('today').textContent = new Intl.DateTimeFormat('zh-TW', { month: 'long', day: 'numeric', weekday: 'short' }).format(now);

  const showOffline = () => $('offline').classList.toggle('on', !navigator.onLine);
  window.addEventListener('online', showOffline);
  window.addEventListener('offline', showOffline);
  showOffline();

  fetch(DATA_URL, { cache: 'no-store' })
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then((d) => { students = clean(d); render(); })
    .catch(() => { $('list').replaceChildren(el('li', 'empty', '名單暫時讀不到，等一下再打開看看。')); });

  // Android Chrome 會給「安裝」的機會；iPhone 沒有，照上面步驟手動加。
  let deferred = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('install').hidden = false; });
  $('install').addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice.catch(() => null);
    deferred = null; $('install').hidden = true;
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {}); });
  }
})();
