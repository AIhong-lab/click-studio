#!/usr/bin/env python3
"""中文頁改了字，英文頁有沒有跟上？

用法（在儲存庫根目錄）：
  python3 _tools/en_sync.py            列出哪幾頁的中文內容，在上次對過英文之後改過
  python3 _tools/en_sync.py --mark     英文頁都照中文改好之後跑這個，把現在的中文記成「已對過」

做法：把每個中文頁 <main> 裡的文字（問卷頁取 <body>）算一個指紋，存在 _tools/en_sources.json。
導覽列和頁尾不算，那兩塊由 site_chrome.py 一起產生，改 site_chrome.py 上面的設定就會兩種語言一起換。
這支程式只提醒，不會自己翻譯，也不會改任何網頁。
"""
import hashlib, json, pathlib, re, sys
from html import unescape

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import site_chrome  # noqa: E402

ROOT = site_chrome.ROOT
STORE = ROOT / "_tools" / "en_sources.json"


def fingerprint(rel):
    html = (ROOT / rel).read_text(encoding="utf-8")
    for tag in ("nav", "foot", "ld", "alt"):
        html = re.sub(r"<!-- site:%s -->.*?<!-- /site:%s -->" % (tag, tag), "", html, flags=re.S)
    m = re.search(r"<main.*?</main>", html, re.S) if rel != "questionnaire/index.html" else re.search(r"<body.*?</body>", html, re.S)
    body = m.group(0) if m else html
    body = re.sub(r"<style.*?</style>", "", body, flags=re.S)
    text = re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", body))).strip()
    head = " ".join(re.findall(r'<title>(.*?)</title>|<meta name="description" content="([^"]*)"', html)[i][j]
                    for i in range(2) for j in range(2)
                    if i < len(re.findall(r'<title>(.*?)</title>|<meta name="description" content="([^"]*)"', html)))
    return hashlib.sha256((head + "\n" + text).encode("utf-8")).hexdigest()[:16]


def main():
    now = {zh: fingerprint(zh) for zh in site_chrome.PAIRS}
    if "--mark" in sys.argv:
        STORE.write_text(json.dumps(now, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print("已記下現在的中文內容：" + "、".join(now))
        return 0
    old = json.loads(STORE.read_text(encoding="utf-8")) if STORE.is_file() else {}
    changed = [zh for zh in now if old.get(zh) != now[zh]]
    if not changed:
        print("英文頁都跟上了：中文頁在上次對過之後沒有改字。")
        return 0
    print("這幾頁的中文改過，英文頁要跟著看一次：")
    for zh in changed:
        print(f"  {zh}  →  {site_chrome.PAIRS[zh]}")
    print("英文改好之後跑：python3 _tools/en_sync.py --mark")
    return 1


if __name__ == "__main__":
    sys.exit(main())
