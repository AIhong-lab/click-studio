/* 按一下工作室｜Google Analytics 4 流量統計
 * GA_ID 留空 = 不載入、不設 Cookie。只有正式網址 aihong-lab.github.io 會送，預覽網址不送。
 * 聖誕賀卡（xmas/）和點名示範 App 沒有載入這支：賀卡的收件人和祝福語在網址裡，不能送出去。
 * 新頁面網址如果會帶個人資料（? 後面），不要在那頁載入這支。# 後面的內容 GA 本來就不送。
 * 不開廣告功能、不連 Google 信號。問卷填的內容不會送進來。
 */
(function () {
  var GA_ID = 'G-WGCXKDT0BG';   // GA4 資源「按一下工作室官網」
  if (!/^G-[A-Z0-9]{4,20}$/.test(GA_ID)) return;
  if (location.hostname !== 'aihong-lab.github.io') return;   // 預覽網址、本機測試不算進統計
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', GA_ID, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false
  });
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
  document.head.appendChild(s);
})();
