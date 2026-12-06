"""Make every app icon size from tools/icon-source.png (generated with tools/gen_icon.py, picked by Jimmy: v6).

    <meal-planner venv python> tools/make_icons.py
The Android status-bar badge (public/badge-96.png) stays the drawn white clover from tools/icons.py.
"""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent.parent
src = Image.open(root / "tools" / "icon-source.png").convert("RGB")
pub = root / "public"
bg = src.getpixel((8, 8))

def sized(n): return src.resize((n, n), Image.LANCZOS)

sized(192).save(pub / "icon-192.png")
sized(512).save(pub / "icon-512.png")
sized(180).save(pub / "apple-touch-icon.png")
sized(64).save(pub / "favicon.png")
# maskable: Android may crop to a circle, so keep everything inside the middle 80%
m = Image.new("RGB", (512, 512), bg)
inner = src.resize((410, 410), Image.LANCZOS)
m.paste(inner, (51, 51))
m.save(pub / "icon-512-maskable.png")
print("background", bg)
