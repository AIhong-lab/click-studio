# 產生分享預覽圖 og.png：python3 _tools/make_og.py 舊og.png 新og.png 字型資料夾
# 12/19 主 slogan「今晚，早點收工。」：左邊 logo 圓、右邊店名＋slogan＋副標。
from PIL import Image, ImageDraw, ImageFont
import sys
src=Image.open(sys.argv[1]).convert('RGB')
W,H=1200,630
bg=src.getpixel((20,20))
im=Image.new('RGB',(W,H),bg)
# crop logo circle (center 600,315 r 222) with mask
r=224; box=(600-r,315-r,600+r,315+r)
logo=src.crop(box)
mask=Image.new('L',logo.size,0); ImageDraw.Draw(mask).ellipse((2,2,2*r-2,2*r-2),fill=255)
size=380; logo=logo.resize((size,size),Image.LANCZOS); mask=mask.resize((size,size),Image.LANCZOS)
im.paste(logo,(96,(H-size)//2),mask)
d=ImageDraw.Draw(im)
font=sys.argv[3]  # 字型資料夾：要有 NotoSansTC-500.ttf、-700.ttf
f_name=ImageFont.truetype(font+'/NotoSansTC-700.ttf',44)
f_big=ImageFont.truetype(font+'/NotoSansTC-700.ttf',88)
f_sub=ImageFont.truetype(font+'/NotoSansTC-500.ttf',34)
x=540
ink=(31,27,22); sub=(94,85,74); acc=(12,111,114)
d.text((x,160),'按一下工作室',font=f_name,fill=acc)
d.text((x,228),'今晚，',font=f_big,fill=ink)
d.text((x,338),'早點收工。',font=f_big,fill=ink)
d.text((x,468),'報名、收款、對帳，接成一張表。',font=f_sub,fill=sub)
im.save(sys.argv[2],optimize=True)
