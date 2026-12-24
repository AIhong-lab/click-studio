// 按一下工作室官網｜Next.js 設定
// 網址規則和現在的 GitHub Pages 一樣：每一頁結尾都有斜線（/services/），資料夾裡的 index.html 就是那一頁。
// 不同的地方：網站放在網域根目錄，不再有 /click-studio/ 這一層；舊的 /click-studio/... 會自動轉到新網址。

// 只有正式網址切換好、Rick 說可以，才在 Vercel 設 SITE_INDEXABLE=1 讓搜尋引擎收錄。
// 不看 VERCEL_ENV：這個 Vercel 專案的正式分支現在是預覽用的 claude/nextjs-vercel。
const indexable = process.env.SITE_INDEXABLE === '1';

/** 全站安全標頭（GitHub Pages 加不了，Vercel 可以） */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  trailingSlash: true,
  poweredByHeader: false,
  reactStrictMode: true,
  // build 前 scripts/sync-static.mjs 會把根目錄的網頁複製進 public/，這裡不用 Next.js 的圖片轉檔
  images: { unoptimized: true },

  async redirects() {
    return [
      // 舊網址（GitHub Pages 的 /click-studio/ 開頭）轉到新網址，已經發出去的連結不會失效
      { source: '/click-studio', destination: '/', permanent: true },
      { source: '/click-studio/:path+/', destination: '/:path+/', permanent: true },
      { source: '/click-studio/:path+', destination: '/:path+', permanent: true },
    ];
  },

  async rewrites() {
    return {
      // 先找 app/ 裡的頁面和 API，找不到才用 public/ 裡的 index.html
      fallback: [
        { source: '/', destination: '/index.html' },
        { source: '/:path*/', destination: '/:path*/index.html' },
      ],
    };
  },

  async headers() {
    const list = [
      { source: '/:path*', headers: securityHeaders },
      // 樣式和圖：瀏覽器存 1 天，CDN 背景更新。網頁本身照預設（每次問 CDN 有沒有新版）。
      {
        source: '/:path*.:ext(css|js|png|jpg|jpeg|webp|svg|ico|pdf|webmanifest)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }],
      },
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
    // 還沒切換前不給搜尋引擎收錄，免得跟現在的 GitHub Pages 官網搶排名
    if (!indexable) list.push({ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] });
    return list;
  },
};

export default nextConfig;
