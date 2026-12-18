# 文章怎麼寫、怎麼上線（內部，不會發布到網站）

底線開頭的資料夾 GitHub Pages 不會發布，所以 `_content/` 裡的東西不會出現在網站上。

## 流程（Rick 12/18 第 6 題選 A）
1. Rick 把草稿交給 Claude。
2. Claude 照下面的欄位整理成 `_content/blog/英文短名.md`，截圖放 `blog/英文短名/img/`。
3. 跑 `python3 _tools/build_blog.py`，文章頁、文章列表、sitemap.xml 會一起更新。
4. 開 PR 給 Rick 看成品，Rick 說合併才上線。

## 欄位
```
---
title: 才藝課報名表怎麼做？用 Google 表單一步一步建
slug: google-form-registration   # 網址 /blog/這個名字/，檔名也要一樣，上線後不改
series: kanjiuhuizuo             # 哪本書的系列，名字在 _content/series.json
order: 1                         # 系列裡第幾篇
category: 報名                    # 報名／收款／對帳／儀表板／網站／LINE
summary: 列表卡和分享預覽用的一句話，60 字內
answer: 「先說答案」那一段
status: draft                    # draft：網頁加 noindex、標草稿、不進 sitemap；published：正式上線
date: 2026-12-18                 # 第一次上線的日期
updated: 2026-12-18              # 最後修改的日期
demo: demo/art-class/            # 相關示範，可以空著
og_image:                        # 空著就用全站 og.png；要用專屬圖就寫 img/檔名.png（1200×630）
---
```

## 內文寫法
- `## 標題`、`### 小標題`。只用這兩層。
- 步驟用 `1. **步驟名稱** 說明……`，每一步都用粗體開頭，網頁會畫成圓圈數字。
- 截圖寫在那一步底下、縮排三格：`   ![畫面說明](img/new-form.png)`。寬高程式會自己讀，不用寫。
- 截圖還沒有時寫 `![畫面說明]()`，網頁先顯示「截圖待補」框。
- `## 常見卡關` 底下的每個 `### 問題` 加一段說明，會變成提醒框。
- `## 常見問題` 底下的每個 `### 問題` 加一段回答，會變成可以點開的問答。不加 FAQPage 標記。
- `**粗體**`、`[連結文字](網址)`。外部網址只接受 https 開頭。
- `<!-- 給自己看的備註 -->` 不會出現在網頁上。
- 閱讀時間程式會算，中文大約每分鐘 400 字。

## 一篇從草稿到正式上線
1. 步驟和按鈕文字對過《看就會做》現行版，截圖補上（示範檔、個資遮掉）。
2. Rick 看過。
3. `status` 改 `published`，`date`、`updated` 填上線日，重跑程式。noindex、草稿條、草稿標籤會自己拿掉，sitemap 會自己加上。
4. 第一篇正式上線那天，列表頁也會開放搜尋收錄；首頁「最新文章」區那時再加（Rick 第 7 題選 A）。
5. 在 Search Console 送 sitemap（網址前置字元資源 https://aihong-lab.github.io/click-studio/）。

## 固定寫法
- 署名「瑞爸｜按一下工作室」，不寫全名、不寫一般人名。
- 私訊按鈕：https://reurl.cc/V763yy；購買連結先用 https://portaly.cc/h2healthy，書沒上架寫「準備中」不放按鈕（在 series.json 的 portaly 留空）。
- 有提到收費就帶：「建置費用不含 AI 軟體訂閱、Google 雲端空間等使用費。」（文章頁結尾已經自動帶）
- 一週 1–2 篇，每篇 Rick 看過再上。
