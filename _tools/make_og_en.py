# 產生英文版分享預覽圖 og-en.png：python3 _tools/make_og_en.py og.png og-en.png 字型資料夾
# 左邊沿用中文版 og.png 的 logo 圓，右邊換成英文店名、slogan、副標。
# 字型資料夾要有 Inter-Bold.otf、Inter-Medium.otf（Inter 是開放授權字型）。
from PIL import Image, ImageDraw, ImageFont
import sys
src = Image.open(sys.argv[1]).convert('RGB')
W, H = 1200, 630
bg = src.getpixel((20, 20))
im = Image.new('RGB', (W, H), bg)
im.paste(src.crop((0, 0, 520, H)), (0, 0))          # logo 圓在左邊 96～476
d = ImageDraw.Draw(im)
font = sys.argv[3]
f_name = ImageFont.truetype(font + '/Inter-Bold.otf', 40)
f_big = ImageFont.truetype(font + '/Inter-Bold.otf', 84)
f_sub = ImageFont.truetype(font + '/Inter-Medium.otf', 30)
x = 540
ink = (31, 27, 22); sub = (94, 85, 74); acc = (12, 111, 114)
d.text((x, 150), 'Click Studio', font=f_name, fill=acc)
d.text((x, 214), 'Wrap up', font=f_big, fill=ink)
d.text((x, 314), 'early tonight.', font=f_big, fill=ink)
d.text((x, 440), 'Sign-ups, payments and reconciliation,', font=f_sub, fill=sub)
d.text((x, 482), 'in one sheet you can read.', font=f_sub, fill=sub)
for t, f in (('early tonight.', f_big), ('Sign-ups, payments and reconciliation,', f_sub)):
    assert x + d.textlength(t, font=f) <= W - 40, (t, d.textlength(t, font=f))
im.save(sys.argv[2], optimize=True)
