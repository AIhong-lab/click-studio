/* 按一下工作室｜Google Analytics 4 流量統計
 * GA_ID 留空 = 不載入、不設 Cookie。只有正式網址 aihong-lab.github.io 會送，預覽網址不送。
 * 只送「哪一頁」：網址後面的 ? 和 # 都不送出去（聖誕賀卡的收件人、祝福語，會員頁的參數都在那裡）。
 * 不開廣告功能、不連 Google 信號。問卷填的內容不會送進來。
 */
(function () {
  var GA_ID = 'G-WGCXKDT0BG';   // GA4 資源「按一下工作室官網」
  if (!/^G-[A-Z0-9]{4,20}$/.test(GA_ID)) return;
  if (location.hostname !== 'aihong-lab.github.io') return;   // 預覽網址、本機測試不算進統計
  var page = location.origin + location.pathname;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  // set 先寫：之後每一筆（含自動的捲動、外連點擊）都用不帶參數的網址
  window.gtag('set', {
    page_location: page,
    page_referrer: document.referrer ? document.referrer.split(/[?#]/)[0] : '',
    allow_google_signals: false,
    allow_ad_personalization_signals: false
  });
  window.gtag('config', GA_ID, { page_location: page });
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
  document.head.appendChild(s);
})();
