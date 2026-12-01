"""Linien-Motiv aus dem Katzenfoto: Katze freistellen, Fellkontrast anheben, Projekt erzeugen.

Aufruf:  python make_cat_photo.py <foto.jpg>
Ausgabe: 04_kater_aus_foto.ppsproj (Querformat 15 × 10 cm)
Die Freistell-Form (Polygon) ist auf das Foto mit dem roten Kater in der Weinkiste abgestimmt.
"""
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from make_designs import to_png, pen, layer, project

CROP = (154, 692, 486, 900)        # enger Ausschnitt im Originalfoto (720 × 1280), Seitenverhältnis wie 15 × 10
SCALE = 3                          # Ausschnitt wird verdreifacht (996 × 624)
# Umriss der Katze, gemessen in einer 2-fach vergrößerten Ansicht des Bereichs (100, 640)–(548, 920)
OUTLINE = [(183, 128), (210, 150), (240, 165), (285, 160), (318, 140), (318, 175), (350, 158), (450, 152), (560, 160),
           (650, 190), (705, 230), (728, 290), (730, 360), (712, 410), (690, 440), (670, 480), (640, 497), (600, 480),
           (580, 440), (560, 420), (470, 410), (400, 405), (330, 400), (280, 410), (240, 440), (205, 470), (175, 475),
           (165, 450), (185, 420), (215, 385), (205, 350), (180, 310), (158, 270), (150, 225), (160, 180)]


def cat_darkness(photo):
    im = Image.open(photo).convert('L').crop(CROP)
    im = im.resize((im.width * SCALE, im.height * SCALE), Image.LANCZOS)
    g = np.asarray(im).astype(np.float64) / 255
    m = Image.new('L', im.size, 0)
    outline = [((100 + x / 2 - CROP[0]) * SCALE, (640 + y / 2 - CROP[1]) * SCALE) for x, y in OUTLINE]
    ImageDraw.Draw(m).polygon(outline, fill=255)
    mask = np.asarray(m.filter(ImageFilter.GaussianBlur(5))).astype(np.float64) / 255
    inside = g[mask > 0.5]
    lo, hi = np.percentile(inside, 2), np.percentile(inside, 98)
    d = 1 - np.clip((g - lo) / (hi - lo), 0, 1)           # Dunkelheit, Kontrast auf das Fell gespreizt
    d = 0.12 + 0.88 * d ** 0.9                            # helles Fell bekommt noch feine Linien
    return d * mask


if __name__ == '__main__':
    photo = sys.argv[1] if len(sys.argv) > 1 else 'kater.jpg'
    d = cat_darkness(photo)
    project('04_kater_aus_foto', {'w': 150, 'h': 100, 'margin': 8, 'orientation': 'landscape'},
            [pen('Rost', '#b5541e', 0.3), pen('Dunkelbraun', '#3b2a20', 0.3)],
            [layer('Fell', 'flow', {'smooth': 4, 'sepMin': 0.32, 'sepMax': 1.1, 'step': 0.25, 'maxLen': 220,
                                    'minLen': 3, 'minDark': 0.06, 'seeds': 160000}, pens=[0]),
             layer('Konturen', 'edges', {'smooth': 0.9, 'low': 0.16, 'high': 0.36, 'minLen': 2}, pens=[1]),
             layer('Gesicht', 'edges', {'smooth': 0.55, 'low': 0.1, 'high': 0.24, 'minLen': 1.5}, pens=[1],
                   mask={'type': 'ellipse', 'x': 7, 'y': 9, 'w': 26, 'h': 37, 'invert': False, 'clip': True})],
            to_png(d))
