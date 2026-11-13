"""Full Send app icon family — polished black orb + metallic-blue orbit ring, drawn as SVG and rasterised with headless Chrome.
Run: python3 scripts/brand/gen-icons.py   (needs google-chrome + Pillow). Writes public/ icons, favicon, splash and previews in /workspace/icon.
No Zora colours here: blue / silver / black only."""
import os, random, subprocess, tempfile, math
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
PUB = os.path.join(ROOT, "public")
PREV = os.environ.get("ICON_PREVIEW_DIR", "/workspace/icon")
CHROME = "/usr/bin/google-chrome"

def stars(n, seed=11, cx=512, cy=512):
    random.seed(seed); out = []
    for _ in range(n):
        x, y = random.uniform(30, 994), random.uniform(30, 994)
        if math.hypot(x - cx, y - 560) < 330: continue  # keep the orb area clean
        r = random.choice([1.2, 1.5, 1.8, 2.2, 3.0]); o = random.uniform(.35, .95)
        out.append(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r}" fill="#dff1ff" opacity="{o:.2f}"/>')
    return "".join(out)

def svg(size=1024, bg="full", scale=1.0, detail=True):
    if scale == 1.0: scale = 0.9999  # keeps the orb optically centred (art centre is y=540)
    """bg: 'full' = square to the edge, 'round' = rounded square on transparent, 'none' = art only on transparent."""
    t = f'translate({512-512*scale:.1f} {512-540*scale:.1f}) scale({scale})'
    rw = 36 if detail else 52   # ring thickness
    clipbg = '<clipPath id="rc"><rect width="1024" height="1024" rx="228"/></clipPath>' if bg == "round" else ''
    open_clip = '<g clip-path="url(#rc)">' if bg == "round" else '<g>'
    plate = '' if bg == "none" else '<rect width="1024" height="1024" fill="url(#bg)"/><rect width="1024" height="1024" fill="url(#neb)"/>' + (stars(46) if detail else stars(10, 5))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 1024 1024">
<defs>
{clipbg}
<radialGradient id="bg" cx="38%" cy="30%" r="95%"><stop offset="0" stop-color="#101d44"/><stop offset=".45" stop-color="#060b1c"/><stop offset="1" stop-color="#010207"/></radialGradient>
<radialGradient id="neb" cx="80%" cy="88%" r="60%"><stop offset="0" stop-color="#2a63ff" stop-opacity=".30"/><stop offset="1" stop-color="#2a63ff" stop-opacity="0"/></radialGradient>
<radialGradient id="halo" cx="50%" cy="50%" r="50%"><stop offset=".55" stop-color="#3f86ff" stop-opacity=".55"/><stop offset=".8" stop-color="#2a63ff" stop-opacity=".16"/><stop offset="1" stop-color="#2a63ff" stop-opacity="0"/></radialGradient>
<radialGradient id="orb" cx="34%" cy="26%" r="88%"><stop offset="0" stop-color="#46577a"/><stop offset=".16" stop-color="#1c2640"/><stop offset=".52" stop-color="#06080f"/><stop offset="1" stop-color="#000"/></radialGradient>
<radialGradient id="rimR" cx="50%" cy="50%" r="50%"><stop offset=".86" stop-color="#4c8dff" stop-opacity="0"/><stop offset=".97" stop-color="#7fb7ff" stop-opacity=".75"/><stop offset="1" stop-color="#bfe0ff" stop-opacity=".95"/></radialGradient>
<linearGradient id="rimMask" x1="0" y1="0" x2="1" y2="1"><stop offset=".45" stop-color="#000"/><stop offset=".85" stop-color="#fff"/></linearGradient>
<mask id="rimM"><rect width="1024" height="1024" fill="url(#rimMask)"/></mask>
<linearGradient id="chrome" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0b2a80"/><stop offset=".16" stop-color="#4f93ff"/><stop offset=".32" stop-color="#e9f7ff"/><stop offset=".40" stop-color="#7fb7ff"/><stop offset=".58" stop-color="#1c4fd0"/><stop offset=".78" stop-color="#a9d6ff"/><stop offset="1" stop-color="#143fb0"/></linearGradient>
<linearGradient id="chromeV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".9"/><stop offset=".45" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#0a1c55" stop-opacity=".55"/></linearGradient>
<radialGradient id="spec" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".5" stop-color="#cfe6ff" stop-opacity=".35"/><stop offset="1" stop-color="#9cc8ff" stop-opacity="0"/></radialGradient>
<radialGradient id="spark" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff"/><stop offset=".3" stop-color="#bfe9ff"/><stop offset=".6" stop-color="#4c8dff" stop-opacity=".55"/><stop offset="1" stop-color="#2f6bff" stop-opacity="0"/></radialGradient>
<filter id="b8" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="8"/></filter>
<filter id="b24" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="24"/></filter>
<linearGradient id="fg" gradientUnits="userSpaceOnUse" x1="0" y1="500" x2="0" y2="590"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>
<mask id="front" maskUnits="userSpaceOnUse" x="-200" y="-400" width="1500" height="1700"><g transform="rotate(-24 512 540)"><rect x="-300" y="-300" width="1700" height="1700" fill="url(#fg)"/></g></mask>
</defs>
{open_clip}{plate}
<g transform="{t}">
<circle cx="512" cy="540" r="330" fill="url(#halo)"/>
<g transform="rotate(-24 512 540)"><ellipse cx="512" cy="540" rx="408" ry="136" fill="none" stroke="url(#chrome)" stroke-width="{rw}" opacity="{0.62 if detail else 0.9}"/></g>
<circle cx="512" cy="540" r="250" fill="url(#orb)"/>
<g mask="url(#rimM)"><circle cx="512" cy="540" r="249" fill="none" stroke="url(#rimR)" stroke-width="10"/></g>
<ellipse cx="428" cy="428" rx="104" ry="66" transform="rotate(-38 428 428)" fill="url(#spec)" filter="url(#b8)"/>
<ellipse cx="404" cy="402" rx="34" ry="17" transform="rotate(-38 404 402)" fill="#fff" opacity=".95" filter="url(#b8)"/>
<path d="M300 640 Q512 760 724 640" fill="none" stroke="#7fb7ff" stroke-opacity=".16" stroke-width="22" filter="url(#b8)"/>
<g mask="url(#front)"><g transform="rotate(-24 512 540)">
<ellipse cx="512" cy="540" rx="408" ry="136" fill="none" stroke="url(#chrome)" stroke-width="{rw}"/>
<ellipse cx="512" cy="540" rx="408" ry="136" fill="none" stroke="url(#chromeV)" stroke-width="{rw}"/>
<ellipse cx="512" cy="540" rx="408" ry="136" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3" transform="translate(0 -{rw/2-3:.0f})"/>
</g></g>
<g transform="rotate(-24 512 540)"><circle cx="{512+408*math.cos(math.radians(32)):.0f}" cy="{540+136*math.sin(math.radians(32)):.0f}" r="78" fill="url(#spark)" filter="url(#b8)"/><circle cx="{512+408*math.cos(math.radians(32)):.0f}" cy="{540+136*math.sin(math.radians(32)):.0f}" r="22" fill="#fff"/></g>
</g>
</g></svg>'''

def render(svg_text, px, transparent=True):
    with tempfile.TemporaryDirectory() as d:
        html = os.path.join(d, "i.html"); out = os.path.join(d, "o.png")
        open(html, "w").write(f'<html><body style="margin:0;background:transparent">{svg_text.replace("width=\"1024\" height=\"1024\"", f"width=\"{px}\" height=\"{px}\"", 1)}</body></html>')
        subprocess.run([CHROME, "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", f"--window-size={px},{px}",
                        "--default-background-color=00000000", f"--screenshot={out}", "file://" + html], check=True, capture_output=True)
        return Image.open(out).convert("RGBA")

def flat(img, col=(1, 2, 7)):
    bg = Image.new("RGB", img.size, col); bg.paste(img, mask=img.split()[3]); return bg

def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True); img.save(path, optimize=True)
    print("wrote", os.path.relpath(path, ROOT) if path.startswith(ROOT) or ".." in path else path, img.size, img.mode)

if __name__ == "__main__":
    full_big = render(svg(bg="full"), 1024)            # square to the edge
    round_big = render(svg(bg="round"), 1024)          # rounded plate on transparent
    mask_big = render(svg(bg="full", scale=.74), 1024) # maskable: art inside the 80% safe zone
    small_full = render(svg(bg="round", detail=False, scale=1.17), 512)
    L = Image.LANCZOS
    # Farcaster / Base / Coinbase / Privy: 1024, no alpha
    save(flat(full_big), f"{PUB}/app-icon.png")
    save(full_big.convert("RGB"), f"{PUB}/app-logo.png")        # Coinbase Wallet + WalletConnect (square, opaque)
    # PWA
    save(round_big.resize((512, 512), L), f"{PUB}/icons/icon-512.png")
    save(round_big.resize((192, 192), L), f"{PUB}/icons/icon-192.png")
    save(flat(mask_big).resize((512, 512), L), f"{PUB}/icons/maskable-512.png")
    save(flat(mask_big).resize((192, 192), L), f"{PUB}/icons/maskable-192.png")
    save(flat(full_big).resize((180, 180), L), f"{PUB}/icons/apple-touch-icon.png")   # iOS rounds it itself; must be opaque
    save(small_full.resize((256, 256), L), f"{PUB}/icons/icon-256.png")
    # splash: icon art centred on the splash background colour (#000000)
    sp = Image.new("RGB", (200, 200), (0, 0, 0)); a = round_big.resize((160, 160), L); sp.paste(a, (20, 20), a); save(sp, f"{PUB}/app-splash.png")
    # favicon: multi-size ICO (16/32/48) from the simplified art + PNG/SVG variants for modern browsers
    ico_src = small_full.resize((256, 256), Image.LANCZOS)
    ico_src.save(f"{PUB}/favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)]); print("wrote public/favicon.ico (16,32,48)")
    save(small_full.resize((32, 32), L), f"{PUB}/icons/favicon-32.png"); save(small_full.resize((16, 16), L), f"{PUB}/icons/favicon-16.png")
    open(f"{PUB}/icon.svg", "w").write(svg(size=512, bg="round", detail=False, scale=1.17)); print("wrote public/icon.svg")
    # previews
    os.makedirs(PREV, exist_ok=True)
    full_big.convert("RGB").save(f"{PREV}/icon-1024.png"); round_big.save(f"{PREV}/icon-rounded-1024.png"); mask_big.save(f"{PREV}/maskable-1024.png")
    sheet = Image.new("RGB", (1500, 560), (24, 28, 40)); x = 30
    for name, im, px in [("1024", round_big, 400), ("180", flat(full_big).resize((180, 180), L), 180), ("64", ico_src.resize((64, 64), L), 64), ("32", ico_src.resize((32, 32), L), 32), ("16", ico_src.resize((16, 16), L), 16)]:
        im2 = im.resize((px, px), L); sheet.paste(im2, (x, 80), im2 if im2.mode == "RGBA" else None); x += px + 40
    # maskable shown as circle / squircle crops
    m = flat(mask_big).resize((300, 300), L); circ = Image.new("L", (300, 300), 0)
    from PIL import ImageDraw; ImageDraw.Draw(circ).ellipse((0, 0, 299, 299), fill=255); sheet.paste(m, (x, 80), circ)
    sheet.save(f"{PREV}/preview-sheet.png")
    import shutil
    for n in ("app-icon", "app-logo", "app-splash"): shutil.copyfile(f"{PUB}/{n}.png", f"{PUB}/{n}-v2.png")  # new file names so Farcaster / Coinbase caches pick the new art up
    print("previews in", PREV)
