# Step 1b: converts every pageN.jpg in a folder to the raw grayscale the detector reads:
#   pageN.gray       one byte per pixel (0 = black), row by row — the same brightness formula as the app
#   pageN.size.json  {"width": …, "height": …}
# Photos must already be app-sized (long side 3200 px), like make_pages.py produces.
# Usage: python3 tools/underline-lab/to_gray.py <folder>
import json, os, re, sys
import numpy as np
from PIL import Image

folder = sys.argv[1]
for name in sorted(os.listdir(folder)):
    if not re.fullmatch(r'page\d+\.jpg', name):
        continue
    a = np.asarray(Image.open(os.path.join(folder, name)).convert('RGB')).astype(np.float32)
    gray = ((a[..., 0] * 299 + a[..., 1] * 587 + a[..., 2] * 114 + 500) / 1000).astype(np.uint8)
    base = os.path.join(folder, name[:-4])
    gray.tofile(base + '.gray')
    json.dump({'width': gray.shape[1], 'height': gray.shape[0]}, open(base + '.size.json', 'w'))
    print(name, gray.shape[1], 'x', gray.shape[0])
