# 按一下工作室官網｜Next.js 版（Vercel＋Supabase）

這個資料夾是官網的 Next.js 版，放在 Vercel 上跑。**現在的 GitHub Pages 官網照常運作，這裡改什麼都不影響它。**

## 怎麼運作

- 頁面內容沒有另抄一份：build 前 `scripts/sync-static.mjs` 把儲存庫根目錄的網頁（首頁、服務、示範站、文章、書、問卷…）複製進 `web/public/`，網址和現在一樣（`/services/`、`/blog/…/`）。其他工作改根目錄的頁面，這裡下次 build 就跟著更新。
- 跟 GitHub Pages 一樣不發布：底線開頭的資料夾（`_content`、`_tools`、`blog/_drafts`）、`.md` 說明檔、Apps Script 原始碼（`.gs`）、檢查用截圖。
- Next.js 負責的：
  - `/api/questionnaire/`：需求問卷收件。存進 Supabase，同時照舊轉給 Google 試算表；兩邊有一邊收到就回「收到了」。
  - 舊網址轉址：`/click-studio/…` 自動轉到新網址。
  - 安全標頭、樣式和圖的快取、預覽網址不給搜尋引擎收錄。
  - 找不到網頁（照 `404.html`）。
- 問卷頁在 github.io 上照舊直接送 Apps Script，在 Vercel 上送 `/api/questionnaire/`（`questionnaire/index.html` 自己判斷）。
- 會員專區照舊用 Apps Script 後台（`assets/member.js`），還沒搬到 Supabase。

## 第一次部署（要 Rick 本人登入、同意條款的步驟標 ★）

1. ★ Supabase：開專案（建議 Rick 自己的帳號、區域選 Northeast Asia (Tokyo)）。
2. Supabase → SQL Editor：貼上 `supabase/migrations/0001_questionnaire.sql` 全文 → Run。
3. ★ Vercel：用 GitHub 登入 → Add New Project → 選 `AIhong-lab/click-studio`。
   - Root Directory：`web`（匯入畫面只列 main 上的資料夾，選不到 web；專案建好後到 Settings → Build and Deployment → Root Directory 打 `web` 存檔，再 Redeploy）
   - Framework：Next.js（會自動選）
   - 「Include files outside the root directory」要開著（build 要讀根目錄的網頁）
4. ★ Vercel → Settings → Environment Variables：照 `.env.example` 填四個值（service_role 金鑰直接從 Supabase 複製貼到 Vercel，不要貼在對話裡）。
5. 推到 `claude/nextjs-vercel` 分支，Vercel 會給一個預覽網址。

## 目前的 Vercel／Supabase 設定（12/25）

- Vercel 專案 click-studio（Rick 的 aihong-lab's projects，Hobby）：根目錄 `web`、「Include files outside the root directory」開著、「沒改 root 就跳過部署」關掉（頁面在根目錄外）。正式分支暫時是 `claude/nextjs-vercel`，所以收錄看 `SITE_INDEXABLE`，不看 VERCEL_ENV。
- 環境變數（Production 和 Preview）：QUESTIONNAIRE_GAS_URL、SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY（新版 secret key）、SOURCE_HASH_SALT。
- Supabase 專案 click-studio-web（免費組織 click-studio）：建立時關掉「新表自動開放 API」、開「新表自動 RLS」；`0001_questionnaire.sql` 已跑過。
- 從 Vercel 介面重新部署要 Rick 的驗證碼；推一個 commit 到分支就會自動部署，不用驗證碼。

## 本機測試

```
cd web
npm install
npm run build
npx next start -p 3100
```

## 切換正式網址之前（要 Rick 說好）

- 頁面裡的 canonical、og 網址、sitemap 現在都寫 `https://aihong-lab.github.io/click-studio/`。換網域時要一起換成新網址，舊的 github.io 網址留一頁轉到新網址。
- Google 登入（會員專區）的「已授權的 JavaScript 來源」要加上新網域，不然會員登入在新網址按不了。
- LINE@ 選單、IG、Threads 已經發出去的連結指的是 github.io，github.io 那邊留著轉址就不會失效。
