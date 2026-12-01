"""Frei erfundene Katze im Gravur-Stil (eigene Illustration, keine Vorlage).

Fell als Strömungslinien entlang einer konstruierten Fellrichtung (vom Nasenrücken nach außen, um die Augen
herum, in den Ohren zur Spitze), Schattierung über den Linienabstand, Augen/Nase/Mund/Schnurrhaare als
Einzellinien. Ausgabe: 05_katze_gezeichnet.ppsproj (10 × 15 cm hochkant) mit einer SVG-Ebene.
Aufruf:  python make_cat_drawing.py
"""
import math
import random

import numpy as np

from make_designs import to_png, pen, layer, project

W, H = 84.0, 134.0                      # Zeichenfläche in mm (10 × 15 cm, 8 mm Rand)
rnd = random.Random(11)

# ---------------- Anatomie (mm) ----------------
HX, HY, HRX, HRY = 42.0, 66.0, 32.0, 30.0           # Kopf
NOSE = (42.0, 78.0)                                  # Nasenspitze
EYES = [(28.5, 62.0, -0.14), (55.5, 62.0, 0.14)]     # Augen (x, y, Neigung: äußerer Winkel nach oben)
EYE_A, EYE_B = 8.2, 4.6                              # halbe Breite / Höhe der Mandelform
EARS = [((9.0, 14.0), (8.0, 52.0), (31.0, 38.0)),    # (Spitze, äußere Basis, innere Basis)
        ((75.0, 14.0), (76.0, 52.0), (53.0, 38.0))]


def tri_inside(p, a, b, c):
    def s(p1, p2, p3):
        return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])
    d1, d2, d3 = s(p, a, b), s(p, b, c), s(p, c, a)
    return not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0))


def shrink(tri, f, toward=None):
    cx = sum(q[0] for q in tri) / 3 if toward is None else toward[0]
    cy = sum(q[1] for q in tri) / 3 if toward is None else toward[1]
    return tuple((cx + (q[0] - cx) * f, cy + (q[1] - cy) * f) for q in tri)


INNER_EARS = [shrink(e, 0.55, ((e[0][0] * 0.35 + (e[1][0] + e[2][0]) * 0.325), (e[0][1] * 0.35 + (e[1][1] + e[2][1]) * 0.325))) for e in EARS]


def head_norm(x, y):
    """< 1 innerhalb des Kopfes; Wangen etwas breiter, unten leicht gezackter Fellkranz."""
    dy = (y - HY) / HRY
    rx = HRX * (1 + 0.1 * math.exp(-((y - 74) / 9) ** 2))
    th = math.atan2(y - HY, x - HX)
    ruff = 1 + (0.035 * math.sin(14 * th) if y > HY + 4 else 0)
    return math.hypot((x - HX) / rx, dy) / ruff


def in_ear(x, y):
    return any(tri_inside((x, y), *e) for e in EARS)


def in_chest(x, y):
    """Halskragen/Brust: wird nach unten etwas breiter und endet weich gerundet (kein Block bis zum Rand)."""
    top = HY + HRY * 0.55
    if y < top:
        return False
    t = (y - top) / 34.0                                  # 0 oben … 1 unten
    if t > 1:
        return False
    half = 24 + 10 * t
    bottom_round = math.sqrt(max(0.0, 1 - max(0.0, t - 0.55) ** 2 / 0.45 ** 2))
    return abs(x - HX) < half * bottom_round


def inside(x, y):
    return 0 < x < W and 0 < y < H and (head_norm(x, y) < 1 or in_ear(x, y) or in_chest(x, y))


def eye_local(x, y, e):
    ex, ey, t = e
    c, s = math.cos(-t), math.sin(-t)
    return (x - ex) * c - (y - ey) * s, (x - ex) * s + (y - ey) * c


def in_eye(x, y, pad=0.0):
    for e in EYES:
        u, v = eye_local(x, y, e)
        a = EYE_A + pad
        if abs(u) < a:
            hb = (EYE_B + pad) * (1 - (u / a) ** 2)
            if abs(v) < hb:
                return True
    return False


def in_nose(x, y, pad=0.0):
    nx, ny = NOSE
    return ny - 4.5 - pad < y < ny + 1.2 + pad and abs(x - nx) < (y - (ny - 4.5 - pad)) * 0.0 + 4.2 + pad - max(0, y - (ny - 1.5)) * 1.1


def blocked(x, y):
    return in_eye(x, y, 0.9) or in_nose(x, y, 0.8) or any(tri_inside((x, y), *ie) for ie in INNER_EARS)


# ---------------- Fellrichtung ----------------
def field(x, y):
    for (tip, b1, b2) in EARS:
        if tri_inside((x, y), tip, b1, b2):
            bx, by = (b1[0] + b2[0]) / 2, (b1[1] + b2[1]) / 2
            vx, vy = tip[0] - x * 0.3 - bx * 0.7, tip[1] - y * 0.3 - by * 0.7
            n = math.hypot(vx, vy) or 1
            return vx / n, vy / n
    if in_chest(x, y) and head_norm(x, y) >= 1:
        vx, vy = (x - HX) / 30 * 0.45, 1.0
        n = math.hypot(vx, vy)
        return vx / n, vy / n
    nx, ny = NOSE[0], NOSE[1] - 6           # Wirbel am Nasenrücken
    vx, vy = x - nx, y - ny
    r = math.hypot(vx, vy) or 1
    vx, vy = vx / r, vy / r
    # Wangen: Fell fällt nach außen-unten; Stirn: nach oben zu den Ohren
    side = max(0.0, (abs(x - HX) - 12) / 18)
    vy += 0.35 * side * (1 if y > HY - 4 else -0.2)
    # um die Augen herumführen
    for (ex, ey, t) in EYES:
        d = math.hypot(x - ex, y - ey)
        if d < 15:
            tx, ty = -(y - ey) / d, (x - ex) / d
            if tx * vx + ty * vy < 0:
                tx, ty = -tx, -ty
            w = max(0.0, min(1.0, 1 - (d - 9) / 6))
            vx, vy = vx * (1 - w) + tx * w, vy * (1 - w) + ty * w
    n = math.hypot(vx, vy) or 1
    return vx / n, vy / n


# ---------------- Schattierung → Linienabstand ----------------
def shade(x, y):
    hn = head_norm(x, y)
    rim = max(0.0, min(1.0, (hn - 0.62) / 0.38)) if hn < 1.05 else 0.7
    ring = max(math.exp(-((math.hypot(x - ex, y - ey) - 10.5) / 2.6) ** 2) for ex, ey, _ in EYES)
    bridge = math.exp(-((abs(x - HX) - 5.5) / 2.2) ** 2) if 58 < y < 76 else 0.0
    chin = math.exp(-((y - 95) / 4) ** 2) * math.exp(-((x - HX) / 10) ** 2)
    ear = 0.55 if in_ear(x, y) else 0.0
    chest = 0.05 + 0.3 * min(1, abs(x - HX) / 30) if in_chest(x, y) and hn >= 1 else 0.0
    forehead_mark = 0.45 * math.exp(-((x - HX) / 3.5) ** 2) * (1 if 36 < y < 56 else 0)   # Tabby-„M“ angedeutet
    s = 0.12 + 0.65 * rim + 0.55 * ring + 0.35 * bridge + 0.4 * chin + ear + chest + forehead_mark
    return max(0.0, min(1.0, s))


def sep(x, y):
    return 0.42 + (1 - shade(x, y)) * 0.95


# ---------------- Strömungslinien ----------------
class Grid:
    def __init__(self, cs):
        self.cs, self.cells = cs, {}

    def add(self, x, y, lid, idx):
        self.cells.setdefault((int(x // self.cs), int(y // self.cs)), []).append((x, y, lid, idx))

    def free(self, x, y, d, lid, idx):
        r = int(d // self.cs) + 1
        cx, cy = int(x // self.cs), int(y // self.cs)
        for i in range(cx - r, cx + r + 1):
            for j in range(cy - r, cy + r + 1):
                for (px, py, l2, i2) in self.cells.get((i, j), ()):
                    if l2 == lid and abs(i2 - idx) < 8:
                        continue
                    if (px - x) ** 2 + (py - y) ** 2 < d * d:
                        return False
        return True


def trace_fur():
    grid, lines, step = Grid(0.4), [], 0.28
    seeds = [(rnd.uniform(0, W), rnd.uniform(0, H)) for _ in range(26000)]
    for lid, (sx, sy) in enumerate(seeds):
        if not inside(sx, sy) or blocked(sx, sy) or not grid.free(sx, sy, sep(sx, sy), -1, 0):
            continue
        halves = []
        for sign in (1, -1):
            pts, x, y, prev = [], sx, sy, None
            for k in range(1, 220):
                vx, vy = field(x, y)
                if prev and vx * prev[0] + vy * prev[1] < 0:
                    vx, vy = -vx, -vy
                mx, my = x + vx * sign * step / 2, y + vy * sign * step / 2
                wx, wy = field(mx, my)
                if wx * vx + wy * vy < 0:
                    wx, wy = -wx, -wy
                nx, ny = x + wx * sign * step, y + wy * sign * step
                if not inside(nx, ny) or blocked(nx, ny):
                    break
                idx = k * sign
                if not grid.free(nx, ny, sep(nx, ny) * 0.92, lid, idx):
                    break
                pts.append((nx, ny)); grid.add(nx, ny, lid, idx)
                x, y, prev = nx, ny, (wx, wy)
            halves.append(pts)
        grid.add(sx, sy, lid, 0)
        line = halves[1][::-1] + [(sx, sy)] + halves[0]
        if len(line) * step >= 2.2:
            lines.append(line)
    return lines


# ---------------- Details ----------------
def poly(pts, closed=False):
    if closed:
        pts = pts + [pts[0]]
    return 'M' + ' L'.join(f'{x:.2f},{y:.2f}' for x, y in pts)


def ellipse_pts(cx, cy, rx, ry, n=48, rot=0.0):
    c, s = math.cos(rot), math.sin(rot)
    return [(cx + rx * math.cos(a) * c - ry * math.sin(a) * s, cy + rx * math.cos(a) * s + ry * math.sin(a) * c)
            for a in np.linspace(0, 2 * math.pi, n, endpoint=False)]


def eye_paths(e):
    ex, ey, t = e
    c, s = math.cos(t), math.sin(t)
    to_w = lambda u, v: (ex + u * c - v * s, ey + u * s + v * c)
    out = []
    for grow in (0.0, 0.3):                                       # Lidrand doppelt für Gewicht
        a, b = EYE_A + grow, EYE_B + grow
        upper = [to_w(u, -b * (1 - (u / a) ** 2) * (1.08 if u < 0 else 0.95)) for u in np.linspace(-a, a, 40)]
        lower = [to_w(u, b * (1 - (u / a) ** 2) * 0.92) for u in np.linspace(a, -a, 40)]
        out.append(poly(upper + lower, closed=True))
    iris_r, hx, hy = 4.9, -1.7, -1.9                             # Iris, Glanzpunkt (lokal)
    def in_eye_local(u, v, m=0.35):
        return abs(u) < EYE_A - m and abs(v) < (EYE_B - m) * (1 - (u / EYE_A) ** 2)
    ring = [to_w(iris_r * math.cos(a), iris_r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 60)
            if in_eye_local(iris_r * math.cos(a), iris_r * math.sin(a))]
    if len(ring) > 2:
        out.append(poly(ring))                                    # feiner Iris-Ring (vom Lid beschnitten)
    for k in range(44):                                           # Iris-Strahlen nur im äußeren Bereich
        ang = k / 44 * 2 * math.pi + rnd.uniform(-0.04, 0.04)
        seg = []
        for r in np.linspace(2.7, iris_r * rnd.uniform(0.86, 0.97), 7):
            u, v = r * math.cos(ang), r * math.sin(ang)
            if not in_eye_local(u, v) or math.hypot(u - hx, v - hy) < 1.4:
                break
            seg.append(to_w(u, v))
        if len(seg) >= 2:
            out.append(poly(seg))
    for k, rr in enumerate(np.arange(1.05, 0.05, -0.2)):          # Schlitzpupille, gefüllt
        ry = 4.0 * rr / 1.05
        pts = [to_w(rr * math.cos(a), ry * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 36)]
        pts = [p for p in pts]
        out.append(poly(pts, closed=True))
    out.append(poly([to_w(hx + 1.0 * math.cos(a), hy + 1.0 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 20)], closed=True))
    return out


def nose_paths():
    nx, ny = NOSE
    shape = [(nx - 4.2, ny - 4.3), (nx + 4.2, ny - 4.3), (nx + 3.4, ny - 2.2), (nx + 0.9, ny + 0.6), (nx, ny + 1.0),
             (nx - 0.9, ny + 0.6), (nx - 3.4, ny - 2.2)]
    out = [poly(shape, closed=True)]
    for yy in np.arange(ny - 3.9, ny + 0.8, 0.38):               # Schraffur
        xs = []
        for i in range(len(shape)):
            (x1, y1), (x2, y2) = shape[i], shape[(i + 1) % len(shape)]
            if (y1 - yy) * (y2 - yy) < 0:
                xs.append(x1 + (yy - y1) * (x2 - x1) / (y2 - y1))
        if len(xs) >= 2:
            out.append(poly([(min(xs) + 0.25, yy), (max(xs) - 0.25, yy)]))
    out.append(poly([(nx, ny + 1.0), (nx, ny + 4.2)]))            # Nasenrinne
    for sgn in (-1, 1):                                           # Mund
        out.append(poly([(nx + sgn * 0.3 * t * t * 20 / 20 + sgn * t * 6.5, ny + 4.2 + math.sin(t * math.pi) * 2.2) for t in np.linspace(0, 1, 16)]))
    return out


def whisker_paths():
    out = []
    nx, ny = NOSE
    for sgn in (-1, 1):
        for r, row in enumerate((ny + 3.2, ny + 5.2, ny + 7.2)):  # Schnurrhaar-Punkte
            for k in range(4):
                cx, cy = nx + sgn * (4.5 + k * 2.2 + r * 0.6), row + k * 0.25
                out.append(poly(ellipse_pts(cx, cy, 0.28, 0.28, 10), closed=True))
        for k, (dy, length, droop) in enumerate(((1.5, 40, -5), (3.6, 44, 1), (5.8, 41, 6), (7.6, 36, 11))):
            x0, y0 = nx + sgn * 12, ny + dy
            pts = []
            for t in np.linspace(0, 1, 30):
                pts.append((x0 + sgn * length * t, y0 + droop * t * t - 3.5 * math.sin(t * math.pi) * (1 - k * 0.2)))
            out.append(poly([p for p in pts if 0 < p[0] < W]))
        for k, (dx, dy) in enumerate(((7, -6), (11, -4))):        # Augenbrauen-Schnurrhaare
            x0, y0 = HX + sgn * dx, 50.5 - k * 0.8
            out.append(poly([(x0 + sgn * 13 * t, y0 + dy * t - 6 * t * (1 - t)) for t in np.linspace(0, 1, 18)]))
    return out


def ear_paths():
    out = []
    for (tip, b1, b2), inner in zip(EARS, INNER_EARS):
        # äußere Ohrkante als weiche Kurve über die Spitze
        out.append(poly([b1, ((b1[0] + tip[0]) / 2 - (1.5 if b1[0] < HX else -1.5), (b1[1] + tip[1]) / 2), tip,
                         ((b2[0] + tip[0]) / 2, (b2[1] + tip[1]) / 2 + 1), b2]))
        it, ib1, ib2 = inner
        for k in range(7):                                        # Ohrhaare im hellen Innenohr
            f = (k + 1) / 8
            sx, sy = ib1[0] + (ib2[0] - ib1[0]) * f, ib1[1] + (ib2[1] - ib1[1]) * f
            out.append(poly([(sx, sy), (sx + (it[0] - sx) * 0.55 + rnd.uniform(-1, 1), sy + (it[1] - sy) * 0.55)]))
    return out


def build_svg():
    fur = trace_fur()
    parts = [poly(l) for l in fur]
    for e in EYES:
        parts += eye_paths(e)
    parts += nose_paths() + whisker_paths() + ear_paths()
    body = ''.join(f'<path d="{d}"/>' for d in parts)
    print(f'Fell-Linien: {len(fur)}, Pfade gesamt: {len(parts)}')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}mm" height="{H}mm" viewBox="0 0 {W} {H}" '
            f'fill="none" stroke="#000" stroke-width="0.3"><g transform="translate(0 12)">{body}</g></svg>')


if __name__ == '__main__':
    svg = build_svg()
    L = layer('Katze', 'svgImport', {'fit': 'actual', 'penMode': 'first', 'tolerance': 0.05})
    L['svgText'] = svg; L['svgName'] = 'katze.svg'
    blank = np.zeros((int(H * 4), int(W * 4)))
    project('05_katze_gezeichnet', {'w': 100, 'h': 150, 'margin': 8}, [pen('Schwarz', '#1a1a1a', 0.3)], [L],
            to_png(blank), mode='mono')
    open('05_katze_gezeichnet.svg', 'w', encoding='utf-8').write(svg)
