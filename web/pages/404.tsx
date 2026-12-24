// 找不到網頁：內容照根目錄的 404.html（build 前 scripts/sync-static.mjs 讀出來存成 JSON），字不改。
import Head from 'next/head';
import { useEffect } from 'react';
import nf from '../lib/generated/not-found.json';

export default function NotFound() {
  // 404.html 原本那行小程式：手機選單點了連結就收起來
  useEffect(() => {
    document.querySelectorAll<HTMLAnchorElement>('.sb-panel a').forEach((a) =>
      a.addEventListener('click', () => { const d = a.closest('details'); if (d) d.open = false; }),
    );
  }, []);
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="robots" content="noindex" />
        <title>{nf.title}</title>
        <meta name="description" content="找不到這一頁。" />
        {nf.links.map((href) => (
          // eslint-disable-next-line @next/next/no-css-tags
          <link key={href} rel="stylesheet" href={href} />
        ))}
        <style>{nf.styles}</style>
      </Head>
      {/* 內容是自己網站的 404.html，不是使用者輸入 */}
      <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: nf.body.replace(/<script[\s\S]*?<\/script>/g, '') }} />
    </>
  );
}
