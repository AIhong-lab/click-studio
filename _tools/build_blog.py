#!/usr/bin/env python3
"""把 _content/blog/*.md 轉成文章網頁，順便重做文章列表和 sitemap.xml。

用法（在儲存庫根目錄）：python3 _tools/build_blog.py
不用另外裝套件，只用 Python 內建的東西。

會寫出：
  blog/英文短名/index.html   每篇文章一頁（不要直接改，改 .md 再重跑）
  blog/index.html             文章列表（分類篩選、照系列分段）
  sitemap.xml                 全站正式頁：沒有 noindex 的頁，草稿和示範站不列
跑完會接著跑 site_chrome，把導覽和頁尾寫進去。

文章格式看 _content/blog/README.md。截圖放 blog/英文短名/img/，寬高會自己讀。
"""
import datetime, json, math, pathlib, re, struct, sys
from html import escape

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import site_chrome  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "_content" / "blog"
SITE = "https://aihong-lab.github.io/click-studio/"

# 分類：順序就是列表頁篩選鈕的順序；key 只用在網頁裡。
CATEGORIES = [("signup", "報名"), ("pay", "收款"), ("ledger", "對帳"),
              ("dash", "儀表板"), ("web", "網站"), ("line", "LINE")]
CAT_KEY = {label: key for key, label in CATEGORIES}
# 每個分類在文章結尾接哪一項服務：(服務頁上的錨點, 服務名稱)
CAT_SERVICE = {"報名": ("dashboard", "看得懂的儀表板"), "收款": ("dashboard", "看得懂的儀表板"),
               "對帳": ("dashboard", "看得懂的儀表板"), "儀表板": ("dashboard", "看得懂的儀表板"),
               "網站": ("website", "網站"), "LINE": ("line", "LINE 報名入口")}

# 草稿要不要出現在列表頁（標「草稿」）。規劃 Doc 寫草稿不上列表；
# 現在只有一篇而且是草稿，關掉的話文章頁會是空的，所以先開著。整個網誌區在第一篇正式上線前都不給搜尋收錄。
SHOW_DRAFTS_IN_LIST = True

REQUIRED = ["title", "slug", "series", "order", "category", "summary", "answer", "status", "date", "updated"]
COST_NOTE = site_chrome.COST_NOTE
LINE_URL = site_chrome.LINE_URL
CSS_V = "5"
EXT = ' target="_blank" rel="noopener"'


class BuildError(Exception):
    pass


# ── 讀檔 ─────────────────────────────────────────
def parse_front(text, name):
    if not text.startswith("---\n"):
        raise BuildError(f"{name}：開頭要是 --- 欄位區")
    end = text.find("\n---\n", 4)
    if end < 0:
        raise BuildError(f"{name}：欄位區少了結尾的 ---")
    meta = {}
    for line in text[4:end].splitlines():
        if not line.strip():
            continue
        line = re.sub(r"\s+#.*$", "", line)          # 行尾註解
        if ":" not in line:
            raise BuildError(f"{name}：看不懂這行「{line}」")
        k, v = line.split(":", 1)
        meta[k.strip()] = v.strip()
    body = re.sub(r"<!--.*?-->", "", text[end + 5:], flags=re.S)   # 給自己看的備註不上網頁
    for k in REQUIRED:
        if not meta.get(k):
            raise BuildError(f"{name}：少了 {k}")
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", meta["slug"]):
        raise BuildError(f"{name}：slug 只能用小寫英文、數字和 -")
    if meta["slug"] + ".md" != name:
        raise BuildError(f"{name}：檔名要和 slug 一樣（{meta['slug']}.md）")
    if meta["category"] not in CAT_KEY:
        raise BuildError(f"{name}：category 要是 {'、'.join(l for _, l in CATEGORIES)} 其中一個")
    if meta["status"] not in ("draft", "published"):
        raise BuildError(f"{name}：status 只能是 draft 或 published")
    if not meta["order"].isdigit():
        raise BuildError(f"{name}：order 要是數字")
    meta["order"] = int(meta["order"])
    for k in ("date", "updated"):
        try:
            datetime.date.fromisoformat(meta[k])
        except ValueError:
            raise BuildError(f"{name}：{k} 要寫成 2026-12-18 這樣")
    if len(meta["summary"]) > 60:
        raise BuildError(f"{name}：summary 超過 60 字")
    return meta, body


def img_size(path):
    """讀 PNG、JPEG、WebP 的寬高，讓網頁先留好位置，圖載入時畫面不會跳。"""
    b = path.read_bytes()
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return struct.unpack(">II", b[16:24])
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        if b[12:16] == b"VP8X":
            return 1 + int.from_bytes(b[24:27], "little"), 1 + int.from_bytes(b[27:30], "little")
        if b[12:16] == b"VP8 ":
            w, h = struct.unpack("<HH", b[26:30])
            return w & 0x3FFF, h & 0x3FFF
    if b[:2] == b"\xff\xd8":
        i = 2
        while i < len(b):
            if b[i] != 0xFF:
                i += 1
                continue
            m = b[i + 1]
            if m in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack(">HH", b[i + 5:i + 9])
                return w, h
            i += 2 + struct.unpack(">H", b[i + 2:i + 4])[0]
    raise BuildError(f"讀不到圖片尺寸：{path}")


# ── Markdown（只認文章會用到的寫法，其他字一律當純文字，不會變成程式）──
def safe_url(u):
    if re.match(r"https?://", u) or re.match(r"[a-zA-Z0-9_./#-]", u) and ":" not in u.split("/")[0]:
        return u
    raise BuildError(f"連結網址不接受：{u}")


def inline(s):
    s = escape(s, quote=True)
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)

    def link(m):
        u = safe_url(m.group(2))
        ext = EXT if u.startswith("http") else ""
        return f'<a href="{u}"{ext}>{m.group(1)}</a>'
    return re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link, s)


IMG = re.compile(r"!\[([^\]]*)\]\(([^)\s]*)\)")


def image(alt, src, slug):
    if not src:
        return f'<div class="shot">截圖待補：{escape(alt)}</div>'
    if not re.fullmatch(r"img/[A-Za-z0-9_.-]+\.(png|jpe?g|webp)", src):
        raise BuildError(f"{slug}：截圖要放在 img/ 資料夾，用英文檔名（{src}）")
    f = ROOT / "blog" / slug / src
    if not f.exists():
        raise BuildError(f"{slug}：找不到截圖 blog/{slug}/{src}")
    w, h = img_size(f)
    return (f'<figure class="pic"><img src="{src}" alt="{escape(alt)}" width="{w}" height="{h}" loading="lazy">'
            + (f'<figcaption>{escape(alt)}</figcaption>' if alt else "") + "</figure>")


def blocks(md):
    """切成區塊：('h2'|'h3'|'p'|'ol'|'ul'|'img', 內容)。"""
    out, para, lst = [], [], None

    def flush():
        nonlocal para, lst
        if para:
            out.append(("p", " ".join(para))); para = []
        if lst:
            out.append(lst); lst = None
    for raw in md.splitlines():
        line = raw.rstrip()
        if not line.strip():
            if para:
                out.append(("p", " ".join(para))); para = []
            continue
        if lst and raw[:1] == " " and line.strip():          # 清單項目底下縮排的那幾行
            lst[1][-1].append(line.strip()); continue
        m = re.match(r"(#{2,3}) (.+)", line)
        if m:
            flush(); out.append(("h" + str(len(m.group(1))), m.group(2).strip())); continue
        m = re.match(r"\d+\. (.+)", line)
        if m:
            if para:
                out.append(("p", " ".join(para))); para = []
            if not lst or lst[0] != "ol":
                flush(); lst = ("ol", [])
            lst[1].append([m.group(1)]); continue
        m = re.match(r"[-*] (.+)", line)
        if m:
            if para:
                out.append(("p", " ".join(para))); para = []
            if not lst or lst[0] != "ul":
                flush(); lst = ("ul", [])
            lst[1].append([m.group(1)]); continue
        if lst:
            flush()
        if IMG.fullmatch(line.strip()):
            flush(); out.append(("img", line.strip())); continue
        if line.startswith("#"):
            raise BuildError(f"標題只用 ## 和 ###：{line}")
        para.append(line.strip())
    flush()
    return out


def item_html(parts, slug, steps):
    first, rest = parts[0], parts[1:]
    if steps:
        m = re.match(r"\*\*(.+?)\*\*\s*(.*)", first)
        head = f"<b>{inline(m.group(1))}</b>{inline(m.group(2))}"
    else:
        head = inline(first)
    extra = []
    for r in rest:
        im = IMG.fullmatch(r)
        extra.append(image(im.group(1), im.group(2), slug) if im else f"<p>{inline(r)}</p>")
    return "<li>" + head + "".join(extra) + "</li>"


def render_body(md, slug):
    """一般段落照寫；「常見卡關」底下的 ### 變成提醒框，「常見問題」底下的 ### 變成可以點開的問答。"""
    html, section, group = [], "", []

    def close_group():
        nonlocal group
        if not group:
            return
        if section == "常見卡關":
            html.append('<div class="stuck">\n      ' + "\n      ".join(
                f"<div><b>{inline(q)}</b>" + "".join(f"<p>{inline(a)}</p>" for a in ans) + "</div>"
                for q, ans in group) + "\n    </div>")
        else:
            for i, (q, ans) in enumerate(group):
                html.append(f'<details{" open" if i == 0 else ""}><summary>{inline(q)}</summary>'
                            + "".join(f"<p>{inline(a)}</p>" for a in ans) + "</details>")
        group = []

    for kind, val in blocks(md):
        if kind == "h2":
            close_group(); section = val; html.append(f"<h2>{inline(val)}</h2>"); continue
        if section in ("常見卡關", "常見問題"):
            if kind == "h3":
                group.append((val, [])); continue
            if kind == "p" and group:
                group[-1][1].append(val); continue
        close_group()
        if kind == "h3":
            html.append(f"<h3>{inline(val)}</h3>")
        elif kind == "p":
            html.append(f"<p>{inline(val)}</p>")
        elif kind == "img":
            im = IMG.fullmatch(val); html.append(image(im.group(1), im.group(2), slug))
        else:
            items = val
            steps = kind == "ol" and all(re.match(r"\*\*.+?\*\*", it[0]) for it in items)
            tag = '<ol class="steps">' if steps else f"<{kind}>"
            html.append(tag + "\n      " + "\n      ".join(item_html(it, slug, steps) for it in items) + f"\n    </{kind}>")
    close_group()
    return "\n    ".join(html)


def read_minutes(text):
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)|[#*`>\[\]()-]", " ", text)
    n = len(re.findall(r"[\u3400-\u9fff]", text)) + len(re.findall(r"[A-Za-z0-9]+", text))
    return max(1, math.ceil(n / 400))           # 中文大約每分鐘 400 字


def demo_info(path):
    """從作品示範頁找這個示範的名稱和類型，文章頁不用另外寫。"""
    if not path:
        return None
    if not re.fullmatch(r"demo/[a-z0-9-]+/", path) or not (ROOT / path / "index.html").exists():
        raise BuildError(f"demo 欄找不到這個示範：{path}")
    sub = path[len("demo/"):]
    page = (ROOT / "demo" / "index.html").read_text(encoding="utf-8")
    for card in re.findall(r'<article class="card demo"[^>]*>(.*?)</article>', page, re.S):
        if f'class="textlink more" href="{sub}"' in card:
            name = re.search(r"<h3>(.*?)</h3>", card).group(1)
            kind = re.search(r'<span class="tag">(.*?)</span>', card).group(1)
            where = re.search(r'<p class="where">(.*?)</p>', card)
            return {"path": path, "name": name, "kind": kind, "where": where.group(1) if where else ""}
    raise BuildError(f"作品示範頁沒有這個示範的卡片：{path}")


# ── 共用頁面零件 ─────────────────────────────────
def head(title, desc, canonical, prefix, og_type, noindex, og_image, extra="", og_title=None):
    robots = ('<meta name="robots" content="noindex">\n' if noindex else "")
    return f'''<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- 這頁由 _tools/build_blog.py 產生。要改內容請改 _content/ 裡的檔案，再重跑那支程式。 -->
{robots}<title>{escape(title)}</title>
<meta name="description" content="{escape(desc)}">
<link rel="canonical" href="{canonical}">
<link rel="icon" type="image/png" href="{prefix}favicon.png?v=2">
<link rel="apple-touch-icon" href="{prefix}apple-touch-icon.png?v=2">
<meta property="og:title" content="{escape(og_title or title)}">
<meta property="og:description" content="{escape(desc)}">
<meta property="og:image" content="{og_image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="{canonical}">
<meta property="og:type" content="{og_type}">
<meta property="og:locale" content="zh_TW">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700&display=swap">
<link rel="stylesheet" href="{prefix}assets/site.css?v=2">
<link rel="stylesheet" href="{prefix}assets/blog.css?v={CSS_V}">
{extra}</head>'''


def ld_json(obj):
    return ('<script type="application/ld+json">\n'
            + json.dumps(obj, ensure_ascii=False, indent=2).replace("</", "<\\/")
            + "\n</script>\n")


CHROME_TOP = "<!-- site:nav -->\n<!-- /site:nav -->"
CHROME_FOOT = "<!-- site:foot -->\n<!-- /site:foot -->"


def fmt_date(d):
    y, m, dd = d.split("-")
    return f"{int(y)} 年 {int(m)} 月 {int(dd)} 日"


# ── 文章頁 ───────────────────────────────────────
def article_page(p, series, siblings):
    slug, prefix = p["slug"], "../../"
    url = f"{SITE}blog/{slug}/"
    draft = p["status"] == "draft"
    og = p["og_image"] or f"{SITE}og.png?v=2"
    if p["og_image"]:
        if not re.fullmatch(r"img/[A-Za-z0-9_.-]+\.(png|jpe?g)", p["og_image"]):
            raise BuildError(f"{slug}：og_image 要放在這篇的 img/ 資料夾")
        og = f"{SITE}blog/{slug}/{p['og_image']}"
    s = series[p["series"]]
    post = {
        "@type": "BlogPosting", "headline": p["title"], "description": p["summary"], "inLanguage": "zh-Hant-TW",
        "author": {"@type": "Person", "name": "瑞爸", "url": SITE},
        "publisher": {"@type": "Organization", "name": "按一下工作室",
                      "logo": {"@type": "ImageObject", "url": f"{SITE}logo.png"}},
        "image": og.split("?")[0], "mainEntityOfPage": url,
    }
    if not draft:
        post["datePublished"], post["dateModified"] = p["date"], p["updated"]
    ld = ld_json({"@context": "https://schema.org", "@graph": [post, {
        "@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "按一下工作室", "item": SITE},
            {"@type": "ListItem", "position": 2, "name": "文章", "item": f"{SITE}blog/"},
            {"@type": "ListItem", "position": 3, "name": p["title"]}]}]})

    i = siblings.index(p)
    prev_p = siblings[i - 1] if i > 0 else None
    next_p = siblings[i + 1] if i + 1 < len(siblings) else None

    def pn(q, label, cls):
        if not q:   # 第一篇沒有上一篇就不放；最後一篇的下一篇寫還在寫
            return "" if cls == "prev" else f'<div class="pn {cls} none"><span>{label}</span><p>還在寫</p></div>'
        return (f'<a class="pn {cls}" href="../{q["slug"]}/"><span>{label}</span>'
                f'<p>{escape(q["title"])}{"（草稿）" if q["status"] == "draft" else ""}</p></a>')

    buy = (f'<div class="row"><a class="btn go" href="{escape(s["portaly"])}"{EXT}>到 Portaly 看這本書</a></div>'
           if s["portaly"] else f'<p>{escape(s["about"])}這本還在寫。</p>')
    svc_id, svc_name = CAT_SERVICE[p["category"]]
    # 12/18 文字改寫：文章結尾接著讀者剛學完的那件事講
    cta_text = ("剛剛這幾步，我可以直接幫你做好，再加一頁儀表板，誰報名、誰付了一眼看完。"
                if svc_id == "dashboard" else f"剛剛這幾步，我可以直接幫你做好，做成「{svc_name}」。")
    demo = p["demo_info"]
    demo_html = ""
    if demo:
        demo_html = f'''
  <section class="related" aria-labelledby="demo-h">
    <h2 id="demo-h">相關示範</h2>
    <a class="democard" href="{prefix}{demo["path"]}"><span class="tag">{demo["kind"]}</span><b>{demo["name"]}</b><span class="where">{demo["where"]}</span><span class="more">打開示範</span></a>
    <p class="fine">示範站的店名和內容是編的。</p>
  </section>'''
    draftbar = ('<div class="draftbar"><div class="in narrow">草稿：步驟還要對照書和截圖，正式上線前會再修改。</div></div>\n'
                if draft else "")
    tags = f'<span class="tag">{escape(p["category"])}</span>' + (' <span class="tag draft">草稿</span>' if draft else "")
    return f'''{head(p["title"] + "｜按一下工作室", p["summary"], url, prefix, "article", draft, og, ld, p["title"])}
<body>
{draftbar}{CHROME_TOP}

<main class="in narrow">
<div class="blk">
  <p class="crumb"><a href="../">文章</a> › <a href="../#{p["series"]}">《{escape(s["title"])}》系列</a></p>
  <p class="tags">{tags}</p>
  <h1>{escape(p["title"])}</h1>
  <p class="meta">瑞爸｜按一下工作室<span class="dot">·</span>約 {p["minutes"]} 分鐘讀完<span class="dot">·</span>更新於 <time datetime="{p["updated"]}">{fmt_date(p["updated"])}</time></p>

  <div class="answer"><b>先說答案</b><p>{inline(p["answer"])}</p></div>

  <article>
    {p["body_html"]}
  </article>

  <section class="bookcard" aria-labelledby="book-h">
    <div class="cover" aria-hidden="true">{escape(s["title"])}</div>
    <div>
      <span class="tag">這篇出自</span>
      <h2 id="book-h" class="h3like">《{escape(s["title"])}》</h2>
      {buy}
      <a class="textlink" href="{prefix}books/">到書頁看這本書</a>
    </div>
  </section>
{demo_html}
  <nav class="prevnext" aria-label="同系列的上一篇、下一篇">
    {pn(prev_p, "上一篇", "prev")}
    {pn(next_p, "下一篇", "next")}
  </nav>

  <div class="cta">
    <h2 class="h3like">沒空自己做？</h2>
    <p>{cta_text}{COST_NOTE}</p>
    <div class="row">
      <a class="btn go" href="{prefix}questionnaire/">先說說你的需求</a>
      <a class="btn lite" href="{LINE_URL}"{EXT}>加 LINE 好友</a>
    </div>
    <a class="textlink" href="{prefix}services/#{svc_id}">看「{svc_name}」怎麼做</a>
  </div>
</div>
</main>

{CHROME_FOOT}
</body>
</html>
'''


# ── 列表頁 ───────────────────────────────────────
def list_page(posts, series):
    shown = [p for p in posts if p["status"] == "published" or SHOW_DRAFTS_IN_LIST]
    any_pub = any(p["status"] == "published" for p in posts)
    desc = "報名、收款、對帳，一篇教一件事。步驟都是瑞爸自己做過的。"
    counts = {k: sum(1 for p in shown if CAT_KEY[p["category"]] == k) for k, _ in CATEGORIES}
    btns = [f'<li><button type="button" data-f="all" aria-pressed="true">全部<small>{len(shown)}</small></button></li>']
    # 12/18 文字改寫：還沒有文章的分類先不出現，有文章才放按鈕
    btns += [f'<li><button type="button" data-f="{k}" aria-pressed="false">{l}<small>{counts[k]}</small></button></li>'
             for k, l in CATEGORIES if counts[k]]
    sections = []
    for sk, s in series.items():
        ps = sorted((p for p in shown if p["series"] == sk), key=lambda p: p["order"])
        if not ps:
            continue        # 還沒有文章的書先不放段落
        cards = "\n      ".join(
            f'<li class="postitem" data-cat="{CAT_KEY[p["category"]]}"><a class="post" href="{p["slug"]}/">'
            f'<span class="tag">{escape(p["category"])}</span>'
            + (' <span class="tag draft">草稿</span>' if p["status"] == "draft" else "")
            + f'<h3>{escape(p["title"])}</h3><p>{escape(p["summary"])}</p>'
            f'<span class="mins">約 {p["minutes"]} 分鐘讀完</span></a></li>' for p in ps)
        sections.append(f'''  <section class="series" id="{sk}" aria-labelledby="{sk}-h">
    <h2 id="{sk}-h">《{escape(s["title"])}》系列</h2>
    <p class="lead">{escape(s["for"])}{"" if s["portaly"] else f"之後會整理成書《{escape(s['title'])}》。"}</p>
    <ul class="posts">
      {cards}
    </ul>
  </section>''')
    if not sections:
        sections.append('  <p class="empty">文章還在寫。</p>')
    return f'''{head("文章｜按一下工作室", desc, SITE + "blog/", "../", "website", not any_pub, SITE + "og.png?v=2")}
<body>
<script>document.documentElement.classList.add('js')</script>
{CHROME_TOP}

<main>
<header class="head"><div class="in">
  <h1>文章</h1>
  <p>一篇教一件事。步驟都是瑞爸自己做過的。</p>
</div></header>

<div class="in blk">
  <ul class="filters" aria-label="照分類篩選">
    {chr(10).join("    " + b for b in btns).strip()}
  </ul>
  <p class="sr" role="status" id="status"></p>
{chr(10).join(sections)}
  <div class="empty" id="empty" hidden><p>這類還在寫。</p><div class="row"><button type="button" class="btn lite" data-f="all">看全部</button></div></div>

  <div class="cta">
    <h2 class="h3like">沒空自己做？</h2>
    <p>報名、收款、對帳，我幫你做好，你打開就會用。{COST_NOTE}</p>
    <div class="row"><a class="btn go" href="../questionnaire/">先說說你的需求</a></div>
  </div>
</div>
</main>

{CHROME_FOOT}
<script>
{{
  // 照分類篩選：點一個分類只留那一類的文章；整段系列都沒有就把那段藏起來。程式沒跑時篩選鈕不出現，文章全部看得到。
  const items = [...document.querySelectorAll('.postitem')];
  const sections = [...document.querySelectorAll('section.series')];
  const btns = [...document.querySelectorAll('.filters button')];
  const empty = document.getElementById('empty');
  const status = document.getElementById('status');
  function show(f) {{
    let n = 0;
    items.forEach(li => {{ const on = f === 'all' || li.dataset.cat === f; li.hidden = !on; if (on) n++; }});
    sections.forEach(s => {{ s.hidden = !s.querySelector('.postitem:not([hidden])'); }});
    btns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.f === f)));
    empty.hidden = n > 0;
    status.textContent = '顯示 ' + n + ' 篇文章';
  }}
  document.addEventListener('click', e => {{
    const b = e.target.closest('[data-f]');
    if (b) show(b.dataset.f);
  }});
}}
</script>
</body>
</html>
'''


# ── sitemap ──────────────────────────────────────
def build_sitemap(posts):
    """沒有 noindex 的頁才列；示範站（demo/店名/）和底線開頭的資料夾不列。"""
    lastmod = {f"blog/{p['slug']}/": p["updated"] for p in posts}
    urls = []
    for f in sorted(ROOT.rglob("index.html")):
        rel = f.relative_to(ROOT).as_posix()
        parts = rel.split("/")
        if any(x.startswith((".", "_")) for x in parts) or (parts[0] == "demo" and len(parts) > 2):
            continue
        if re.search(r'<meta name="robots" content="[^"]*noindex', f.read_text(encoding="utf-8")):
            continue
        path = rel[:-len("index.html")]
        lm = f"<lastmod>{lastmod[path]}</lastmod>" if path in lastmod else ""
        urls.append((path.count("/"), path, f"  <url><loc>{SITE}{path}</loc>{lm}</url>"))
    urls = [u for _, _, u in sorted(urls)]   # 首頁排第一
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           "<!-- 由 _tools/build_blog.py 產生：列出所有沒有 noindex 的正式頁。草稿、示範站不列。 -->\n"
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(urls) + "\n</urlset>\n")
    (ROOT / "sitemap.xml").write_text(xml, encoding="utf-8")
    return [u.split("<loc>")[1].split("</loc>")[0] for u in urls]


def main():
    series = json.loads((ROOT / "_content" / "series.json").read_text(encoding="utf-8"))
    series.pop("_說明", None)
    posts = []
    for f in sorted(SRC.glob("*.md")):
        if f.name.startswith("_") or f.name == "README.md":
            continue
        meta, body = parse_front(f.read_text(encoding="utf-8"), f.name)
        if meta["series"] not in series:
            raise BuildError(f"{f.name}：series 要是 _content/series.json 裡有的（{'、'.join(series)}）")
        meta.setdefault("demo", ""); meta.setdefault("og_image", "")
        meta["body_html"] = render_body(body, meta["slug"])
        meta["minutes"] = read_minutes(meta["answer"] + body)
        meta["demo_info"] = demo_info(meta["demo"])
        posts.append(meta)
    slugs = [p["slug"] for p in posts]
    if len(set(slugs)) != len(slugs):
        raise BuildError("有兩篇 slug 一樣")
    for sk in series:
        orders = [p["order"] for p in posts if p["series"] == sk]
        if len(set(orders)) != len(orders):
            raise BuildError(f"{sk} 系列有兩篇 order 一樣")

    written = []
    for p in posts:
        sib = sorted((q for q in posts if q["series"] == p["series"]
                      and (q["status"] == "published" or p["status"] == "draft")), key=lambda q: q["order"])
        if p not in sib:
            sib.append(p)
        out = ROOT / "blog" / p["slug"] / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(article_page(p, series, sib), encoding="utf-8")
        written.append(out.relative_to(ROOT).as_posix())
    (ROOT / "blog" / "index.html").write_text(list_page(posts, series), encoding="utf-8")
    written.append("blog/index.html")
    for rel in written:
        if not site_chrome.apply(rel, "blog", "full"):
            raise BuildError(f"{rel} 寫導覽頁尾失敗")
    # 改過 slug 或拿掉的文章，舊網頁還在：只提醒，不自動刪（舊網址要不要留，請 Rick 決定）
    for f in sorted((ROOT / "blog").glob("*/index.html")):
        if not f.parent.name.startswith("_") and f.parent.name not in slugs:
            print(f"提醒：blog/{f.parent.name}/ 沒有對應的 .md，網頁還在，要不要留請決定")
    urls = build_sitemap(posts)
    print("文章：" + "、".join(f"{p['slug']}（{'草稿' if p['status'] == 'draft' else '上線'}）" for p in posts))
    print("產生：" + "、".join(written))
    print("sitemap：" + "、".join(urls))


if __name__ == "__main__":
    try:
        main()
    except BuildError as e:
        print("沒有產生，請先修正：", e)
        sys.exit(1)
