// Next.js 自己產生的頁面（目前只有「找不到網頁」）的外框。其他頁面是 public/ 裡的完整網頁，不經過這裡。
import { Head, Html, Main, NextScript } from 'next/document';

export default function Document() {
  return (
    <Html lang="zh-Hant">
      <Head>
        <link rel="icon" type="image/png" href="/favicon.png?v=2" />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
