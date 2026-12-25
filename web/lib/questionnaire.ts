// 需求問卷：收到的答案先檢查、清理，再存進 Supabase，並照舊轉給 Google 試算表（Apps Script）。
// 金鑰只在伺服器端用（Vercel 環境變數），不會出現在網頁裡。
import { createHash } from 'node:crypto';

export const MAX_BODY = 30000; // 整份最多幾個字（跟 Code.gs 一樣）
const MAX_LEN = 1000; // 每格最多幾個字（跟 Code.gs 一樣）
const MIN_FILL_MS = 5000; // 打開不到 5 秒就送出，當作可疑
const WINDOW_MIN = 10; // 算「短時間份數」的時間範圍（分鐘）
const MAX_PER_WINDOW = 20; // 10 分鐘內全站超過 20 份，之後的先標可疑
const MAX_PER_IP_WINDOW = 5; // 同一個來源 10 分鐘內超過 5 份，之後的先標可疑

// 主要五格存成欄位，其他沿用 Code.gs 的舊欄位名存在 extra（新問卷不會送，但後台還收）
const MAIN = ['biz', 'want', 'name', 'contact', 'pain'] as const;
const EXTRA = [
  'contact_via', 'sys_scope', 'sys_buy', 'sys_stores', 'sys_staff', 'sys_volume', 'sys_items', 'sys_now',
  'sys_invoice', 'sys_accounts', 'sys_checkout', 'sys_edit', 'sys_stock', 'sys_mismatch', 'sys_report',
  'web_goal', 'web_audience', 'web_content', 'web_brand', 'web_features', 'web_contact', 'web_existing',
  'web_owner', 'web_update', 'when', 'budget', 'note',
] as const;

export type Cleaned = {
  client_id: string | null;
  biz: string; want: string; name: string; contact: string; pain: string;
  extra: Record<string, string>;
  fill_ms: number | null;
};

/** 去掉控制字元、頭尾空白，限制長度。存進資料庫不需要 Code.gs 那種公式前綴，試算表那邊 Code.gs 自己會加。 */
export function clean(v: unknown): string {
  return String(v ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim()
    .slice(0, MAX_LEN);
}

export function cleanId(v: unknown): string | null {
  const s = String(v ?? '').trim();
  return /^[A-Za-z0-9-]{8,40}$/.test(s) ? s : null;
}

export type Parsed =
  | { kind: 'bot' }
  | { kind: 'bad'; error: 'size' | 'format' | 'missing' }
  | { kind: 'ok'; data: Cleaned; raw: Record<string, unknown> };

export function parse(raw: string): Parsed {
  if (!raw || raw.length > MAX_BODY) return { kind: 'bad', error: 'size' };
  let p: unknown;
  try { p = JSON.parse(raw); } catch { return { kind: 'bad', error: 'format' }; }
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { kind: 'bad', error: 'format' };
  const o = p as Record<string, unknown>;
  // 隱藏欄位有值＝機器人：回成功但不存
  if (o.website) return { kind: 'bot' };
  const data: Cleaned = {
    client_id: cleanId(o.id),
    biz: clean(o.biz), want: clean(o.want), name: clean(o.name), contact: clean(o.contact), pain: clean(o.pain),
    extra: {},
    fill_ms: Number.isFinite(Number(o.t)) && o.t !== '' && o.t !== null ? Math.max(0, Math.min(2_147_000_000, Math.round(Number(o.t)))) : null,
  };
  for (const k of EXTRA) { const v = clean(o[k]); if (v) data.extra[k] = v; }
  if (!data.name || !data.contact || !data.want) return { kind: 'bad', error: 'missing' };
  // 轉給試算表的內容：只帶認得的欄位，不把其他東西一起轉出去
  const fwd: Record<string, unknown> = { id: data.client_id ?? '', t: o.t };
  for (const k of MAIN) fwd[k] = data[k];
  for (const k of EXTRA) if (data.extra[k]) fwd[k] = data.extra[k];
  return { kind: 'ok', data, raw: fwd };
}

/** 來源只存雜湊，不存 IP 本身 */
export function hashSource(ip: string, salt: string): string {
  return createHash('sha256').update(salt + '|' + ip).digest('hex').slice(0, 32);
}

// ── Supabase（直接呼叫 REST，不多裝套件） ──────────────────
type Sb = { url: string; key: string };
// 新版 Supabase 的 secret key（sb_secret_ 開頭）只能放 apikey 標頭；舊版 service_role（JWT）兩個標頭都放
const authHeaders = (sb: Sb): Record<string, string> =>
  sb.key.startsWith('eyJ') ? { apikey: sb.key, Authorization: `Bearer ${sb.key}` } : { apikey: sb.key };
/** 金鑰種類（只看開頭，不印出金鑰本身） */
export const keyKind = (k: string): string =>
  k.startsWith('sb_secret_') ? 'secret' : k.startsWith('sb_publishable_') ? 'publishable' : k.startsWith('eyJ') ? 'jwt' : 'unknown';
export function supabaseFromEnv(): Sb | null {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !key) {
    console.error(`[questionnaire] Supabase 沒設定好 url=${url ? 'ok?' : 'missing'} key=${key ? keyKind(key) : 'missing'}`);
    return null;
  }
  return { url, key };
}

async function sbCount(sb: Sb, query: string): Promise<number | null> {
  const res = await fetch(`${sb.url}/rest/v1/questionnaire_responses?select=id&${query}`, {
    method: 'HEAD',
    headers: { ...authHeaders(sb), Prefer: 'count=exact' },
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const m = /\/(\d+)$/.exec(res.headers.get('content-range') || '');
  return m ? Number(m[1]) : null;
}

export async function suspectReasons(sb: Sb | null, d: Cleaned, sourceHash: string | null): Promise<string[]> {
  const out: string[] = [];
  if (d.fill_ms === null) out.push('沒有附上填了多久');
  else if (d.fill_ms < MIN_FILL_MS) out.push(`打開不到 ${MIN_FILL_MS / 1000} 秒就送出`);
  if (sb) {
    const since = new Date(Date.now() - WINDOW_MIN * 60_000).toISOString();
    try {
      const all = await sbCount(sb, `created_at=gte.${encodeURIComponent(since)}`);
      if (all !== null && all >= MAX_PER_WINDOW) out.push(`${WINDOW_MIN} 分鐘內已收 ${all} 份`);
      if (sourceHash) {
        const mine = await sbCount(sb, `created_at=gte.${encodeURIComponent(since)}&source_hash=eq.${sourceHash}`);
        if (mine !== null && mine >= MAX_PER_IP_WINDOW) out.push(`同一個來源 ${WINDOW_MIN} 分鐘內送了 ${mine} 份`);
      }
    } catch { /* 算不出來就不擋，照常存 */ }
  }
  return out;
}

/** 存進 Supabase。同一份重送（同編號）不會多一列。回傳 true＝存好或本來就有。 */
export async function saveToSupabase(sb: Sb, d: Cleaned, reasons: string[], sourceHash: string | null): Promise<boolean> {
  const row = {
    client_id: d.client_id, biz: d.biz, want: d.want, name: d.name, contact: d.contact, pain: d.pain,
    extra: d.extra, fill_ms: d.fill_ms, suspect: reasons.length > 0, suspect_reasons: reasons, source_hash: sourceHash,
  };
  const res = await fetch(`${sb.url}/rest/v1/questionnaire_responses?on_conflict=client_id`, {
    method: 'POST',
    headers: {
      ...authHeaders(sb), 'Content-Type': 'application/json',
      Prefer: 'return=minimal,resolution=ignore-duplicates',
    },
    body: JSON.stringify(row),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    // 只記狀態碼和 Supabase 的錯誤說明（不含金鑰、不含客人填的內容），在 Vercel 的 Logs 看得到
    const msg = (await res.text().catch(() => '')).slice(0, 300);
    console.error(`[questionnaire] Supabase 存檔失敗 ${res.status} key=${keyKind(sb.key)} ${msg}`);
  }
  return res.ok;
}

/** 照舊轉給 Google 試算表（Code.gs 自己也會判斷灌單、重送）。回傳 true＝試算表收到。 */
export async function forwardToSheet(raw: Record<string, unknown>): Promise<boolean> {
  const url = process.env.QUESTIONNAIRE_GAS_URL || '';
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)) return false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(raw),
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return false;
    const out = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    return !!out?.ok;
  } catch {
    return false;
  }
}
