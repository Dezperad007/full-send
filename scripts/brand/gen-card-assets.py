#!/usr/bin/env python3
"""Share-card assets (v3.45): brand orb + Zora orb (transparent PNG) and the HUD backdrops (JPEG, 1200x630 / 1200x800).
Run: python3 scripts/brand/gen-card-assets.py   (needs numpy + Pillow). Deterministic; no network."""
import math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
LOGOS = os.path.join(ROOT, "src/assets/logos")
BG = os.path.join(ROOT, "src/assets/bg")

def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)

def over(dst, rgb, a):
    """dst (H,W,3) float, rgb (H,W,3) or (3,), a (H,W)"""
    a = a[..., None]
    return dst * (1 - a) + np.asarray(rgb) * a

def orb(kind: str, N=900, SS=2):
    n = N * SS
    ys, xs = np.mgrid[0:n, 0:n].astype(np.float64)
    cx = cy = n / 2
    x, y = xs - cx, ys - cy
    R = n * 0.285
    img = np.zeros((n, n, 3)); alpha = np.zeros((n, n))
    # ring frame
    th = math.radians(-22)
    xr = x * math.cos(th) + y * math.sin(th)
    yr = -x * math.sin(th) + y * math.cos(th)
    A, B = n * 0.455, n * 0.165
    rr = np.sqrt((xr / A) ** 2 + (yr / B) ** 2) + 1e-9
    grad = np.sqrt((xr / A ** 2) ** 2 + (yr / B ** 2) ** 2) / rr
    d = (rr - 1) / (grad + 1e-9)               # signed distance to the ellipse, px
    tube = n * 0.021
    ring_a = 1 - smooth(tube * 0.78, tube * 1.0, np.abs(d))
    ang = np.arctan2(yr / B, xr / A)             # param angle
    ring_col_t = (np.cos(ang - math.radians(-25)) + 1) / 2   # brighter toward the satellite side
    c0 = np.array([30, 70, 170.]); c1 = np.array([140, 190, 255.])
    ring_rgb = c0 + (c1 - c0) * ring_col_t[..., None] ** 1.3
    # tube shading: light on the outer-top edge, deep inside
    edge = np.clip(d / tube, -1, 1)
    ring_rgb = ring_rgb * (0.78 + 0.34 * (1 - np.abs(edge))[..., None]) + 90 * smooth(0.45, 0.95, -edge)[..., None] * 0.9
    front = yr > 0
    # ---- back ring (behind sphere)
    back_mask = ring_a * (~front)
    img = over(img, ring_rgb, back_mask * 0.92); alpha = np.maximum(alpha, back_mask * 0.92)
    # ---- sphere
    dist = np.sqrt(x ** 2 + y ** 2)
    sph_a = 1 - smooth(R - 1.2 * SS, R + 0.6 * SS, dist)
    lx, ly = x + R * 0.38, y + R * 0.42            # light from upper-left
    ld = np.sqrt(lx ** 2 + ly ** 2) / (R * 1.5)
    base_t = np.clip(ld, 0, 1)
    top = np.array([34, 44, 66.]); bot = np.array([3, 5, 10.])
    sph = top + (bot - top) * (base_t[..., None] ** 0.8)
    # lower reflection band (blue-ish) like the icon
    band = np.exp(-(((y - R * 0.55) / (R * 0.07)) ** 2)) * smooth(R * 0.85, R * 0.3, np.abs(x)) * (dist < R * 0.97)
    sph = sph + band[..., None] * np.array([30, 55, 95.]) * 0.9
    # specular highlight: soft rotated ellipse upper-left
    hx, hy = x + R * 0.36, y + R * 0.43
    t2 = math.radians(-35)
    hxr = hx * math.cos(t2) + hy * math.sin(t2); hyr = -hx * math.sin(t2) + hy * math.cos(t2)
    spec = np.exp(-((hxr / (R * 0.30)) ** 2 + (hyr / (R * 0.15)) ** 2) * 1.2)
    core = np.exp(-((hxr / (R * 0.15)) ** 2 + (hyr / (R * 0.075)) ** 2) * 1.6)
    sph = sph + spec[..., None] * np.array([120, 140, 175.]) * 0.55 + core[..., None] * 255 * 0.9
    # rim: thin metallic-blue edge
    rim = smooth(R * 0.955, R * 0.995, dist) * (1 - smooth(R - 0.5 * SS, R + 1.2 * SS, dist))
    sph = sph + rim[..., None] * np.array([70, 105, 160.]) * (0.35 + 0.65 * smooth(-0.2, 0.9, (-lx + ly) / R))[..., None]
    if kind == "zora":
        # Zora orb: the app's own gradient, glossy
        zx, zy = x - R * 0.36, y + R * 0.44
        zd = np.sqrt(zx ** 2 + zy ** 2) / (R * 1.6)
        stops = [(0, (255, 236, 246)), (.14, (243, 195, 230)), (.38, (92, 133, 246)), (.58, (61, 114, 233)), (.82, (63, 58, 114)), (1, (38, 17, 22))]
        zr = np.zeros((n, n, 3))
        for ch in range(3):
            zr[..., ch] = np.interp(np.clip(zd, 0, 1), [s[0] for s in stops], [s[1][ch] for s in stops])
        sph = zr + core[..., None] * 90 + rim[..., None] * 40
    img = over(img, np.clip(sph, 0, 255), sph_a); alpha = np.maximum(alpha, sph_a)
    # ---- front ring (over sphere)
    fm = ring_a * front
    img = over(img, ring_rgb, fm); alpha = np.maximum(alpha, fm)
    # fine white inner highlight line on the front ring
    hl = (1 - smooth(tube * 0.05, tube * 0.2, np.abs(d + tube * 0.38))) * front * ring_a * 0.8
    img = over(img, np.array([235, 245, 255.]), hl); alpha = np.maximum(alpha, hl)
    # ---- satellite + glow (on the back-right of the ring)
    t = math.radians(-24)
    sxr, syr = A * math.cos(t), B * math.sin(t)
    sx = sxr * math.cos(th) - syr * math.sin(th); sy = sxr * math.sin(th) + syr * math.cos(th)
    sd = np.sqrt((x - sx) ** 2 + (y - sy) ** 2)
    glow = np.exp(-(sd / (n * 0.045)) ** 2) * 0.85 + np.exp(-(sd / (n * 0.012)) ** 2)
    sat = 1 - smooth(n * 0.012, n * 0.017, sd)
    img = img + glow[..., None] * np.array([110, 170, 255.]) * 0.6
    img = over(img, np.array([255, 255, 255.]), np.clip(sat, 0, 1))
    alpha = np.clip(np.maximum(alpha, np.clip(glow * 0.9, 0, 1)), 0, 1)
    out = np.dstack([np.clip(img, 0, 255), alpha * 255]).astype(np.uint8)
    im = Image.fromarray(out, "RGBA").resize((N, N), Image.LANCZOS)
    return im

def stars(draw_img, rng, w, h, count):
    L = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(L)
    for _ in range(count):
        x, y = rng.uniform(0, w), rng.uniform(0, h)
        r = rng.random()
        s = 2.2 if r < 0.06 else 1.4 if r < 0.3 else 0.9
        a = int(255 * (0.25 + rng.random() * 0.65))
        d.ellipse([x - s, y - s, x + s, y + s], fill=(235, 245, 255, a))
        if s > 2:
            d.ellipse([x - s * 3, y - s * 3, x + s * 3, y + s * 3], fill=(130, 190, 255, 40))
    return L.filter(ImageFilter.GaussianBlur(0.4))

def backdrop(kind: str, w: int, h: int, seed: int):
    rng = np.random.default_rng(seed)
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    img = np.zeros((h, w, 3)) + np.array([2, 5, 13.])
    def blob(cx, cy, rx, ry, col, k):
        g = np.exp(-(((xs - cx) / rx) ** 2 + ((ys - cy) / ry) ** 2)); return g[..., None] * np.array(col) * k
    img += blob(w * 0.86, h * 0.12, w * 0.40, h * 0.60, (55, 110, 255), 0.36)
    img += blob(w * 0.05, h * 1.0, w * 0.35, h * 0.50, (80, 190, 255), 0.22)
    img += blob(w * 0.5, h * 0.55, w * 0.5, h * 0.6, (25, 60, 160), 0.16)
    # HUD grid
    gx = (xs % 60 < 1.2) * 0.035 + (xs % 240 < 1.4) * 0.03
    gy = (ys % 60 < 1.2) * 0.035 + (ys % 240 < 1.4) * 0.03
    vign = smooth(0.0, 0.55, np.sqrt(((xs - w * 0.62) / w) ** 2 + ((ys - h * 0.5) / h) ** 2))
    img += (np.maximum(gx, gy) * (1 - 0.7 * vign))[..., None] * np.array([140, 190, 255.]) * 1.4
    # planet: bottom-right, restrained so chips/text stay legible
    P = h * 0.62
    pcx, pcy = w * 0.97, h * 1.08
    dx, dy = xs - pcx, ys - pcy
    pd = np.sqrt(dx ** 2 + dy ** 2)
    pa = 1 - smooth(P - 1.5, P + 1.5, pd)
    lt = np.clip(np.sqrt((dx + P * 0.5) ** 2 + (dy + P * 0.55) ** 2) / (P * 1.6), 0, 1)
    pc = np.array([70, 120, 235.]) + (np.array([4, 9, 30.]) - np.array([70, 120, 235.])) * (lt[..., None] ** 0.7)
    img = over(img, pc * 0.7, pa * 0.92)
    rimg = smooth(P - 10, P, pd) * (1 - smooth(P, P + 3, pd))
    img += rimg[..., None] * np.array([120, 180, 255.]) * 0.7
    glow = np.exp(-((pd - P) / (P * 0.12)) ** 2) * (pd > P)
    img += glow[..., None] * np.array([70, 130, 255.]) * 0.35
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    im.alpha_composite(stars(None, np.random.default_rng(seed + 7), w, h, 170))
    # HUD frame: corner brackets + hairlines + tick ruler (all away from text)
    d = ImageDraw.Draw(im, "RGBA")
    ins, L = 28, 46; col = (150, 200, 255, 150)
    for (x0, y0, sx, sy) in ((ins, ins, 1, 1), (w - ins, ins, -1, 1), (ins, h - ins, 1, -1), (w - ins, h - ins, -1, -1)):
        d.line([(x0, y0), (x0 + sx * L, y0)], fill=col, width=2); d.line([(x0, y0), (x0, y0 + sy * L)], fill=col, width=2)
    d.line([(ins + L + 20, ins), (w - ins - L - 20, ins)], fill=(150, 200, 255, 36), width=1)
    d.line([(ins, ins + L + 20), (ins, h - ins - L - 20)], fill=(150, 200, 255, 28), width=1)
    d.line([(w - ins, ins + L + 20), (w - ins, h - ins - L - 20)], fill=(150, 200, 255, 28), width=1)
    for i in range(0, 41):                                  # tick ruler along the top edge
        x = ins + L + 20 + i * ((w - 2 * (ins + L + 20)) / 40)
        d.line([(x, ins), (x, ins + (9 if i % 5 == 0 else 4))], fill=(150, 200, 255, 70 if i % 5 == 0 else 38), width=1)
    d.line([(w * 0.2, ins), (w * 0.8, ins)], fill=(220, 240, 255, 60), width=1)
    return im.convert("RGB")

if __name__ == "__main__":
    orb("brand").save(os.path.join(LOGOS, "orb-brand.png"), optimize=True)
    orb("zora").save(os.path.join(LOGOS, "orb-zora.png"), optimize=True)
    seeds = {"send": 11, "swap": 23, "trade": 37, "bridge": 41, "plan": 53, "milestone": 67, "request": 71, "brand": 83}
    for k, s in seeds.items():
        for h in (630, 800):
            backdrop(k, 1200, h, s).save(os.path.join(BG, f"bg-{k}-{h}.jpg"), quality=88, optimize=True)
    print("ok")
