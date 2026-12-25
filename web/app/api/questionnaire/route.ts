// 需求問卷的收件 API：POST /api/questionnaire
// 問卷頁用 text/plain 送 JSON（跟送 Apps Script 同一種寫法）。回 { ok: true } 問卷頁就顯示「收到了」。
import { NextRequest, NextResponse } from 'next/server';
import { MAX_BODY, forwardToSheet, hashSource, parse, saveToSupabase, supabaseFromEnv, suspectReasons } from '../../../lib/questionnaire';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const reply = (body: Record<string, unknown>, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** 只收自己網站送來的（別的網站的網頁不能拿訪客的瀏覽器來灌單） */
function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // 沒帶 Origin 的（例如伺服器對伺服器）交給後面的檢查
  try { return new URL(origin).host === req.headers.get('host'); } catch { return false; }
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return reply({ ok: false, error: 'origin' }, 403);
  const len = Number(req.headers.get('content-length') || '0');
  if (len > MAX_BODY * 4) return reply({ ok: false, error: 'size' }, 413);

  const raw = await req.text();
  const p = parse(raw);
  if (p.kind === 'bot') return reply({ ok: true });
  if (p.kind === 'bad') return reply({ ok: false, error: p.error }, 400);

  const sb = supabaseFromEnv();
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  const salt = process.env.SOURCE_HASH_SALT || '';
  const source = ip && salt.length >= 16 ? hashSource(ip, salt) : null;

  const reasons = await suspectReasons(sb, p.data, source);
  const [savedDb, savedSheet] = await Promise.all([
    sb ? saveToSupabase(sb, p.data, reasons, source).catch((e) => { console.error('[questionnaire] Supabase 連不上', String(e).slice(0, 200)); return false; }) : Promise.resolve(false),
    forwardToSheet(p.raw),
  ]);
  // 兩邊有一邊存到就算收到；兩邊都沒存到，問卷頁會請客人複製答案私訊
  if (savedDb || savedSheet) return reply({ ok: true });
  return reply({ ok: false, error: 'server' }, 502);
}

export function GET() {
  return reply({ ok: false, error: 'method' }, 405);
}
