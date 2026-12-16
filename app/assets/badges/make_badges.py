# How the badge images were made (run with numpy, scipy and Pillow). Not part of the app.
# Cast the Empower Her mark in polished bronze / silver / gold.
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as nd

SRC = '/home/user/empower-her-app/app/assets/brand/mark.png'
OUT = '/home/user/empower-her-app/app/assets/badges/'
im = Image.open(SRC).convert('RGBA')
S = 3  # supersample for smooth edges
W, H = im.size
im = im.resize((W * S, H * S), Image.LANCZOS)
a = np.asarray(im)[:, :, 3].astype(float) / 255
logo = a > 0.5
h, w = logo.shape

# solid silhouette: fill enclosed gaps, but keep the handle window open
lab, n = nd.label(~logo)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
solid = logo.copy()
for k in range(1, n + 1):
    if k in border: continue
    ys, xs = np.nonzero(lab == k)
    if ys.mean() < 0.33 * h:  # the hole in the handle
        continue
    solid[lab == k] = True
solid = nd.binary_closing(solid, iterations=2 * S)
# the bell is a ring with gaps, so fill it as a disc fitted to the ring
from PIL import ImageDraw
ys, xs = np.nonzero(logo)
low = ys > 0.45 * h
x0, x1 = xs[low].min(), xs[low].max()
r = (x1 - x0) / 2
cxd, cyd = (x0 + x1) / 2, ys.max() - r
m = Image.new('L', (w, h), 0); ImageDraw.Draw(m).ellipse([cxd - r + S, cyd - r + S, cxd + r - S, cyd + r - S], fill=255)
solid = solid | (np.asarray(m) > 0)

yy, xx = np.mgrid[0:h, 0:w].astype(float)
# raised parts (rim, handle, EH) vs the recessed bell face
raised = logo.astype(float)

def blur(x, s): return nd.gaussian_filter(x, s)

# bevel from a top-left light on the raised relief and the silhouette edge
height = blur(raised, 2.2 * S) * 0.9 + blur(solid.astype(float), 5 * S) * 0.6
gy, gx = np.gradient(height)
light = np.array([-0.62, -0.78])  # from top-left
shade = -(gx * light[0] + gy * light[1]) * 22 * S  # emboss term

# polished metal: a diagonal sweep plus soft horizontal reflection bands
t = (xx / w * 0.45 + yy / h * 0.75)
bands = 0.10 * np.sin(yy / h * np.pi * 5.0 + 0.6) + 0.06 * np.sin(yy / h * np.pi * 11 + 1.3)
base = 0.78 - 0.55 * t + bands
base = np.where(raised > 0.5, base + 0.10, base - 0.16)  # raised parts catch more light
# specular hot spot on the upper left of the bell, and along the handle
cy, cx = 0.60 * h, 0.40 * w
spec = np.exp(-(((xx - cx) / (0.16 * w)) ** 2 + ((yy - cy) / (0.10 * h)) ** 2)) * 0.45
spec += np.exp(-(((xx - 0.30 * w) / (0.05 * w)) ** 2 + ((yy - 0.20 * h) / (0.10 * h)) ** 2)) * 0.35
L = np.clip(base + shade + spec, 0, 1.15)

METALS = {
    # dark, mid, light, highlight (sRGB)
    'bronze': [(58, 26, 10), (139, 72, 34), (214, 137, 84), (255, 222, 190)],
    'silver': [(44, 47, 52), (122, 128, 136), (205, 210, 216), (255, 255, 255)],
    'gold':   [(74, 46, 6), (170, 118, 22), (240, 196, 80), (255, 246, 200)],
}

def ramp(L, stops):
    pts = np.array([0.0, 0.38, 0.75, 1.05])
    out = np.zeros(L.shape + (3,))
    for c in range(3):
        out[..., c] = np.interp(L, pts, [s[c] for s in stops])
    return out

edge = blur(solid.astype(float), 0.6 * S)
import os; os.makedirs(OUT, exist_ok=True)
for name, stops in METALS.items():
    rgb = ramp(L, stops)
    # a thin dark line where raised meets recessed, so the EH reads at small sizes
    line = np.clip(blur(raised, 0.8 * S) - raised, 0, 1) * 0.0 + np.clip(nd.morphological_gradient(raised, size=(2 * S, 2 * S)), 0, 1) * 0.35
    rgb = rgb * (1 - line[..., None])
    alpha = edge
    # soft drop shadow (offset down-right) under the metal
    sh = blur(np.roll(np.roll(solid.astype(float), 6 * S, 0), 4 * S, 1), 7 * S) * 0.45
    out_a = alpha + sh * (1 - alpha)
    out_rgb = (rgb * alpha[..., None]) / np.maximum(out_a[..., None], 1e-6)
    rgba = np.dstack([np.clip(out_rgb, 0, 255), np.clip(out_a * 255, 0, 255)]).astype(np.uint8)
    img = Image.fromarray(rgba, 'RGBA')
    pad = 14 * S
    canvas = Image.new('RGBA', (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0)); canvas.paste(img, (pad, pad))
    for scale, suffix in [(3, '@3x'), (2, '@2x'), (1, '')]:
        tw = round(120 * scale * (w + 2 * pad) / (w + 2 * pad))  # 120pt wide at 1x... set below
    final = canvas.resize((int(canvas.width / S / 360 * 240), int(canvas.height / S / 360 * 240)), Image.LANCZOS)
    final.save(OUT + f'{name}.png', optimize=True)
    print(name, final.size)
