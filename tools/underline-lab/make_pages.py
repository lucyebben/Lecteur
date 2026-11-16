# Step 1: generates synthetic phone photos of pencil-underlined French book pages, with exact ground truth.
#
# Each page varies: typeface and size, tilt (±2.5°), curve near the spine, uneven lighting, blur, grain,
# and ~10 underlines that vary in pencil darkness (some very faint), thickness, gap below the text (some
# touching it), wobble, slope, and whether the stroke is broken. Some underlines span a line break, and
# dialogue em dashes act as decoys. The same seed always produces the same pages.
#
# Writes, for N = 0..5:
#   pageN.jpg         the photo, already app-sized (2400 × 3200), as the app would store it
#   pageN.truth.json  every underline piece (one per printed line it covers: start, middle and end points)
#                     and every word's true baseline, all in app pixel coordinates
#
# Usage: python3 tools/underline-lab/make_pages.py <folder>     (needs: pip install numpy pillow)
import sys, json, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
OUT = sys.argv[1]

TEXT = """Le lendemain, la pluie avait cessé et un soleil timide glissait entre les nuages effilochés. Hélène se leva tôt, enfila le vieux chandail de laine qu'elle avait retrouvé dans l'armoire, et descendit jusqu'à la rivière. L'eau, gonflée par l'orage, charriait des branches et des feuilles arrachées. Sur la berge, un pêcheur immobile surveillait son bouchon avec une patience infinie.
— Ça mord ? demanda-t-elle.
— Pas encore, répondit-il sans se retourner. Mais ça viendra. Ça vient toujours quand on cesse de l'attendre.
Elle s'assit à quelques pas de lui, sur une pierre moussue, et regarda le courant emporter les débris de la nuit. Elle songeait à sa mère, qui venait ici chaque dimanche lorsqu'elle était jeune fille, et qui prétendait que la rivière gardait la mémoire de tous ceux qui s'y étaient penchés. Hélène n'y avait jamais cru, mais ce matin-là, devant les remous et l'écume grisâtre, elle crut presque entendre un murmure familier. Le pêcheur ramena sa ligne, vérifia l'appât d'un geste machinal, puis la relança d'un mouvement souple du poignet. Un héron s'envola de l'autre rive, lourd et lent, et disparut derrière les saules. Elle resta longtemps ainsi, engourdie par la fraîcheur, incapable de se décider à rentrer. Quand enfin elle se releva, ses jambes étaient raides et le soleil avait déjà franchi la cime des peupliers."""

FONTS = ['/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf']

def make_page(idx, rnd):
    font_size = rnd.choice([46, 50, 54, 58])
    font = ImageFont.truetype(rnd.choice(FONTS), font_size)
    W, H = 2400, 3400
    page = Image.new('L', (W, H), 246); d = ImageDraw.Draw(page)
    margin, top = 220, 300
    lh = int(font_size * 1.62)
    ascent = font.getmetrics()[0]
    xh = font.getbbox('x')[3] - font.getbbox('x')[1]
    # lay out words (paragraphs → lines → word positions)
    laid = []  # dicts: text, x0, x1, line, baseline
    y = top; line = 0
    for para in TEXT.split('\n'):
        ws = para.split(' '); cur = []; x = margin + (60 if not para.startswith('—') else 0)
        for w in ws:
            wl = d.textlength(w, font=font)
            if x + wl > W - margin and cur:
                y += lh; line += 1; x = margin; cur = []
            laid.append({'text': w, 'x0': x, 'x1': x + wl, 'line': line, 'baseline': y + ascent})
            d.text((x, y), w, font=font, fill=rnd.randint(20, 40))
            cur.append(w); x += wl + d.textlength(' ', font=font)
        y += lh; line += 1
        if y > H - 400: break
    d.text((W // 2 - 30, H - 230), str(40 + idx), font=font, fill=60)

    # choose ~10 underlined phrases of 1–4 words (some will cross a line break)
    n = len(laid); chosen = set(); phrases = []
    starts = sorted(rnd.sample(range(2, n - 6), 14))
    for s in starts:
        k = rnd.choice([1, 1, 1, 2, 2, 3, 4])
        idxs = list(range(s, s + k))
        if any(i in chosen or i - 1 in chosen or i + 1 in chosen for i in idxs): continue
        if any(laid[i]['text'] in ('—',) for i in idxs): continue
        chosen.update(idxs); phrases.append(idxs)
        if len(phrases) >= 10: break

    truth = []
    for idxs in phrases:
        style = {
            'gray': rnd.randint(105, 190),               # 190 on 246 paper = very faint pencil
            'width': rnd.choice([2, 3, 3, 4, 5]),
            'gap': rnd.choice([0, 0.08, 0.15, 0.25, 0.35]) * xh,   # 0 = touching the letters
            'tilt': rnd.uniform(-0.02, 0.02),
            'wobble': rnd.uniform(0.5, 3),
            'broken': rnd.random() < 0.25,
        }
        by_line = {}
        for i in idxs: by_line.setdefault(laid[i]['line'], []).append(laid[i])
        for ln, ws in by_line.items():
            x0 = ws[0]['x0'] - rnd.uniform(0, 12); x1 = ws[-1]['x1'] + rnd.uniform(-6, 14)
            yb = ws[0]['baseline'] + style['gap'] + style['width'] / 2 + 2
            pts = []
            steps = max(6, int((x1 - x0) / 25))
            for t in range(steps + 1):
                xx = x0 + (x1 - x0) * t / steps
                pts.append((xx, yb + style['tilt'] * (xx - x0) + rnd.uniform(-1, 1) * style['wobble']))
            if style['broken'] and len(pts) > 8:
                cut = len(pts) // 2
                d.line(pts[:cut], fill=style['gray'], width=style['width'])
                d.line(pts[cut + 1:], fill=style['gray'], width=style['width'])
            else:
                d.line(pts, fill=style['gray'], width=style['width'])
            truth.append({'words': [w['text'] for w in ws], 'line': ln, 'pts': [pts[0], pts[len(pts)//2], pts[-1]], 'style': style})

    # photo distortions
    a = np.asarray(page).astype(np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    curve = rnd.uniform(0, 45); curve_w = rnd.uniform(500, 900)
    spine = np.clip(1 - xx / curve_w, 0, 1) ** 2
    a = a[np.clip(yy - curve * spine, 0, H - 1).astype(int), np.clip(xx + 0.6 * curve * spine, 0, W - 1).astype(int)]
    light = (0.70 + rnd.uniform(0, 0.15)) + (0.30 - rnd.uniform(0, 0.15)) * np.clip(xx / 900, 0, 1)
    light *= 1 - rnd.uniform(0, 0.18) * (yy / H) * (xx / W)
    img = Image.fromarray(np.clip(a * light, 0, 255).astype(np.uint8))
    canvas = Image.new('L', (3024, 4032), rnd.randint(35, 75))
    ox, oy = 310, 330; canvas.paste(img, (ox, oy))
    angle = rnd.uniform(-2.5, 2.5)
    canvas = canvas.rotate(angle, resample=Image.BICUBIC, fillcolor=55)
    canvas = canvas.filter(ImageFilter.GaussianBlur(rnd.uniform(0.8, 1.6)))
    noise = np.asarray(canvas).astype(np.float32) + np.random.default_rng(idx).normal(0, rnd.uniform(5, 9), (4032, 3024))
    photo = Image.fromarray(np.clip(noise, 0, 255).astype(np.uint8)).convert('RGB')
    photo = Image.merge('RGB', [c.point(lambda v, k=k: min(255, v * k)) for c, k in zip(photo.split(), (1.0, 0.97, 0.9))])

    k = 3200 / 4032
    def to_app(xi, yi):
        lo, hi = 0.0, float(W)
        f = lambda x: min(max(1 - x / curve_w, 0), 1) ** 2
        for _ in range(60):
            mid = (lo + hi) / 2
            if mid + 0.6 * curve * f(mid) < xi: lo = mid
            else: hi = mid
        x2 = lo + ox; y2 = yi + curve * f(lo) + oy
        cx, cy, t = 1512, 2016, math.radians(angle)
        dx, dy = x2 - cx, y2 - cy
        return ((cx + dx * math.cos(t) + dy * math.sin(t)) * k, (cy - dx * math.sin(t) + dy * math.cos(t)) * k)
    for u in truth:
        u['app'] = [to_app(*p) for p in u['pts']]
        del u['pts']
    # app-sized image, as the app stores it (long side 3200, JPEG)
    app = photo.resize((2400, 3200), Image.LANCZOS)
    app.save(f'{OUT}/page{idx}.jpg', quality=90)
    baselines = [{'text': w['text'], 'app': to_app((w['x0'] + w['x1']) / 2, w['baseline'])} for w in laid]
    json.dump({'underlines': truth, 'baselines': baselines, 'font_size': font_size, 'angle': angle, 'curve': curve,
               'notes': 'app coords; each underline = one piece per printed line, 3 points (start, middle, end)'},
              open(f'{OUT}/page{idx}.truth.json', 'w'), ensure_ascii=False, indent=1)
    return len(truth)

for i in range(6):
    rnd = random.Random(100 + i)
    print(f'page{i}: {make_page(i, rnd)} underline pieces')
