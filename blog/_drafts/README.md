# 網誌區說明（內部，不會發布到網站）

底線開頭的資料夾和檔案 GitHub Pages 不會發布，所以這裡的大綱和範本不會出現在網站上，也不會被搜尋收錄。

## 結構
- `blog/index.html`：文章列表。一本書＝一個系列（Rick 12/18 定），每個系列一段；還沒有文章的書先不放段落。
- `blog/英文短名/index.html`：一篇文章一個資料夾，網址上線後不改。
- `blog/_template.html`：文章範本。
- `blog/_drafts/`：第 2–10 篇大綱，還沒寫初稿。
- `books/index.html`：書頁，書單 Rick 還沒定，先留位置。
- `assets/blog.css`：網誌區共用樣式。

## 一篇文章上線前
1. 步驟和按鈕文字對過《看就會做》現行版，截圖補上（示範檔、個資遮掉，`<img>` 寫上 width、height）。
2. Rick 看過。
3. 拿掉 `<meta name="robots" content="noindex">`、草稿提示條和草稿標籤。
4. JSON-LD 補 `datePublished`、`dateModified`。
5. 網址加進 `sitemap.xml`；列表頁和書頁第一次上線時也一樣。
6. 在 Search Console 送 sitemap（網址前置字元資源 https://aihong-lab.github.io/click-studio/）。

## 固定寫法
- 署名「瑞爸｜按一下工作室」，不寫全名、不寫一般人名。
- 私訊按鈕：https://reurl.cc/V763yy；購買連結先用 https://portaly.cc/h2healthy，書沒上架寫「準備中」不放按鈕。
- 有提到收費就帶：「建置費用不含 AI 軟體訂閱、Google 雲端空間等使用費。」
- 常見問題寫在頁面上，不加 FAQPage 標記。
- 一週 1–2 篇，每篇 Rick 看過再上。
