# Debug view, part 2: draws the picture saved by show_steps.mjs as <folder>/steps.png — three panels:
# the photo, the ink the detector kept (after blanking the letters), and the long strokes it found.
# Green = true underline (from the truth file), red = detected stroke. Enlarged 2× for easier viewing.
# Usage: python3 tools/underline-lab/show_steps.py <folder>
import json, os, sys
from PIL import Image, ImageDraw

folder = sys.argv[1]
c = json.load(open(f'{folder}/steps_crop.json'))
w, h = c['x1'] - c['x0'], c['y1'] - c['y0']
panels = [Image.open(f"{folder}/{c['name']}.jpg").convert('L').crop((c['x0'], c['y0'], c['x1'], c['y1']))]
panels += [Image.frombytes('L', (w, h), open(f'{folder}/steps_{s}.raw', 'rb').read()) for s in ('ink', 'strokes')]
out = Image.new('RGB', (w, h * 3 + 20), 'white')
for i, p in enumerate(panels):
    out.paste(p.convert('RGB'), (0, i * (h + 10)))
draw = ImageDraw.Draw(out)
truth_file = f"{folder}/{c['name']}.truth.json"
if os.path.exists(truth_file):
    for u in json.load(open(truth_file))['underlines']:
        draw.line([(x - c['x0'], y - c['y0']) for x, y in u['app']], fill=(0, 160, 0), width=1)
for s in json.load(open(f'{folder}/steps_segments.json')):
    draw.line([(s['x0'] - c['x0'], s['y0'] - c['y0']), (s['x1'] - c['x0'], s['y1'] - c['y0'])], fill=(255, 0, 0), width=2)
out.resize((out.width * 2, out.height * 2), Image.NEAREST).save(f'{folder}/steps.png')
print(f'saved {folder}/steps.png')
