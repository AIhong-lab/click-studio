/* 按一下工作室｜Google Analytics 4 流量統計
 * GA_ID 留空 = 不載入、不設 Cookie。拿到 GA4 的評量 ID（G- 開頭）後，只改下面這一行。
 * 只送「哪一頁」：網址後面的 ? 和 # 都不送出去（聖誕賀卡的收件人、祝福語，會員頁的參數都在那裡）。
 * 不開廣告功能、不連 Google 信號。問卷填的內容不會送進來。
 */
(function () {
  var GA_ID = '';
  if (!/^G-[A-Z0-9]{4,20}$/.test(GA_ID)) return;
  var page = location.origin + location.pathname;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', GA_ID, {
    page_location: page,
    page_referrer: document.referrer ? document.referrer.split(/[?#]/)[0] : '',
    allow_google_signals: false,
    allow_ad_personalization_signals: false
  });
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
  document.head.appendChild(s);
})();
