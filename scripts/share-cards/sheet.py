#!/usr/bin/env python3
"""Contact sheet of every variant (og size) -> preview-sheet.png. Usage: python3 sheet.py <dir> [suffix=og]"""
import json, sys, os
from PIL import Image, ImageDraw, ImageFont
d = sys.argv[1]; suf = sys.argv[2] if len(sys.argv) > 2 else "og"
vs = json.load(open(os.path.join(d, "variants.json")))
cw = 600; ch = 315 if suf == "og" else 400; cols = 3; pad = 24; lab = 44
rows = (len(vs) + cols - 1) // cols
W = cols * cw + (cols + 1) * pad; H = rows * (ch + lab) + (rows + 1) * pad + 90
sheet = Image.new("RGB", (W, H), (3, 6, 14)); dr = ImageDraw.Draw(sheet)
fb = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
f1 = ImageFont.truetype(fb, 28); f2 = ImageFont.truetype(fb, 15)
dr.text((pad, 26), f"FULL SEND share cards v3.45 · {suf} · {len(vs)} variants", fill=(127, 220, 255), font=f1)
for i, v in enumerate(vs):
    r, c = divmod(i, cols)
    x = pad + c * (cw + pad); y = 90 + pad + r * (ch + lab + pad)
    im = Image.open(os.path.join(d, f"{v['name']}.{suf}.png")).convert("RGB").resize((cw, ch), Image.LANCZOS)
    sheet.paste(im, (x, y))
    dr.rectangle([x - 1, y - 1, x + cw, y + ch], outline=(60, 90, 150))
    dr.text((x, y + ch + 8), v["name"].split("-", 1)[0] + "  " + v["label"], fill=(200, 220, 245), font=f2)
out = os.path.join(d, "preview-sheet.png" if suf == "og" else f"preview-sheet-{suf}.png")
sheet.save(out); print(out, sheet.size)
