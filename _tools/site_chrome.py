#!/usr/bin/env python3
"""把全站共用的導覽列和頁尾寫進每一頁。

用法（在儲存庫根目錄）：python3 _tools/site_chrome.py
每一頁裡 <!-- site:nav --> … <!-- /site:nav --> 和 <!-- site:foot --> … <!-- /site:foot --> 之間的內容
會整段換掉，標記以外的東西不動。底線開頭的資料夾不會發布到網站上。

要換右上主要按鈕的字或連到哪裡，只改下面 CTA 兩行；要加減選單項目，改 MENU。
"""
import pathlib, re, sys
from html import escape

ROOT = pathlib.Path(__file__).resolve().parent.parent

# ── 設定 ─────────────────────────────────────────
# 12/18 Rick 第 8 題選 A：右上主要按鈕定「先說說你的需求」（連問卷）。
CTA = {"label": "填需求問卷", "path": "questionnaire/", "key": "questionnaire"}   # 12/25 Rick「程式加通知、全改」：改「填需求問卷」，跟「加 LINE，說說你的教室」分開
# (key, 顯示文字, 相對網站根目錄的路徑)
MENU = [
    ("home", "首頁", ""),   # 12/18 頁首改成一般網站的樣子：選單有首頁
    ("services", "服務", "services/"),   # 12/18 第 2 步：服務頁上線
    ("demo", "示範站", "demo/"),   # 12/22 全站對名字：這一頁放的都是虛構示範，選單、標題、內文都叫示範站
    ("blog", "文章", "blog/"),   # 12/22 Rick「放回上面選單」「加進去」：「文章」回到上面選單（頁尾也有）
    ("books", "書", "books/"),
    ("about", "關於", "about/"),   # 12/21 健檢第 7 點：關於頁
]
FOOT_MENU = MENU   # 頁尾「逛逛」和上面選單同一組，「文章」兩邊都有
DM_URL = "https://reurl.cc/V763yy"         # 私訊
LINE_URL = "https://lin.ee/ndS5dzW"        # 加 LINE 好友
PORTALY_URL = "https://portaly.cc/h2healthy"
TAGLINE = "今晚，早點收工。"                # 頁首站名底下那行小字（寬螢幕才出現）
COST_NOTE = "建置費用不含 AI 軟體訂閱、Google 雲端空間、LINE 官方帳號等使用費。"

# (檔案, 這頁屬於哪一區, 版型)  版型 focus＝問卷：導覽只留 logo 和回首頁，少一點分心
PAGES = [
    ("index.html", "home", "full"),
    ("intro/index.html", "intro", "full"),   # 2027-01-01 首頁改辦公桌導覽頁，原首頁的說明內容搬到這裡（公佈欄連過來）
    ("services/index.html", "services", "full"),
    ("demo/index.html", "demo", "full"),
    ("blog/index.html", "blog", "full"),
    ("books/index.html", "books", "full"),
    ("about/index.html", "about", "full"),   # 12/21 關於頁
    ("checklist/index.html", "checklist", "full"),   # 12/23 交件前檢查頁：不放選單，從服務頁、關於頁的四步連過來
    ("quiz/index.html", "quiz", "full"),   # 12/28 報名收款流程自評 8 題：不放選單，入口等 Rick 定
    ("questionnaire/index.html", "questionnaire", "focus"),
    ("privacy/index.html", "privacy", "full"),   # 12/18 隱私權政策頁
    ("member/index.html", "member", "full"),     # 12/18 會員專區（GAS 版會員系統第 1 階段）
    ("404.html", "404", "full"),                 # 12/21 找不到網頁：網址可能在任何一層，連結用完整路徑（ABS_PREFIX）
]
# 2027-01-01 Rick「交出去改」（網站優化建議 A3）：首頁第一個畫面只留「加 LINE」一個主按鈕，
# 所以首頁頁首不放右上「填需求問卷」；問卷還在頁尾「找我」。其他頁照舊。
NO_CTA = {"home"}
# 這些頁的連結不能用相對路徑（GitHub Pages 會在任何一層網址顯示 404.html）
ABS_PREFIX = {"404.html": "/click-studio/"}
# 每篇文章 blog/英文短名/index.html 由 _tools/build_blog.py 產生，這裡自動找，不用一篇一篇加。
# ─────────────────────────────────────────────

def all_pages():
    pages = list(PAGES)
    for f in sorted((ROOT / "blog").glob("*/index.html")):
        if not f.parent.name.startswith("_"):
            pages.append((f.relative_to(ROOT).as_posix(), "blog", "full"))
    return pages

def href(prefix, path, section):
    if not path:
        return prefix or "./"
    if path.startswith("#"):
        return path if section == "home" else (prefix or "./") + path
    return prefix + path

def nav_html(prefix, section, layout, main_id=None):
    home = prefix or "./"
    # 2027-01-01 網站優化建議 A4：鍵盤使用者按 Tab 第一個就是「跳到主要內容」，平常看不到
    skip = f'<a class="sb-skip" href="#{escape(main_id)}">跳到主要內容</a>\n' if main_id else ""
    logo = (f'<a class="sb-logo" href="{home}"><img src="{prefix}logo-128.png?v=1" alt="" width="44" height="44">'
            f'<span class="sb-name"><b>按一下工作室</b><small>{escape(TAGLINE)}</small></span></a>')
    if layout == "focus":
        right = f'<a class="sb-back" href="{home}">回首頁</a>'
    else:
        items = []
        for key, label, path in MENU:
            cur = ' aria-current="page"' if key == section else ""
            items.append(f'<li><a href="{escape(href(prefix, path, section))}"{cur}>{escape(label)}</a></li>')
        cta_cur = ' aria-current="page"' if CTA["key"] == section else ""
        cta = f'<a class="sb-cta" href="{escape(prefix + CTA["path"])}"{cta_cur}>{escape(CTA["label"])}</a>'
        panel_items = list(items)
        if section in NO_CTA:
            cta = ""
            # 卡皮、小G 1/1 審稿都建議：頁首拿掉問卷按鈕後，手機選單裡放一個「填需求問卷」文字連結
            panel_items.append(f'<li><a href="{escape(prefix + CTA["path"])}">{escape(CTA["label"])}</a></li>')
        links = "\n      ".join(items)
        right = (f'<ul class="sb-links">\n      {links}\n    </ul>\n' + (f'    {cta}\n' if cta else "") +
                 f'    <details class="sb-menu"><summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span class="sb-mtext">選單</span></summary>\n'
                 f'      <div class="sb-panel"><ul>\n        ' + "\n        ".join(panel_items) + '\n      </ul></div>\n    </details>')
    return (f'<!-- site:nav -->\n{skip}<header class="sitebar"><nav class="sb-in" aria-label="主選單">\n  {logo}\n'
            f'  <div class="sb-right">\n    {right}\n  </div>\n</nav></header>\n'
            + ('' if layout == "focus" else
               "<script>document.querySelectorAll('.sb-panel a').forEach(function(a){a.addEventListener('click',function(){a.closest('details').open=false})})</script>\n")
            + '<!-- /site:nav -->')

def foot_html(prefix, section):
    look = "\n          ".join(
        f'<li><a href="{escape(href(prefix, p, section))}">{escape(l)}</a></li>' for _, l, p in FOOT_MENU)
    ext = ' target="_blank" rel="noopener"'
    return f'''<!-- site:foot -->
<footer class="sitefoot"><div class="sf-in">
  <div class="sf-cols">
    <div class="sf-about"><h2>按一下工作室</h2><p>今晚，早點收工。報名、收款、對帳，接成一張你看得懂的表。</p></div>
    <div><h2>逛逛</h2><ul>
          {look}
        </ul></div>
    <div><h2>找我</h2><ul>
          <li><a href="{escape(prefix + CTA["path"])}">{escape(CTA["label"])}</a></li>
          <li><a href="{LINE_URL}"{ext}>加 LINE 好友</a></li>
        </ul></div>
  </div>
  <div class="sf-note"><p class="sf-brand">按一下工作室｜Rick</p><p>{COST_NOTE}</p><p><a href="{escape(prefix + "privacy/")}">隱私權政策</a></p></div>
</div></footer>
<!-- /site:foot -->'''

def apply(rel, section, layout):
    """把導覽和頁尾寫進一頁；缺標記就回傳 False。"""
    f = ROOT / rel
    prefix = ABS_PREFIX.get(rel, "../" * rel.count("/"))
    s = f.read_text(encoding="utf-8")
    ok = True
    m = re.search(r'<main\b[^>]*\sid="([^"]+)"', s)
    for tag, new in (("nav", nav_html(prefix, section, layout, m.group(1) if m else None)), ("foot", foot_html(prefix, section))):
        pat = re.compile(r"<!-- site:%s -->.*?<!-- /site:%s -->" % (tag, tag), re.S)
        if not pat.search(s):
            print(f"缺少標記 site:{tag}：{rel}"); ok = False; continue
        s = pat.sub(lambda m: new, s, count=1)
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
