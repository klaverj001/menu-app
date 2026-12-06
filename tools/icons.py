# Draws the app icons (plate + four-leaf clover). Run: python tools/icons.py public
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
G=(31,58,46); CREAM=(246,242,234); ORANGE=(217,119,43)
import math
LEAF=(78,150,74)
def clover(d, cx, cy, R, col, gap=None):
    """Four-leaf clover: four heart-shaped leaves with a small gap between them, and a stem."""
    lr = R*0.25
    for k in range(4):
        a = math.radians(45 + 90*k)
        ux, uy = math.cos(a), math.sin(a)       # outward
        px, py = -uy, ux                         # sideways
        dist = R*0.58
        for s_ in (-1, 1):
            x = cx + ux*dist + px*lr*0.80*s_
            y = cy + uy*dist + py*lr*0.80*s_
            d.ellipse([x-lr, y-lr, x+lr, y+lr], fill=col)
        tip = (cx + ux*R*0.04, cy + uy*R*0.04)
        e1 = (cx + ux*(dist-lr*0.45) + px*lr*1.62, cy + uy*(dist-lr*0.45) + py*lr*1.62)
        e2 = (cx + ux*(dist-lr*0.45) - px*lr*1.62, cy + uy*(dist-lr*0.45) - py*lr*1.62)
        d.polygon([tip, e1, e2], fill=col)
        # notch at the outer edge so each leaf reads as a heart
        if gap is not None:
            nx, ny = cx + ux*(dist+lr*0.95), cy + uy*(dist+lr*0.95)
            d.polygon([(nx-ux*lr*0.55, ny-uy*lr*0.55), (nx+px*lr*0.35, ny+py*lr*0.35), (nx-px*lr*0.35, ny-py*lr*0.35)], fill=gap)
    if gap is not None:   # thin gaps between the leaves
        w = max(2, int(R*0.06))
        for k in range(4):
            a = math.radians(90*k)
            d.line([(cx + math.cos(a)*R*0.16, cy + math.sin(a)*R*0.16), (cx + math.cos(a)*R*1.0, cy + math.sin(a)*R*1.0)], fill=gap, width=w)
    w = R*0.08
    pts = [(cx + R*0.03*t + R*0.22*t*t, cy + R*0.18 + R*0.85*t) for t in [i/20 for i in range(21)]]
    d.line(pts, fill=col, width=int(w), joint="curve")
    d.ellipse([cx-R*0.12, cy-R*0.12, cx+R*0.12, cy+R*0.12], fill=col)
def icon(size, maskable=False, transparent_bg=False):
    S=size*4
    im=Image.new("RGBA",(S,S),(0,0,0,0) if transparent_bg else G+(255,))
    d=ImageDraw.Draw(im)
    pad = S*0.2 if maskable else S*0.12
    c=S/2; r=(S/2-pad)
    # plate
    d.ellipse([c-r*0.78,c-r*0.78,c+r*0.78,c+r*0.78], fill=CREAM)
    d.ellipse([c-r*0.52,c-r*0.52,c+r*0.52,c+r*0.52], outline=G if not transparent_bg else (255,255,255), width=int(S*0.012))
    # fork (left) and knife (right)
    w=S*0.035
    fx=c-r*0.98; top=c-r*0.62; bot=c+r*0.62
    d.rounded_rectangle([fx-w/2,top+r*0.35,fx+w/2,bot],radius=w/2,fill=CREAM)
    for k in (-1,0,1):
        x=fx+k*w*1.1
        d.rounded_rectangle([x-w*0.35,top,x+w*0.35,top+r*0.4],radius=w*0.3,fill=CREAM)
    d.rounded_rectangle([fx-w*1.5,top+r*0.32,fx+w*1.5,top+r*0.42],radius=w*0.4,fill=CREAM)
    kx=c+r*0.98
    d.rounded_rectangle([kx-w/2,top,kx+w*0.9,c],radius=w*0.6,fill=CREAM)
    d.rounded_rectangle([kx-w/2,top,kx+w/2,bot],radius=w/2,fill=CREAM)
    clover(d, c, c-r*0.04, r*0.42, LEAF, gap=CREAM)
    return im.resize((size,size),Image.LANCZOS)
icon(192).save(f"{out}/icon-192.png")
icon(512).save(f"{out}/icon-512.png")
icon(512,maskable=True).save(f"{out}/icon-512-maskable.png")
icon(180).convert("RGB").save(f"{out}/apple-touch-icon.png")
# monochrome badge (Android status bar): white on transparent
b=Image.new("RGBA",(384,384),(0,0,0,0)); bd=ImageDraw.Draw(b)
clover(bd, 192, 176, 168, (255,255,255,255), gap=(0,0,0,0))
b=b.resize((96,96),Image.LANCZOS)
b.save(f"{out}/badge-96.png")
