"""Erzeugt die Deko-Motive als PenPlot-Studio-Projekte (designs/*.ppsproj).

Serie "im Tuch": Herz, Katze und Blüte wölben sich aus einem Gitter-Tuch (Stil Mesh Surface).
Jedes Projekt enthält ein synthetisches Vorlagenbild (Höhenrelief) und die Ebenen-Einstellungen.
Aufruf:  python make_designs.py
"""
import base64
import io
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).parent


def heart_mask(w, h, scale=0.36, cy=0.47):
    """Implizite Herzkurve (x²+y²−1)³ − x²y³ ≤ 0, Werte: Abstand-ähnliches Innenmaß 0..1."""
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    s = min(w, h) * scale
    x = (xs - w / 2) / s
    y = -(ys - h * cy) / s
    f = (x * x + y * y - 1) ** 3 - x * x * y ** 3
    return f, x, y


def to_png(arr):
    """arr: Dunkelheit 0..1 → Graustufen-PNG (weiß = 0)."""
    img = Image.fromarray((255 * (1 - np.clip(arr, 0, 1))).astype(np.uint8)).convert('RGB')
    buf = io.BytesIO()
    img.save(buf, 'PNG', optimize=True)
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


def heart_image(w, h, scale, cy, blur=0.0, shade=True):
    f, x, y = heart_mask(w, h, scale, cy)
    inside = (f <= 0).astype(np.float64)
    d = inside.copy()
    if shade:
        # weiche Rundung: zum Rand dunkler, Glanzlicht oben links
        hl = np.exp(-(((x + 0.42) ** 2) + ((y - 0.55) ** 2)) / 0.09)
        rim = np.clip(-f, 0, 1) ** 0.25
        d = inside * (0.95 - 0.45 * rim * 0.6 - 0.55 * hl)
    img = Image.fromarray((np.clip(d, 0, 1) * 255).astype(np.uint8))
    if blur:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(img).astype(np.float64) / 255


def cloth_with_heart(w, h):
    """Weiches Tuch (ein paar sanfte Wellen) mit einem deutlich herausgewölbten Herz in der Mitte."""
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64) / max(w, h)
    waves = (np.sin(xs * 7.1 + 0.8) * np.cos(ys * 5.3 + 0.4) + 0.6 * np.sin(xs * 3.2 - ys * 4.4 + 1.9)) * 0.5 + 0.5
    heart = heart_image(w, h, scale=0.3, cy=0.52, blur=18, shade=False)
    return np.clip(0.18 * waves + 0.8 * heart, 0, 1)


def superformula(phi, m, n1, n2, n3):
    t = m * phi / 4
    return (np.abs(np.cos(t)) ** n2 + np.abs(np.sin(t)) ** n3) ** (-1 / n1)


def flower_image(w, h, m=6, n1=1, n2=1.7, n3=1.7, radius=0.46, rot=0):
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    cx, cy = w / 2, h / 2
    phi = np.arctan2(ys - cy, xs - cx) - np.radians(rot)
    r = np.hypot(xs - cx, ys - cy) / (min(w, h) * radius)
    sf = superformula(phi, m, n1, n2, n3)
    sf = sf / superformula(np.linspace(0, 2 * np.pi, 720), m, n1, n2, n3).max()
    reff = r / sf
    d = np.clip(1 - reff, 0, 1) ** 0.7 * 0.95
    return d


def pen(name, color, width=0.3):
    return {'name': name, 'color': color, 'width': width, 'enabled': True}


def layer(name, style, params, pens=None, tone='brightness', mask=None, combine='over', seed=1):
    return {'name': name, 'enabled': True, 'styleId': style, 'styleParams': {style: params}, 'seed': seed,
            'pens': pens, 'tone': tone, 'combine': combine, 'mask': mask or {'type': 'all'}}


def project(name, paper, pens, layers, image, mode='palette'):
    settings = {
        'paper': {'preset': 'Custom', 'orientation': 'portrait', 'fit': 'fit', 'color': '#ffffff', **paper},
        'image': {'resolution': 4},
        'color': {'mode': mode},
        'pens': pens, 'penSet': name, 'layers': layers, 'activeLayer': 0, 'auto': True,
        # plotterfreundlich: glätten, gleichmäßig neu abtasten (0,4 mm), keine Mikro-Schritte
        'opt': {'simplify': 0.03, 'minLen': 0, 'joinTol': 0.2, 'sort': True, 'smooth': 2, 'minSeg': 0.4},
    }
    out = {'app': 'PenPlot Studio', 'version': 2, 'settings': settings, 'imageName': name, 'image': image}
    path = HERE / f'{name}.ppsproj'
    path.write_text(json.dumps(out), encoding='utf-8')
    print(f'{path.name}: {path.stat().st_size // 1024} KB')


def area_px(w_mm, h_mm, margin, px_per_mm=8):
    return round((w_mm - 2 * margin) * px_per_mm), round((h_mm - 2 * margin) * px_per_mm)


# ---- Serie "im Tuch": alle drei Motive wölben sich aus demselben weichen Gitter-Tuch (15 × 15 cm) ----

def cloth_waves(w, h, phase=0.0):
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64) / max(w, h)
    return (np.sin(xs * 7.1 + 0.8 + phase) * np.cos(ys * 5.3 + 0.4 - phase) + 0.6 * np.sin(xs * 3.2 - ys * 4.4 + 1.9 + phase)) * 0.5 + 0.5


def blurred(mask, blur):
    img = Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(img).astype(np.float64) / 255


def pillow(mask, radii=(5, 12, 24)):
    """Weiche, gepolsterte Wölbung: Mittel aus mehreren Weichzeichnungen – Ränder flach auslaufend, Mitte rund."""
    b = sum(blurred(mask, r) for r in radii) / len(radii)
    return b / max(b.max(), 1e-6) * mask.max()


def cat_mask(w, h):
    """Sitzende Katze von vorn: Kopf mit spitzen Ohren, birnenförmiger Körper, Pfoten, eingerollter Schwanz."""
    from PIL import ImageDraw
    img = Image.new('L', (w, h), 0); d = ImageDraw.Draw(img)
    u = w / 100
    E = lambda x0, y0, x1, y1, v=255: d.ellipse([x0 * u, y0 * u, x1 * u, y1 * u], fill=v)
    B = 205                                                              # Körper etwas niedriger als der Kopf
    E(31, 51, 69, 90, B)                                                 # Körper
    E(27, 71, 73, 92, B)                                                 # breiter Sitz
    E(35, 86, 48, 93, B); E(52, 86, 65, 93, B)                           # Pfoten
    d.line([(68 * u, 88 * u), (80 * u, 88 * u), (87 * u, 80 * u), (88 * u, 68 * u), (84 * u, 60 * u)],
           fill=B, width=int(6 * u), joint='curve')                      # Schwanz
    E(35, 19, 65, 47)                                                    # Kopf (am höchsten)
    d.polygon([(36 * u, 31 * u), (37 * u, 9 * u), (49 * u, 22 * u)], fill=255)     # Ohr links
    d.polygon([(51 * u, 22 * u), (63 * u, 9 * u), (64 * u, 31 * u)], fill=255)     # Ohr rechts
    E(81, 57, 87, 63, B)                                                 # Schwanzspitze
    return np.asarray(img).astype(np.float64) / 255


def blossom_mask(w, h, petals=5, rot=-90):
    """Fünf runde Blütenblätter um eine erhöhte Mitte (Mitte höher als die Blätter)."""
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    cx, cy, s = w / 2, h * 0.5, min(w, h)
    m = np.zeros((h, w))
    for i in range(petals):
        a = np.radians(rot + i * 360 / petals)
        px, py = cx + np.cos(a) * 0.17 * s, cy + np.sin(a) * 0.17 * s
        u = (xs - px) * np.cos(a) + (ys - py) * np.sin(a)
        v = -(xs - px) * np.sin(a) + (ys - py) * np.cos(a)
        m = np.maximum(m, (((u / (0.19 * s)) ** 2 + (v / (0.13 * s)) ** 2) <= 1) * 0.75)
    centre = np.hypot(xs - cx, ys - cy) <= 0.1 * s
    return np.maximum(m, centre * 1.0)


MESH = {'source': 'image', 'spacing': 1.4, 'amp': 22, 'squash': 0.72, 'shear': 0.3, 'noiseSize': 70,
        'roughness': 0.08, 'smooth': 1.5, 'lines': 'both', 'hidden': True, 'invert': False}

# ---- alle Motive im Fotoformat 10 × 15 cm hochkant ----
PAPER = {'w': 100, 'h': 150, 'margin': 8}
AW, AH = PAPER['w'] - 2 * PAPER['margin'], PAPER['h'] - 2 * PAPER['margin']   # Zeichenfläche in mm
w, h = area_px(PAPER['w'], PAPER['h'], PAPER['margin'])

# 1) Herz im Tuch – Rot
project('01_herz_im_tuch', PAPER, [pen('Rot', '#c0392b', 0.3)],
        [layer('Tuch', 'meshSurface', MESH, seed=7)], to_png(cloth_with_heart(w, h)), mode='mono')


# ---- Linien-Grafik (inspiriert von Gravur-/Line-Art-Drucken) ----

def dome(xs, ys, cx, cy, rx, ry, ang=0.0, cone=False):
    """Kuppel (oder Kegel: gleichmäßige Höhenlinien) 0..1 innerhalb einer gedrehten Ellipse, sonst 0."""
    c, s_ = np.cos(ang), np.sin(ang)
    u = ((xs - cx) * c + (ys - cy) * s_) / rx
    v = (-(xs - cx) * s_ + (ys - cy) * c) / ry
    q = u * u + v * v
    if cone:
        return np.where(q < 1, 1 - np.sqrt(np.clip(q, 0, 1)), 0.0)
    return np.where(q < 1, np.sqrt(np.clip(1 - q, 0, 1)), 0.0)


def sunflower_relief(w, h, petals=17):
    """Halbe Sonnenblume am rechten Rand: Blütenblätter als einzelne Kegel (0,25–0,7), Mitte 0,9–1."""
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    cx, cy = w * 0.98, h * 0.5
    d = np.zeros((h, w))
    rng = np.random.default_rng(4)
    for i in range(petals):
        a = np.radians(90 + i * 180 / (petals - 1)) + rng.normal(0, 0.035)
        L = w * (0.36 + rng.normal(0, 0.02))
        px, py = cx + np.cos(a) * (w * 0.27 + L * 0.85), cy + np.sin(a) * (w * 0.27 + L * 0.85)
        pd = dome(xs, ys, px, py, L, w * 0.1, a, cone=True)
        d = np.maximum(d, np.where(pd > 0, 0.25 + 0.45 * pd, 0))
    cd = dome(xs, ys, cx, cy, w * 0.29, w * 0.29)
    return np.where(cd > 0, 0.9 + 0.1 * cd, d)


def cat_relief(w, h):
    """Katzengesicht als Relief: Kopf, Ohren, Wangen, Nase; Augenpartien flach (dort zeichnet die SVG-Ebene)."""
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    hx, hy = w * 0.5, h * 0.54
    head = dome(xs, ys, hx, hy, w * 0.44, h * 0.25, cone=True)
    from PIL import ImageDraw
    ear = Image.new('L', (w, h), 0); dd = ImageDraw.Draw(ear)
    dd.polygon([(w * 0.1, h * 0.42), (w * 0.17, h * 0.2), (w * 0.42, h * 0.33)], fill=255)
    dd.polygon([(w * 0.58, h * 0.33), (w * 0.83, h * 0.2), (w * 0.9, h * 0.42)], fill=255)
    ears = pillow(np.asarray(ear).astype(np.float64) / 255, (w * 0.008, w * 0.02, w * 0.035)) * 0.55
    cheeks = np.maximum(dome(xs, ys, w * 0.4, h * 0.645, w * 0.15, h * 0.07, cone=True),
                        dome(xs, ys, w * 0.6, h * 0.645, w * 0.15, h * 0.07, cone=True))
    rel = np.maximum(head * 0.6, ears) + 0.16 * cheeks
    inside = (head > 0) | (ears > 0.02)
    d = np.where(inside, 0.08 + 0.85 * np.clip(rel / rel.max(), 0, 1), 0)
    # Augenpartien weich abflachen (dort zeichnet die SVG-Ebene die Augen)
    eyes = np.zeros((h, w))
    for ex in (0.33, 0.67):
        eyes = np.maximum(eyes, dome(xs, ys, w * ex, h * 0.49, w * 0.13, h * 0.055) > 0)
    e = blurred(eyes, w * 0.025)
    level = float(np.median(d[eyes > 0])) if (eyes > 0).any() else 0.5
    d = np.where(inside, d * (1 - e) + level * e, d)
    return d


def svg_doc(body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{AW}mm" height="{AH}mm" viewBox="0 0 {w} {h}" '
            f'fill="none" stroke="#000">{body}</svg>')


def cat_details():
    """Augen (Mandelform, Iris, Schlitzpupille), Nase, Mund und Schnurrhaare als feine Linien."""
    P = []
    for ex in (0.33, 0.67):
        x, y, a, b = w * ex, h * 0.49, w * 0.11, h * 0.042
        P.append(f'<path d="M{x-a},{y} Q{x},{y-2*b} {x+a},{y} Q{x},{y+2*b} {x-a},{y} Z"/>')
        P.append(f'<circle cx="{x}" cy="{y}" r="{w*0.055}"/>')
        for k in (1, 0.66, 0.33):
            P.append(f'<ellipse cx="{x}" cy="{y}" rx="{w*0.013*k}" ry="{h*0.034*k}"/>')
    nx, ny = w * 0.5, h * 0.585
    P.append(f'<path d="M{nx-w*0.04},{ny-h*0.012} L{nx+w*0.04},{ny-h*0.012} L{nx},{ny+h*0.012} Z"/>')
    P.append(f'<path d="M{nx},{ny+h*0.012} L{nx},{ny+h*0.03} Q{nx-w*0.02},{ny+h*0.05} {nx-w*0.08},{ny+h*0.045}"/>')
    P.append(f'<path d="M{nx},{ny+h*0.03} Q{nx+w*0.02},{ny+h*0.05} {nx+w*0.08},{ny+h*0.045}"/>')
    for side in (-1, 1):
        sx = nx + side * w * 0.12
        for k, dy in enumerate((-0.012, 0.0, 0.014)):
            y0 = ny + h * (0.035 + dy)
            P.append(f'<path d="M{sx},{y0} Q{nx+side*w*0.3},{y0-h*0.01+k*h*0.008} {nx+side*w*0.47},{y0+h*(k-1)*0.03}"/>')
    return svg_doc(''.join(P))


def svg_layer(name, svg, pens=None, combine='over'):
    L = layer(name, 'svgImport', {'fit': 'actual', 'penMode': 'first', 'tolerance': 0.08}, pens=pens, combine=combine)
    L['svgText'] = svg; L['svgName'] = name + '.svg'
    return L


TONE = lambda lo, hi: {'type': 'tone', 'toneMin': lo, 'toneMax': hi, 'soft': 0.02, 'invert': False, 'clip': True}

# 2) Sonnenblume – halbe Blüte am rechten Rand, Linien um die Blätter, Punkte-Mitte, ruhiger Hintergrund
project('02_sonnenblume', PAPER, [pen('Schwarz', '#1a1a1a', 0.3)],
        [layer('Hintergrund', 'waves', {'spacing': 1.2, 'amp': 0, 'wlLight': 6, 'wlDark': 6, 'shape': 'sine',
                                        'angle': 0, 'penAngle': 0, 'skip': 0}),
         layer('Blütenblätter', 'contours', {'levels': 30, 'smooth': 0.9, 'minDark': 0.24, 'minLen': 1.5},
               mask=TONE(0.2, 0.8), combine='cut'),
         layer('Mitte', 'stipple', {'points': 1400, 'iters': 20, 'gamma': 1, 'dot': 'circle', 'rMin': 0.2, 'rMax': 0.32},
               mask=TONE(0.85, 1), combine='cut')],
        to_png(sunflower_relief(w, h)), mode='mono')

# 3) Katze & Mond – Op-Art: nur parallele Linien; in Katze und Mond laufen sie in anderem Winkel

def catmull(points, n=24, closed=True):
    """Glatte Kurve durch die Stützpunkte (Catmull-Rom)."""
    P = points + points[:3] if closed else [points[0]] + points + [points[-1]]
    out = []
    for i in range(len(P) - 3):
        p0, p1, p2, p3 = (np.array(P[i + k], float) for k in range(4))
        for t in np.linspace(0, 1, n, endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)))
    return out


def cat_and_moon(w, h):
    """Sitzende Katze von hinten (Ohren, Kopf, schmaler Hals, runder Rücken, eingerollter Schwanz) + Mond."""
    from PIL import ImageDraw
    img = Image.new('L', (w, h), 0); d = ImageDraw.Draw(img)
    S, X0, Y0 = w * 0.74, w * 0.06, h * 0.4           # Katze: Breite S, linke obere Ecke
    P = lambda x, y: (X0 + x * S, Y0 + y * S)
    body = [(0.41, 0.10), (0.50, 0.085), (0.59, 0.10), (0.66, 0.155), (0.67, 0.27), (0.60, 0.37), (0.62, 0.45),
            (0.73, 0.58), (0.80, 0.76), (0.79, 0.93), (0.70, 1.02), (0.50, 1.045), (0.30, 1.02), (0.21, 0.93),
            (0.20, 0.76), (0.27, 0.58), (0.38, 0.45), (0.40, 0.37), (0.33, 0.27), (0.34, 0.155)]
    d.polygon([P(*q) for q in catmull(body)], fill=255)
    for ear in ([(0.335, 0.17), (0.36, 0.015), (0.45, 0.105)], [(0.55, 0.105), (0.64, 0.015), (0.665, 0.17)]):
        d.polygon([P(*q) for q in ear], fill=255)
    tail = catmull([(0.70, 1.0), (0.84, 1.03), (0.98, 0.97), (1.03, 0.84), (0.99, 0.72), (0.93, 0.69)], n=20, closed=False)
    d.line([P(*q) for q in tail], fill=255, width=int(S * 0.055), joint='curve')
    tx, ty = P(*tail[-1]); r = S * 0.0275; d.ellipse([tx - r, ty - r, tx + r, ty + r], fill=255)
    mask = np.asarray(img).astype(np.float64) / 255
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    moon = (np.hypot(xs - w * 0.7, ys - h * 0.17) <= w * 0.17).astype(np.float64)
    out = np.where(mask > 0.5, 1.0, np.where(moon > 0, 0.45, 0.0))
    return blurred(out, 0.6)


LINES = lambda ang, sp=1.1: {'spacing': sp, 'amp': 0, 'wlLight': 6, 'wlDark': 6, 'shape': 'sine', 'angle': ang, 'penAngle': 0, 'skip': 0}
project('03_katze_und_mond', PAPER, [pen('Nachtblau', '#22313f', 0.3)],
        [layer('Himmel', 'waves', LINES(0)),
         layer('Mond', 'waves', LINES(-35, 1.0), mask=TONE(0.3, 0.6), combine='cut'),
         layer('Katze', 'waves', LINES(14, 1.0), mask=TONE(0.75, 1), combine='cut')],
        to_png(cat_and_moon(w, h)), mode='mono')


# 6) Katze im Mondlicht – im Stil eines Linien-Holzstichs: Himmel waagerecht, Mond in Ringen,
#    Katze aus Höhenlinien entlang ihrer Form, Dachfirst aus Wellenlinien. Ein Stift (Nachtblau).
def cat_moon_scene(w, h):
    from PIL import ImageDraw
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    out = np.zeros((h, w))
    moon = np.hypot(xs - w * 0.5, ys - h * 0.36) <= w * 0.42
    out[moon] = 0.3
    roof_top = h * 0.84 + (xs - w * 0.5) * 0.06                  # leicht schräger Dachfirst
    roof = ys > roof_top
    out[roof] = 0.45
    # sitzende Katze von hinten (Form aus „Katze & Mond“), groß vor dem Mond, sitzt auf dem First
    img = Image.new('L', (w, h), 0); d = ImageDraw.Draw(img)
    S, X0, Y0 = w * 0.62, w * 0.19, h * 0.41
    P = lambda x, y: (X0 + x * S, Y0 + y * S)
    body = [(0.41, 0.10), (0.50, 0.085), (0.59, 0.10), (0.66, 0.155), (0.67, 0.27), (0.60, 0.37), (0.62, 0.45),
            (0.73, 0.58), (0.80, 0.76), (0.79, 0.93), (0.70, 1.02), (0.50, 1.045), (0.30, 1.02), (0.21, 0.93),
            (0.20, 0.76), (0.27, 0.58), (0.38, 0.45), (0.40, 0.37), (0.33, 0.27), (0.34, 0.155)]
    d.polygon([P(*q) for q in catmull(body)], fill=255)
    for ear in ([(0.335, 0.17), (0.36, 0.015), (0.45, 0.105)], [(0.55, 0.105), (0.64, 0.015), (0.665, 0.17)]):
        d.polygon([P(*q) for q in ear], fill=255)
    tail = catmull([(0.30, 1.0), (0.12, 1.04), (-0.02, 0.98), (-0.08, 0.86), (-0.05, 0.74), (0.01, 0.70)], n=20, closed=False)
    d.line([P(*q) for q in tail], fill=255, width=int(S * 0.12), joint='curve')
    for q in tail[::2]:
        qx, qy = P(*q); rr = S * 0.06; d.ellipse([qx - rr, qy - rr, qx + rr, qy + rr], fill=255)
    tx, ty = P(*tail[-1]); r = S * 0.06; d.ellipse([tx - r, ty - r, tx + r, ty + r], fill=255)
    cat = np.asarray(img).astype(np.float64) / 255 > 0.5
    # Abstand zum Rand → Höhenlinien in gleichmäßigem Abstand nach innen (wie die Linien im Walschwanz)
    from scipy.ndimage import distance_transform_edt
    dist = distance_transform_edt(cat)
    relief = np.sqrt(dist / max(dist.max(), 1e-6))          # Wurzel: außen etwas dichter, innen ruhiger
    out = np.where(cat, 0.6 + 0.4 * relief, out)
    return blurred(out, 0.6)


project('06_katze_im_mondlicht', PAPER, [pen('Nachtblau', '#1f3352', 0.3)],
        [layer('Himmel', 'waves', LINES(0, 1.0)),
         layer('Mond', 'spiral', {'mode': 'rings', 'spacing': 1.1, 'amp': 0, 'wlLight': 5, 'wlDark': 5,
                                  'cx': 50, 'cy': 36, 'skip': 0}, mask=TONE(0.2, 0.38), combine='cut'),
         layer('Dach', 'waves', {'spacing': 1.0, 'amp': 0.45, 'wlLight': 7, 'wlDark': 7, 'shape': 'sine',
                                 'angle': 3.5, 'penAngle': 0, 'skip': 0}, mask=TONE(0.4, 0.5), combine='cut'),
         layer('Katze', 'contours', {'levels': 60, 'smooth': 0.4, 'minDark': 0.55, 'minLen': 1.5},
               mask=TONE(0.56, 1), combine='cut')],
        to_png(cat_moon_scene(w, h)), mode='mono')
