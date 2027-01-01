#!/usr/bin/env python3
"""給搜尋引擎和 AI 搜尋看的資料：每頁的分享預覽欄位，加上首頁、服務頁、書頁、隱私權政策頁的結構化資料。

用法（在儲存庫根目錄）：python3 _tools/seo_meta.py
_tools/build_blog.py 跑完會自動接著跑這支。

做兩件事，重跑幾次結果都一樣：
1. 每頁 <head> 補齊 og:site_name、og:locale、og:image 寬高、twitter:card（已經有的不動）。
2. 首頁、服務頁、書頁、關於頁、示範站總覽、隱私權政策頁、文章列表，在 <!-- site:ld --> 和 <!-- /site:ld --> 之間
   寫結構化資料（schema.org JSON-LD）。標記不在就放在 </head> 前面。
   內容都從網頁上讀：服務頁「常見問題」的題目和答案、書頁的書名和介紹，改網頁就會跟著改，
   不用另外維護。這裡只寫網站上已經寫出來的事，不加新的說法。

各示範站（demo/店名/）、問卷、會員專區、404 都設了不給搜尋收錄，不放結構化資料。
"""
import json, pathlib, re, sys
from html import unescape

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import site_chrome  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = "https://aihong-lab.github.io/click-studio/"
NAME = "按一下工作室"
SLOGAN = site_chrome.TAGLINE                      # 今晚，早點收工。
OG_IMAGE = f"{SITE}og.png?v=3"
ORG_ID = f"{SITE}#org"
SITE_ID = f"{SITE}#website"
# 12/21 健檢第 1 點：服務地區（首頁、服務頁、關於頁也寫在畫面上）
AREA = [{"@type": "City", "name": n, "containedInPlace": {"@type": "AdministrativeArea", "name": "新北市"}}
        for n in ("板橋區", "樹林區", "新莊區", "土城區")]


def text(fragment):
    """HTML 片段轉成一行純文字。"""
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", "", fragment))).strip()


def ld_block(graph):
    body = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=2)
    return ('<!-- site:ld -->\n<script type="application/ld+json">\n'
            + body.replace("</", "<\\/") + "\n</script>\n<!-- /site:ld -->")


def crumbs(*items):
    """麵包屑：(名稱, 網址)；最後一項是這一頁，不放網址。"""
    out = []
    for i, (name, url) in enumerate(items, 1):
        li = {"@type": "ListItem", "position": i, "name": name}
        if url:
            li["item"] = url
        out.append(li)
    return {"@type": "BreadcrumbList", "itemListElement": out}


def org_ref():
    return {"@id": ORG_ID}


# ── 每頁的結構化資料 ─────────────────────────────
def home_graph(html):
    desc = re.search(r'<meta name="description" content="([^"]*)"', html).group(1)
    return [
        {"@type": "Organization", "@id": ORG_ID, "name": NAME, "url": SITE,
         "logo": {"@type": "ImageObject", "url": f"{SITE}logo.png", "width": 512, "height": 512},
         "image": OG_IMAGE.split("?")[0], "slogan": SLOGAN, "description": unescape(desc),
         "founder": {"@type": "Person", "name": "Rick"},
         "knowsAbout": ["Google 表單", "Google 試算表", "LINE 官方帳號", "報名系統", "收款對帳"],
         "sameAs": [site_chrome.LINE_URL], "areaServed": AREA,
         "contactPoint": {"@type": "ContactPoint", "contactType": "customer service",
                          "url": f"{SITE}questionnaire/", "availableLanguage": "zh-Hant"}},
        {"@type": "WebSite", "@id": SITE_ID, "url": SITE, "name": NAME, "inLanguage": "zh-Hant-TW",
         "publisher": org_ref()},
    ]


def services_graph(html):
    graph = []
    # 12/28 服務頁改版（PR #121）：服務卡只剩 id="dashboard" 一張「四樣一起交」，LINE 報名入口改成下面「要的再加」
    # 那排的選配（id="line" 是 <div>，不是服務卡）。所以這裡只寫一個服務，字和 PR #121 手寫在網頁上的一樣。
    m = re.search(r'<article[^>]*id="dashboard".*?</article>', html, re.S)
    if not m:
        raise SystemExit('服務頁找不到 id="dashboard" 這張卡，結構化資料沒寫')
    items = [text(k) for k in re.findall(r"<dt>(.*?)</dt>", m.group(0), re.S)]
    graph.append({"@type": "Service", "name": "報名、收款、對帳一次接好", "serviceType": "報名收款對帳系統建置",
                  "description": "、".join(items) + "，四樣一起交。LINE 報名入口是選配，網站另外報價。",
                  "url": f"{SITE}services/#dashboard", "provider": org_ref(), "areaServed": AREA,
                  "audience": {"@type": "Audience", "audienceType": "自己接報名、自己對帳的才藝教室、小店和一人公司老闆。"}})
    # 常見問題：直接讀網頁上的 <details>
    faq = re.search(r'id="faq".*?</section>', html, re.S)
    qas = re.findall(r"<details(?![^>]*morefaq)[^>]*>\s*<summary>(.*?)</summary>(.*?)</details>", faq.group(0) if faq else "", re.S)
    if qas:
        graph.append({"@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": text(q),
             "acceptedAnswer": {"@type": "Answer", "text": text(a)}} for q, a in qas]})
    graph.append(crumbs((NAME, SITE), ("服務", None)))
    return graph


def books_graph(html):
    books = []
    for card in re.findall(r'<div class="bookcard book">(.*?)</div></li>', html, re.S):
        title = re.search(r"<h3[^>]*>(.*?)</h3>", card, re.S)
        if not title:
            continue
        b = {"@type": "Book", "name": text(title.group(1)), "inLanguage": "zh-Hant-TW", "publisher": org_ref()}
        intro = re.search(r"</h3>\s*<p>(.*?)</p>", card, re.S)
        if intro:
            b["description"] = text(intro.group(1))
        cover = re.search(r'<img class="coverimg" src="([^"]+)"', card)
        if cover:
            b["image"] = f"{SITE}books/{cover.group(1)}"
        series = re.search(r'<span class="tag">《([^》]+)》', card)
        if series:
            b["isPartOf"] = {"@type": "BookSeries", "name": series.group(1)}
        books.append(b)
    graph = [crumbs((NAME, SITE), ("書", None))]
    if books:
        graph.insert(0, {"@type": "ItemList", "name": "按一下工作室的書", "itemListElement": [
            {"@type": "ListItem", "position": i, "item": b} for i, b in enumerate(books, 1)]})
    return graph


def simple_graph(label):
    return lambda html: [crumbs((NAME, SITE), (label, None))]


def about_graph(html):
    return [{"@type": "AboutPage", "url": f"{SITE}about/", "name": "關於按一下工作室",
             "inLanguage": "zh-Hant-TW", "about": org_ref(), "isPartOf": {"@id": SITE_ID}},
            crumbs((NAME, SITE), ("關於", None))]


LD_PAGES = {
    "about/index.html": about_graph,
    "demo/index.html": simple_graph("示範站"),
    "index.html": home_graph,
    "intro/index.html": simple_graph("服務說明"),
    "services/index.html": services_graph,
    "books/index.html": books_graph,
    "checklist/index.html": simple_graph("交件前檢查"),
    "quiz/index.html": simple_graph("報名收款流程自評"),
    "privacy/index.html": simple_graph("隱私權政策"),
    "blog/index.html": simple_graph("文章"),
}


# ── 分享預覽欄位 ────────────────────────────────
def fix_meta(html):
    """已經有的欄位不動；缺的補在 og:type 後面（沒有 og:type 就不補，例如 404）。"""
    m = re.search(r'<meta property="og:type" content="[^"]*">\n', html)
    if not m:
        return html
    add = []
    if 'property="og:site_name"' not in html:
        add.append(f'<meta property="og:site_name" content="{NAME}">')
    if 'property="og:locale"' not in html:
        add.append('<meta property="og:locale" content="zh_TW">')
    if 'og.png' in html and 'property="og:image:width"' not in html:
        add += ['<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">']
    if 'name="twitter:card"' not in html:
        add.append('<meta name="twitter:card" content="summary_large_image">')
    if not add:
        return html
    return html[:m.end()] + "\n".join(add) + "\n" + html[m.end():]


def put_ld(html, block):
    pat = re.compile(r"<!-- site:ld -->.*?<!-- /site:ld -->", re.S)
    if pat.search(html):
        return pat.sub(lambda _: block, html, count=1)
    return html.replace("</head>", block + "\n</head>", 1)


def main():
    changed = []
    for rel, _, _ in site_chrome.all_pages():
        f = ROOT / rel
        html = f.read_text(encoding="utf-8")
        new = fix_meta(html)
        if rel in LD_PAGES:
            new = put_ld(new, ld_block(LD_PAGES[rel](new)))
        if new != html:
            f.write_text(new, encoding="utf-8")
            changed.append(rel)
    print("結構化資料和分享欄位：" + ("、".join(changed) if changed else "沒有變動"))


if __name__ == "__main__":
    main()
