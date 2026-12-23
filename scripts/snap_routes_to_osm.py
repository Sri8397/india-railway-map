#!/usr/bin/env python3
"""Snap all station-to-station train route segments onto real curved OpenStreetMap railway tracks."""

import heapq
import json
import math
import os
import time
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw_data")
OUT = os.path.join(ROOT, "public", "data")
SERVER_DATA = os.path.join(ROOT, "server_data")


def douglas_peucker(pts, eps=0.00012):
    if len(pts) <= 2:
        return pts
    ax, ay = pts[0]
    bx, by = pts[-1]
    dx, dy = bx - ax, by - ay
    denom = dx * dx + dy * dy
    max_d2 = -1.0
    idx = 0
    for i in range(1, len(pts) - 1):
        px, py = pts[i]
        if denom == 0.0:
            d2 = (px - ax) ** 2 + (py - ay) ** 2
        else:
            t = ((px - ax) * dx + (py - ay) * dy) / denom
            t = 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)
            cx, cy = ax + t * dx, ay + t * dy
            d2 = (px - cx) ** 2 + (py - cy) ** 2
        if d2 > max_d2:
            max_d2 = d2
            idx = i
    if max_d2 > eps * eps:
        left = douglas_peucker(pts[: idx + 1], eps)
        right = douglas_peucker(pts[idx:], eps)
        return left[:-1] + right
    return [pts[0], pts[-1]]


def build_osm_graph():
    t0 = time.time()
    rw = json.load(open(os.path.join(RAW, "railways.geojson"), "r", encoding="utf-8"))
    raw_adj = defaultdict(dict)
    for feat in rw["features"]:
        p = feat.get("properties") or {}
        g = feat.get("geometry") or {}
        if p.get("railway") != "rail" or g.get("type") != "LineString":
            continue
        coords = g["coordinates"]
        for i in range(len(coords) - 1):
            u = (round(coords[i][0], 5), round(coords[i][1], 5))
            v = (round(coords[i + 1][0], 5), round(coords[i + 1][1], 5))
            if u == v:
                continue
            d = math.hypot((v[0] - u[0]) * 0.92, v[1] - u[1])
            if v not in raw_adj[u] or d < raw_adj[u][v]:
                raw_adj[u][v] = d
                raw_adj[v][u] = d

    # Spatial grid (0.02 deg) over raw OSM vertices for precise station snapping
    grid = defaultdict(list)
    for u in raw_adj:
        grid[(int(u[0] * 50), int(u[1] * 50))].append(u)

    # Lightly stitch tiny (<25m) endpoint gaps at switches/crossings
    dead_ends = [u for u, nbrs in raw_adj.items() if len(nbrs) == 1]
    for u in dead_ends:
        gx, gy = int(u[0] * 50), int(u[1] * 50)
        best_v = None
        best_d = 0.00028  # ~30m
        existing = raw_adj[u]
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for v in grid.get((gx + dx, gy + dy), ()):
                    if v == u or v in existing:
                        continue
                    d = math.hypot((v[0] - u[0]) * 0.92, v[1] - u[1])
                    if d < best_d:
                        best_d = d
                        best_v = v
        if best_v is not None:
            raw_adj[u][best_v] = best_d
            raw_adj[best_v][u] = best_d

    print(f"Built OSM graph ({len(raw_adj)} nodes) in {time.time() - t0:.2f}s")
    return raw_adj, grid


def nearest_osm_nodes(lon, lat, grid, k=4, max_deg=0.025):
    gx, gy = int(lon * 50), int(lat * 50)
    cands = []
    max_d2 = max_deg * max_deg
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for u in grid.get((gx + dx, gy + dy), ()):
                d2 = (u[0] - lon) ** 2 + (u[1] - lat) ** 2
                if d2 <= max_d2:
                    cands.append((d2, u))
    cands.sort()
    return [u for _, u in cands[:k]]


def route_segment(a, b, raw_adj, grid):
    starts = nearest_osm_nodes(a[0], a[1], grid, k=4)
    goals = nearest_osm_nodes(b[0], b[1], grid, k=4)
    if not starts or not goals:
        return None
    goal_set = set(goals)
    gx0 = sum(g[0] for g in goals) / len(goals)
    gy0 = sum(g[1] for g in goals) / len(goals)
    straight = math.hypot((b[0] - a[0]) * 0.92, b[1] - a[1])
    max_cost = max(straight * 2.4 + 0.12, 0.25)
    max_expansions = 120000 if straight > 0.6 else 45000

    pq = []
    dist = {}
    prev = {}
    for s in starts:
        h = math.hypot((s[0] - gx0) * 0.92, s[1] - gy0)
        dist[s] = 0.0
        heapq.heappush(pq, (h, 0.0, s))

    expansions = 0
    while pq and expansions < max_expansions:
        _, g, u = heapq.heappop(pq)
        if u in goal_set:
            path = [u]
            while u in prev:
                u = prev[u]
                path.append(u)
            path.reverse()
            simp = douglas_peucker(path, eps=0.00012)
            return [[round(p[0], 4), round(p[1], 4)] for p in simp]
        if g > dist.get(u, 1e9):
            continue
        expansions += 1
        for v, w in raw_adj[u].items():
            ng = g + w
            if ng > max_cost:
                continue
            if ng < dist.get(v, 1e9):
                dist[v] = ng
                prev[v] = u
                h = math.hypot((v[0] - gx0) * 0.92, v[1] - gy0)
                heapq.heappush(pq, (ng + h, ng, v))
    return None


def seg_key(a, b):
    return f"{a[0]:.4f},{a[1]:.4f}|{b[0]:.4f},{b[1]:.4f}"


def main():
    trains_path = os.path.join(SERVER_DATA, "trains.json")
    corridors_path = os.path.join(OUT, "route_corridors.geojson")
    seg_cache_path = os.path.join(SERVER_DATA, "osm_segments.json")

    trains = json.load(open(trains_path, "r", encoding="utf-8"))
    corridors = json.load(open(corridors_path, "r", encoding="utf-8"))
    stations_path = os.path.join(SERVER_DATA, "stations.json")
    station_coords = {}
    if os.path.exists(stations_path):
        for st in json.load(open(stations_path, "r", encoding="utf-8")):
            if st.get("code") and st.get("lon") is not None and st.get("lat") is not None:
                station_coords[str(st["code"]).upper()] = (st["lon"], st["lat"])

    existing_cache = {}
    if os.path.exists(seg_cache_path):
        try:
            existing_cache = json.load(open(seg_cache_path, "r", encoding="utf-8"))
        except Exception:
            existing_cache = {}

    # Collect unique point-to-point segments (including coarse >500m segments in VB/VBS)
    unique_pairs = {}
    for t in trains:
        is_vb = t.get("type") in ("VB", "VBS")
        coords = t.get("coords") or []
        for i in range(len(coords) - 1):
            a = (round(coords[i][0], 4), round(coords[i][1], 4))
            b = (round(coords[i + 1][0], 4), round(coords[i + 1][1], 4))
            if a == b:
                continue
            if is_vb and math.hypot(b[0] - a[0], b[1] - a[1]) < 0.008:
                continue
            p_ab = (a, b) if a < b else (b, a)
            k = seg_key(p_ab[0], p_ab[1])
            if k not in existing_cache:
                unique_pairs[k] = p_ab

    # Scraped/live trains often only have station coordinates.  Snap their
    # consecutive station pairs too, otherwise the client draws long straight
    # lines between stops.
    scraped_path = os.path.join(ROOT, os.environ.get("SAVED_DIR") or "saved", "scraped_trains.json")
    if os.path.exists(scraped_path):
        scraped = json.load(open(scraped_path, "r", encoding="utf-8"))
        for rec in scraped.values():
            coords = []
            for st in rec.get("stops", []):
                c = station_coords.get(str(st.get("code", "")).upper())
                if c:
                    coords.append(c)
            for i in range(len(coords) - 1):
                a = (round(coords[i][0], 4), round(coords[i][1], 4))
                b = (round(coords[i + 1][0], 4), round(coords[i + 1][1], 4))
                if a == b:
                    continue
                p_ab = (a, b) if a < b else (b, a)
                k = seg_key(p_ab[0], p_ab[1])
                if k not in existing_cache:
                    unique_pairs[k] = p_ab

    # Also ensure route_corridors edges are snapped
    for feat in corridors.get("features", []):
        if feat.get("properties", {}).get("tier") == "vb":
            continue
        coords = feat.get("geometry", {}).get("coordinates") or []
        if len(coords) == 2:
            a = (round(coords[0][0], 4), round(coords[0][1], 4))
            b = (round(coords[1][0], 4), round(coords[1][1], 4))
            if a != b:
                p_ab = (a, b) if a < b else (b, a)
                k = seg_key(p_ab[0], p_ab[1])
                if k not in existing_cache:
                    unique_pairs[k] = p_ab

    print(f"Unique uncached segments to snap: {len(unique_pairs)} (already cached: {len(existing_cache)})")

    if unique_pairs:
        raw_adj, grid = build_osm_graph()
        t0 = time.time()
        snapped = 0
        failed = 0
        for idx, (k, (a, b)) in enumerate(unique_pairs.items(), 1):
            poly = route_segment(a, b, raw_adj, grid)
            if poly and len(poly) >= 2:
                existing_cache[k] = poly
                snapped += 1
            else:
                failed += 1
            if idx % 1000 == 0:
                print(f"  progress {idx}/{len(unique_pairs)}: snapped={snapped}, fallback={failed} ({time.time() - t0:.1f}s)")
        print(f"Snapped {snapped} segments, fallback straight {failed} in {time.time() - t0:.1f}s")

        with open(seg_cache_path, "w", encoding="utf-8") as f:
            json.dump(existing_cache, f, separators=(",", ":"))

    # Upgrade route_corridors.geojson to curved OSM geometry
    upgraded_corridors = 0
    for feat in corridors.get("features", []):
        if feat.get("properties", {}).get("tier") == "vb":
            continue
        coords = feat.get("geometry", {}).get("coordinates") or []
        if len(coords) == 2:
            a = (round(coords[0][0], 4), round(coords[0][1], 4))
            b = (round(coords[1][0], 4), round(coords[1][1], 4))
            if a == b:
                continue
            p_ab = (a, b) if a < b else (b, a)
            poly = existing_cache.get(seg_key(p_ab[0], p_ab[1]))
            if poly and len(poly) >= 2:
                if a != p_ab[0]:
                    poly = list(reversed(poly))
                feat["geometry"]["coordinates"] = poly
                upgraded_corridors += 1

    with open(corridors_path, "w", encoding="utf-8") as f:
        json.dump(corridors, f, separators=(",", ":"))

    print(
        f"Saved osm_segments.json ({os.path.getsize(seg_cache_path) / 1024:.1f} KB) and upgraded {upgraded_corridors} corridors ({os.path.getsize(corridors_path) / 1024:.1f} KB)"
    )


if __name__ == "__main__":
    main()
