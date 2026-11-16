# Scores the baseline the app estimates for each OCR word against the true baselines in pageN.truth.json,
# separately for underlined words (whose boxes pencil tends to distort) and the rest.
# Usage: python3 tools/underline-lab/score_baselines.py <folder>
import difflib, json, os, re, sys

folder = sys.argv[1]
norm = lambda t: t.strip('«»!?.,;:—').lower()
errors = {'underlined': [], 'other': []}
for name in sorted(f[:-11] for f in os.listdir(folder) if re.fullmatch(r'page\d+\.truth\.json', f)):
    truth = json.load(open(f'{folder}/{name}.truth.json'))
    T = [b for b in truth['baselines'] if norm(b['text'])]
    O = [w for w in json.load(open(f'{folder}/{name}.words.json')) if norm(w['text'])]
    underlined = {w for u in truth['underlines'] for w in u['words']}
    # line the OCR words up with the true words (OCR sometimes misreads or skips one)
    match = difflib.SequenceMatcher(None, [norm(b['text']) for b in T], [norm(w['text']) for w in O], autojunk=False)
    for a, b, n in match.get_matching_blocks():
        for k in range(n):
            group = 'underlined' if T[a + k]['text'] in underlined else 'other'
            errors[group].append(abs(O[b + k]['baseline'] - T[a + k]['app'][1]))
for group, xs in errors.items():
    xs.sort()
    q = lambda p: xs[min(len(xs) - 1, int(p * len(xs)))]
    print(f'{group:10} {len(xs):4} words: median error {q(.5):.1f} px, 90% within {q(.9):.1f} px, '
          f'worst {xs[-1]:.1f} px, {sum(x > 6 for x in xs)} over 6 px')
