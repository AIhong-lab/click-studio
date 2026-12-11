// v1 — 才藝教室示範網站的報名表：把網站送來的資料寫進試算表
// 用法：綁在 Google 試算表上（擴充功能 → Apps Script），部署成「網頁應用程式」。
// 網站那邊只要把部署網址貼進 index.html 的 SHEET_URL。

// ===== 設定 =====
const SHEET_NAME = '體驗課報名';   // 分頁名稱，第一次有人報名時會自動建立
// 欄位順序要和 index.html 的 COLS 一致（前面多「時間」，最後多「狀態」）
const HEADERS = ['時間', '家長姓名', '手機', 'LINE ID', '孩子名字', '孩子年齡', '想上的班', '方便時段', '從哪裡知道', '備註', '狀態'];
const MAX_LEN = 300;               // 每格最多收幾個字，避免有人塞一大段垃圾

/**
 * 網站表單送出時會呼叫這個函式。
 * @param {Object} e  Apps Script 傳進來的事件，表單欄位在 e.parameter 裡
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    // 兩個家長同時按送出時，排隊寫入，不會寫到同一列
    lock.waitLock(10000);

    const p = (e && e.parameter) || {};

    // 隱藏欄位有值 = 機器人，直接當作成功但不寫入
    if (p.website) return reply_({ ok: true });

    // 必填欄位沒填就不寫（網站端已經檢查過，這裡再擋一次）
    if (!p['家長姓名'] || !p['手機']) return reply_({ ok: false, error: 'missing' });

    const sheet = getSheet_();
    const row = HEADERS.map(function (h) {
      if (h === '時間') return new Date();
      if (h === '狀態') return '待聯絡';
      return clean_(p[h]);
    });

    // 一次寫一整列，不逐格寫
    sheet.appendRow(row);
    return reply_({ ok: true });
  } catch (err) {
    Logger.log('doPost 錯誤：' + err.message);
    return reply_({ ok: false, error: 'server' });
  } finally {
    lock.releaseLock();
  }
}

/** 用瀏覽器直接打開部署網址時顯示這行，用來確認部署成功 */
function doGet() {
  return ContentService.createTextOutput('報名表接收中（示範版）');
}

/** 取得報名分頁；沒有就建立，並寫好標題列 */
function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * 整理一格文字：去頭尾空白、限制長度、
 * 開頭是 = + - @ 的加一個單引號，避免被試算表當成公式執行
 */
function clean_(v) {
  let s = String(v == null ? '' : v).trim().slice(0, MAX_LEN);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

/** 回傳 JSON（網站用 no-cors 送出，讀不到內容，這主要給自己測試用） */
function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * 測試用：在編輯器裡選這個函式按「執行」，
 * 試算表會多一列「測試家長」，看得到就代表寫入沒問題。
 */
function testDoPost() {
  const fake = { parameter: {
    '家長姓名': '測試家長', '手機': '0900000000', 'LINE ID': '', '孩子名字': '測試小孩',
    '孩子年齡': '6 歲', '想上的班': '小手塗鴉班（4–6 歲）', '方便時段': '週六上午',
    '從哪裡知道': '朋友介紹', '備註': '這是測試資料'
  } };
  Logger.log(doPost(fake).getContent());
}

// 本檔函式清單：doPost、doGet、getSheet_、clean_、reply_、testDoPost
