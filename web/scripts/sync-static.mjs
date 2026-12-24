#!/usr/bin/env node
// 把儲存庫根目錄的官網網頁複製進 web/public/，讓 Next.js 用一樣的網址提供出來。
//
// 為什麼用複製：首頁、服務、示範站、文章、書這些頁面，其他工作還在改根目錄那一份。
// 這裡不另抄一份，build 時才複製，兩邊永遠是同一份內容。
//
// 規則跟現在的 GitHub Pages 一樣：底線開頭的資料夾和檔案不發布（_content、_tools、blog/_drafts）。
// 另外不發布：.git、.github、web 自己、README/說明檔（.md）、Apps Script 原始碼（.gs）、Python 檔、設定檔。
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(WEB, '..');
const OUT = join(WEB, 'public');

const SKIP_TOP = new Set(['.git', '.github', 'web', 'node_modules']);
const SKIP_EXT = /\.(md|gs|py|pyc|yml|yaml|sh|mjs|ts|tsx|json\.bak|env)$/i;
const SKIP_NAME = new Set(['.gitignore', '.pages.yml', '.DS_Store', '__pycache__', 'screenshots']); // screenshots：檢查用截圖，頁面沒有連到

function keep(abs) {
  const rel = relative(ROOT, abs);
  if (!rel) return true;
  const parts = rel.split(sep);
  if (SKIP_TOP.has(parts[0])) return false;
  if (parts.some((p) => p.startsWith('_') || SKIP_NAME.has(p))) return false;
  if (parts.some((p) => p.startsWith('.') && p !== '.well-known')) return false;
  if (statSync(abs).isFile() && SKIP_EXT.test(abs)) return false;
  return true;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

let files = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (!keep(abs)) continue;
    const st = statSync(abs);
    if (st.isDirectory()) { walk(abs); continue; }
    const dest = join(OUT, relative(ROOT, abs));
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(abs, dest);
    files++;
  }
}
walk(ROOT);

// 找不到網頁：GitHub Pages 版用 /click-studio/ 開頭的完整路徑。這裡網站在根目錄，所以把開頭換掉。
// 只換路徑前綴，字不動。Next.js 的 404 頁（app/not-found.tsx）讀這份。
const nf = join(OUT, '404.html');
if (existsSync(nf)) {
  const html = readFileSync(nf, 'utf8').replaceAll('"/click-studio/', '"/');
  writeFileSync(nf, html);
  // 產生給 app/not-found.tsx 用的資料：樣式連結、頁內樣式、內文
  const head = (html.match(/<head>([\s\S]*?)<\/head>/) || [, ''])[1];
  const body = (html.match(/<body[^>]*>([\s\S]*?)<\/body>/) || [, ''])[1];
  const links = [...head.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  const styles = [...head.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  const title = (head.match(/<title>([^<]*)<\/title>/) || [, ''])[1];
  mkdirSync(join(WEB, 'lib', 'generated'), { recursive: true });
  writeFileSync(join(WEB, 'lib', 'generated', 'not-found.json'), JSON.stringify({ title, links, styles, body }));
}

if (!existsSync(join(OUT, 'index.html'))) {
  console.error('找不到首頁 index.html，停止。');
  process.exit(1);
}
console.log(`已複製 ${files} 個檔案到 web/public/`);
