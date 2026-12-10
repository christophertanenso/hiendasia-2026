"""Organic (non-ad) versions of the HiEnd Asia 2026 images.
- brands with a sharp logo get the "hero" tile: big logo, name on one line below
- brand/dealer tiles in the style of ads/v2/carousel-brands, from the brand-wall logos
- every bottom bar reworded: an organic feed post cannot be tapped through to a link
usage: organic.py <repo>"""
import sys, os, glob
from PIL import Image, ImageDraw, ImageFont
import numpy as np

REPO = sys.argv[1]
OUT = REPO + '/ads/organic'
FONT = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'   # metric twin of Arimo Bold, the ad font
GOLD, WHITE = (240, 206, 122), (249, 249, 249)
BAR_TEXT = 'REGISTER FREE AT HIENDASIA.COM'
MAXW, FULL = 812, 110


def swap_bar(im, text=BAR_TEXT):
    """Replace the wording in the bottom bar, keeping its colour, size and letter-spacing."""
    a = np.asarray(im).astype(int); H, W, _ = a.shape
    ref = a[H - 3, 5:40].mean(axis=0)
    y = H - 1
    while y > 0 and np.abs(a[y, 5:40].mean(axis=0) - ref).max() < 30:
        y -= 1
    top = y + 1
    bar = a[top:H]
    col = np.median(bar[6:24], axis=0)
    diff = np.abs(bar - col[None]).max(axis=2) > 70
    rows = np.where(diff.sum(axis=1) > 8)[0]
    r0, r1 = rows.min(), rows.max()
    ink = np.median(bar[r0:r1 + 1][diff[r0:r1 + 1]], axis=0)
    above = bar[r0 - 8:r0 - 5].mean(axis=0); below = bar[r1 + 6:r1 + 9].mean(axis=0)
    out = np.asarray(im).copy()
    n = (r1 + 5) - (r0 - 5) + 1
    for i in range(n):                                   # paint the old words out, column by column
        t = i / (n - 1)
        out[top + r0 - 5 + i] = np.clip(above * (1 - t) + below * t, 0, 255).astype(np.uint8)
    im2 = Image.fromarray(out)
    d = ImageDraw.Draw(im2)
    cap = r1 - r0 + 1
    size = round(cap / 0.716)
    track = 4.0 * size / 42
    while True:
        f = ImageFont.truetype(FONT, size)
        widths = [f.getlength(c) for c in text]
        total = sum(widths) + track * (len(text) - 1)
        if total <= W - 150: break
        size -= 1
    x = (W - total) / 2
    base = top + r1 + 1
    fill = tuple(int(v) for v in (ink if ink.mean() < 128 else (255, 250, 250)))
    for c, w in zip(text, widths):
        d.text((x, base), c, font=f, fill=fill, anchor='ls'); x += w + track
    return im2


def split_name(name, font_full):
    """One line if it stays large enough, else two balanced lines."""
    w = font_full.getlength(name)
    size = FULL if w <= MAXW else int(FULL * MAXW / w)
    if size >= 68 or ' ' not in name:
        return [name], size
    words = name.split(' ')
    best = None
    for i in range(1, len(words)):
        a, b = ' '.join(words[:i]), ' '.join(words[i:])
        m = max(font_full.getlength(a), font_full.getlength(b))
        if best is None or m < best[0]: best = (m, [a, b])
    size = min(96, int(FULL * MAXW / best[0]))
    return best[1], size


def brand_tile(logo_path, name, word='HEAR'):
    base = Image.open(REPO + '/ads/v2/carousel-brands/06_tad.jpg').convert('RGB')
    im = base.copy(); d = ImageDraw.Draw(im)
    bg = base.getpixel((30, 700))
    lines, size = split_name(name, ImageFont.truetype(FONT, FULL))
    font = ImageFont.truetype(FONT, size)
    cap, pitch = round(0.716 * size), round(1.02 * size)
    last_base = 860
    word_base = last_base - pitch * len(lines)
    eyebrow_bottom = word_base - cap - 47
    eyebrow_top = eyebrow_bottom - 25
    panel_bottom = eyebrow_top - 46
    logo = Image.open(logo_path).convert('RGB')
    px = np.asarray(logo).astype(int)
    corners = np.array([px[1, 1], px[1, -2], px[-2, 1], px[-2, -2]])
    dark = corners.max() < 80
    d.rectangle([0, 262, 1079, 884], fill=bg)
    if dark:   # black logo artwork: black panel with a thin gold rule, as on the Clearaudio tile
        d.rectangle([0, 236, 1079, 262], fill=bg)
        im.paste(base.crop((780, 0, 1080, 262)), (780, 0))     # keep the badge
        d.rounded_rectangle([65, 238, 1014, panel_bottom], radius=12, fill=(0, 0, 0), outline=(150, 124, 70), width=2)
        im.paste(base.crop((800, 20, 1026, 242)).crop((0, 218, 226, 222)), (800, 238)) if False else None
        ink = px.max(axis=2) > 45
    else:
        d.rectangle([65, 262, 1014, panel_bottom - 16], fill=(255, 255, 255))
        im.paste(base.crop((0, 535, 1080, 553)), (0, panel_bottom - 15))
        ink = px.min(axis=2) < 225
    im.paste(base.crop((0, 588, 1080, 630)), (0, eyebrow_top - 8))
    ys, xs = np.where(ink.any(axis=1))[0], np.where(ink.any(axis=0))[0]
    logo = logo.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    panel_h = panel_bottom - 238 + 1
    k = min(max(panel_h - 171, 0.6 * panel_h) / logo.height, 420 / logo.width)   # short panels (two-line names) keep a readable logo
    logo = logo.resize((max(1, round(logo.width * k)), max(1, round(logo.height * k))), Image.LANCZOS)
    cx, cy = (65 + 1014) // 2, (238 + panel_bottom) // 2
    im.paste(logo, (cx - logo.width // 2, cy - logo.height // 2))
    if dark:   # badge sits over the panel's top-right corner: put it back on top
        badge = base.crop((795, 15, 1031, 247)); mask = Image.new('L', badge.size, 0)
        ImageDraw.Draw(mask).ellipse([5, 5, 230, 227], fill=255)
        im.paste(badge, (795, 15), mask)
    d = ImageDraw.Draw(im)
    d.text((67, word_base), word, font=font, fill=WHITE, anchor='ls')
    for i, ln in enumerate(lines):
        d.text((67, last_base - pitch * (len(lines) - 1 - i)), ln, font=font, fill=GOLD, anchor='ls')
    return swap_bar(im), size, k, len(lines)


def save(im, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, quality=93, subsampling=0)


def load_logo(path, dark=False, crop=None, ink=None):
    """Logo trimmed to its artwork, flattened onto the panel colour."""
    im = Image.open(path)
    if getattr(im, 'is_animated', False): im.seek(0)
    im = im.convert('RGBA')
    if crop:
        w, h = im.size
        im = im.crop((int(crop[0] * w), int(crop[1] * h), int(crop[2] * w), int(crop[3] * h)))
    a = np.asarray(im).astype(int)
    if (a[:, :, 3] < 250).mean() > 0.02:              # real transparency: trim by alpha
        mask = a[:, :, 3] > 12
    elif dark:                                        # artwork on black
        mask = a[:, :, :3].max(axis=2) > 45
    else:                                             # artwork on white
        mask = a[:, :, :3].min(axis=2) < (ink or 232)
    ys, xs = np.where(mask.any(axis=1))[0], np.where(mask.any(axis=0))[0]
    im = im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    bg = Image.new('RGBA', im.size, (0, 0, 0, 255) if dark else (255, 255, 255, 255))
    bg.alpha_composite(im)
    return bg.convert('RGB')


def hero_tile(logo_path, name, word='HEAR', dark=False, crop=None, ink=None):
    """Logo as the main subject; '<WORD> <BRAND>' on one line under it."""
    PANEL_BOTTOM, BASELINE, MAXTEXT, MAXSIZE, BOX_W, BOX_H, MAXUP = 700, 860, 947, 76, 840, 370, 1.3
    base = Image.open(REPO + '/ads/v2/carousel-brands/06_tad.jpg').convert('RGB')
    im = base.copy(); d = ImageDraw.Draw(im)
    bg = base.getpixel((30, 700))
    d.rectangle([0, 262, 1079, 884], fill=bg)
    if dark:      # light logo: black panel with a thin gold rule, as on the Clearaudio ad tile
        d.rectangle([0, 236, 1079, 262], fill=bg)
        d.rounded_rectangle([65, 238, 1014, PANEL_BOTTOM], radius=12, fill=(0, 0, 0), outline=(150, 124, 70), width=2)
        badge = base.crop((795, 15, 1031, 247)); mask = Image.new('L', badge.size, 0)
        ImageDraw.Draw(mask).ellipse([5, 5, 230, 227], fill=255)
        im.paste(badge, (795, 15), mask)
    else:
        d.rectangle([65, 262, 1014, PANEL_BOTTOM - 16], fill=(255, 255, 255))
        im.paste(base.crop((0, 535, 1080, 553)), (0, PANEL_BOTTOM - 15))
    im.paste(base.crop((0, 588, 1080, 630)), (0, PANEL_BOTTOM + 46 - 8))       # 'EXHIBITING IN 2026'
    logo = load_logo(logo_path, dark, crop, ink)
    k = min(BOX_W / logo.width, BOX_H / logo.height, MAXUP)
    logo = logo.resize((round(logo.width * k), round(logo.height * k)), Image.LANCZOS)
    cx, cy = (65 + 1014) // 2, (238 + PANEL_BOTTOM) // 2
    im.paste(logo, (cx - logo.width // 2, cy - logo.height // 2))
    d = ImageDraw.Draw(im)
    size = MAXSIZE
    while ImageFont.truetype(FONT, size).getlength(word + ' ' + name) > MAXTEXT: size -= 1
    f = ImageFont.truetype(FONT, size)
    d.text((67, BASELINE), word + ' ', font=f, fill=WHITE, anchor='ls')
    d.text((67 + f.getlength(word + ' '), BASELINE), name, font=f, fill=GOLD, anchor='ls')
    return swap_bar(im), logo.size, k


L, W, H = 'ads/organic/logos/', 'ads/organic/logos-web/', 'ads/organic/logos-hires/'
# Brands with a sharp logo: (name, logo file, options)
HERO = [
    ('432 EVO', W + '432-evo/logo.png', {}),   # from 432 EVO's own price list PDF (432evo.be), 7 Dec
    ('Accuphase', H + 'accuphase/accuphase-black-2400.png', {}),
    ('Acoustic Signature', W + 'acoustic-signature/logo.png', {}),
    ('Alexandria Audio', L + 'alexandria-audio.png', {}),
    ('AMR', L + 'amr.png', {}),
    ('Aries Cerat', W + 'aries-cerat/logo.png', {}),   # ram logo sent by the organiser, 8 Dec
    ('Artesania Audio', W + 'artesania-audio/artesania-slyder.png', {'crop': (0, 0, 1, 0.72), 'ink': 170}),
    ('Audio Desk Systeme', W + 'audio-desk-systeme/Logo-AudioDeskSysteme-Glaess_edited.jpg', {}),
    ('Audio Line', L + 'audio-line.jpg', {'word': 'VISIT'}),
    ('Audio-Technica', W + 'audio-technica/logo.png', {}),
    ('Cary Audio', W + 'cary-audio/cary_logo-final_black_web.gif', {}),
    ('Clearaudio', W + 'clearaudio/cropped-CA_LogoSchriftzug_0224-1.jpg', {}),
    ('Diapason', W + 'diapason/logo-diapason-dark-1000x3000-1.png', {}),
    ('Ensemble', W + 'ensemble/logo_gold_01.webp', {}),
    ('Graham Audio', W + 'graham-audio/graham-audio-footer-1.png', {}),
    ('Graham Engineering', W + 'graham-engineering/logo_blue.png', {}),
    ('High End Research', L + 'high-end-research.png', {'word': 'VISIT'}),
    ('Ikeda Sound Labs', W + 'ikeda-sound-labs/logo.png', {'dark': True}),
    ('Koetsu', W + 'koetsu/Koetsu_Logo_black.png', {}),
    ('Magnum Dynalab', W + 'magnum-dynalab/MAGNUM_DYNALAB_GOLD.jpg', {'dark': True}),
    ('Metronome', W + 'metronome/metronome_noir_sans_baseline.png', {}),
    ('MontAudio', W + 'montaudio/montaudio-logo.png', {}),
    ('NuPrime', L + 'nuprime.jpg', {}),
    ('Purist Audio Design', L + 'purist-audio-design.webp', {'dark': True}),
    ('Rogers High Fidelity', L + 'rogers-high-fidelity.jpg', {}),
    ('San Yuan', L + 'san-yuan.jpg', {}),
    ('Sharkwire', L + 'sharkwire.png', {'crop': (0, 0, 1, 0.5)}),
    ('SME', W + 'sme/SME-Logo-White-Orange-Borders.png', {}),
    ('Sutherland Engineering', W + 'sutherland-engineering/sutherland_engineering_logo.pdf.png', {}),
    ('TAD', W + 'tad/logo.png', {}),
    ('Vimberg', W + 'vimberg/Vimberg_logo_bluefont_960_148.png', {}),
    ('Westend Audio Systems', L + 'westend-audio-systems.jpg', {}),
    ('Wilson Audio', L + 'wilson-audio.jpg', {'ink': 245}),
    ('AOPT', W + 'aopt/logo.png', {}),
]
# No sharp logo yet: these keep the earlier small-logo tile, from the brand-wall file
SMALL = [(151, 'Finite Elemente', 'HEAR'), (213, 'Signal Projects', 'HEAR'), (314, 'Medien', 'HEAR'),
         (315, 'JYC Audio', 'HEAR'), (316, 'Zeromax', 'HEAR'), (237, 'Welchen Music', 'VISIT')]
SMALL_FILES = [(L + 'obit.jpg', 'OBIT', 'HEAR')]   # logo files outside img/
EXISTING = ['04_pass-labs']       # ad tile reused as it is, bar reworded
THEMES = ['hea26_A-luckydraw_portrait-1080x1350', 'hea26_B-show_portrait-1080x1350', 'hea26_C-keynotes_portrait-1080x1350',
          'hea26_D-free_portrait-1080x1350', 'hea26_G-albums_portrait-1080x1350', 'hea26_H-billyho_portrait-1080x1350',
          'hea26_I-art_portrait-1080x1350', 'carousel-show/08_register']

slug = lambda s: s.lower().replace(' ', '-')
for name, path, opt in HERO:
    im, size, k = hero_tile(REPO + '/' + path, name.upper(), **opt)
    save(im, f'{OUT}/brands/{slug(name)}.jpg'); print(f'hero  {name}: logo {size[0]}x{size[1]} (x{k:.2f})')
for i, name, word in SMALL:
    im, size, k, n = brand_tile(REPO + '/img/%03d.jpg' % i, name.upper(), word=word)
    save(im, f'{OUT}/brands/{slug(name)}.jpg'); print(f'small {name}')
for path, name, word in SMALL_FILES:
    im, size, k, n = brand_tile(REPO + '/' + path, name.upper(), word=word)
    save(im, f'{OUT}/brands/{slug(name)}.jpg'); print(f'small {name}')
for f in EXISTING:
    save(swap_bar(Image.open(f'{REPO}/ads/v2/carousel-brands/{f}.jpg').convert('RGB')), f'{OUT}/brands/{f[3:]}.jpg')
for f in THEMES:
    im = Image.open(f'{REPO}/ads/v2/{f}.jpg').convert('RGB')
    if f.endswith('08_register'):      # its sub-line says "Tap to register": not true of an organic post, so paint it out
        a = np.asarray(im).astype(int)
        band = a[870:960, 60:900]
        rows = np.where((band.max(axis=2) > 120).sum(axis=1) > 3)[0] + 870
        ImageDraw.Draw(im).rectangle([40, rows.min() - 4, 1040, rows.max() + 4], fill=tuple(int(v) for v in a[rows.min() - 6, 60:900].mean(axis=0)))
    save(swap_bar(im), f'{OUT}/themes/{os.path.basename(f)}.jpg')
print('done', len(glob.glob(OUT + '/brands/*.jpg')), 'brand tiles,', len(glob.glob(OUT + '/themes/*.jpg')), 'theme images')
