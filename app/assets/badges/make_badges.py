# How the badge images were made (run with numpy, scipy and Pillow). Not part of the app.
# The Empower Her line mark, foil-stamped in bronze / silver / gold (like the gold-foil logo mockup).
import numpy as np
from PIL import Image
from scipy import ndimage as nd

SRC = '/home/user/empower-her-app/app/assets/brand/mark.png'
OUT = '/home/user/empower-her-app/app/assets/badges/'
OW, OH = 270, 357  # same shape as the mark (360x476)
S = 3
im = Image.open(SRC).convert('RGBA').resize((OW * S, OH * S), Image.LANCZOS)
a = np.asarray(im)[:, :, 3].astype(float) / 255
h, w = a.shape
yy, xx = np.mgrid[0:h, 0:w].astype(float)
rng = np.random.default_rng(7)

# emboss: light from top-left on the edges of the stroke
blur = nd.gaussian_filter(a, 1.2 * S)
gy, gx = np.gradient(blur)
emboss = np.clip(-(gx + gy) * 6 * S, -1, 1)
# foil: soft diagonal sheen + fine grain like stamped foil
t = (xx / w * 0.6 + yy / h * 0.4)
sheen = 0.55 + 0.35 * np.sin(t * np.pi * 2.2 + 0.6) + 0.12 * np.sin(t * np.pi * 7)
grain = nd.gaussian_filter(rng.standard_normal((h, w)), 0.8 * S) * 1.6
v = np.clip(sheen + 0.25 * emboss + 0.08 * grain, 0, 1)

METALS = {  # dark, mid, light, highlight
    'gold':   [(122, 78, 22), (196, 138, 48), (232, 184, 92), (255, 230, 160)],
    'silver': [(88, 92, 100), (158, 163, 172), (208, 212, 218), (250, 251, 253)],
    'bronze': [(92, 46, 22), (160, 90, 48), (205, 134, 86), (240, 190, 148)],
}
def ramp(v, stops):
    stops = np.array(stops, float); pos = np.linspace(0, 1, len(stops))
    return np.stack([np.interp(v, pos, stops[:, c]) for c in range(3)], -1)

# a faint shadow just below, as if pressed into card
sh = nd.shift(nd.gaussian_filter(a, 1.5 * S), (1.5 * S, 0.8 * S), order=1) * 0.35
for name, stops in METALS.items():
    rgb = ramp(v, stops)
    alpha = np.clip(a + sh * (1 - a), 0, 1)
    col = (rgb * a[..., None]) / np.maximum(alpha, 1e-6)[..., None]  # shadow pixels are black
    out = np.dstack([np.clip(col, 0, 255), alpha * 255]).astype(np.uint8)
    Image.fromarray(out, 'RGBA').resize((OW, OH), Image.LANCZOS).save(OUT + name + '.png', optimize=True)
print('done')
