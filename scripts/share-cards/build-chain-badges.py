"""Rasterize official chain marks into uniform OG badges and in-app icons."""
from __future__ import annotations
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC_PICK = {
    "ethereum": Path(__file__).parent / "official-marks/ethereum.png",
    "base": Path(__file__).parent / "official-marks/base.png",
    "arbitrum": Path("/tmp/chain-logos/fetch/tw-arbitrum.png"),
    "optimism": Path(__file__).parent / "official-marks/optimism.png",
    "polygon": Path("/tmp/chain-logos/fetch/tw-polygon.png"),
    "bsc": Path("/tmp/chain-logos/fetch/tw-bsc.png"),
    "avalanche": Path("/tmp/chain-logos/fetch/tw-avalanche.png"),
    "zksync": Path("/tmp/chain-logos/fetch/tw-zksync.png"),
    "linea": Path("/tmp/chain-logos/orig/chain-linea.png"),
    "scroll": Path("/tmp/chain-logos/fetch/tw-scroll.png"),
    "unichain": Path("/tmp/chain-logos/orig/chain-unichain.png"),
    "blast": Path("/tmp/chain-logos/fetch/tw-blast.png"),
    "zora": Path("/workspace/send-it-v2/public/chains/zora.png"),
    "gnosis": Path("/tmp/chain-logos/fetch/tw-gnosis.png"),
    "mantle": Path("/tmp/chain-logos/fetch/tw-mantle.png"),
    "celo": Path("/tmp/chain-logos/fetch/tw-celo.png"),
}

SIZE = 256
PAD = 30  # ~12% — mark fully visible, still large
RADIUS = 60
FILL = (8, 16, 34, 255)
# Ethereum diamond is official grey-purple facets; a lighter chip keeps them readable at 32px.
FILL_BY_KEY = {"ethereum": (226, 232, 244, 255)}
RING = (196, 220, 255, 150)
RING_W = 6
INNER = (255, 255, 255, 36)

def load(p: Path) -> Image.Image:
    im = Image.open(p)
    if im.mode not in ("RGBA", "RGB"):
        im = im.convert("RGBA")
    else:
        im = im.convert("RGBA")
    # If there's no useful alpha (fully opaque or palette), keep it.
    return im

def trim(im: Image.Image, alpha_min: int = 8) -> Image.Image:
    if im.mode != "RGBA":
        im = im.convert("RGBA")
    a = im.split()[-1]
    # If almost fully opaque, don't trim (keep official lockup including colored square backgrounds).
    if a.getextrema()[0] > 240:
        return im
    bbox = a.point(lambda v: 255 if v >= alpha_min else 0).getbbox()
    return im.crop(bbox) if bbox else im

def contain(im: Image.Image, box: int) -> Image.Image:
    im = im.copy()
    im.thumbnail((box, box), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (box, box), (0, 0, 0, 0))
    canvas.alpha_composite(im, ((box - im.width) // 2, (box - im.height) // 2))
    return canvas

def rounded_mask(size: int, radius: int) -> Image.Image:
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return m

def badge(mark: Image.Image, fill=FILL) -> Image.Image:
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle((1, 1, SIZE - 2, SIZE - 2), radius=RADIUS, fill=fill)
    # inner highlight just inside the ring
    d.rounded_rectangle((RING_W + 1, RING_W + 1, SIZE - RING_W - 2, SIZE - RING_W - 2), radius=max(8, RADIUS - RING_W), outline=INNER, width=2)
    d.rounded_rectangle((2, 2, SIZE - 3, SIZE - 3), radius=RADIUS, outline=RING, width=RING_W)
    inner = contain(trim(mark), SIZE - 2 * PAD)
    canvas.alpha_composite(inner, (PAD, PAD))
    mask = rounded_mask(SIZE, RADIUS)
    out = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    out.paste(canvas, (0, 0))
    out.putalpha(mask)
    # restore ring alpha on the edge (mask would clip it); re-composite on transparent is enough
    return out

def icon(mark: Image.Image) -> Image.Image:
    """Square official mark, transparent padding, no crop — for in-app object-contain chips."""
    return contain(trim(mark), SIZE)

def main():
    badge_dir = ROOT / "src/assets/logos"
    icon_dir = ROOT / "public/chains/icons"
    icon_dir.mkdir(parents=True, exist_ok=True)
    for key, src in SRC_PICK.items():
        mark = load(src)
        b = badge(mark, FILL_BY_KEY.get(key, FILL))
        b.save(badge_dir / f"chain-{key}.png", optimize=True)
        ic = icon(mark)
        ic.save(icon_dir / f"{key}.png", optimize=True)
        print(f"ok {key:10} badge={ (badge_dir/f'chain-{key}.png').stat().st_size} icon={ (icon_dir/f'{key}.png').stat().st_size}")

if __name__ == "__main__":
    main()
