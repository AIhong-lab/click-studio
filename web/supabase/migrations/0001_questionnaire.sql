-- 按一下工作室官網｜需求問卷回覆（第 1 版）
-- 在 Supabase 後台 → SQL Editor 貼上整份按 Run。跑兩次也沒關係。
-- 只有伺服器（Vercel 上的 /api/questionnaire，用 service_role 金鑰）能寫能讀；網頁上的公開金鑰（anon）完全碰不到。

create table if not exists public.questionnaire_responses (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  client_id       text unique,                       -- 問卷頁產生的編號，同一份重送不會多一列
  biz             text not null default '',          -- 在做什麼
  want            text not null default '',          -- 想交出去的步驟
  name            text not null default '',          -- 稱呼
  contact         text not null default '',          -- 聯絡方式
  pain            text not null default '',          -- 最煩的一步
  extra           jsonb not null default '{}'::jsonb, -- 舊版問卷的其他欄位
  fill_ms         integer,                           -- 打開到送出花了幾毫秒
  suspect         boolean not null default false,    -- 看起來像灌單（照收，先標起來）
  suspect_reasons text[] not null default '{}',
  source_hash     text,                              -- 來源雜湊（不存 IP 本身）
  status          text not null default '待看'
);

create index if not exists questionnaire_responses_created_at_idx on public.questionnaire_responses (created_at desc);
create index if not exists questionnaire_responses_source_idx on public.questionnaire_responses (source_hash, created_at desc);

-- 開 RLS、不給任何政策＝公開金鑰和登入的使用者都讀不到、寫不進；只有 service_role 可以
alter table public.questionnaire_responses enable row level security;
revoke all on table public.questionnaire_responses from anon, authenticated;
-- 專案建立時關掉了「新表自動開放 API」，所以伺服器用的 service_role 要明確給權限
grant select, insert, update on table public.questionnaire_responses to service_role;
