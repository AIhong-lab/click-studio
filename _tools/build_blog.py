#!/usr/bin/env python3
"""把 _content/blog/*.md 轉成文章網頁，順便重做文章列表和 sitemap.xml。

用法（在儲存庫根目錄）：python3 _tools/build_blog.py
不用另外裝套件；有裝 PyYAML 會用它讀欄位（網頁後台存的格式），GitHub 上的自動流程會裝。

會寫出：
  blog/英文短名/index.html   每篇文章一頁（不要直接改，改 .md 再重跑）
  blog/index.html             文章列表（分類篩選、照系列分段）
  sitemap.xml                 全站正式頁：沒有 noindex 的頁，草稿和示範站不列
  books/index.html            書頁上每本書的系列文章清單（<!-- blog:series 英文短名 --> 之間）
跑完會接著跑 site_chrome，把導覽和頁尾寫進去；再跑 seo_meta，補結構化資料和分享欄位。

文章格式看 _content/blog/README.md。截圖放 blog/英文短名/img/，寬高會自己讀。
網頁後台（.pages.yml）存檔後，GitHub Actions 會自動跑這支程式；status: writing 的文章不產生網頁。
"""
import datetime, json, math, pathlib, re, struct, sys
try:
    import yaml  # 網頁後台存檔用正規 YAML（可能加引號、長句換行），有裝就用它讀
except ImportError:  # 本機沒裝也能跑，只認一行一個欄位的寫法
    yaml = None
from html import escape

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import site_chrome  # noqa: E402
import seo_meta  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "_content" / "blog"
SITE = "https://aihong-lab.github.io/click-studio/"

# 分類：順序就是列表頁篩選鈕的順序；key 只用在網頁裡。
CATEGORIES = [("signup", "報名"), ("pay", "收款"), ("ledger", "對帳"),
              ("dash", "儀表板"), ("web", "網站"), ("line", "LINE"), ("note", "心得"), ("story", "連載小說")]
CAT_KEY = {label: key for key, label in CATEGORIES}
# 每個分類在文章結尾接哪一項服務：(服務頁上的錨點, 服務名稱)
CAT_SERVICE = {"報名": ("dashboard", "收款對帳表"), "收款": ("dashboard", "收款對帳表"),
               "對帳": ("dashboard", "收款對帳表"), "儀表板": ("dashboard", "收款對帳表"),
               "網站": ("website", "網站"), "LINE": ("line", "LINE 報名入口")}

# 草稿要不要出現在列表頁（標「草稿」）。規劃 Doc 寫草稿不上列表；
# 現在只有一篇而且是草稿，關掉的話文章頁會是空的，所以先開著。整個網誌區在第一篇正式上線前都不給搜尋收錄。
SHOW_DRAFTS_IN_LIST = True

# answer（先說答案）在 main 裡看系列再檢查：連載小說（series.json 的 kind: story）不用填
REQUIRED = ["title", "series", "category", "summary", "status", "date"]
STORY_CAT = "連載小說"
# 文章狀態：writing＝寫作中，只存在 _content，不產生網頁、不進列表和 sitemap（網頁後台新文章的預設）；
# draft＝上官網但標「草稿」、加 noindex、不進 sitemap；published＝正式上線。
STATUSES = ("writing", "draft", "published")
# 網頁後台（Pages CMS）上傳的圖都放這個資料夾，文章裡寫成 /click-studio/blog/img/檔名
MEDIA_DIR = "blog/img"
MEDIA_URL = "/click-studio/blog/img/"
GEN_MARK = "這頁由 _tools/build_blog.py 產生"
COST_NOTE = site_chrome.COST_NOTE
LINE_URL = site_chrome.LINE_URL
CSS_V = "15"
EXT = ' target="_blank" rel="noopener"'


class BuildError(Exception):
    pass


# ── 讀檔 ─────────────────────────────────────────
def _plain_front(block, name):
    meta = {}
    for line in block.splitlines():
        if not line.strip():
            continue
        line = re.sub(r"\s+#.*$", "", line)          # 行尾註解
        if ":" not in line:
            raise BuildError(f"{name}：看不懂這行「{line}」")
        k, v = line.split(":", 1)
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "'\"":
            v = v[1:-1]
        meta[k.strip()] = v
    return meta


def _to_text(v):
    if v is None:
        return ""
    if isinstance(v, (datetime.date, datetime.datetime)):
        return v.strftime("%Y-%m-%d")
    if isinstance(v, bool):
        return "true" if v else "false"
    return str(v).strip()


def parse_front(text, name):
    text = text.replace("\r\n", "\n").lstrip("\ufeff")
    if not text.startswith("---\n"):
        raise BuildError(f"{name}：開頭要是 --- 欄位區")
    end = text.find("\n---", 3)
    if end < 0 or text[end + 4:end + 5] not in ("\n", ""):
        raise BuildError(f"{name}：欄位區少了結尾的 ---")
    block = text[4:end]
    if yaml:
        try:
            raw = yaml.safe_load(block) or {}
        except yaml.YAMLError:
            raise BuildError(f"{name}：欄位區看不懂，請檢查有沒有少引號")
        if not isinstance(raw, dict):
            raise BuildError(f"{name}：欄位區看不懂")
        meta = {str(k): _to_text(v) for k, v in raw.items()}
    else:
        meta = _plain_front(block, name)
    body = re.sub(r"<!--.*?-->", "", text[end + 5:], flags=re.S)   # 給自己看的備註不上網頁
    meta.setdefault("status", "")
    if meta["status"] not in STATUSES:
        raise BuildError(f"{name}：status 只能是 writing、draft 或 published")
    # 網址照檔名走：網頁後台建立時用網址名稱當檔名，之後改網址名稱欄位不會換網址
    stem = name[:-3]
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", stem):
        raise BuildError(f"{name}：網址名稱（檔名）只能用小寫英文、數字和 -")
    if meta.get("slug") and meta["slug"] != stem:
        print(f"提醒：{name} 的網址名稱欄位寫 {meta['slug']}，網址還是用檔名 {stem}")
    meta["slug"] = stem
    if meta["status"] == "writing":      # 寫作中：不產生網頁，其他欄位先不檢查
        return meta, body
    for k in REQUIRED:
        if not meta.get(k):
            raise BuildError(f"{name}：少了 {k}")
    if meta["category"] not in CAT_KEY:
        raise BuildError(f"{name}：category 要是 {'、'.join(l for _, l in CATEGORIES)} 其中一個")
    order = meta.get("order", "")
    if order and not order.isdigit():
        raise BuildError(f"{name}：系列第幾篇要是數字")
    meta["order"] = int(order) if order else 999     # 沒填排最後
    if not meta.get("updated"):
        meta["updated"] = meta["date"]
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


ESC = re.compile(r"\\([\\`*_{}\[\]()#+\-.!>~|<])")   # 網頁後台會在符號前加 \，例如 1\. 或 \*


def inline(s):
    keep = []

    def hold(m):
        keep.append(m.group(1)); return f"\ue000{len(keep) - 1}\ue001"
    s = ESC.sub(hold, s)
    s = escape(s, quote=True)
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)
    s = re.sub(r"__(.+?)__", r"<b>\1</b>", s)
    s = re.sub(r"(?<![*\w])\*([^*\s][^*]*?)\*(?![*\w])", r"<i>\1</i>", s)

    def link(m):
        u = safe_url(m.group(2))
        ext = EXT if u.startswith("http") else ""
        return f'<a href="{u}"{ext}>{m.group(1)}</a>'
    s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^)]*&quot;)?\)", link, s)
    return re.sub("\ue000(\\d+)\ue001", lambda m: escape(keep[int(m.group(1))], quote=True), s)


IMG = re.compile(r"!\[([^\]]*)\]\(<?([^)\s>]*)>?(?:\s+\"[^\"]*\")?\)")


def media_file(src, slug, exts="png|jpe?g|webp"):
    """文章用的圖：這篇自己的 img/檔名，或網頁後台上傳的 /click-studio/blog/img/檔名。只收英文檔名的圖片。"""
    if re.fullmatch(rf"img/[A-Za-z0-9_.-]+\.({exts})", src, re.I):
        f = ROOT / "blog" / slug / src
    elif re.fullmatch(rf"{re.escape(MEDIA_URL)}[A-Za-z0-9_.-]+\.({exts})", src, re.I):
        f = ROOT / MEDIA_DIR / src[len(MEDIA_URL):]
    else:
        raise BuildError(f"{slug}：圖片要用網頁後台上傳，或放在這篇的 img/ 資料夾、用英文檔名（{src}）")
    if not f.is_file():
        raise BuildError(f"{slug}：找不到圖片 {f.relative_to(ROOT).as_posix()}")
    return f


SHOT = re.compile(r"[【\[]?截圖待補[:：]\s*(.+?)[】\]]?")   # 還沒有截圖時寫一行「截圖待補：說明」


def image(alt, src, slug):
    if not src:
        return f'<div class="shot">截圖待補：{escape(alt)}</div>'
    f = media_file(src, slug)
    if src.startswith(MEDIA_URL):
        src = "../img/" + src[len(MEDIA_URL):]      # 網頁後台上傳的圖：從文章頁往上一層找
    w, h = img_size(f)
    return (f'<figure class="pic"><img src="{src}" alt="{escape(alt)}" width="{w}" height="{h}" loading="lazy">'
            + (f'<figcaption>{escape(alt)}</figcaption>' if alt else "") + "</figure>")


def blocks(md):
    """切成區塊：('h2'|'h3'|'p'|'ol'|'ul'|'img'|'code'|'table', 內容)。"""
    out, para, lst = [], [], None
    code, table = None, None      # 12/22 教學文：``` 包起來的公式、| 開頭的表格

    def flush():
        nonlocal para, lst
        if para:
            out.append(("p", " ".join(para))); para = []
        if lst:
            out.append(lst); lst = None
    for raw in md.splitlines():
        if code is not None:                                   # 公式區塊裡的字照抄，不當 Markdown
            if raw.strip().startswith("```"):
                out.append(("code", "\n".join(code))); code = None
            else:
                code.append(raw.rstrip())
            continue
        if raw.strip().startswith("```"):
            flush(); code = []; continue
        if raw.strip().startswith("|"):
            flush()
            cells = [c.strip() for c in raw.strip().strip("|").split("|")]
            if table is None:
                table = []
            if not all(re.fullmatch(r":?-{3,}:?", c) for c in cells):   # 分隔列 |---| 不算一列
                table.append(cells)
            continue
        if table is not None:
            out.append(("table", table)); table = None
        raw = re.sub(r"(\\| {2,})$", "", raw.rstrip("\n"))   # 網頁後台的換行記號
        raw = re.sub(r"<br\s*/?>\s*$", "", raw)
        line = raw.rstrip()
        if re.fullmatch(r"\s*([-*_])(\s*\1){2,}\s*", line):    # 分隔線：略過
            if para:
                out.append(("p", " ".join(para))); para = []
            continue
        hm = re.match(r"(#{1,6})\s+(.+?)\s*#*$", line)          # # 當 ##，#### 以下當 ###
        if hm:
            line = ("##" if len(hm.group(1)) <= 2 else "###") + " " + hm.group(2)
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
        m = re.match(r"[-*+] (.+)", line)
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
        para.append(line.strip())
    if code is not None:
        raise BuildError("``` 公式區塊少了結尾的 ```")
    if table is not None:
        out.append(("table", table))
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
        im, sh = IMG.fullmatch(r), SHOT.fullmatch(r)
        extra.append(image(im.group(1), im.group(2), slug) if im
                     else image(ESC.sub(r"\1", sh.group(1)), "", slug) if sh else f"<p>{inline(r)}</p>")
    return "<li>" + head + "".join(extra) + "</li>"


def render_body(md, slug):
    """一般段落照寫；「常見卡關」底下的 ### 變成提醒框，「常見問題」底下的 ### 變成可以點開的問答。"""
    html, section, group, toc = [], "", [], []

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
            close_group(); section = val; toc.append((f"s{len(toc) + 1}", val))
            html.append(f'<h2 id="{toc[-1][0]}">{inline(val)}</h2>'); continue
        if section in ("常見卡關", "常見問題"):
            if kind == "h3":
                group.append((val, [])); continue
            if kind == "p" and group:
                group[-1][1].append(val); continue
        close_group()
        if kind == "h3":
            html.append(f"<h3>{inline(val)}</h3>")
        elif kind == "p":
            sh = SHOT.fullmatch(val)
            html.append(image(ESC.sub(r"\1", sh.group(1)), "", slug) if sh else f"<p>{inline(val)}</p>")
        elif kind == "img":
            im = IMG.fullmatch(val); html.append(image(im.group(1), im.group(2), slug))
        elif kind == "code":
            # 公式自己橫向捲動，整頁不會跟著左右滑；有程式時多一顆「複製公式」
            html.append(f'<div class="code"><pre tabindex="0"><code>{escape(val)}</code></pre>'
                        '<button type="button" class="copy" hidden>複製公式</button></div>')
        elif kind == "table":
            head_row, rows = val[0], val[1:]
            html.append('<div class="tablewrap" tabindex="0"><table>\n      <thead><tr>'
                        + "".join(f"<th>{inline(c)}</th>" for c in head_row) + "</tr></thead>\n      <tbody>"
                        + "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>" for r in rows)
                        + "</tbody>\n    </table></div>")
        else:
            items = val
            steps = kind == "ol" and all(re.match(r"\*\*.+?\*\*", it[0]) for it in items)
            tag = '<ol class="steps">' if steps else f"<{kind}>"
            html.append(tag + "\n      " + "\n      ".join(item_html(it, slug, steps) for it in items) + f"\n    </{kind}>")
    close_group()
    return "\n    ".join(html), toc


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
<meta property="og:site_name" content="按一下工作室">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="{prefix}assets/site.css?v=6">
<link rel="stylesheet" href="{prefix}assets/blog.css?v={CSS_V}">
{extra}<script src="{prefix}assets/analytics.js?v=1" defer></script>
</head>'''


def ld_json(obj):
    return ('<script type="application/ld+json">\n'
            + json.dumps(obj, ensure_ascii=False, indent=2).replace("</", "<\\/")
            + "\n</script>\n")


CHROME_TOP = "<!-- site:nav -->\n<!-- /site:nav -->"
CHROME_FOOT = "<!-- site:foot -->\n<!-- /site:foot -->"


def fmt_date(d):
    y, m, dd = d.split("-")
    return f"{int(y)} 年 {int(m)} 月 {int(dd)} 日"


def series_name(s):
    """書的系列加書名號；心得系列（kind: essay）不是書，加引號。"""
    return f"「{escape(s['title'])}」" if s.get("kind") == "essay" else f"《{escape(s['title'])}》"


# ── 文章頁 ───────────────────────────────────────
def article_page(p, series, siblings, same_cat):
    slug, prefix = p["slug"], "../../"
    url = f"{SITE}blog/{slug}/"
    draft = p["status"] == "draft"
    og = p["og_image"] or f"{SITE}og.png?v=3"
    if p["og_image"]:
        media_file(p["og_image"], slug, "png|jpe?g")
        og = (f"{SITE}{MEDIA_DIR}/{p['og_image'][len(MEDIA_URL):]}" if p["og_image"].startswith(MEDIA_URL)
              else f"{SITE}blog/{slug}/{p['og_image']}")
    s = series[p["series"]]
    story = s.get("kind") == "story"   # 12/19 連載小說：瑞爸署名、不放「先說答案」和服務的結尾
    essay = s.get("kind") == "essay"   # 12/24 心得系列：不是一本書，系列名不加書名號，上一篇下一篇照放
    post = {
        "@type": "BlogPosting", "headline": p["title"], "description": p["summary"], "inLanguage": "zh-Hant-TW",
        "author": {"@type": "Person", "name": "瑞爸" if story else "Rick", "url": SITE},
        "publisher": {"@type": "Organization", "@id": f"{SITE}#org", "name": "按一下工作室", "url": SITE,
                      "logo": {"@type": "ImageObject", "url": f"{SITE}logo.png"}},
        "image": og.split("?")[0], "mainEntityOfPage": url,
    }
    if story:
        post["genre"] = "連載小說"
        post["isPartOf"] = {"@type": "CreativeWorkSeries", "name": s["title"]}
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
        if not q:   # 第一篇沒有上一篇就不放；最後一篇的下一篇寫還在寫（連載寫下週更新）
            return "" if cls == "prev" or essay else f'<div class="pn {cls} none"><span>{label}</span><p>{"下週更新" if story else "還在寫"}</p></div>'
        return (f'<a class="pn {cls}" href="../{q["slug"]}/"><span>{label}</span>'
                f'<p>{escape(q["title"])}{"（草稿）" if q["status"] == "draft" else ""}</p></a>')

    buy = (f'<div class="row"><a class="btn go" href="{escape(s["portaly"])}"{EXT}>到 Portaly 看這本書</a></div>'
           if s["portaly"] else f'<p>{escape(s["about"])}這本還在寫。</p>')
    svc_id, svc_name = CAT_SERVICE.get(p["category"], ("", ""))
    # 12/18 文字改寫：文章結尾接著讀者剛學完的那件事講
    cta_text = ("剛剛這幾步，我可以直接幫你做好，再接一張收款對帳表，誰報名、誰付了一眼看完。"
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
    draftbar = (f'<div class="draftbar"><div class="in narrow">{"草稿：這一回還沒正式公開，正式上線前可能再修改。" if story else "草稿：步驟還要對照書和截圖，正式上線前會再修改。"}</div></div>\n'
                if draft else "")
    tags = f'<span class="tag">{escape(p["category"])}</span>' + (' <span class="tag draft">草稿</span>' if draft else "")
    # 12/18 Rick「照這樣做」：文章頁改成一般部落格的樣子。寬螢幕右邊放目錄，手機放在答案底下、點開才看。
    toc = p["toc"]
    toc_items = "".join(f'<li><a href="#{i}">{inline(t)}</a></li>' for i, t in toc)
    toc_m = (f'\n  <details class="toc-m"><summary>這篇在講（{len(toc)} 段）</summary><ol>{toc_items}</ol></details>\n'
             if len(toc) >= 2 else "")
    toc_side = (f'\n<aside class="toc" aria-label="這篇在講"><div class="tocbox"><p class="tochead">這篇在講</p><ol>{toc_items}</ol>'
                f'<a class="totop" href="#top">回到最上面</a></div></aside>' if len(toc) >= 2 else "")
    same_html = ""
    if same_cat and not story:   # 連載的其他回已經在上一回、下一回
        same_html = f'''
  <section class="samecat" aria-labelledby="same-h">
    <h2 id="same-h" class="h3like">同分類的文章</h2>
    <ul class="posts">
      ''' + "\n      ".join(
            f'<li><a class="post" href="../{q["slug"]}/"><span class="tag">{escape(q["category"])}</span>'
            + (' <span class="tag draft">草稿</span>' if q["status"] == "draft" else "")
            + f'<h3>{escape(q["title"])}</h3><span class="mins">約 {q["minutes"]} 分鐘讀完</span></a></li>'
            for q in same_cat) + "\n    </ul>\n  </section>"
    if story:
        top_box = (f'<div class="answer"><b>瑞爸連載小說</b><p>虛構故事，每週一回。'
                   f'{inline(p["answer"]) if p["answer"] else ""}</p></div>')
        author_html = f'''<section class="author" aria-label="作者">
    <img src="{prefix}logo-128.png?v=1" alt="" width="64" height="64">
    <div>
      <p class="aname">瑞爸｜按一下工作室</p>
      <p>《{escape(s["title"])}》是瑞爸寫的連載小說，故事和人物都是虛構的，每週一回。</p>
      <a class="textlink" href="../#{p["series"]}">看全部回數</a>
    </div>
  </section>'''
        book_html = f'''
  <section class="bookcard" aria-labelledby="book-h">
    <div class="cover" aria-hidden="true">{escape(s["title"])}</div>
    <div>
      <span class="tag">連載中</span>
      <h2 id="book-h" class="h3like">《{escape(s["title"])}》</h2>
      <p>{escape(s["about"])}</p>
    </div>
  </section>'''
        cta_html = ""
    else:
        top_box = (f'<div class="answer"><b>先說答案</b><p>{inline(p["answer"])}</p></div>'
                   if p["answer"] else "")
        author_html = f'''<section class="author" aria-label="作者">
    <img src="{prefix}logo-128.png?v=1" alt="" width="64" height="64">
    <div>
      <p class="aname">Rick｜按一下工作室</p>
      <p>我幫小店把報名、收款、對帳，做成自己打開就會用的工具。文章裡的每一步，我都先自己做過一次。</p>
      <a class="textlink" href="{prefix}">認識按一下工作室</a>
    </div>
  </section>'''
        book_html = f'''
  <section class="bookcard" aria-labelledby="book-h">
    <div class="cover" aria-hidden="true">{escape(s["title"])}</div>
    <div>
      <span class="tag">這篇出自</span>
      <h2 id="book-h" class="h3like">《{escape(s["title"])}》</h2>
      {buy}
      <a class="textlink" href="{prefix}books/">到書頁看這本書</a>
    </div>
  </section>
'''
        cta_html = f'''
  <div class="cta">
    <h2 class="h3like">沒空自己做？</h2>
    <p>{cta_text}{COST_NOTE}</p>
    <div class="row">
      <a class="btn go" href="{prefix}questionnaire/">填需求問卷</a>
      <a class="btn lite" href="{LINE_URL}"{EXT}>加 LINE 好友</a>
    </div>
    <a class="textlink" href="{prefix}services/#{svc_id}">看「{svc_name}」怎麼做</a>
  </div>'''
    nav_html = f'''
  <nav class="prevnext" aria-label="{"同一部連載的上一回、下一回" if story else "同系列的上一篇、下一篇"}">
    {pn(prev_p, "上一回" if story else "上一篇", "prev")}
    {pn(next_p, "下一回" if story else "下一篇", "next")}
  </nav>'''
    if p.get("ending") == "own":
        # 12/22 教學文 4 篇：內文最後已經有「站內也講過」（上一篇、下一篇、示範站）和「想做完整版？」
        # （書、私訊、建置費用那句），這裡不再重複放上一篇下一篇、同分類、書卡、相關示範和「沒空自己做？」
        same_html = book_html = demo_html = cta_html = ""
        if not essay:   # 心得系列內文沒有自己的上一篇下一篇，留著頁面的
            nav_html = ""
    copy_js = ("""
<script>
// 公式區塊的「複製公式」：程式沒跑時按鈕不出現，公式一樣可以自己選取複製
document.querySelectorAll('.code').forEach(box => {
  const btn = box.querySelector('.copy'), code = box.querySelector('code');
  btn.hidden = false;
  btn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(code.textContent); btn.textContent = '已複製'; }
    catch (e) {
      const r = document.createRange(); r.selectNodeContents(code);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      btn.textContent = '已選取，按複製';
    }
    setTimeout(() => { btn.textContent = '複製公式'; }, 2500);
  });
});
</script>""" if 'class="code"' in p["body_html"] else "")
    return f'''{head(p["title"] + "｜按一下工作室", p["summary"], url, prefix, "article", draft, og, ld, p["title"])}
<body>
{draftbar}{CHROME_TOP}

<main class="in artwrap" id="top">
<div class="art{" hastoc" if toc_side else ""}">
<div class="blk artmain">
  <p class="crumb"><a href="../">文章</a> › <a href="../#{p["series"]}">{series_name(s)}{"連載" if story else "系列"}</a></p>
  <p class="tags">{tags}</p>
  <h1>{escape(p["title"])}</h1>
  <p class="meta"><img class="ava" src="{prefix}logo-128.png?v=1" alt="" width="28" height="28">{"瑞爸" if story else "Rick"}｜按一下工作室<span class="dot">·</span>約 {p["minutes"]} 分鐘讀完<span class="dot">·</span>更新於 <time datetime="{p["updated"]}">{fmt_date(p["updated"])}</time></p>

  {top_box}
{toc_m}
  <article>
    {p["body_html"]}
  </article>

  {author_html}
{nav_html}
{same_html}{book_html}{demo_html}{cta_html}
</div>{toc_side}
</div>
</main>

{CHROME_FOOT}{copy_js}
</body>
</html>
'''


# ── 列表頁 ───────────────────────────────────────
# 1/2 Rick「書櫃的文章點過去要是書櫃？類似寫寫文字的書櫃這樣」→「書櫃太假了吧」：
# 文章頁用小G 畫的寫實書櫃照片（assets/blog/shelf，768×1279）。1/2 Rick「還是突兀」「書背的書也很突兀」→
# 書名是小G 直接畫在書背上的燙金字，分類是層板上的黃銅牌，「文章」是雕刻木牌，網頁上不再疊任何字。
# 一篇文章佔一本書（點書翻小卡）。新文章會佔同一層的下一本書，但那本書背還沒有字：
# build 會印出提醒，要請小G 把書名（文章欄位 spine，5 個字內）燙金畫上那本書，再換 shelf 圖、把 slug 加進 PAINTED。
SHELF_IMG = (768, 1279)
# 每層：(分類 key, 顯示名, 書的上緣 y, 下緣 y, 分類牌中心 y, [(左 x, 右 x)…]) 量自 shelf 圖
SHELVES = [
    ("signup", "報名", 75, 272, 287, [(32, 105), (108, 177), (180, 242), (246, 307), (310, 373), (377, 442)]),
    ("pay", "收款", 330, 526, 540, [(35, 105), (108, 167), (170, 242), (245, 298), (302, 357), (362, 420), (423, 479), (482, 540)]),
    ("dash", "儀表板", 578, 770, 786, [(35, 105), (110, 172), (178, 242), (246, 305), (309, 375)]),
    ("story", "小說", 822, 1020, 1036, [(37, 101), (105, 170), (173, 236), (238, 300), (303, 363), (367, 430)]),
    ("note", "心得", 1057, 1245, 1262, [(38, 104), (112, 175), (178, 241), (244, 305), (308, 364), (367, 428)]),
]


# 已經請小G 把書名畫在書背上的文章
PAINTED = {"google-form-registration", "auto-numbered-list", "payment-status-colors", "dashboard-one-page",
           "shuiqian-01", "ai-system-priority", "ai-system-backup", "ai-system-who-fixes"}


def spine_text(p):
    """書背上的短標題：有填 spine 就用；沒填就取標題開頭 5 個字。"""
    t = p.get("spine") or re.split(r"[？?：:，]", p["title"], maxsplit=1)[0].strip()
    return t[:5]


def pct(v, total):
    return f"{v / total * 100:.2f}%"


def list_page(posts, series):
    shown = [p for p in posts if p["status"] == "published" or SHOW_DRAFTS_IN_LIST]
    any_pub = any(p["status"] == "published" for p in posts)
    # 12/22 全站對名字：教學文還沒上線時，標題和說明不先寫「一篇教一件事」，有教學文才寫。
    has_story = any(series[p["series"]].get("kind") == "story" for p in shown)
    has_howto = any(series[p["series"]].get("kind") != "story" for p in shown)
    if has_howto:
        page_title = "報名、收款、對帳教學文章｜按一下工作室"
        desc = "報名、收款、對帳，一篇教一件事。步驟都是 Rick 自己做過的。"
        intro = "一篇教一件事。步驟都是 Rick 自己做過的。" + ("另有瑞爸寫的連載小說。" if has_story else "")
    else:
        page_title = "文章｜按一下工作室"
        intro = "報名、收款、對帳的教學文章之後會放在這裡。" + ("目前先看瑞爸寫的連載小說。" if has_story else "")
        desc = intro
    W, H = SHELF_IMG
    on_shelf = {k for k, *_ in SHELVES}
    left_out = [p["slug"] for p in shown if CAT_KEY[p["category"]] not in on_shelf]
    if left_out:
        raise BuildError("文章頁書櫃沒有這些文章的分類那一層：" + "、".join(left_out) + "（要請小G 在書櫃多畫一層）")
    shelves = []
    for k, name, y0, y1, py, slots in SHELVES:
        ps = sorted((p for p in shown if CAT_KEY[p["category"]] == k),
                    key=lambda p: (list(series).index(p["series"]), p["order"], p["date"]))
        if len(ps) > len(slots):
            raise BuildError(f"文章頁書櫃「{name}」這層只有 {len(slots)} 本書，現在有 {len(ps)} 篇（要請小G 畫更寬的書櫃）")
        books = []
        for p, (x0, x1) in zip(ps, slots):
            s_ = series[p["series"]]
            sname = series_name(s_) + ("連載小說" if s_.get("kind") == "story" else "系列")
            draft = "（草稿）" if p["status"] == "draft" else ""
            if p["slug"] not in PAINTED:
                print(f"提醒：{p['slug']} 放在書櫃「{name}」這層，書背還沒有字，要請小G 把「{spine_text(p)}」燙金畫上去")
            books.append(
                f'<li><a class="book" href="{p["slug"]}/" style="left:{pct(x0, W)};top:{pct(y0, H)};'
                f'width:{pct(x1 - x0, W)};height:{pct(y1 - y0, H)}"'
                f' data-t="{escape(p["title"])}" data-s="{escape(p["summary"])}" data-m="{p["minutes"]}"'
                f' data-r="{escape(sname)}{draft}">'
                f'<span class="sr">{escape(p["title"])}{draft}</span></a></li>')
        nl = "\n        "
        shelves.append(
            f'    <section class="shelf" aria-labelledby="sh-{k}">\n'
            f'      <h2 class="sr" id="sh-{k}">{name}</h2>\n'
            f'      <ul class="books">\n        {nl.join(books)}\n      </ul>\n'
            f'    </section>')
    if not shelves:
        shelves.append('    <p class="empty">文章還在寫。</p>')
    return f"""{head(page_title, desc, SITE + "blog/", "../", "website", not any_pub, SITE + "og.png?v=3")}
<body>
<script>document.documentElement.classList.add('js')</script>
{CHROME_TOP}

<main id="main">
<!-- 1/2 Rick「標題有點突兀」：頁名「文章」畫在書櫃上層的木牌上（小G 畫），網頁上的大標只留給讀螢幕的人 -->
<div class="in blk shelfpage">
  <h1 class="sr">文章</h1>
  <div class="case">
    <picture><source srcset="../assets/blog/shelf.webp?v=4" type="image/webp"><img class="case-img" src="../assets/blog/shelf.jpg?v=4" width="768" height="1279" alt="木頭書櫃，上層立著雕刻的「文章」木牌，每層層板有黃銅分類牌：報名、收款、儀表板、小說、心得，書背上燙金寫著文章的短標題" loading="eager" decoding="async" fetchpriority="high"></picture>
{chr(10).join(shelves)}
  </div>
  <p class="shelf-lead">{intro}</p>
  <p class="ai-note">照片為 AI 生成示意。</p>

  <!-- 12/24 Rick「拿掉」：網誌列表頁不放「沒空自己做？」，網誌只給內容（頁首按鈕和頁尾 LINE 是全站共用的，留著） -->
</div>
<div class="pullcard" id="pullcard" role="dialog" aria-labelledby="bc-t" hidden>
  <button type="button" class="bc-x" aria-label="關閉">×</button>
  <p class="bc-r" id="bc-r"></p>
  <h2 id="bc-t"></h2>
  <p class="bc-s" id="bc-s"></p>
  <p class="bc-m" id="bc-m"></p>
  <a class="btn lite bc-go" id="bc-go" href="#">打開這篇 ›</a>
</div>
</main>

{CHROME_FOOT}
<script>
{{
  // 點書：書抽出來，下面翻起小卡。再點同一本或按「打開這篇」才進文章。字一律用 textContent 放，不當 HTML。
  const card = document.getElementById('pullcard');
  const go = document.getElementById('bc-go');
  let open = null;
  function close() {{
    if (!open) return;
    open.classList.remove('out');
    card.hidden = true;
    const b = open; open = null; b.focus();
  }}
  function show(b) {{
    if (open) open.classList.remove('out');
    open = b;
    b.classList.add('out');
    document.getElementById('bc-r').textContent = b.dataset.r;
    document.getElementById('bc-t').textContent = b.dataset.t;
    document.getElementById('bc-s').textContent = b.dataset.s;
    document.getElementById('bc-m').textContent = '約 ' + b.dataset.m + ' 分鐘讀完';
    go.href = b.getAttribute('href');
    card.hidden = false;
    go.focus({{preventScroll: true}});
  }}
  document.addEventListener('click', e => {{
    const b = e.target.closest('.book');
    if (b) {{
      if (b === open) return;          // 已經抽出來的書再點一次：直接進文章
      e.preventDefault(); show(b); return;
    }}
    if (e.target.closest('.bc-x')) {{ close(); return; }}
    if (open && !e.target.closest('#pullcard')) close();
  }});
  document.addEventListener('keydown', e => {{ if (e.key === 'Escape') close(); }});
}}
</script>
</body>
</html>
"""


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


def update_books(posts, series):
    """書頁上 <!-- blog:series 英文短名 --> 和 <!-- /blog:series --> 之間，換成那個系列的文章清單。"""
    f = ROOT / "books" / "index.html"
    html = f.read_text(encoding="utf-8")

    def fill(m):
        sk, ind = m.group(2), m.group(1)
        ps = [p for p in posts if p["series"] == sk]
        # 12/21 設計審查：書頁只列已正式上線的文章；一篇都沒有時整段（標題和清單）不出現
        items = [f'<li><a href="../blog/{p["slug"]}/">{escape(p["title"])}</a></li>' for p in ps if p["status"] == "published"]
        block = ([f'<p class="series">這個系列的文章：</p>', '<ul class="serieslist">']
                 + [f"  {i}" for i in items] + ['</ul>']) if items else []
        return (f"{ind}<!-- blog:series {sk} -->\n"
                + "".join(f"{ind}{i}\n" for i in block) + f"{ind}<!-- /blog:series -->")
    new = re.sub(r"([ \t]*)<!-- blog:series ([a-z0-9-]+) -->.*?[ \t]*<!-- /blog:series -->", fill, html, flags=re.S)
    if new != html:
        f.write_text(new, encoding="utf-8")
    return new != html


def update_home(posts):
    """首頁「想自己做」那段 <!-- blog:latest --> 和 <!-- /blog:latest --> 之間，放最新 3 篇正式文章。
    12/18 Rick 定：還沒有正式文章時整排不出現，第 1 篇正式上線才出現。草稿不放。"""
    f = ROOT / "index.html"
    html = f.read_text(encoding="utf-8")
    pub = sorted((p for p in posts if p["status"] == "published"),
                 key=lambda p: (p["date"], p["updated"]), reverse=True)[:3]
    inner = ""
    if pub:
        cards = "\n      ".join(
            f'<li><a class="lpost" href="blog/{p["slug"]}/"><span class="tag">{escape(p["category"])}</span>'
            f'<b>{escape(p["title"])}</b><span class="mins">約 {p["minutes"]} 分鐘讀完</span></a></li>' for p in pub)
        inner = (f'\n  <div class="latest">\n    <h3>最新文章</h3>\n    <ul class="lposts">\n      {cards}\n    </ul>\n  </div>\n  ')
    new = re.sub(r"<!-- blog:latest -->.*?<!-- /blog:latest -->",
                 lambda m: f"<!-- blog:latest -->{inner}<!-- /blog:latest -->", html, count=1, flags=re.S)
    if "<!-- blog:latest -->" not in html:
        return False   # 12/21 首頁拿掉「想自己做」區塊（設計審查）：沒有標記就不放最新文章
    if new != html:
        f.write_text(new, encoding="utf-8")
    return new != html


def main():
    series = json.loads((ROOT / "_content" / "series.json").read_text(encoding="utf-8"))
    series.pop("_說明", None)
    posts, hidden = [], []
    for f in sorted(SRC.glob("*.md")):
        if f.name.startswith("_") or f.name == "README.md":
            continue
        meta, body = parse_front(f.read_text(encoding="utf-8"), f.name)
        if meta["status"] == "writing":
            hidden.append(meta["slug"]); continue
        if meta["series"] not in series:
            raise BuildError(f"{f.name}：series 要是 _content/series.json 裡有的（{'、'.join(series)}）")
        story = series[meta["series"]].get("kind") == "story"
        meta.setdefault("ending", "")
        if meta["ending"] not in ("", "own"):
            raise BuildError(f"{f.name}：ending 只能空著或寫 own")
        # 12/22 教學文 4 篇：結尾自己寫好（書、私訊、建置費用那句）的文章，可以不放「先說答案」
        if not story and not meta.get("answer") and meta["ending"] != "own":
            raise BuildError(f"{f.name}：少了 answer")
        if story != (meta["category"] == STORY_CAT):
            raise BuildError(f"{f.name}：連載小說的系列分類要寫「{STORY_CAT}」，其他文章不能用這個分類")
        meta.setdefault("answer", "")
        meta.setdefault("demo", ""); meta.setdefault("og_image", "")
        meta["body_html"], meta["toc"] = render_body(body, meta["slug"])
        meta["minutes"] = read_minutes(meta["answer"] + body)
        meta["demo_info"] = demo_info(meta["demo"])
        posts.append(meta)
    slugs = [p["slug"] for p in posts]
    if len(set(slugs)) != len(slugs):
        raise BuildError("有兩篇 slug 一樣")
    # 系列裡第幾篇：同號或沒填的，照日期再照網址名稱排
    posts.sort(key=lambda p: (p["order"], p["date"], p["slug"]))
    for sk in series:
        for i, p in enumerate(q for q in posts if q["series"] == sk):
            p["order"] = i + 1

    written = []
    for p in posts:
        sib = sorted((q for q in posts if q["series"] == p["series"]
                      and (q["status"] == "published" or p["status"] == "draft")), key=lambda q: q["order"])
        if p not in sib:
            sib.append(p)
        # 同分類的文章：看得到的規則和上一篇下一篇一樣（正式文章只連正式文章，草稿頁才連草稿），最多 3 篇，新的先
        same = sorted((q for q in posts if q is not p and q["category"] == p["category"]
                       and (q["status"] == "published" or p["status"] == "draft")),
                      key=lambda q: (q["updated"], q["date"]), reverse=True)[:3]
        out = ROOT / "blog" / p["slug"] / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(article_page(p, series, sib, same), encoding="utf-8")
        written.append(out.relative_to(ROOT).as_posix())
    (ROOT / "blog" / "index.html").write_text(list_page(posts, series), encoding="utf-8")
    written.append("blog/index.html")
    for rel in written:
        if not site_chrome.apply(rel, "blog", "full"):
            raise BuildError(f"{rel} 寫導覽頁尾失敗")
    # 改回「寫作中」的文章：拿掉這支程式產生的網頁（截圖留著）
    for sl in hidden:
        f = ROOT / "blog" / sl / "index.html"
        if f.is_file() and GEN_MARK in f.read_text(encoding="utf-8"):
            f.unlink(); print(f"寫作中，拿掉網頁：blog/{sl}/")
    # 改過 slug 或拿掉的文章，舊網頁還在：只提醒，不自動刪（舊網址要不要留，請 Rick 決定）
    for f in sorted((ROOT / "blog").glob("*/index.html")):
        if not f.parent.name.startswith("_") and f.parent.name not in slugs + hidden:
            print(f"提醒：blog/{f.parent.name}/ 沒有對應的 .md，網頁還在，要不要留請決定")
    if update_books(posts, series):
        written.append("books/index.html")
    if update_home(posts):
        written.append("index.html")
    seo_meta.main()   # 12/21 首頁、服務頁、書頁、文章列表的結構化資料和分享欄位
    urls = build_sitemap(posts)
    print("文章：" + "、".join(f"{p['slug']}（{'草稿' if p['status'] == 'draft' else '上線'}）" for p in posts)
          + "".join(f"、{h}（寫作中，不上網）" for h in hidden))
    print("產生：" + "、".join(written))
    print("sitemap：" + "、".join(urls))


if __name__ == "__main__":
    try:
        main()
    except BuildError as e:
        print("沒有產生，請先修正：", e)
        sys.exit(1)
