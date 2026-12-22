#!/usr/bin/env python3
"""把全站共用的導覽列和頁尾寫進每一頁。

用法（在儲存庫根目錄）：python3 _tools/site_chrome.py
每一頁裡 <!-- site:nav --> … <!-- /site:nav --> 和 <!-- site:foot --> … <!-- /site:foot --> 之間的內容
會整段換掉，標記以外的東西不動。底線開頭的資料夾不會發布到網站上。

要換右上主要按鈕的字或連到哪裡，只改下面 CTA 兩行；要加減選單項目，改 MENU。

12/22 英文版：英文頁放在 en/ 底下，跟中文頁一一對應（PAIRS）。英文的選單、按鈕、頁尾文字在 EN 那一段。
每一頁導覽列有語言切換，連到同一頁的另一種語言；沒有英文版的中文頁（文章、書、會員）連到英文首頁。
成對的頁會在 <head> 的 <!-- site:alt --> 標記之間寫上 hreflang，讓搜尋引擎知道這兩頁是同一頁的中英文版。
中文頁改了字，英文頁要跟著改：跑 python3 _tools/en_sync.py 會列出哪幾頁的中文在上次對過之後改過。
"""
import pathlib, re, sys
from html import escape

ROOT = pathlib.Path(__file__).resolve().parent.parent

# ── 設定 ─────────────────────────────────────────
# 12/18 Rick 第 8 題選 A：右上主要按鈕定「先說說你的需求」（連問卷）。
CTA = {"label": "先說說你的需求", "path": "questionnaire/", "key": "questionnaire"}
# (key, 顯示文字, 相對網站根目錄的路徑)
MENU = [
    ("home", "首頁", ""),   # 12/18 頁首改成一般網站的樣子：選單有首頁
    ("services", "服務", "services/"),   # 12/18 第 2 步：服務頁上線
    ("demo", "作品", "demo/"),   # 12/18 文字改寫：作品示範→作品
    ("blog", "文章", "blog/"),
    ("books", "書", "books/"),
    ("about", "關於", "about/"),   # 12/21 健檢第 7 點：關於頁
]
DM_URL = "https://reurl.cc/V763yy"         # 私訊
LINE_URL = "https://lin.ee/9hOlnh2"        # 加 LINE 好友
PORTALY_URL = "https://portaly.cc/h2healthy"
TAGLINE = "今晚，早點收工。"                # 頁首站名底下那行小字（寬螢幕才出現）
COST_NOTE = "建置費用不含 AI 軟體訂閱、Google 雲端空間等使用費。"

# (檔案, 這頁屬於哪一區, 版型)  版型 focus＝問卷：導覽只留 logo 和回首頁，少一點分心
PAGES = [
    ("index.html", "home", "full"),
    ("services/index.html", "services", "full"),
    ("demo/index.html", "demo", "full"),
    ("blog/index.html", "blog", "full"),
    ("books/index.html", "books", "full"),
    ("about/index.html", "about", "full"),   # 12/21 關於頁
    ("questionnaire/index.html", "questionnaire", "focus"),
    ("privacy/index.html", "privacy", "full"),   # 12/18 隱私權政策頁
    ("member/index.html", "member", "full"),     # 12/18 會員專區（GAS 版會員系統第 1 階段）
    ("404.html", "404", "full"),                 # 12/21 找不到網頁：網址可能在任何一層，連結用完整路徑（ABS_PREFIX）
]
# ── 英文版（12/22）─────────────────────────────
SITE = "https://aihong-lab.github.io/click-studio/"
EN_DIR = "en/"
EN = {
    "name": "Click Studio",
    "tagline": "Wrap up early tonight.",
    # 右上主要按鈕：寬螢幕用完整那句，窄一點用短的（英文比中文長，放不下）
    "cta": "Tell me what you need", "cta_short": "Get in touch",
    # 英文導覽只放有英文版的頁；文章和書是中文，放在頁尾「In Chinese」
    "menu": [("home", "Home", ""), ("services", "Services", "services/"),
             ("demo", "Work", "demo/"), ("about", "About", "about/")],
    "zh_only": [("Articles", "blog/"), ("Books", "books/")],
    "foot_about": "Wrap up early tonight. Sign-ups, payments and reconciliation, pulled into one sheet for you.",
    "cost_note": "Setup fees do not include AI software subscriptions, Google cloud storage or other usage fees.",
}
# 中文頁 → 英文頁。左邊沒列到的中文頁沒有英文版，語言按鈕連到英文首頁。
PAIRS = {
    "index.html": "en/index.html",
    "services/index.html": "en/services/index.html",
    "demo/index.html": "en/demo/index.html",
    "about/index.html": "en/about/index.html",
    "questionnaire/index.html": "en/questionnaire/index.html",
    "privacy/index.html": "en/privacy/index.html",
}
PAIRS_BACK = {v: k for k, v in PAIRS.items()}
EN_PAGES = [
    ("en/index.html", "home", "full"),
    ("en/services/index.html", "services", "full"),
    ("en/demo/index.html", "demo", "full"),
    ("en/about/index.html", "about", "full"),
    ("en/questionnaire/index.html", "questionnaire", "focus"),
    ("en/privacy/index.html", "privacy", "full"),
]
# 這些頁的連結不能用相對路徑（GitHub Pages 會在任何一層網址顯示 404.html）
ABS_PREFIX = {"404.html": "/click-studio/"}
# 每篇文章 blog/英文短名/index.html 由 _tools/build_blog.py 產生，這裡自動找，不用一篇一篇加。
# ─────────────────────────────────────────────

def all_pages():
    pages = list(PAGES)
    for f in sorted((ROOT / "blog").glob("*/index.html")):
        if not f.parent.name.startswith("_"):
            pages.append((f.relative_to(ROOT).as_posix(), "blog", "full"))
    pages += [p for p in EN_PAGES if (ROOT / p[0]).is_file()]
    return pages


def is_en(rel):
    return rel.startswith(EN_DIR)


def other_lang(rel):
    """同一頁另一種語言的檔案；沒有對應頁就回那個語言的首頁。"""
    if is_en(rel):
        return PAIRS_BACK.get(rel, "index.html")
    return PAIRS.get(rel, "en/index.html")


def as_dir(rel):
    """index.html 結尾的檔名換成資料夾網址（相對網站根目錄）。"""
    return rel[:-len("index.html")] if rel.endswith("index.html") else rel

def href(prefix, path, section):
    if not path:
        return prefix or "./"
    if path.startswith("#"):
        return path if section == "home" else (prefix or "./") + path
    return prefix + path


def lang_link(prefix, rel, cls=""):
    """語言切換的連結：連到同一頁的另一種語言。prefix 是這一頁回到網站根目錄的路徑。"""
    target = prefix + as_dir(other_lang(rel))
    c = f' class="{cls}"' if cls else ""
    if is_en(rel):
        return f'<a{c} href="{escape(target or "./")}" lang="zh-Hant" hreflang="zh-Hant">中文</a>'
    return f'<a{c} href="{escape(target)}" lang="en" hreflang="en">English</a>'


def nav_html(prefix, section, layout, rel="index.html"):
    en = is_en(rel)
    base = prefix + (EN_DIR if en else "")          # 這個語言的首頁
    home = base or "./"
    name, tagline = (EN["name"], EN["tagline"]) if en else ("按一下工作室", TAGLINE)
    menu = EN["menu"] if en else MENU
    t_menu, t_back, t_main = ("Menu", "Home", "Main menu") if en else ("選單", "回首頁", "主選單")
    logo = (f'<a class="sb-logo" href="{home}"><img src="{prefix}logo-128.png?v=1" alt="" width="44" height="44">'
            f'<span class="sb-name"><b>{escape(name)}</b><small>{escape(tagline)}</small></span></a>')
    if layout == "focus":
        right = f'<a class="sb-back" href="{home}">{t_back}</a>\n    {lang_link(prefix, rel, "sb-lang sb-lang-on")}'
    else:
        items = []
        for key, label, path in menu:
            cur = ' aria-current="page"' if key == section else ""
            items.append(f'<li><a href="{escape(href(base, path, section))}"{cur}>{escape(label)}</a></li>')
        cta_cur = ' aria-current="page"' if CTA["key"] == section else ""
        if en:
            label = (f'<span class="sb-cta-l">{escape(EN["cta"])}</span>'
                     f'<span class="sb-cta-s">{escape(EN["cta_short"])}</span>')
        else:
            label = escape(CTA["label"])
        cta = f'<a class="sb-cta" href="{escape(base + CTA["path"])}"{cta_cur}>{label}</a>'
        links = "\n      ".join(items)
        panel = items + [f'<li class="sb-plang">{lang_link(prefix, rel)}</li>']
        right = (f'<ul class="sb-links">\n      {links}\n    </ul>\n    {lang_link(prefix, rel, "sb-lang")}\n    {cta}\n'
                 f'    <details class="sb-menu"><summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span class="sb-mtext">{t_menu}</span></summary>\n'
                 f'      <div class="sb-panel"><ul>\n        ' + "\n        ".join(panel) + '\n      </ul></div>\n    </details>')
    return (f'<!-- site:nav -->\n<header class="sitebar"><nav class="sb-in" aria-label="{t_main}">\n  {logo}\n'
            f'  <div class="sb-right">\n    {right}\n  </div>\n</nav></header>\n'
            + ('' if layout == "focus" else
               "<script>document.querySelectorAll('.sb-panel a').forEach(function(a){a.addEventListener('click',function(){a.closest('details').open=false})})</script>\n")
            + '<!-- /site:nav -->')


def foot_html(prefix, section, rel="index.html"):
    ext = ' target="_blank" rel="noopener"'
    if is_en(rel):
        base = prefix + EN_DIR
        look = "\n          ".join(
            f'<li><a href="{escape(href(base, p, section))}">{escape(l)}</a></li>' for _, l, p in EN["menu"])
        zh_only = "\n          ".join(
            f'<li><a href="{escape(prefix + p)}" hreflang="zh-Hant">{escape(l)}</a></li>' for l, p in EN["zh_only"])
        return f'''<!-- site:foot -->
<footer class="sitefoot"><div class="sf-in">
  <div class="sf-cols sf-c4">
    <div class="sf-about"><h2>{EN["name"]}</h2><p>{escape(EN["foot_about"])}</p></div>
    <div><h2>Browse</h2><ul>
          {look}
        </ul></div>
    <div><h2>Contact</h2><ul>
          <li><a href="{escape(base + CTA["path"])}">{escape(EN["cta"])}</a></li>
          <li><a href="{LINE_URL}"{ext}>Add me on LINE</a></li>
        </ul></div>
    <div><h2>In Chinese</h2><ul>
          {zh_only}
        </ul></div>
  </div>
  <div class="sf-note"><p class="sf-brand">{EN["name"]} <span lang="zh-Hant">按一下工作室</span>｜Rick</p><p>{EN["cost_note"]}</p><p class="sf-links"><a href="{escape(base + "privacy/")}">Privacy Policy</a>{lang_link(prefix, rel)}</p></div>
</div></footer>
<!-- /site:foot -->'''
    look = "\n          ".join(
        f'<li><a href="{escape(href(prefix, p, section))}">{escape(l)}</a></li>' for _, l, p in MENU)
    return f'''<!-- site:foot -->
<footer class="sitefoot"><div class="sf-in">
  <div class="sf-cols">
    <div class="sf-about"><h2>按一下工作室</h2><p>今晚，早點收工。報名、收款、對帳，我幫你接成一張表。</p></div>
    <div><h2>逛逛</h2><ul>
          {look}
        </ul></div>
    <div><h2>找我</h2><ul>
          <li><a href="{escape(prefix + CTA["path"])}">{escape(CTA["label"])}</a></li>
          <li><a href="{LINE_URL}"{ext}>加 LINE 好友</a></li>
        </ul></div>
  </div>
  <div class="sf-note"><p class="sf-brand">按一下工作室｜Rick</p><p>{COST_NOTE}</p><p class="sf-links"><a href="{escape(prefix + "privacy/")}">隱私權政策</a>{lang_link(prefix, rel)}</p></div>
</div></footer>
<!-- /site:foot -->'''


def alt_html(rel):
    """成對的頁：hreflang，告訴搜尋引擎這兩頁是同一頁的中文版和英文版。x-default 指中文頁。"""
    zh = PAIRS_BACK.get(rel, rel)
    if zh not in PAIRS:
        return None
    zh_url, en_url = SITE + as_dir(zh), SITE + as_dir(PAIRS[zh])
    return (f'<!-- site:alt -->\n<link rel="alternate" hreflang="zh-Hant" href="{zh_url}">\n'
            f'<link rel="alternate" hreflang="en" href="{en_url}">\n'
            f'<link rel="alternate" hreflang="x-default" href="{zh_url}">\n<!-- /site:alt -->')


def put_alt(s, rel):
    """把 hreflang 寫進 <head>。設了不給搜尋收錄的頁（問卷）不寫；英文頁還沒做好之前也不寫。"""
    block = alt_html(rel)
    pat = re.compile(r"<!-- site:alt -->.*?<!-- /site:alt -->\n?", re.S)
    zh = PAIRS_BACK.get(rel, rel)
    ready = block and (ROOT / zh).is_file() and (ROOT / PAIRS[zh]).is_file()
    if not ready or re.search(r'<meta name="robots" content="[^"]*noindex', s):
        return pat.sub("", s, count=1)
    if pat.search(s):
        return pat.sub(lambda m: block + "\n", s, count=1)
    m = re.search(r'<link rel="canonical" href="[^"]*">\n', s)
    if not m:
        return s
    return s[:m.end()] + block + "\n" + s[m.end():]


def apply(rel, section, layout):
    """把導覽和頁尾寫進一頁；缺標記就回傳 False。"""
    f = ROOT / rel
    prefix = ABS_PREFIX.get(rel, "../" * rel.count("/"))
    s = f.read_text(encoding="utf-8")
    ok = True
    for tag, new in (("nav", nav_html(prefix, section, layout, rel)), ("foot", foot_html(prefix, section, rel))):
        pat = re.compile(r"<!-- site:%s -->.*?<!-- /site:%s -->" % (tag, tag), re.S)
        if not pat.search(s):
            print(f"缺少標記 site:{tag}：{rel}"); ok = False; continue
        s = pat.sub(lambda m: new, s, count=1)
    s = put_alt(s, rel)
    f.write_text(s, encoding="utf-8")
    return ok


def main():
    bad = 0
    for rel, section, layout in all_pages():
        if apply(rel, section, layout):
            print("更新", rel)
        else:
            bad += 1
    return bad


if __name__ == "__main__":
    sys.exit(1 if main() else 0)
