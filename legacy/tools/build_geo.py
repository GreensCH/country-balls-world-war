#!/usr/bin/env python3
"""Build projected country geometry for the game.

Source: Natural Earth 1:110m admin-0 countries (public domain).
Output: js/data/world.js  — screen-space polygons, label anchors, adjacency.

Usage:
  curl -o /tmp/ne110.geojson https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson
  python3 tools/build_geo.py /tmp/ne110.geojson
"""
import json
import math
import sys

W, H = 960, 600          # logical screen
MAP_TOP, MAP_BOTTOM = 64, 524
LAT_TOP, LAT_BOTTOM = 84.0, -58.0
Y_STRETCH = 1.14

COUNTRIES = [
    ("us", "United States of America"),
    ("ca", "Canada"),
    ("mx", "Mexico"),
    ("br", "Brazil"),
    ("ar", "Argentina"),
    ("gb", "United Kingdom"),
    ("fr", "France"),
    ("de", "Germany"),
    ("it", "Italy"),
    ("es", "Spain"),
    ("pl", "Poland"),
    ("se", "Sweden"),
    ("tr", "Turkey"),
    ("ru", "Russia"),
    ("eg", "Egypt"),
    ("ng", "Nigeria"),
    ("za", "South Africa"),
    ("cn", "China"),
    ("in", "India"),
    ("jp", "Japan"),
    ("id", "Indonesia"),
    ("au", "Australia"),
]

# Curated adjacency (geographic land borders + a few sea routes so every
# country is reachable). Hand-maintained: geometry is only used for drawing.
NEIGHBORS = {
    "us": ["ca", "mx", "gb"],
    "ca": ["us", "gb"],
    "mx": ["us", "br"],
    "br": ["mx", "ar", "fr", "ng"],
    "ar": ["br"],
    "gb": ["us", "ca", "fr", "se"],
    "fr": ["gb", "es", "de", "it", "br"],
    "de": ["fr", "it", "pl", "se"],
    "it": ["fr", "de", "es", "eg"],
    "es": ["fr", "it"],
    "pl": ["de", "ru", "se"],
    "se": ["gb", "de", "pl", "ru"],
    "ru": ["pl", "se", "cn", "tr", "jp"],
    "tr": ["ru", "eg"],
    "eg": ["it", "tr", "za", "ng"],
    "ng": ["eg", "za", "br"],
    "za": ["eg", "ng"],
    "cn": ["ru", "in", "id", "jp"],
    "in": ["cn", "id"],
    "jp": ["cn", "ru"],
    "id": ["cn", "in", "au"],
    "au": ["id"],
}


def project(lon, lat):
    x = (lon + 180.0) / 360.0 * W
    raw = (LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM) * (W * (LAT_TOP - LAT_BOTTOM) / 360.0)
    world_h = W * (LAT_TOP - LAT_BOTTOM) / 360.0 * Y_STRETCH
    y = MAP_TOP + (MAP_BOTTOM - MAP_TOP - world_h) / 2.0 + raw * Y_STRETCH
    return x, y


def simplify(points, tol):
    """Douglas-Peucker on screen-space points."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        ax, ay = points[a]
        bx, by = points[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy)
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = points[i]
            if norm == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                d = abs(dy * px - dx * py + bx * ay - by * ax) / norm
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return [p for p, k in zip(points, keep) if k]


def rings(feat):
    g = feat["geometry"]
    polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    out = []
    for poly in polys:
        for ring in poly[:1]:  # outer ring only
            pts = [(lon, lat) for lon, lat in ring]
            out.append(pts)
    return out


def ring_area(pts):
    a = 0.0
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
        a += x0 * y1 - x1 * y0
    return abs(a) / 2.0


def seg_dist(p, a, b):
    px, py = p
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def poly_min_dist(pts_a, pts_b):
    """Rough boundary distance in degrees (vertex-to-edge both ways, strided)."""
    best = 1e9
    step_a = max(1, len(pts_a) // 90)
    step_b = max(1, len(pts_b) // 90)
    for i in range(0, len(pts_a), step_a):
        p = pts_a[i]
        for j in range(0, len(pts_b) - 1, step_b):
            d = seg_dist(p, pts_b[j], pts_b[j + 1])
            if d < best:
                best = d
                if best < 1e-6:
                    return 0.0
    return best


def main(src):
    data = json.load(open(src))
    by_admin = {f["properties"]["ADMIN"]: f for f in data["features"]}

    countries = []
    for cid, admin in COUNTRIES:
        feat = by_admin[admin]
        props = feat["properties"]
        projected = []
        area = 0.0
        for raw in rings(feat):
            pts = [project(lon, lat) for lon, lat in raw]
            pts = simplify(pts, 0.55)
            if len(pts) < 4:
                continue
            a = ring_area(pts)
            if a < 12:
                continue
            area += a
            projected.append([[round(x, 1), round(y, 1)] for x, y in pts])
        lx, ly = project(props["LABEL_X"], props["LABEL_Y"])
        countries.append({
            "id": cid,
            "admin": admin,
            "area": round(area),
            "label": [round(lx, 1), round(ly, 1)],
            "rings": projected,
            "raw": [rings(feat)[0]] if False else None,
        })
        countries[-1].pop("raw")

    nb = {cid: list(NEIGHBORS[cid]) for cid, _ in COUNTRIES}
    for cid, ns in nb.items():
        for n in ns:
            if cid not in nb[n]:
                nb[n].append(cid)
    edges = {(min(a, b), max(a, b)) for a, ns in nb.items() for b in ns if a < b}

    # connectivity check
    seen, stack = {"us"}, ["us"]
    while stack:
        cur = stack.pop()
        for n in nb[cur]:
            if n not in seen:
                seen.add(n)
                stack.append(n)
    missing = [c for c, _ in COUNTRIES if c not in seen]

    out = {
        "note": "Generated by tools/build_geo.py from Natural Earth 110m (public domain).",
        "w": W, "h": H,
        "map": {"top": MAP_TOP, "bottom": MAP_BOTTOM},
        "countries": [
            {k: c[k] for k in ("id", "admin", "area", "label", "rings")} | {"nb": nb[c["id"]]}
            for c in countries
        ],
    }
    dest = "js/data/world.js"
    with open(dest, "w") as f:
        f.write("// Generated by tools/build_geo.py — Natural Earth 110m (public domain).\n")
        f.write("export const WORLD = ")
        json.dump(out, f, separators=(",", ":"))
        f.write(";\n")

    print(f"wrote {dest}")
    print("countries:", len(countries), "points:", sum(len(r) for c in countries for r in c["rings"]))
    print("unreachable:", missing)
    for k in nb:
        print(" ", k, "->", ",".join(nb[k]))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "/tmp/ne110.geojson")
