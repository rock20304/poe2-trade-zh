"""畫外掛圖示：深色底、金色「中」字。"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = r'C:\Windows\Fonts\msjhbd.ttc'
for size in (48, 128):
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    r = size // 6
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=(36, 28, 18, 255), outline=(200, 160, 90, 255), width=max(2, size // 24))
    f = ImageFont.truetype(FONT, int(size * 0.68))
    box = d.textbbox((0, 0), '中', font=f)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((size - w) / 2 - box[0], (size - h) / 2 - box[1]), '中', font=f, fill=(240, 198, 116, 255))
    im.save(os.path.join(ROOT, f'icon{size}.png'))
print('ok')
