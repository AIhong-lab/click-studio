// v2.1 — 按一下工作室「製作前問卷」：把官網問卷頁送來的答案寫進這份試算表
// v2.1 加通知（12/25 Rick「程式加通知」）：每收到一份進「問卷回覆」的問卷，寄一封摘要信給 Rick 自己（部署這支程式的 Google 帳號）。
//      只寄給自己，不寄給填問卷的人；被分到「待確認」的不寄；寄信失敗不影響寫入。
// v2 加防灌單：看起來像灌單的不丟掉，改寫進「待確認」分頁，真的客人不會因為被灌單而送不出去。
// 用法：綁在一份 Google 試算表上（擴充功能 → Apps Script），部署成「網頁應用程式」。
// 部署後把「網頁應用程式網址」放進官網 questionnaire/index.html 的 ENDPOINT。
// 這支程式沒有任何金鑰或密碼。寄信只寄給部署者自己（或指令碼屬性 NOTIFY_EMAIL 指定的地址），一天最多 NOTIFY_MAX_PER_DAY 封。

// ===== 設定 =====
const SHEET_NAME = '問卷回覆';   // 分頁名稱，第一次有人送出時會自動建立
const MAX_LEN = 1000;            // 每格最多收幾個字
const MAX_BODY = 30000;          // 整份問卷最多幾個字，超過就不收（擋亂塞的）
const MAX_PER_DAY = 200;         // 「問卷回覆」一天最多收幾份，超過的改寫進「待確認」
const DEDUPE_ROWS = 50;          // 檢查重複時，往回看最近幾列

// ===== 通知設定（v2.1）=====
const NOTIFY_ON = true;            // 改成 false 就不寄信
const NOTIFY_PROP = 'NOTIFY_EMAIL'; // 指令碼屬性；沒設就寄給部署這支程式的帳號
const NOTIFY_MAX_PER_DAY = 50;     // 一天最多寄幾封，超過就只寫試算表

// ===== 防灌單設定 =====
// 看起來像灌單的問卷不丟掉，寫進「待確認」分頁，Rick 看過再搬回去或刪掉。
const SUSPECT_SHEET_NAME = '待確認';
const MAX_SUSPECT_PER_DAY = 1000; // 「待確認」一天最多收幾份；兩個分頁都滿了才回「忙線」
const MIN_FILL_MS = 5000;         // 打開問卷不到 5 秒就送出，當作可疑
const BURST_MINUTES = 10;         // 多久算「短時間」
const BURST_MAX = 20;             // 10 分鐘內超過 20 份，之後的先放「待確認」
const SAME_CONTACT_MAX = 3;       // 同一個聯絡方式 6 小時內超過 3 份，之後的先放「待確認」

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
  try {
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
    locked = true;

    const sheet = getSheet_();
    const suspectSheet = getSuspectSheet_();
    const id = cleanId_(p.id);

    // 同一份問卷重送（例如網路不穩按了兩次）只留一列，兩個分頁都看
    if (id && (alreadySaved_(sheet, id) || alreadySaved_(suspectSheet, id))) return reply_({ ok: true, duplicate: true });

    // 看這一份像不像灌單；每一份都算進短時間份數和同聯絡方式份數
    const reasons = suspectReasons_(p);

    const values = FIELDS.map(function (f) { return f[0] === 'id' ? id : clean_(p[f[0]]); });

    if (!reasons.length) {
      if (!overDailyLimit_('dayCount', MAX_PER_DAY)) {
        writeRow_(sheet, [new Date()].concat(values).concat(['待看']));
        SpreadsheetApp.flush();
        lock.releaseLock(); locked = false;   // v2.1：先放開排隊，再寄信，寄信慢不會擋到別人送出
        notifyOwner_(p, sheet);
        return reply_({ ok: true });
      }
      reasons.push('今天「問卷回覆」已收滿 ' + MAX_PER_DAY + ' 份');
    }

    if (overDailyLimit_('suspectCount', MAX_SUSPECT_PER_DAY)) return reply_({ ok: false, error: 'busy' });
    writeRow_(suspectSheet, [new Date()].concat(values).concat(['待確認', reasons.join('；')]));
    // 對問卷頁一樣回「收到了」，不讓灌單的人知道被分到哪裡
    return reply_({ ok: true });
  } catch (err) {
    Logger.log('doPost 錯誤：' + err.message);
    return reply_({ ok: false, error: 'server' });
  } finally {
    if (locked) lock.releaseLock();
  }
}

/**
 * v2.1：寄一封摘要信給 Rick 自己。只寄純文字（不用 HTML），客人填的字不會變成連結或排版。
 * 任何錯誤都只記在執行紀錄，不影響問卷已經寫進試算表。
 * @param {Object} p 問卷頁送來的內容
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet 「問卷回覆」分頁
 */
function notifyOwner_(p, sheet) {
  if (!NOTIFY_ON) return;
  try {
    const to = notifyTo_();
    if (!to) { Logger.log('通知：找不到收件人，這次不寄'); return; }
    if (overDailyLimit_('notifyCount', NOTIFY_MAX_PER_DAY)) { Logger.log('通知：今天已寄滿 ' + NOTIFY_MAX_PER_DAY + ' 封'); return; }
    if (MailApp.getRemainingDailyQuota() < 1) { Logger.log('通知：今天的寄信額度用完了'); return; }
    const name = mailText_(p.name, 40);
    const body = [
      '有人填了需求問卷，已經寫進試算表「' + SHEET_NAME + '」分頁。',
      '',
      '稱呼：' + mailText_(p.name, 100),
      '聯絡方式：' + mailText_(p.contact, 200),
      '在做什麼：' + mailText_(p.biz, 500),
      '想交出去的事：' + mailText_(p.want, 500),
      '最想解決的事：' + mailText_(p.pain, 500),
      '',
      '打開試算表：' + sheet.getParent().getUrl() + '#gid=' + sheet.getSheetId(),
      '',
      '這封是按一下工作室問卷後台自動寄的，只寄給你自己。'
    ].join('\n');
    MailApp.sendEmail({ to: to, subject: '【按一下工作室】新的需求問卷：' + name, body: body, name: '按一下工作室問卷' });
  } catch (err) {
    Logger.log('通知寄送失敗（問卷已寫入）：' + err.message);
  }
}

/** 收件人：指令碼屬性 NOTIFY_EMAIL，沒設就用部署這支程式的帳號（網頁應用程式以「我」的身分執行） */
function notifyTo_() {
  const set = String(PropertiesService.getScriptProperties().getProperty(NOTIFY_PROP) || '').trim();
  const to = set || String(Session.getEffectiveUser().getEmail() || '').trim();
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to) ? to : '';
}

/** 信裡的一段字：去掉控制字元、換行改空白（主旨不會被斷行）、限制長度，空的寫「（沒填）」 */
function mailText_(v, max) {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  return s || '（沒填）';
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
 */
function writeRow_(sheet, row) {
  const r = sheet.getLastRow() + 1;
  sheet.getRange(r, 2, 1, row.length - 1).setNumberFormat('@');
  sheet.getRange(r, 1, 1, row.length).setValues([row]);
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

/**
 * v2.1 測試寄信：在編輯器裡選這個函式按「執行」。第一次會要 Google 授權「代表你傳送電子郵件」，要 Rick 本人按允許。
 * 不寫試算表，只寄一封「測試｜陳小姐」的摘要信給你自己，看收件匣有沒有收到。
 */
function testNotify() {
  notifyOwner_({ name: '測試｜陳小姐', contact: '0912345678', biz: '兒童美術教室', want: '客人報名、收學費', pain: '月底對帳' }, getSheet_());
  Logger.log('已試著寄出，看執行紀錄有沒有「通知寄送失敗」，再看收件匣。');
}

// 本檔函式清單：doPost、doGet、notifyOwner_、notifyTo_、mailText_、testNotify、getSheet_、getSuspectSheet_、getOrCreateSheet_、writeRow_、suspectReasons_、clean_、cleanId_、alreadySaved_、overDailyLimit_、reply_、testDoPost、testAntiSpam
