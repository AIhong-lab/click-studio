// v3 — 按一下工作室「製作前問卷」：把官網問卷頁送來的答案寫進這份試算表
// v3 加三件事：①收問卷新的選填題（店名、最多 3 個項目和費用、同意排示範版）②新問卷進來通知「小D收件匣」
//             ③試算表選單「按一下工作室 → 幫這一列做示範」：複製對帳表範本、建報名表、組示範站連結，寫回那一列。
// v2 加防灌單：看起來像灌單的不丟掉，改寫進「待確認」分頁，真的客人不會因為被灌單而送不出去。
// 用法：綁在一份 Google 試算表上（擴充功能 → Apps Script），部署成「網頁應用程式」。
// 部署後把「網頁應用程式網址」放進官網 questionnaire/index.html 的 ENDPOINT。
// 這支程式沒有任何金鑰或密碼，也不會寄信。範本、資料夾、小D收件匣的檔案編號放在「指令碼屬性」，不寫在程式裡。

// ===== 設定 =====
const SHEET_NAME = '問卷回覆';   // 分頁名稱，第一次有人送出時會自動建立
const MAX_LEN = 1000;            // 每格最多收幾個字
const MAX_BODY = 30000;          // 整份問卷最多幾個字，超過就不收（擋亂塞的）
const MAX_PER_DAY = 200;         // 「問卷回覆」一天最多收幾份，超過的改寫進「待確認」
const DEDUPE_ROWS = 50;          // 檢查重複時，往回看最近幾列

// ===== 防灌單設定 =====
// 看起來像灌單的問卷不丟掉，寫進「待確認」分頁，Rick 看過再搬回去或刪掉。
const SUSPECT_SHEET_NAME = '待確認';
const MAX_SUSPECT_PER_DAY = 1000; // 「待確認」一天最多收幾份；兩個分頁都滿了才回「忙線」
const MIN_FILL_MS = 5000;         // 打開問卷不到 5 秒就送出，當作可疑
const BURST_MINUTES = 10;         // 多久算「短時間」
const BURST_MAX = 20;             // 10 分鐘內超過 20 份，之後的先放「待確認」
const SAME_CONTACT_MAX = 3;       // 同一個聯絡方式 6 小時內超過 3 份，之後的先放「待確認」

// ===== v3：選填題、示範、通知的設定 =====
// 問卷新的選填題。這幾欄和下面的示範欄位都「照標題找欄位」，標題列沒有就自動加在最右邊，
// 所以原本的欄位順序不會動，之後把舊欄位藏起來或搬位置也不會寫錯格。
const EXTRA_FIELDS = [
  ['shop', '店名或教室名', 20],
  ['i1', '項目 1', 16], ['f1', '費用 1', 12],
  ['i2', '項目 2', 16], ['f2', '費用 2', 12],
  ['i3', '項目 3', 16], ['f3', '費用 3', 12],
  ['okname', '同意排示範版', 4]
];
// 「幫這一列做示範」會用到、會寫回的欄位
const DEMO_COLS = {
  slug: '示範版型',        // 可以先手動填（例如 dance）；空白就照「在做什麼」猜
  sheet: '示範對帳表',
  form: '示範報名表',
  site: '示範站連結',
  msg1: '給客人的訊息 1',  // 三則分開傳，手機上比較像真人傳的
  msg2: '給客人的訊息 2',
  msg3: '給客人的訊息 3',
  time: '示範做好時間',
  note: '示範備註'
};
const MAX_DEMOS_PER_DAY = 5;          // 一天最多做幾份示範（每份會多一個試算表和一張表單）
const MAX_URGENT_PUSH_PER_DAY = 5;    // 一天最多幾則「急」的通知；超過的併進隔天早上那一則，不多花 LINE 訊息額度
const DEFAULT_FEE = 1000;             // 客人沒填費用或費用裡沒有數字時，對帳表先放這個數字，並在「示範備註」寫明
const DEMO_SITE_BASE = 'https://aihong-lab.github.io/click-studio/demo/';
const DEMO_SLUGS = ['art-class', 'dance', 'music', 'food', 'beauty', 'bakery', 'flower', 'bnb', 'shop', 'bento'];
const CLASS_SLUGS = ['art-class', 'dance', 'music'];   // 這幾個是教室，訊息裡說「課程」；其他說「商品」
const COST_LINE = '建置費用不含 AI 軟體訂閱、Google 雲端空間等使用費。';
// 指令碼屬性的名稱（值用選單「設定示範要用的檔案」貼網址進去，不用自己打編號）
const PROP_TEMPLATE = 'DEMO_TEMPLATE_ID';   // 報名收款對帳表（範本）
const PROP_FOLDER = 'DEMO_FOLDER_ID';       // 示範檔案放的資料夾
const PROP_INBOX = 'INBOX_SHEET_ID';        // 小D收件匣試算表（有「待推播」分頁的那一份）
const INBOX_TAB = '待推播';
const INBOX_TOPIC = '按一下工作室';

// 欄位對照：左邊是問卷頁送來的代號，右邊是試算表的欄位名稱。
// 順序就是試算表欄位的順序；要和 index.html 題目的 k 一致。
const FIELDS = [
  ['id', '編號'],
  ['name', '稱呼'],
  ['contact_via', '聯絡管道'],
  ['contact', '聯絡方式'],
  ['biz', '在做什麼'],
  ['pain', '最想解決的事'],
  ['want', '想做什麼'],
  ['sys_scope', '系統｜想管哪些事'],
  ['sys_buy', '系統｜進貨方式'],
  ['sys_stores', '系統｜幾家店'],
  ['sys_staff', '系統｜每店幾人操作'],
  ['sys_volume', '系統｜一天幾筆'],
  ['sys_items', '系統｜品項數'],
  ['sys_now', '系統｜現在怎麼記帳結帳'],
  ['sys_invoice', '系統｜發票'],
  ['sys_accounts', '系統｜登入帳號'],
  ['sys_checkout', '系統｜結帳指什麼'],
  ['sys_edit', '系統｜結帳後修改'],
  ['sys_stock', '系統｜庫存'],
  ['sys_mismatch', '系統｜帳對不起來的經驗'],
  ['sys_report', '系統｜誰看哪些數字'],
  ['web_goal', '網站｜最想讓客人做的事'],
  ['web_audience', '網站｜客人是誰'],
  ['web_content', '網站｜手上的內容'],
  ['web_brand', '網站｜品牌和參考'],
  ['web_features', '網站｜需要的功能'],
  ['web_contact', '網站｜客人怎麼聯絡'],
  ['web_existing', '網站｜現有網站或社群'],
  ['web_owner', '網站｜誰更新'],
  ['web_update', '網站｜多久更新'],
  ['when', '希望時程'],
  ['budget', '預算'],
  ['note', '補充']
];

/**
 * 問卷頁按「送出」時會呼叫這個函式。
 * @param {Object} e  Apps Script 傳進來的事件；問卷內容是 e.postData.contents 裡的一段 JSON 文字
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  let locked = false;
  let notify = null;   // 寫進「問卷回覆」成功才會有值；放開鎖之後才去通知，不讓通知拖慢下一位客人
  let out;
  try {
    out = savePost_(e, lock, function () { locked = true; }, function (info) { notify = info; });
  } catch (err) {
    Logger.log('doPost 錯誤：' + err.message);
    out = reply_({ ok: false, error: 'server' });
  } finally {
    if (locked) lock.releaseLock();
  }
  if (notify) notifyInbox_(notify);
  return out;
}

/**
 * doPost 的主要工作：檢查、分流、寫入。和 v2 的流程一樣，多了「補寫選填欄」和「記下要通知的內容」。
 * @param {Object} e Apps Script 傳進來的事件
 * @param {GoogleAppsScript.Lock.Lock} lock 排隊用的鎖
 * @param {Function} onLocked 拿到鎖時呼叫，讓 doPost 知道最後要放開
 * @param {Function} onSaved 寫進「問卷回覆」後呼叫，帶要通知的內容
 */
function savePost_(e, lock, onLocked, onSaved) {
  const raw = (e && e.postData && e.postData.contents) || '';
  if (!raw || raw.length > MAX_BODY) return reply_({ ok: false, error: 'size' });

  let p;
  try { p = JSON.parse(raw); } catch (err) { return reply_({ ok: false, error: 'format' }); }
  if (!p || typeof p !== 'object' || Array.isArray(p)) return reply_({ ok: false, error: 'format' });

  // 隱藏欄位有值 = 機器人，回報成功但不寫入
  if (p.website) return reply_({ ok: true });

  // 稱呼、聯絡方式、想做什麼沒填就不寫（問卷頁已經檢查過，這裡再擋一次）
  if (!clean_(p.name) || !clean_(p.contact) || !clean_(p.want)) return reply_({ ok: false, error: 'missing' });

  // 兩個人同時送出時排隊寫入，不會寫到同一列
  lock.waitLock(10000);
  onLocked();

  const sheet = getSheet_();
  const suspectSheet = getSuspectSheet_();
  const id = cleanId_(p.id);

  // 同一份問卷重送（例如網路不穩按了兩次）只留一列，兩個分頁都看
  if (id && (alreadySaved_(sheet, id) || alreadySaved_(suspectSheet, id))) return reply_({ ok: true, duplicate: true });

  // 看這一份像不像灌單；每一份都算進短時間份數和同聯絡方式份數
  const reasons = suspectReasons_(p);

  const values = FIELDS.map(function (f) { return f[0] === 'id' ? id : clean_(p[f[0]]); });
  const extras = cleanExtras_(p);

  if (!reasons.length) {
    if (!overDailyLimit_('dayCount', MAX_PER_DAY)) {
      const r = writeRow_(sheet, [new Date()].concat(values).concat(['待看']));
      writeExtras_(sheet, r, extras);
      // 編號是 test- 開頭的是編輯器裡跑的測試，不通知
      if (id.indexOf('test-') !== 0) onSaved({ row: r, gid: sheet.getSheetId(), biz: clean_(p.biz), want: clean_(p.want), hasShop: !!extras['店名或教室名'] });
      return reply_({ ok: true });
    }
    reasons.push('今天「問卷回覆」已收滿 ' + MAX_PER_DAY + ' 份');
  }

  if (overDailyLimit_('suspectCount', MAX_SUSPECT_PER_DAY)) return reply_({ ok: false, error: 'busy' });
  const sr = writeRow_(suspectSheet, [new Date()].concat(values).concat(['待確認', reasons.join('；')]));
  writeExtras_(suspectSheet, sr, extras);
  // 對問卷頁一樣回「收到了」，不讓灌單的人知道被分到哪裡。「待確認」的不通知、也不能做示範。
  return reply_({ ok: true });
}

/** 用瀏覽器直接打開部署網址時顯示這行，用來確認部署成功 */
function doGet() {
  return ContentService.createTextOutput('按一下工作室製作前問卷：接收中');
}

/** 取得「問卷回覆」分頁；沒有就建立，並寫好標題列 */
function getSheet_() {
  return getOrCreateSheet_(SHEET_NAME, ['處理狀態']);
}

/** 取得「待確認」分頁；沒有就建立。欄位和「問卷回覆」一樣，最後多一欄「為什麼放這裡」 */
function getSuspectSheet_() {
  return getOrCreateSheet_(SUSPECT_SHEET_NAME, ['處理狀態', '為什麼放這裡']);
}

/**
 * 找分頁，沒有就建立並寫好標題列
 * @param {string} name 分頁名稱
 * @param {string[]} tail 接在問卷欄位後面的欄位名稱
 */
function getOrCreateSheet_(name, tail) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    const headers = ['時間'].concat(FIELDS.map(function (f) { return f[1]; })).concat(tail);
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.setFrozenColumns(3);
  }
  return sheet;
}

/**
 * 一次寫一整列。先把這一列（時間那格除外）設成純文字，
 * 這樣 0 開頭的電話不會被吃掉開頭的 0。
 * @return {number} 寫在第幾列
 */
function writeRow_(sheet, row) {
  const r = sheet.getLastRow() + 1;
  sheet.getRange(r, 2, 1, row.length - 1).setNumberFormat('@');
  sheet.getRange(r, 1, 1, row.length).setValues([row]);
  return r;   // v3：回傳寫在第幾列，後面補寫選填欄和通知會用到
}

/**
 * 這一份像不像灌單？回傳原因清單，空的就是正常。
 * 三個檢查都擋不了有心人（送的人看得到也改得了），用意是讓真客人照常進「問卷回覆」，
 * 大量灌進來的被分到「待確認」，不會把「問卷回覆」塞滿。
 */
function suspectReasons_(p) {
  const reasons = [];
  const cache = CacheService.getScriptCache();

  // 1. 填寫時間：問卷頁會送出「打開到送出隔了幾毫秒」；沒送或太短都算可疑
  const t = Number(p.t);
  if (!(t >= MIN_FILL_MS)) reasons.push('打開問卷不到 ' + (MIN_FILL_MS / 1000) + ' 秒就送出');

  // 2. 短時間份數：每 10 分鐘一格，超過 BURST_MAX 份之後的都算可疑
  const bucket = 'b_' + Math.floor(Date.now() / (BURST_MINUTES * 60000));
  const burst = Number(cache.get(bucket)) || 0;
  cache.put(bucket, String(burst + 1), BURST_MINUTES * 60 * 2);
  if (burst >= BURST_MAX) reasons.push(BURST_MINUTES + ' 分鐘內已經收了 ' + BURST_MAX + ' 份以上');

  // 3. 同一個聯絡方式：6 小時內超過 SAME_CONTACT_MAX 份之後的都算可疑
  const contactKey = 'c_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, String(p.contact).replace(/\s+/g, '').toLowerCase(), Utilities.Charset.UTF_8));
  const same = Number(cache.get(contactKey)) || 0;
  cache.put(contactKey, String(same + 1), 21600);
  if (same >= SAME_CONTACT_MAX) reasons.push('同一個聯絡方式 6 小時內送了 ' + SAME_CONTACT_MAX + ' 份以上');

  return reasons;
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

/** 編號只收英數字和連字號，其他一律當作沒有編號 */
function cleanId_(v) {
  const s = String(v == null ? '' : v).trim();
  return /^[A-Za-z0-9-]{8,40}$/.test(s) ? s : '';
}

/**
 * 最近幾列裡有沒有同一個編號。只讀一次「編號」那一欄的最後幾列。
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet 問卷回覆分頁
 * @param {string} id 這份問卷的編號
 */
function alreadySaved_(sheet, id) {
  const last = sheet.getLastRow();
  if (last < 2) return false;
  const n = Math.min(DEDUPE_ROWS, last - 1);
  const ids = sheet.getRange(last - n + 1, 2, n, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === id) return true;
  }
  return false;
}

/**
 * 今天收的份數到上限了嗎？沒到就把今天的份數加一
 * @param {string} key 存份數的名稱（dayCount＝問卷回覆，suspectCount＝待確認）
 * @param {number} max 一天的上限
 */
function overDailyLimit_(key, max) {
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const saved = String(props.getProperty(key) || '').split('|');
  const count = saved[0] === today ? Number(saved[1]) || 0 : 0;
  if (count >= max) return true;
  props.setProperty(key, today + '|' + (count + 1));
  return false;
}

/** 回傳 JSON 給問卷頁，問卷頁看到 ok 才會顯示「收到了」 */
function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * 測試用：在編輯器裡選這個函式按「執行」，試算表會多一列「測試｜陳小姐」。
 * 檢查兩件事：聯絡方式那格開頭的 0 有沒有保留；補充那格顯示文字 =1+1，沒有被算成 2。
 * 再執行一次不會多一列（同一個編號只留一列）。看完把測試那一列刪掉。
 */
function testDoPost() {
  const fake = { postData: { contents: JSON.stringify({
    id: 'test-0001-abcd',
    name: '測試｜陳小姐',
    contact_via: '電話',
    contact: '0912345678',
    biz: '兩家飲料店',
    pain: '每天打烊對帳要花很久',
    want: '小系統',
    sys_scope: '收款和對帳、庫存',
    sys_stores: '2 到 3 家',
    sys_staff: '2 到 3 人',
    sys_volume: '100 到 300 筆',
    sys_now: 'Excel 或 Google 試算表',
    sys_invoice: '要，開電子發票',
    sys_accounts: '可以，一人一個帳號',
    when: '一到三個月內',
    note: '=1+1',
    website: '',
    t: 60000
  }) } };
  Logger.log(doPost(fake).getContent());
}

/**
 * 測試防灌單：在編輯器裡選這個函式按「執行」。
 * 它會用同一個聯絡方式連送 5 份「測試｜灌單」：前 3 份進「問卷回覆」，後 2 份進「待確認」，
 * 「為什麼放這裡」那欄寫著同一個聯絡方式送太多次。看完把這些測試列刪掉。
 * （6 小時內再跑一次，5 份都會進「待確認」，因為同一個聯絡方式已經算過了。）
 */
function testAntiSpam() {
  for (let i = 1; i <= 5; i++) {
    const fake = { postData: { contents: JSON.stringify({
      id: 'test-spam-' + Date.now() + '-' + i,
      name: '測試｜灌單 ' + i,
      contact_via: '電話',
      contact: '0900000000',
      want: '還不確定',
      website: '',
      t: 60000
    }) } };
    Logger.log(i + '：' + doPost(fake).getContent());
  }
}

// =====================================================================
// v3 新增：選填題、通知小D收件匣、「幫這一列做示範」
// =====================================================================

/**
 * 整理問卷新的選填題，回傳「欄位標題 → 值」。
 * 每一格都過 clean_（擋公式開頭、限制長度），再依各題的字數上限截短；「同意排示範版」只收「同意」兩個字。
 * @param {Object} p 問卷頁送來的內容
 * @return {Object} 例如 { '店名或教室名': '小畫桌', '項目 1': '週六上午班', ... }
 */
function cleanExtras_(p) {
  const out = {};
  EXTRA_FIELDS.forEach(function (f) {
    let v = clean_(p[f[0]]).slice(0, f[2]);
    if (f[0] === 'okname') v = v === '同意' ? '同意' : '';
    out[f[1]] = v;
  });
  return out;
}

/**
 * 照標題找欄位。標題列沒有的標題，加在最右邊（粗體）。只讀一次標題列、最多寫一次。
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet 分頁
 * @param {string[]} labels 需要的欄位標題
 * @return {Object} 標題 → 第幾欄（從 1 開始）
 */
function headerMap_(sheet, labels) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const head = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  const map = {};
  head.forEach(function (h, i) { if (h && !map[h]) map[h] = i + 1; });
  const missing = labels.filter(function (l) { return !map[l]; });
  if (missing.length) {
    // 標題列最後一個有字的欄位後面開始加
    let start = head.length;
    while (start > 0 && !head[start - 1]) start--;
    if (start + missing.length > sheet.getMaxColumns()) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), start + missing.length - sheet.getMaxColumns());
    }
    sheet.getRange(1, start + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
    missing.forEach(function (l, i) { map[l] = start + 1 + i; });
  }
  return map;
}

/**
 * 把選填題寫進剛剛那一列。全部沒填就不動試算表。
 * 寫的是「最左邊的選填欄到最右邊的選填欄」這一段；這一列是剛新增的，中間的格子本來就是空的。
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet 分頁
 * @param {number} r 第幾列
 * @param {Object} extras cleanExtras_ 的結果
 */
function writeExtras_(sheet, r, extras) {
  const labels = EXTRA_FIELDS.map(function (f) { return f[1]; });
  if (!labels.some(function (l) { return extras[l]; })) return;
  const cols = headerMap_(sheet, labels);
  const idx = labels.map(function (l) { return cols[l]; });
  const from = Math.min.apply(null, idx), to = Math.max.apply(null, idx);
  const row = [];
  for (let c = from; c <= to; c++) row.push('');
  labels.forEach(function (l) { row[cols[l] - from] = extras[l]; });
  const range = sheet.getRange(r, from, 1, row.length);
  range.setNumberFormat('@');   // 費用當文字存，客人打「每月 1,200 元」「一堂 600 元」都收得下來
  range.setValues([row]);
}

/**
 * 通知用的短句：拿掉換行和看起來像網址的字，只留前面幾個字。
 * 客人寫的字會出現在 Rick 的 LINE 通知裡，所以不讓網址跟著進去。
 */
function brief_(v, max) {
  const s = String(v == null ? '' : v)
    .replace(/^'/, '')
    .replace(/https?:\/\/\S+/gi, '（網址略）')
    .replace(/www\.\S+/gi, '（網址略）')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  return s.length > max ? s.slice(0, max) + '…' : s;
}

/**
 * 新問卷進「問卷回覆」之後，在小D收件匣的「待推播」分頁加一列。
 * 欄位照那份表的使用說明：寫入時間、主題、內容、連結、來源、急（是／空白），狀態留空。
 * 沒設定 INBOX_SHEET_ID、或那份表打不開，就只記在執行紀錄裡，問卷照常收。
 * @param {Object} info { row, gid, biz, want, hasShop }
 */
function notifyInbox_(info) {
  try {
    const inboxId = PropertiesService.getScriptProperties().getProperty(PROP_INBOX);
    if (!inboxId) return;
    const tab = SpreadsheetApp.openById(inboxId).getSheetByName(INBOX_TAB);
    if (!tab) { Logger.log('小D收件匣找不到「' + INBOX_TAB + '」分頁，沒有通知'); return; }

    const steps = info.want.indexOf('還不確定') === 0 ? 0 : info.want.split('、').length;
    const text = '新問卷：' + (brief_(info.biz, 30) || '沒寫在做什麼') + '。'
      + (steps ? '勾了 ' + steps + ' 步' : '還沒勾流程') + (info.hasShop ? '，有填店名' : '') + '。'
      + '在「問卷回覆」第 ' + info.row + ' 列，點那一列再按選單「按一下工作室 → 幫這一列做示範」。';
    const link = SpreadsheetApp.getActiveSpreadsheet().getUrl() + '#gid=' + info.gid + '&range=A' + info.row;
    // 一天前幾則標「急」（5 分鐘內推），之後的留空白，併進隔天早上那一則
    const urgent = overDailyLimit_('pushCount', MAX_URGENT_PUSH_PER_DAY) ? '' : '是';
    const when = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd H:mm');
    tab.appendRow([when, INBOX_TOPIC, text, link, '按一下工作室問卷', urgent, '']);
  } catch (err) {
    Logger.log('通知小D收件匣失敗：' + err.message);
  }
}

/** 打開試算表時加選單（Google 會自動執行這個函式） */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('按一下工作室')
    .addItem('幫這一列做示範', 'makeDemoForRow')
    .addSeparator()
    .addItem('設定示範要用的檔案', 'setDemoConfig')
    .addItem('檢查設定', 'checkDemoSetup')
    .addItem('用假資料試做一份', 'testMakeDemo')
    .addSeparator()
    .addItem('收起用不到的舊欄位', 'hideOldColumns')
    .addItem('顯示全部欄位', 'showAllColumns')
    .addToUi();
}

/** 現在按選單的人，是不是這份試算表的擁有者 */
function isOwner_() {
  const me = Session.getActiveUser().getEmail();
  const owner = SpreadsheetApp.getActiveSpreadsheet().getOwner();
  return !!me && !!owner && me.toLowerCase() === String(owner.getEmail()).toLowerCase();
}

/** 從網址或編號裡取出 Google 檔案／資料夾的編號；看不出來就回空字串 */
function fileIdFrom_(text) {
  const s = String(text == null ? '' : text).trim();
  const m = s.match(/\/(?:d|folders)\/([A-Za-z0-9_-]{20,})/) || s.match(/^([A-Za-z0-9_-]{20,})$/);
  return m ? m[1] : '';
}

/**
 * 選單「設定示範要用的檔案」：依序貼三個網址（對帳表範本、放示範的資料夾、小D收件匣試算表）。
 * 只存檔案編號到指令碼屬性。留空白按確定＝這一項不改。
 */
function setDemoConfig() {
  const ui = SpreadsheetApp.getUi();
  if (!isOwner_()) { ui.alert('只有這份試算表的擁有者可以改設定。'); return; }
  const props = PropertiesService.getScriptProperties();
  const asks = [
    [PROP_TEMPLATE, '貼上「報名收款對帳表（範本）」的網址'],
    [PROP_FOLDER, '貼上放示範檔案的雲端硬碟資料夾網址'],
    [PROP_INBOX, '貼上「小D收件匣」試算表的網址（不要通知就留空白）']
  ];
  const done = [];
  for (let i = 0; i < asks.length; i++) {
    const had = props.getProperty(asks[i][0]) ? '（已經設過，留空白按確定就不改）' : '';
    const res = ui.prompt('設定 ' + (i + 1) + '／' + asks.length, asks[i][1] + had, ui.ButtonSet.OK_CANCEL);
    if (res.getSelectedButton() !== ui.Button.OK) { ui.alert('已取消。前面已經存好的不會消失。'); return; }
    const text = res.getResponseText().trim();
    if (!text) continue;
    const id = fileIdFrom_(text);
    if (!id) { ui.alert('這個網址看不出檔案編號，這一項沒有改。請從瀏覽器網址列整段複製再試一次。'); continue; }
    props.setProperty(asks[i][0], id);
    done.push(asks[i][1].replace(/^貼上/, '').replace(/的網址.*$/, '').replace(/網址.*$/, ''));
  }
  ui.alert(done.length ? '存好了：' + done.join('、') + '。接著按「檢查設定」。' : '沒有改任何設定。');
}

/** 讀示範要用的設定；缺的話丟出看得懂的錯誤訊息 */
function demoConfig_() {
  const props = PropertiesService.getScriptProperties();
  const templateId = props.getProperty(PROP_TEMPLATE);
  const folderId = props.getProperty(PROP_FOLDER);
  if (!templateId || !folderId) throw new Error('還沒設定範本或資料夾。請先按選單「按一下工作室 → 設定示範要用的檔案」。');
  return { templateId: templateId, folderId: folderId };
}

/** 選單「檢查設定」：範本、資料夾、小D收件匣打不打得開，今天做了幾份 */
function checkDemoSetup() {
  const ui = SpreadsheetApp.getUi();
  if (!isOwner_()) { ui.alert('只有這份試算表的擁有者可以看設定。'); return; }
  const props = PropertiesService.getScriptProperties();
  const lines = [];
  try {
    const cfg = demoConfig_();
    const t = SpreadsheetApp.openById(cfg.templateId);
    const need = ['使用說明', '報名名單', '收款紀錄', '自動對帳', '待追蹤清單', '設定'];
    const lack = need.filter(function (n) { return !t.getSheetByName(n); });
    lines.push(lack.length ? '範本少了分頁：' + lack.join('、') : '範本：可以用（' + t.getName() + '）');
    lines.push('資料夾：可以用（' + DriveApp.getFolderById(cfg.folderId).getName() + '）');
  } catch (err) {
    lines.push('範本或資料夾：' + err.message);
  }
  const inboxId = props.getProperty(PROP_INBOX);
  if (!inboxId) lines.push('小D收件匣：沒設定，新問卷不會通知');
  else {
    try { lines.push(SpreadsheetApp.openById(inboxId).getSheetByName(INBOX_TAB) ? '小D收件匣：可以用' : '小D收件匣：找不到「' + INBOX_TAB + '」分頁'); }
    catch (err) { lines.push('小D收件匣：打不開（' + err.message + '）'); }
  }
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const saved = String(props.getProperty('demoCount') || '').split('|');
  lines.push('今天已做示範：' + (saved[0] === today ? Number(saved[1]) || 0 : 0) + '／' + MAX_DEMOS_PER_DAY + ' 份');
  ui.alert(lines.join('\n'));
}

/**
 * 整理要放進示範的字（店名、場次名稱）：
 * 拿掉看不見的控制字元、拼網址和標籤會用到的符號、開頭的公式符號，限制長度；整段像網址就不用。
 * 規則和示範站的 shopname.js 一樣，這樣試算表、表單、網址三邊顯示的字會一致。
 */
function demoText_(v, max) {
  const raw = String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '');
  // 像網址的樣子：http、www.，或「英數字.兩個以上英文字母」（例如 abc.tw、line.me/xx）
  if (/(https?|www\.|[a-z0-9-]\.[a-z]{2,})/i.test(raw)) return '';
  const s = raw.replace(/[<>{}\\\/@:]/g, '').replace(/\s+/g, ' ').trim().replace(/^['=+\-\s]+/, '');
  return Array.from(s).slice(0, max).join('');
}

/** 從「1,200 元」「一堂 800」這類字裡取出金額；取不到回 0 */
function parseFee_(v) {
  // 全形數字（１２００）先換成半形再找
  const half = String(v == null ? '' : v).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
  const m = half.replace(/[,，]/g, '').match(/\d{1,6}/);
  const n = m ? Number(m[0]) : 0;
  return n > 0 ? n : 0;
}

/** 照「在做什麼」和店名猜用哪一個示範站；猜不到用美術教室 */
function guessSlug_(text) {
  const t = String(text || '');
  const rules = [
    ['dance', /舞|瑜伽|瑜珈|體操|健身|律動/],
    ['music', /音樂|鋼琴|吉他|烏克麗麗|提琴|歌唱|打擊/],
    ['art-class', /美術|畫|書法|陶|手作|才藝|作文|美語|英文|補習|安親|家教|課/],
    ['bakery', /甜點|烘焙|蛋糕|麵包|餅乾/],
    ['bento', /便當/],
    ['food', /麵|小吃|餐|飲料|咖啡|早餐|滷|飯/],
    ['beauty', /美甲|美睫|美容|美髮|按摩|spa|護膚/i],
    ['flower', /花/],
    ['bnb', /民宿|住宿|旅宿|包棟/],
    ['shop', /茶|農|選物|商品|賣|店/]
  ];
  for (let i = 0; i < rules.length; i++) if (rules[i][1].test(t)) return rules[i][0];
  return 'art-class';
}

/**
 * 把一列問卷答案變成「示範要怎麼做」的計畫。只算字，不碰任何檔案，所以可以單獨測。
 * 客人沒勾「同意排示範版」，他填的店名、項目、費用一個都不用，示範用「你的店」和範例場次。
 * @param {Object} a 這一列的答案：{ name, biz, want, pain, shop, i1, f1, i2, f2, i3, f3, okname, slug }
 * @return {Object} { shop, useName, typedItems, items:[{name, fee, feeText}], slug, kind, siteUrl, notes:[] }
 */
function buildDemoPlan_(a) {
  const notes = [];
  const agreed = a.okname === '同意';
  const filled = ['shop', 'i1', 'i2', 'i3'].some(function (k) { return String(a[k] || '').trim(); });
  if (filled && !agreed) notes.push('客人沒勾同意，他填的店名和項目都沒用，示範用「你的店」和範例場次');

  const typedShop = agreed ? demoText_(a.shop, 20) : '';
  const useName = !!typedShop;
  if (agreed && String(a.shop || '').trim() && !typedShop) notes.push('店名那格的字不能用（像網址或只有符號），示範用「你的店」');
  else if (agreed && !typedShop) notes.push('客人沒填店名，示範用「你的店」');
  const shop = useName ? typedShop : '你的店';

  let items = [];
  if (agreed) [1, 2, 3].forEach(function (i) {
    const name = demoText_(a['i' + i], 16);
    if (!name) return;
    if (items.some(function (it) { return it.name === name; })) return;   // 同名的只留一個，場次下拉才不會重複
    let fee = parseFee_(a['f' + i]);
    const feeText = fee ? demoText_(a['f' + i], 12) : '';   // 示範站上照客人的講法顯示，例如「每月 1,200 元」
    if (!fee) { fee = DEFAULT_FEE; notes.push('「' + name + '」的費用沒有數字，對帳表先放 ' + DEFAULT_FEE + '，示範站不顯示費用'); }
    items.push({ name: name, fee: fee, feeText: feeText });
  });
  const typedItems = items.length > 0;
  if (!typedItems) {
    items = [{ name: '週六上午班', fee: 1200, feeText: '' }, { name: '週六下午班', fee: 1200, feeText: '' }, { name: '週日上午班', fee: 1500, feeText: '' }];
    if (agreed) notes.push('客人沒填項目，對帳表和報名表先用三個範例場次');
  }

  const typedSlug = String(a.slug || '').trim();
  let slug = DEMO_SLUGS.indexOf(typedSlug) > -1 ? typedSlug : '';
  if (typedSlug && !slug) notes.push('「示範版型」填的不在清單裡，改用自動判斷');
  if (!slug) slug = guessSlug_(String(a.biz || '') + ' ' + typedShop);
  if (typedItems && slug !== 'art-class') notes.push('這個版型的示範站只會換店名；要連項目一起換，把「示範版型」改成 art-class 再做一次');
  const kind = CLASS_SLUGS.indexOf(slug) > -1 ? '課程' : '商品';

  // 示範站連結：有店名或有項目才帶字；都沒有就給原本的示範站
  let siteUrl = DEMO_SITE_BASE + slug + '/';
  if (useName || typedItems) {
    const q = ['shop=' + encodeURIComponent(shop)];
    if (typedItems) items.forEach(function (it, i) {
      q.push('s' + (i + 1) + '=' + encodeURIComponent(it.name));
      if (it.feeText) q.push('f' + (i + 1) + '=' + encodeURIComponent(it.feeText));
    });
    siteUrl += '?' + q.join('&');
  }

  notes.push('對帳表沒有分享出去：傳第 2 則訊息時，附一張「待追蹤清單」的截圖');
  return { shop: shop, useName: useName, typedItems: typedItems, items: items, slug: slug, kind: kind, siteUrl: siteUrl, notes: notes };
}

/**
 * 把示範用的假資料填進範本的複本。人名、電話、末五碼全部是假的，不放任何真的個資。
 * 3 筆報名：第 1 筆付清、第 2 筆少付、第 3 筆沒付，這樣「自動對帳」「待追蹤清單」一打開就有東西看。
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss 複本
 * @param {Object} plan buildDemoPlan_ 的結果
 */
function fillDemoSheet_(ss, plan) {
  const MARK = '示範資料';
  const items = plan.items;
  const pick = function (i) { return items[Math.min(i, items.length - 1)]; };
  const now = new Date();
  const ago = function (hours) { return new Date(now.getTime() - hours * 3600000); };

  // 使用說明：標題換成店名，範例資料那一句換成示範版的說明（沒用客人店名時，這一句照樣放，店名那格是「你的店」）
  const help = ss.getSheetByName('使用說明');
  help.getRange(1, 1, 3, 1).setValues([
    [plan.shop + '｜報名收款對帳表（示範版）'],
    [help.getRange(2, 1).getValue()],
    ['店名和項目照你填的。人名、電話、金額都是假資料。']
  ]);

  // 設定：場次和費用
  const setup = ss.getSheetByName('設定');
  const setupRows = Math.max(setup.getLastRow() - 1, items.length);
  setup.getRange(2, 1, setupRows, 3).clearContent().setBackground(null);
  setup.getRange(2, 1, items.length, 3).setValues(items.map(function (it) { return [it.name, it.fee, MARK]; }));

  // 報名名單：A 欄是自動編號的公式，不動；B～J 換成 3 筆假報名
  const list = ss.getSheetByName('報名名單');
  const listRows = Math.max(list.getLastRow() - 1, 3);
  list.getRange(2, 2, listRows, 9).clearContent();
  list.getRange(2, 1, listRows, 10).setBackground(null);
  const people = [['王小明', '0900000001'], ['林小華', '0900000002'], ['陳小美', '0900000003']];
  const signups = people.map(function (p, i) {
    return [ago(50 - i * 20), '示範－' + p[0] + '家長', '示範－' + p[0], p[1], pick(i).name, pick(i).fee, '有效', '', MARK];
  });
  list.getRange(2, 2, 3, 9).setValues(signups);

  // 收款紀錄：第 1 筆全額、第 2 筆少付 200（費用不到 400 的就付一半）
  const pay = ss.getSheetByName('收款紀錄');
  const payRows = Math.max(pay.getLastRow() - 1, 2);
  pay.getRange(2, 1, payRows, 7).clearContent().setBackground(null);
  const fee2 = pick(1).fee;
  const short = fee2 >= 400 ? fee2 - 200 : Math.max(Math.round(fee2 / 2), 1);
  pay.getRange(2, 1, 2, 7).setValues([
    [ago(40), '示範－王小明家長', '00001', pick(0).fee, 'R001', '', MARK],
    [ago(20), '示範－林小華家長', '00002', short, 'R002', '少匯 ' + (fee2 - short), MARK]
  ]);
  SpreadsheetApp.flush();
}

/**
 * 真的去建檔：複製範本、填假資料、建一張報名表、把報名表的回覆接到複本。
 * 兩個新檔都放進設定好的資料夾，不改分享設定（只有擁有者看得到對帳表；報名表是「有連結的人可以填」）。
 * @param {Object} cfg { templateId, folderId }
 * @param {Object} plan buildDemoPlan_ 的結果
 * @return {Object} { sheetUrl, formUrl }
 */
function createDemoFiles_(cfg, plan) {
  const day = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const folder = DriveApp.getFolderById(cfg.folderId);
  const copy = DriveApp.getFileById(cfg.templateId).makeCopy('示範｜' + plan.shop + '｜' + day, folder);
  const ss = SpreadsheetApp.openById(copy.getId());
  fillDemoSheet_(ss, plan);

  // ⚠️ 表單服務的寫法請對照官方文件確認：https://developers.google.com/apps-script/reference/forms/form-app
  //    create(title, isPublished)：第二個參數 true = 建好就開放填寫。
  const form = FormApp.create(plan.shop + '｜報名表（示範版）', true);
  form.setDescription('這是示範表。姓名和手機填假的就好，不要填真的。送出後不會真的報名。');
  // 不收填表人的電子郵件（預設就不收，這裡再關一次；這個方法在某些帳號不能用就跳過）
  try { form.setCollectEmail(false); } catch (err) { Logger.log('setCollectEmail 跳過：' + err.message); }
  // 填表的人送出後看不到別人的回覆摘要（預設就是關的，這裡再關一次）
  try { form.setPublishingSummary(false); } catch (err) { Logger.log('setPublishingSummary 跳過：' + err.message); }
  form.addTextItem().setTitle('你的姓名').setRequired(true);
  form.addTextItem().setTitle('上課的人').setRequired(true);
  form.addTextItem().setTitle('聯絡手機').setRequired(true);
  form.addListItem().setTitle('想上的場次').setChoiceValues(plan.items.map(function (it) { return it.name; })).setRequired(true);
  form.addParagraphTextItem().setTitle('備註');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, copy.getId());
  DriveApp.getFileById(form.getId()).moveTo(folder);

  return { sheetUrl: ss.getUrl(), formUrl: form.getPublishedUrl() };
}

/**
 * 組三則可以直接貼給客人的訊息（分三次傳）。只用整理過的字和這次做出來的連結。
 * 第 1 則：招呼和兩個連結。第 2 則：對帳表截圖的說明（截圖要自己附）。第 3 則：建置費用那一句。
 * 對帳表沒有分享出去，所以訊息裡不放對帳表的連結。
 * @param {string} name 客人的稱呼
 * @param {Object} plan buildDemoPlan_ 的結果
 * @param {Object} made { sheetUrl, formUrl }
 * @return {string[]} 三則訊息
 */
function customerMessage_(name, plan, made) {
  const who = demoText_(name, 12);
  let based = '我先排了一個示範版，你先看看。';
  if (plan.useName && plan.typedItems) based = '我照你填的店名和' + plan.kind + '排了示範版，你先看看。';
  else if (plan.useName) based = '我照你填的店名排了示範版，你先看看。';
  else if (plan.typedItems) based = '我照你填的' + plan.kind + '排了示範版，你先看看。';
  const first = [
    (who ? who + '你好，' : '你好，') + '我是按一下工作室的 Rick。',
    based,
    '',
    '網站示範：',
    plan.siteUrl,
    '',
    '報名表也能填一筆看看，姓名和手機填假的就好：',
    made.formUrl
  ].join('\n');
  const second = '對帳表我截圖傳在下面。裡面的人名、電話和金額都是假資料。\n你先看，哪裡跟你的店不一樣，直接回我那一點就好。';
  return [first, second, COST_LINE];
}

/**
 * 選單「幫這一列做示範」。先在「問卷回覆」點要做的那一列，再按。
 * 安全閘：只有擁有者能按；只做「問卷回覆」的列（「待確認」不行）；一天最多 MAX_DEMOS_PER_DAY 份；
 *         做過的會先問要不要重做；複本裡只有假資料。
 */
function makeDemoForRow() {
  const ui = SpreadsheetApp.getUi();
  if (!isOwner_()) { ui.alert('只有這份試算表的擁有者可以做示範。'); return; }
  const sheet = SpreadsheetApp.getActiveSheet();
  if (sheet.getName() !== SHEET_NAME) {
    ui.alert('請到「' + SHEET_NAME + '」分頁，點要做示範的那一列再按。\n「' + SUSPECT_SHEET_NAME + '」分頁的列不能做示範；確認是真客人後，先把那一列搬到「' + SHEET_NAME + '」。');
    return;
  }
  const r = sheet.getActiveCell().getRow();
  if (r < 2 || r > sheet.getLastRow()) { ui.alert('請先點一列有資料的問卷（第 2 列以下）。'); return; }

  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(5000)) { ui.alert('上一份示範還在做，等它做完再按。'); return; }
  try {
    const cfg = demoConfig_();
    const base = { name: '稱呼', biz: '在做什麼', want: '想做什麼', pain: '最想解決的事' };
    const labels = Object.keys(base).map(function (k) { return base[k]; })
      .concat(EXTRA_FIELDS.map(function (f) { return f[1]; }))
      .concat(Object.keys(DEMO_COLS).map(function (k) { return DEMO_COLS[k]; }));
    const cols = headerMap_(sheet, labels);
    const width = sheet.getLastColumn();
    const row = sheet.getRange(r, 1, 1, width).getValues()[0];   // 一次讀整列
    const cell = function (label) { return String(row[cols[label] - 1] == null ? '' : row[cols[label] - 1]).trim(); };

    const a = { slug: cell(DEMO_COLS.slug) };
    Object.keys(base).forEach(function (k) { a[k] = cell(base[k]); });
    EXTRA_FIELDS.forEach(function (f) { a[f[0]] = cell(f[1]); });
    if (!a.name) { ui.alert('第 ' + r + ' 列沒有稱呼，看起來不是一份問卷。'); return; }

    if (cell(DEMO_COLS.sheet)) {
      const again = ui.alert('這一列做過示範了', '再做一次會多出一份新的對帳表和報名表（舊的不會刪）。要再做一次嗎？', ui.ButtonSet.YES_NO);
      if (again !== ui.Button.YES) return;
    }
    if (overDailyLimit_('demoCount', MAX_DEMOS_PER_DAY)) {
      ui.alert('今天已經做了 ' + MAX_DEMOS_PER_DAY + ' 份示範，明天再做。這個上限是為了不讓雲端硬碟被塞滿。');
      return;
    }

    const plan = buildDemoPlan_(a);
    const made = createDemoFiles_(cfg, plan);
    const msgs = customerMessage_(a.name, plan, made);

    // 寫回這一列：只寫示範那幾欄。中間如果夾著別的欄位，用剛剛讀到的原值填回去，不會蓋掉。
    const out = {};
    out[DEMO_COLS.slug] = plan.slug;
    out[DEMO_COLS.sheet] = made.sheetUrl;
    out[DEMO_COLS.form] = made.formUrl;
    out[DEMO_COLS.site] = plan.siteUrl;
    out[DEMO_COLS.msg1] = msgs[0];
    out[DEMO_COLS.msg2] = msgs[1];
    out[DEMO_COLS.msg3] = msgs[2];
    out[DEMO_COLS.time] = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    out[DEMO_COLS.note] = plan.notes.join('；');
    const idx = Object.keys(out).map(function (l) { return cols[l]; });
    const from = Math.min.apply(null, idx), to = Math.max.apply(null, idx);
    const back = [];
    for (let c = from; c <= to; c++) back.push(c <= width ? row[c - 1] : '');
    Object.keys(out).forEach(function (l) { back[cols[l] - from] = out[l]; });
    sheet.getRange(r, from, 1, back.length).setValues([back]);

    ui.alert('做好了', '第 ' + r + ' 列的示範連結和三則「給客人的訊息」已經寫回去。\n傳給客人之前，先打開示範站連結和報名表各看一眼。' + (plan.notes.length ? '\n\n要留意：\n・' + plan.notes.join('\n・') : ''), ui.ButtonSet.OK);
  } catch (err) {
    Logger.log('makeDemoForRow 錯誤：' + err.message);
    ui.alert('沒做成：' + err.message);
  } finally {
    lock.releaseLock();
  }
}

/** 需要收起來的舊欄位：長版問卷留下、流程圖版問卷不再填的那些 */
function isOldColumn_(title) {
  const t = String(title).trim();
  return t.indexOf('系統｜') === 0 || t.indexOf('網站｜') === 0 || ['聯絡管道', '希望時程', '預算', '補充'].indexOf(t) > -1;
}

/** 選單「收起用不到的舊欄位」：只是隱藏，資料都還在；兩個分頁一起收 */
function hideOldColumns() {
  [SHEET_NAME, SUSPECT_SHEET_NAME].forEach(function (name) {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
    if (!sheet) return;
    const head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    // 連在一起的舊欄位一次收，少跑幾趟
    let start = 0;
    for (let c = 1; c <= head.length + 1; c++) {
      const old = c <= head.length && isOldColumn_(head[c - 1]);
      if (old && !start) start = c;
      if (!old && start) { sheet.hideColumns(start, c - start); start = 0; }
    }
  });
}

/** 選單「顯示全部欄位」：把收起來的欄位全部打開 */
function showAllColumns() {
  [SHEET_NAME, SUSPECT_SHEET_NAME].forEach(function (name) {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
    if (sheet) sheet.showColumns(1, sheet.getMaxColumns());
  });
}

/**
 * 測試（不建檔）：在編輯器選這個函式按「執行」，到「執行紀錄」看計畫和給客人的訊息長怎樣。
 * 第 1 組：有填店名和項目、有勾同意的教室。第 2 組：故意放公式、網址和奇怪符號，應該都被擋掉。
 * 第 3 組：有填但沒勾同意，應該一個字都不用。
 */
function testDemoPlan() {
  const cases = [
    { name: '王老師', biz: '板橋的兒童美術教室', want: '客人報名、收學費、月底對帳', shop: '晴天畫室', i1: '週三兒童班', f1: '每月 1,200 元', i2: '週六親子班', f2: '一堂 800 元', i3: '', f3: '', okname: '同意', slug: '' },
    { name: '=HYPERLINK("x")', biz: '賣東西', want: '還不確定，想先聊聊', shop: 'https://example.com/a', i1: '<b>特價</b>', f1: '=1+1', i2: '', f2: '', i3: '', f3: '', okname: '同意', slug: 'nothing' },
    { name: '陳小姐', biz: '舞蹈教室', want: '收學費', shop: '小星星舞蹈', i1: '兒童芭蕾', f1: '2000', okname: '', slug: '' }
  ];
  cases.forEach(function (a, i) {
    const plan = buildDemoPlan_(a);
    Logger.log('第 ' + (i + 1) + ' 組計畫：' + JSON.stringify(plan, null, 2));
    Logger.log('第 ' + (i + 1) + ' 組訊息：\n' + customerMessage_(a.name, plan, { sheetUrl: '（對帳表連結）', formUrl: '（報名表連結）' }).join('\n－－－－\n'));
  });
}

/**
 * 測試（會建檔）：選單「用假資料試做一份」。用一組假答案真的做一份示範，不用先有問卷列。
 * 會在設定的資料夾多出一份對帳表和一張報名表，也會算進今天的份數。看完可以把那兩個檔案刪掉。
 */
function testMakeDemo() {
  const ui = SpreadsheetApp.getUi();
  if (!isOwner_()) { ui.alert('只有這份試算表的擁有者可以試做。'); return; }
  try {
    const cfg = demoConfig_();
    if (overDailyLimit_('demoCount', MAX_DEMOS_PER_DAY)) { ui.alert('今天已經做了 ' + MAX_DEMOS_PER_DAY + ' 份示範，明天再試。'); return; }
    const a = { name: '測試｜王老師', biz: '板橋的兒童美術教室', want: '客人報名、收學費', shop: '測試晴天畫室', i1: '週三兒童班', f1: '每月 1,200 元', i2: '週六親子班', f2: '一堂 800 元', i3: '', f3: '', okname: '同意', slug: '' };
    const plan = buildDemoPlan_(a);
    const made = createDemoFiles_(cfg, plan);
    ui.alert('試做好了', '對帳表：' + made.sheetUrl + '\n報名表：' + made.formUrl + '\n示範站：' + plan.siteUrl + '\n\n給客人的訊息（三則）：\n' + customerMessage_(a.name, plan, made).join('\n－－－－\n'), ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('沒做成：' + err.message);
  }
}

// 本檔函式清單：doPost、savePost_、doGet、getSheet_、getSuspectSheet_、getOrCreateSheet_、writeRow_、suspectReasons_、clean_、cleanId_、alreadySaved_、overDailyLimit_、reply_、testDoPost、testAntiSpam、
//   cleanExtras_、headerMap_、writeExtras_、brief_、notifyInbox_、onOpen、isOwner_、fileIdFrom_、setDemoConfig、demoConfig_、checkDemoSetup、demoText_、parseFee_、guessSlug_、buildDemoPlan_、
//   fillDemoSheet_、createDemoFiles_、customerMessage_、makeDemoForRow、isOldColumn_、hideOldColumns、showAllColumns、testDemoPlan、testMakeDemo
