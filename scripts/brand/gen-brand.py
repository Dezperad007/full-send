"""Regenerates the Full Send brand PNGs in public/ (Chrome Orbit style). Run: python3 scripts/brand/gen-brand.py"""
import math, random, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

ORB = "/usr/share/fonts/truetype/sand-box/google/Orbitron/Orbitron-VariableFont_wght.ttf"
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "public")

def font(size, w=900):
    f = ImageFont.truetype(ORB, size)
    try: f.set_variation_by_axes([w])
    except Exception: pass
    return f

def vgrad(w, h, stops):
    g = Image.new("RGB", (1, h))
    for y in range(h):
        t = y / max(h - 1, 1)
        for i in range(len(stops) - 1):
            (t0, c0), (t1, c1) = stops[i], stops[i + 1]
            if t0 <= t <= t1:
                k = (t - t0) / (t1 - t0 or 1)
                g.putpixel((0, y), tuple(int(c0[j] + (c1[j] - c0[j]) * k) for j in range(3)))
                break
    return g.resize((w, h))

CHROME = [(0, (250, 252, 255)), (.42, (196, 210, 228)), (.5, (110, 128, 156)), (.62, (214, 226, 242)), (1, (150, 170, 196))]
BLUE = [(0, (232, 251, 255)), (.38, (127, 220, 255)), (.55, (47, 123, 255)), (.75, (120, 200, 255)), (1, (190, 236, 255))]

def space(w, h, seed=7, planet=True):
    random.seed(seed)
    im = vgrad(w, h, [(0, (6, 10, 24)), (.6, (3, 6, 15)), (1, (1, 2, 8))]).convert("RGBA")
    neb = Image.new("RGBA", (w, h)); d = ImageDraw.Draw(neb)
    d.ellipse((-w * .2, h * .35, w * .6, h * 1.3), fill=(40, 90, 200, 70))
    d.ellipse((w * .55, -h * .3, w * 1.3, h * .6), fill=(110, 80, 220, 45))
    im = Image.alpha_composite(im, neb.filter(ImageFilter.GaussianBlur(min(w, h) * .18)))
    d = ImageDraw.Draw(im)
    for _ in range(int(w * h / 2600)):
        x, y = random.random() * w, random.random() * h; r = random.choice([.6, .8, 1, 1.4]); a = random.randint(90, 255)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(220, 236, 255, a))
    if planet:
        R = int(min(w, h) * .55); cx, cy = int(w * .93), int(h * .12)
        p = vgrad(2 * R, 2 * R, [(0, (150, 190, 240)), (.5, (40, 80, 150)), (1, (8, 16, 40))]).convert("RGBA")
        m = Image.new("L", (2 * R, 2 * R)); ImageDraw.Draw(m).ellipse((0, 0, 2 * R - 1, 2 * R - 1), fill=90)
        im.paste(p, (cx - R, cy - R), m)
        ring = Image.new("RGBA", (w, h)); rd = ImageDraw.Draw(ring)
        rd.ellipse((cx - R * 1.9, cy - R * .42, cx + R * 1.9, cy + R * .42), outline=(170, 215, 255, 120), width=max(2, R // 40))
        im = Image.alpha_composite(im, ring.rotate(-14, center=(cx, cy)))
    return im

def text_layer(txt, f, grad_stops, skew=0.0):
    l, t, r, b = f.getbbox(txt); P = int(f.size * .35); tw, th = r - l + 2 * P, b - t + 2 * P
    m = Image.new("L", (tw, th)); ImageDraw.Draw(m).text((-l + P, -t + P), txt, font=f, fill=255)
    g = vgrad(tw, th, grad_stops).convert("RGBA"); g.putalpha(m)
    if skew:
        extra = int(abs(skew) * th)
        g = g.transform((tw + extra, th), Image.AFFINE, (1, skew, -extra if skew < 0 else 0, 0, 1, 0), Image.BICUBIC)
    return g

def glow(layer, color, radius, strength=1):
    a = layer.split()[-1].filter(ImageFilter.GaussianBlur(radius))
    c = Image.new("RGBA", layer.size, color + (0,)); c.putalpha(a.point(lambda v: min(255, int(v * strength))))
    return c

def wordmark(size):
    f = font(size)
    a = text_layer("FULL", f, CHROME); b = text_layer("SEND", f, BLUE, skew=.18)
    gap = int(size * .42) - 2 * int(size * .35); pad = int(size * .2)
    w = a.width + gap + b.width + 2 * pad; h = max(a.height, b.height) + 2 * pad
    out = Image.new("RGBA", (w, h))
    ga = glow(a, (180, 210, 255), size * .12, .5); gb = glow(b, (60, 150, 255), size * .18, 1.1)
    out.alpha_composite(ga, (pad, pad)); out.alpha_composite(gb, (pad + a.width + gap, pad))
    out.alpha_composite(a, (pad, pad)); out.alpha_composite(b, (pad + a.width + gap, pad))
    # orbit streak
    st = Image.new("RGBA", (w, h)); d = ImageDraw.Draw(st); y = pad + a.height - int(size * .25)
    x0, x1 = pad + int(size * .3), w - pad - int(size * .1)
    for x in range(int(x0), int(x1)):
        t = (x - x0) / (x1 - x0); al = int(255 * (t ** 1.6) * (1 - max(0, (t - .93) / .07)))
        d.line((x, y, x, y + max(2, size // 40)), fill=(140 + int(115 * t), 225, 255, al))
    out.alpha_composite(st.filter(ImageFilter.GaussianBlur(size / 60))); out.alpha_composite(st)
    return out

def mono(size):
    f = font(int(size * .5)); im = Image.new("RGBA", (size, size))
    a = text_layer("F", f, CHROME); b = text_layer("S", f, BLUE, skew=.18)
    ov = 2 * int(f.size * .35) - int(size * .03); tw = a.width + b.width - ov; x = (size - tw) // 2; y = (size - a.height) // 2
    im.alpha_composite(glow(b, (60, 150, 255), size * .05, 1.2), (x + a.width - ov, y))
    im.alpha_composite(a, (x, y)); im.alpha_composite(b, (x + a.width - ov, y))
    return im

def ring(im, cx, cy, rx, ry, rot, width, color):
    l = Image.new("RGBA", im.size); ImageDraw.Draw(l).ellipse((cx - rx, cy - ry, cx + rx, cy + ry), outline=color, width=width)
    l = l.rotate(rot, center=(cx, cy), resample=Image.BICUBIC)
    im.alpha_composite(l.filter(ImageFilter.GaussianBlur(width))); im.alpha_composite(l)

def icon(size, maskable=False):
    bg = space(size, size, seed=3, planet=False)
    if not maskable:
        m = Image.new("L", (size, size)); ImageDraw.Draw(m).rounded_rectangle((0, 0, size - 1, size - 1), radius=int(size * .22), fill=255)
        bg.putalpha(m)
    ring(bg, size / 2, size / 2, size * (.34 if maskable else .42), size * .14, -18, max(2, size // 90), (127, 220, 255, 200))
    mk = mono(int(size * (.72 if maskable else .9))); bg.alpha_composite(mk, ((size - mk.width) // 2, (size - mk.height) // 2))
    return bg

def card(w, h, title_size, tag_size, seed):
    im = space(w, h, seed)
    wm = wordmark(title_size); x = (w - wm.width) // 2; y = int(h * .5 - wm.height * .62)
    im.alpha_composite(wm, (x, y))
    f = font(tag_size, 600); txt = "ONE TAP  /  EVERY CHAIN  /  FULL SEND"
    l, t, r, b = f.getbbox(txt); d = ImageDraw.Draw(im)
    d.text(((w - (r - l)) // 2 - l, y + wm.height - int(title_size * .1)), txt, font=f, fill=(127, 220, 255, 235))
    return im

if __name__ == "__main__":
    card(1200, 630, 150, 22, 11).convert("RGB").save(f"{OUT}/app-hero.png", optimize=True)
    card(1200, 800, 160, 24, 12).convert("RGB").save(f"{OUT}/app-farcaster-image.png", optimize=True)
    icon(1024).save(f"{OUT}/app-logo.png", optimize=True)
    s = space(200, 200, seed=5, planet=False); mk = mono(150); s.alpha_composite(mk, (25, 25)); s.convert("RGB").save(f"{OUT}/app-splash.png")
    for n in (192, 512):
        icon(n).save(f"{OUT}/icons/icon-{n}.png", optimize=True)
        icon(n, maskable=True).convert("RGB").save(f"{OUT}/icons/maskable-{n}.png", optimize=True)
    print("ok")
