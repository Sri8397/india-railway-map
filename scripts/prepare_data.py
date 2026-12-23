#!/usr/bin/env python3
"""Prepare compact, web-ready GeoJSON and search data for the India Railway Map app."""

import heapq
import json
import math
import os
import re
import shutil
from collections import Counter, defaultdict, deque

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw_data")
OUT = os.path.join(ROOT, "public", "data")
SERVER_DATA = os.path.join(ROOT, "server_data")

os.makedirs(OUT, exist_ok=True)
os.makedirs(SERVER_DATA, exist_ok=True)

# 1. Copy railways.pmtiles if not already copied
pmtiles_src = os.path.join(RAW, "railways.pmtiles")
pmtiles_dst = os.path.join(OUT, "railways.pmtiles")
if os.path.exists(pmtiles_src) and not os.path.exists(pmtiles_dst):
    shutil.copy2(pmtiles_src, pmtiles_dst)


def round_coords(coords, decimals=4):
    if isinstance(coords[0], (int, float)):
        return [round(coords[0], decimals), round(coords[1], decimals)]
    return [round_coords(c, decimals) for c in coords]


def simplify_ring(ring, step=1):
    if len(ring) <= 12 or step <= 1:
        return ring
    simplified = ring[::step]
    if simplified[-1] != ring[-1]:
        simplified.append(ring[-1])
    return simplified if len(simplified) >= 4 else ring


def point_in_ring(lon, lat, ring):
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def find_state_for_point(lon, lat, state_polys):
    for name, bbox, geom_type, coords in state_polys:
        if not (bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]):
            continue
        if geom_type == "Polygon":
            if point_in_ring(lon, lat, coords[0]):
                return name
        elif geom_type == "MultiPolygon":
            for poly in coords:
                if point_in_ring(lon, lat, poly[0]):
                    return name
    return ""


def decode_polyline(encoded):
    coords = []
    index = lat = lng = 0
    n = len(encoded)
    while index < n:
        for is_lng in (False, True):
            shift = result = 0
            while True:
                b = ord(encoded[index]) - 63
                index += 1
                result |= (b & 0x1F) << shift
                shift += 5
                if b < 0x20:
                    break
            delta = ~(result >> 1) if (result & 1) else (result >> 1)
            if is_lng:
                lng += delta
            else:
                lat += delta
        coords.append([round(lng / 1e5, 4), round(lat / 1e5, 4)])
    return coords


def hhmm_to_mins(s):
    if not s or ":" not in s:
        return None
    try:
        h, m = s.split(":")[:2]
        # Overnight timetables sometimes use "03:05+1" rather than a day column.
        m = str(m).split("+")[0]
        return int(h) * 60 + int(m)
    except Exception:
        return None


# 2. Prepare India states with pastel palette inspired by the reference map
STATE_PALETTE = {
    "Jammu and Kashmir": "#eef1f5",
    "Himachal Pradesh": "#baf2fc",
    "Punjab": "#d7f7c8",
    "Chandigarh": "#fafaac",
    "Uttaranchal": "#f9dce8",
    "Haryana": "#fafaac",
    "Delhi": "#f9dce8",
    "Rajasthan": "#d7f7c8",
    "Uttar Pradesh": "#fafaac",
    "Bihar": "#f9dce8",
    "Sikkim": "#d7f7c8",
    "Arunachal Pradesh": "#eef1f5",
    "Nagaland": "#f9dce8",
    "Manipur": "#d7f7c8",
    "Mizoram": "#fafaac",
    "Tripura": "#f9dce8",
    "Meghalaya": "#fafaac",
    "Assam": "#baf2fc",
    "West Bengal": "#f9dce8",
    "Jharkhand": "#fafaac",
    "Orissa": "#f9dce8",
    "Chhattisgarh": "#fbd7b5",
    "Madhya Pradesh": "#e5ddf5",
    "Gujarat": "#f9dce8",
    "Daman and Diu": "#fafaac",
    "Dadra and Nagar Haveli": "#fafaac",
    "Maharashtra": "#e5ddf5",
    "Goa": "#d7f7c8",
    "Andhra Pradesh": "#fafaac",
    "Karnataka": "#d7f7c8",
    "Kerala": "#e5ddf5",
    "Tamil Nadu": "#baf2fc",
    "Puducherry": "#f9dce8",
    "Andaman and Nicobar": "#d7f7c8",
    "Lakshadweep": "#d7f7c8",
}

with open(os.path.join(RAW, "india_states.geojson"), "r", encoding="utf-8") as f:
    states = json.load(f)

clean_states = {"type": "FeatureCollection", "features": []}
for feat in states["features"]:
    name = feat["properties"].get("NAME_1", "Unknown")
    geom = feat["geometry"]
    coords = round_coords(geom["coordinates"], 4)
    # Lightly thin huge rings (>500 pts) for smooth initial load while keeping crisp shapes
    if geom["type"] == "Polygon":
        coords = [simplify_ring(r, 2 if len(r) > 400 else 1) for r in coords]
    elif geom["type"] == "MultiPolygon":
        coords = [[simplify_ring(r, 2 if len(r) > 400 else 1) for r in poly] for poly in coords]

    clean_states["features"].append({
        "type": "Feature",
        "properties": {
            "name": "Odisha" if name == "Orissa" else ("Uttarakhand" if name == "Uttaranchal" else name),
            "fill": STATE_PALETTE.get(name, "#eef1f5"),
        },
        "geometry": {"type": geom["type"], "coordinates": coords},
    })

with open(os.path.join(OUT, "india_states.geojson"), "w", encoding="utf-8") as f:
    json.dump(clean_states, f, separators=(",", ":"))

state_polys = []
for feat in clean_states["features"]:
    g = feat["geometry"]
    pts = []
    if g["type"] == "Polygon":
        pts = g["coordinates"][0]
    elif g["type"] == "MultiPolygon":
        for poly in g["coordinates"]:
            pts.extend(poly[0])
    if pts:
        xs = [pt[0] for pt in pts]
        ys = [pt[1] for pt in pts]
        state_polys.append((feat["properties"]["name"], (min(xs), min(ys), max(xs), max(ys)), g["type"], g["coordinates"]))

# 3. Prepare Neighboring Countries
NEIGHBORS = {
    "Pakistan", "China", "Nepal", "Bhutan", "Bangladesh",
    "Myanmar", "Sri Lanka", "Afghanistan", "Maldives", "Thailand",
    "Tajikistan", "Kyrgyzstan", "Iran", "Oman", "Turkmenistan", "Uzbekistan"
}

with open(os.path.join(RAW, "neighbors.geojson"), "r", encoding="utf-8") as f:
    countries = json.load(f)

clean_neighbors = {"type": "FeatureCollection", "features": []}
for feat in countries["features"]:
    name = feat["properties"].get("NAME") or feat["properties"].get("ADMIN")
    if name in NEIGHBORS:
        geom = feat["geometry"]
        clean_neighbors["features"].append({
            "type": "Feature",
            "properties": {
                "name": name,
                "fill": "#c4bcc2" if name == "Bangladesh" else "#d3ced4",
            },
            "geometry": {
                "type": geom["type"],
                "coordinates": round_coords(geom["coordinates"], 3),
            },
        })

with open(os.path.join(OUT, "neighbors.geojson"), "w", encoding="utf-8") as f:
    json.dump(clean_neighbors, f, separators=(",", ":"))

# 4. Process trains.json + stations.json + 2026 Vande Bharat (raw_data/ivb)
with open(os.path.join(RAW, "trains.json"), "r", encoding="utf-8") as f:
    trains_raw = json.load(f)

with open(os.path.join(RAW, "stations.json"), "r", encoding="utf-8") as f:
    stations_raw = json.load(f)

# Pre-collect known geographical zones per station from DataMeet stations.json
known_zone_coords = []
station_coords_lookup = {}
station_meta_lookup = {}
for feat in stations_raw["features"]:
    geom = feat.get("geometry")
    if not geom or not geom.get("coordinates"):
        continue
    lon, lat = geom["coordinates"][:2]
    if not (65.0 <= lon <= 99.0 and 5.0 <= lat <= 38.0):
        continue
    p = feat["properties"]
    code = (p.get("code") or "").strip().upper()
    zone = (p.get("zone") or "").strip()
    name = (p.get("name") or "").strip()
    state = (p.get("state") or "").strip()
    if code:
        station_coords_lookup[code] = (round(lon, 5), round(lat, 5))
        station_meta_lookup[code] = {
            "name": name,
            "zone": zone,
            "state": state,
            "address": p.get("address") or "",
        }
    if zone:
        known_zone_coords.append((lon, lat, zone))


def nearest_geo_zone(lon, lat):
    if not known_zone_coords:
        return ""
    best = min(known_zone_coords, key=lambda k: (k[0] - lon) ** 2 + (k[1] - lat) ** 2)
    return best[2]


# Station coordinate overrides for approximate upstream entries (lon, lat on actual OSM station track)
STATION_COORD_OVERRIDES = {
    "REAI": (74.8781, 33.0883),  # Reasi station yard on Katra-Banihal Rail Link (IVB had town center 33.08, 74.84)
}
IVB_SHAPE_POINT_REMAPS = {}

# Load 2026 Vande Bharat dataset (SyaamantakDas/IVB) if present
ivb_dir = os.path.join(RAW, "ivb")
ivb_stations = {}
ivb_routes = {}
ivb_timetables = {}
ivb_shapes = {}
if os.path.isdir(ivb_dir):
    with open(os.path.join(ivb_dir, "stations.json"), "r", encoding="utf-8") as f:
        ivb_stations = json.load(f)
    with open(os.path.join(ivb_dir, "routes.json"), "r", encoding="utf-8") as f:
        for r in json.load(f):
            ivb_routes[r["n"]] = r
    with open(os.path.join(ivb_dir, "timetables.json"), "r", encoding="utf-8") as f:
        ivb_timetables = json.load(f).get("trains", {})
    with open(os.path.join(ivb_dir, "shapes.json"), "r", encoding="utf-8") as f:
        ivb_shapes = json.load(f).get("lines", {})

    for code, info in ivb_stations.items():
        code_u = code.strip().upper()
        sname, ilat, ilon = info[0], float(info[1]), float(info[2])
        if code_u in STATION_COORD_OVERRIDES:
            IVB_SHAPE_POINT_REMAPS[(round(ilon, 4), round(ilat, 4))] = [
                round(STATION_COORD_OVERRIDES[code_u][0], 4),
                round(STATION_COORD_OVERRIDES[code_u][1], 4),
            ]
            ilon, ilat = STATION_COORD_OVERRIDES[code_u]
        istate = info[4] if len(info) > 4 else ""
        if code_u not in station_coords_lookup:
            station_coords_lookup[code_u] = (round(ilon, 5), round(ilat, 5))
            station_meta_lookup[code_u] = {
                "name": sname,
                "zone": nearest_geo_zone(ilon, ilat),
                "state": istate or find_state_for_point(ilon, ilat, state_polys),
                "address": f"{sname}, {istate}" if istate else sname,
            }

# Count origin/dest + intermediate coordinate hits
orig_dest_counts = Counter()
coord_hits = Counter()
station_trains = defaultdict(list)

compact_trains = []
seen_train_numbers = set()
for feat in trains_raw["features"]:
    p = feat["properties"]
    geom = feat.get("geometry") or {}
    coords = geom.get("coordinates") or []
    if not coords:
        continue
    rounded = round_coords(coords, 4)
    fc = (p.get("from_station_code") or "").strip().upper()
    tc = (p.get("to_station_code") or "").strip().upper()
    num = str(p.get("number") or "").strip()
    if "slip" in num.lower():
        continue
    if num:
        seen_train_numbers.add(num)
    if fc:
        orig_dest_counts[fc] += 1
        station_trains[fc].append(num)
    if tc:
        orig_dest_counts[tc] += 1
        if tc != fc:
            station_trains[tc].append(num)
    for c in rounded:
        coord_hits[(round(c[0], 2), round(c[1], 2))] += 1

    compact_trains.append({
        "number": num,
        "name": p.get("name") or "",
        "type": p.get("type") or "",
        "zone": p.get("zone") or "",
        "from_code": fc,
        "from_name": p.get("from_station_name") or "",
        "to_code": tc,
        "to_name": p.get("to_station_name") or "",
        "departure": p.get("departure") or "",
        "arrival": p.get("arrival") or "",
        "duration_h": p.get("duration_h") or 0,
        "duration_m": p.get("duration_m") or 0,
        "distance": p.get("distance") or 0,
        "classes": p.get("classes") or "",
        "return_train": p.get("return_train") or "",
        "coords": rounded,
    })

# Merge all 2026 Vande Bharat trains
ivb_schedules = {}
for num, tinfo in ivb_timetables.items():
    num = str(num).strip()
    if not num or num in seen_train_numbers:
        continue
    seen_train_numbers.add(num)
    route_id = tinfo.get("route", "")
    robj = ivb_routes.get(route_id, {})
    times = tinfo.get("times", {})
    stop_codes = [c.strip().upper() for c in times.keys()]
    if len(stop_codes) < 2:
        continue

    fc = (tinfo.get("from") or stop_codes[0]).strip().upper()
    tc = (tinfo.get("to") or stop_codes[-1]).strip().upper()
    from_meta = station_meta_lookup.get(fc, {})
    to_meta = station_meta_lookup.get(tc, {})
    from_name = from_meta.get("name") or fc
    to_name = to_meta.get("name") or tc
    tzone = from_meta.get("zone") or ""
    if not tzone and fc in station_coords_lookup:
        tzone = nearest_geo_zone(*station_coords_lookup[fc])

    # Build curved OSM route polyline from IVB shapes.json
    route_coords = []
    for a, b in zip(stop_codes, stop_codes[1:]):
        seg = None
        if f"{a} {b}" in ivb_shapes:
            seg = decode_polyline(ivb_shapes[f"{a} {b}"])
        elif f"{b} {a}" in ivb_shapes:
            seg = list(reversed(decode_polyline(ivb_shapes[f"{b} {a}"])))
        else:
            ca = station_coords_lookup.get(a)
            cb = station_coords_lookup.get(b)
            if ca and cb:
                seg = [[round(ca[0], 4), round(ca[1], 4)], [round(cb[0], 4), round(cb[1], 4)]]
        if seg:
            if IVB_SHAPE_POINT_REMAPS:
                seg = [IVB_SHAPE_POINT_REMAPS.get((pt[0], pt[1]), pt) for pt in seg]
            if route_coords and route_coords[-1] == seg[0]:
                route_coords.extend(seg[1:])
            else:
                route_coords.extend(seg)
    if len(route_coords) < 2:
        continue

    # Compute departure, arrival, and running duration across stops
    dep_first = (times[stop_codes[0]][1] or times[stop_codes[0]][0] or "")
    arr_last = (times[stop_codes[-1]][0] or times[stop_codes[-1]][1] or "")
    total_mins = 0
    prev_m = hhmm_to_mins(dep_first)
    day_counter = 1
    sched_entries = []
    for idx, scode in enumerate(stop_codes):
        arr_s, dep_s = times[scode]
        arr_str = arr_s or ""
        dep_str = dep_s or ""
        cur_m = hhmm_to_mins(arr_str or dep_str)
        if idx > 0 and prev_m is not None and cur_m is not None:
            step = cur_m - prev_m
            if step < 0:
                step += 1440
                day_counter += 1
            total_mins += step
            prev_m = hhmm_to_mins(dep_str or arr_str)
            if arr_str and dep_str:
                am = hhmm_to_mins(arr_str)
                dm = hhmm_to_mins(dep_str)
                if am is not None and dm is not None and dm < am:
                    total_mins += (dm + 1440 - am)
                    day_counter += 1
                elif am is not None and dm is not None:
                    total_mins += (dm - am)
        elif idx == 0:
            prev_m = hhmm_to_mins(dep_str or arr_str)

        smeta = station_meta_lookup.get(scode, {})
        sched_entries.append([scode, smeta.get("name", scode), smeta.get("zone", ""), arr_str, dep_str, day_counter, 1])

        # Link this Vande Bharat to every scheduled stop
        if scode not in (fc, tc):
            station_trains[scode].append(num)

    dur_h, dur_m = divmod(total_mins, 60)
    is_sleeper = robj.get("t") == "sleeper"
    pair_parts = [x.strip() for x in route_id.split("/") if x.strip()]
    ret_train = next((x for x in pair_parts if x != num), "")

    orig_dest_counts[fc] += 1
    station_trains[fc].append(num)
    orig_dest_counts[tc] += 1
    if tc != fc:
        station_trains[tc].append(num)
    for c in route_coords:
        coord_hits[(round(c[0], 2), round(c[1], 2))] += 1

    compact_trains.append({
        "number": num,
        "name": f"{from_name} - {to_name} {'Vande Bharat Sleeper' if is_sleeper else 'Vande Bharat Express'}",
        "type": "VBS" if is_sleeper else "VB",
        "zone": tzone,
        "from_code": fc,
        "from_name": from_name,
        "to_code": tc,
        "to_name": to_name,
        "departure": f"{dep_first}:00" if len(dep_first) == 5 else dep_first,
        "arrival": f"{arr_last}:00" if len(arr_last) == 5 else arr_last,
        "duration_h": dur_h,
        "duration_m": dur_m,
        "distance": robj.get("km") or 0,
        "classes": "1A 2A 3A" if is_sleeper else "CC EC",
        "return_train": ret_train,
        "coords": route_coords,
    })
    ivb_schedules[num] = sched_entries

# Merge live-scraped trains from saved/scraped_trains.json (updates old routes & adds newer trains)
def same_endpoint(a, b):
    if a == b:
        return True
    ca = station_coords_lookup.get(str(a or "").upper())
    cb = station_coords_lookup.get(str(b or "").upper())
    return bool(ca and cb and math.hypot(ca[0] - cb[0], ca[1] - cb[1]) < 0.05)


scraped_path = os.path.join(ROOT, os.environ.get("SAVED_DIR") or "saved", "scraped_trains.json")
if os.path.exists(scraped_path):
    scraped_dict = json.load(open(scraped_path, "r", encoding="utf-8"))
    trains_by_num = {t["number"]: t for t in compact_trains}
    for num, st_data in scraped_dict.items():
        num = str(num).strip()
        if not num or "slip" in num.lower():
            continue
        # Keep IVB Vande Bharat shapes intact if already added from ivb_timetables
        existing_t = trains_by_num.get(num)
        if existing_t and existing_t.get("type") in ("VB", "VBS"):
            continue

        stops = st_data.get("stops") or []
        if len(stops) < 2:
            continue

        fc = (st_data.get("from_code") or stops[0]["code"]).strip().upper()
        tc = (st_data.get("to_code") or stops[-1]["code"]).strip().upper()
        route_coords = []
        for s in stops:
            c = station_coords_lookup.get(s["code"].upper())
            if c:
                pt = [round(c[0], 4), round(c[1], 4)]
                if not route_coords or route_coords[-1] != pt:
                    route_coords.append(pt)

        # Preserve existing curved geometry if the endpoints are the same
        # station, even when a station code changed (e.g. BCT -> MMCT).
        if (
            existing_t
            and same_endpoint(existing_t.get("from_code"), fc)
            and same_endpoint(existing_t.get("to_code"), tc)
            and len(existing_t.get("coords", [])) >= len(route_coords)
        ):
            route_coords = existing_t["coords"]

        if len(route_coords) < 2:
            continue

        tzone = (existing_t or {}).get("zone") or station_meta_lookup.get(fc, {}).get("zone") or ""
        if not tzone and fc in station_coords_lookup:
            tzone = nearest_geo_zone(*station_coords_lookup[fc])

        sched_entries = []
        for s in stops:
            scode = s["code"].upper()
            smeta = station_meta_lookup.get(scode, {})
            sched_entries.append([
                scode,
                smeta.get("name") or s.get("name") or scode,
                smeta.get("zone") or "",
                s.get("arr") or "",
                s.get("dep") or "",
                s.get("day") or 1,
                1,
            ])
            station_trains[scode].append(num)
        ivb_schedules[num] = sched_entries

        updated_record = {
            "number": num,
            "name": st_data.get("name") or (existing_t or {}).get("name") or f"Train {num}",
            "type": st_data.get("type") or (existing_t or {}).get("type") or "Exp",
            "zone": tzone,
            "from_code": fc,
            "from_name": st_data.get("from_name") or fc,
            "to_code": tc,
            "to_name": st_data.get("to_name") or tc,
            "departure": st_data.get("departure") or "",
            "arrival": st_data.get("arrival") or "",
            "duration_h": st_data.get("duration_h") or 0,
            "duration_m": st_data.get("duration_m") or 0,
            "distance": st_data.get("distance") or 0,
            "classes": (existing_t or {}).get("classes") or "",
            "return_train": (existing_t or {}).get("return_train") or "",
            "coords": route_coords,
        }
        if existing_t:
            existing_t.update(updated_record)
        else:
            compact_trains.append(updated_record)
            orig_dest_counts[fc] += 1
            orig_dest_counts[tc] += 1

with open(os.path.join(RAW, "railways.geojson"), "r", encoding="utf-8") as f:
    rw_raw = json.load(f)

PAT_BYPASS = re.compile(r"(bypass|siding|\byard\b|carshed)", re.I)
PAT_FREIGHT = re.compile(r"(freight|\bwdfc\b|\bedfc\b|\bdfcc?\b)", re.I)
PAT_UC = re.compile(
    r"(\bu/c\b|under construction|proposed|under gauge conversion|\bnew (?:railway )?line\b|bhairabi sairang|shillong|ahmednagar.*parli|angul.?sukinda|krishnapatnam.*obulavaripalle|dalli.*raoghat|karnaprayag)",
    re.I,
)
PAT_NARROW = re.compile(r"(narrow gauge|\btoy\b|darjeeling|kalka.*shimla|nilgiri|matheran|kangra)", re.I)
PAT_SUBURBAN = re.compile(
    r"(circular railway|suburban|\bharbour line\b|trans-harbour|\bmrts\b|virar to borivali|\buran line\b|\bmetro\b)",
    re.I,
)


def _approx_km(u, v):
    cos_lat = math.cos(math.radians(0.5 * (u[1] + v[1])))
    return math.hypot((v[0] - u[0]) * 111.32 * cos_lat, (v[1] - u[1]) * 111.0)


def _rdp_simplify(pts, eps=0.00025):
    if len(pts) <= 2:
        return pts
    keep = [False] * len(pts)
    keep[0] = True
    keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        s, e = stack.pop()
        if e - s <= 1:
            continue
        ax, ay = pts[s]
        dx = pts[e][0] - ax
        dy = pts[e][1] - ay
        len2 = dx * dx + dy * dy
        max_d = 0.0
        max_i = -1
        for i in range(s + 1, e):
            px, py = pts[i]
            if len2 == 0.0:
                d = math.hypot(px - ax, py - ay)
            else:
                proj = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / len2))
                d = math.hypot(px - (ax + proj * dx), py - (ay + proj * dy))
            if d > max_d:
                max_d = d
                max_i = i
        if max_d > eps and max_i != -1:
            keep[max_i] = True
            stack.append((s, max_i))
            stack.append((max_i, e))
    return [pts[i] for i in range(len(pts)) if keep[i]]


def route_trains_on_osm(trains_list, railways_geojson):
    """Snap and route straight train chords onto the actual OSM rail network."""
    raw_adj = defaultdict(dict)  # node -> {nbr: penalty_mult}
    for feat in railways_geojson["features"]:
        p = feat.get("properties") or {}
        if p.get("railway") != "rail":
            continue
        g = feat.get("geometry") or {}
        if g.get("type") != "LineString":
            continue
        coords = g["coordinates"]
        if len(coords) < 2:
            continue
        name = (p.get("name") or p.get("name_en") or "").strip()
        mult = 1.0
        if name:
            if PAT_UC.search(name):
                mult = 8.0
            elif PAT_BYPASS.search(name) or PAT_FREIGHT.search(name):
                mult = 3.0
        pts = [(round(c[0], 5), round(c[1], 5)) for c in coords]
        for i in range(len(pts) - 1):
            u, v = pts[i], pts[i + 1]
            if u == v:
                continue
            prev_m = raw_adj[u].get(v)
            if prev_m is None or mult < prev_m:
                raw_adj[u][v] = mult
                raw_adj[v][u] = mult

    comp_id = {}
    comp_size = {}
    cid = 0
    for start in raw_adj:
        if start in comp_id:
            continue
        cid += 1
        q = deque([start])
        comp_id[start] = cid
        cnt = 0
        while q:
            u = q.popleft()
            cnt += 1
            for v in raw_adj[u]:
                if v not in comp_id:
                    comp_id[v] = cid
                    q.append(v)
        comp_size[cid] = cnt

    main_grid = defaultdict(list)
    all_grid = defaultdict(list)
    for node in raw_adj:
        cell = (round(node[0] * 20), round(node[1] * 20))
        all_grid[cell].append(node)
        if comp_size[comp_id[node]] >= 50:
            main_grid[cell].append(node)

    train_pts = set()
    for t in trains_list:
        if t.get("type") in ("VB", "VBS"):
            continue
        for c in t["coords"]:
            train_pts.add((round(c[0], 4), round(c[1], 4)))

    station_links = defaultdict(list)
    pinned = set()
    r2 = 0.0018 * 0.0018
    for pt in train_pts:
        gx0, gy0 = round(pt[0] * 20), round(pt[1] * 20)
        near = []
        best = None
        best_d2 = 0.04 * 0.04
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for cand in main_grid.get((gx0 + dx, gy0 + dy), ()):
                    d2 = (cand[0] - pt[0]) ** 2 + (cand[1] - pt[1]) ** 2
                    if d2 < best_d2:
                        best_d2 = d2
                        best = cand
                    if d2 < r2:
                        near.append((d2, cand))
        if near:
            near.sort()
            # Keep up to 6 closest OSM nodes across parallel Up/Down platform tracks
            for _, cand in near[:6]:
                station_links[pt].append(cand)
                pinned.add(cand)
        elif best is not None:
            station_links[pt].append(best)
            pinned.add(best)
        else:
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for cand in all_grid.get((gx0 + dx, gy0 + dy), ()):
                        d2 = (cand[0] - pt[0]) ** 2 + (cand[1] - pt[1]) ** 2
                        if d2 < best_d2:
                            best_d2 = d2
                            best = cand
            if best is not None:
                station_links[pt].append(best)
                pinned.add(best)

    graph = defaultdict(list)
    kept = {n for n, nbrs in raw_adj.items() if len(nbrs) != 2 or n in pinned}
    visited_edges = set()
    for start in kept:
        for nxt, mult in raw_adj[start].items():
            if (start, nxt) in visited_edges:
                continue
            path = [start, nxt]
            cost = _approx_km(start, nxt) * mult
            prev, curr = start, nxt
            while curr not in kept:
                nbrs = raw_adj[curr]
                nxt2 = next((c for c in nbrs if c != prev), None)
                if nxt2 is None:
                    break
                cost += _approx_km(curr, nxt2) * nbrs[nxt2]
                path.append(nxt2)
                prev, curr = curr, nxt2
                if curr == start:
                    break
            visited_edges.add((start, path[1]))
            visited_edges.add((curr, path[-2]))
            graph[start].append((curr, cost, path))
            if curr != start:
                graph[curr].append((start, cost, list(reversed(path))))

    # Virtual hub links per station so parallel Up/Down OSM tracks connect seamlessly
    for pt, cands in station_links.items():
        hub = ("ST", pt)
        for c in cands:
            d = _approx_km(pt, c) + 0.15
            graph[hub].append((c, d, [c]))
            graph[c].append((hub, d, [c]))

    seg_cache = {}
    tie_seq = 0

    def astar_segment(a, b):
        nonlocal tie_seq
        key = (a, b) if a <= b else (b, a)
        if key in seg_cache:
            cached = seg_cache[key]
            if cached is None:
                return None
            return cached if a == key[0] else list(reversed(cached))

        k0, k1 = key
        u0 = ("ST", k0)
        v0 = ("ST", k1)
        if u0 not in graph or v0 not in graph:
            seg_cache[key] = None
            return None
        if k0 == k1:
            pts = [[round(k0[0], 4), round(k0[1], 4)]]
            seg_cache[key] = pts
            return pts

        straight = _approx_km(k0, k1)
        max_cost = max(straight * 2.5 + 15.0, 30.0)
        tie_seq += 1
        pq = [(straight, tie_seq, 0.0, u0)]
        g_score = {u0: 0.0}
        parent = {}
        found = None
        while pq:
            _, _, g, u = heapq.heappop(pq)
            if u == v0:
                chain = []
                cur = v0
                while cur != u0:
                    p, seg_pts = parent[cur]
                    chain.append(seg_pts)
                    cur = p
                chain.reverse()
                raw_pts = []
                for seg in chain:
                    for pt in seg:
                        if not raw_pts or raw_pts[-1] != pt:
                            raw_pts.append(pt)
                if len(raw_pts) >= 2:
                    simp = _rdp_simplify(raw_pts, eps=0.0004)
                    found = [[round(pt[0], 4), round(pt[1], 4)] for pt in simp]
                break
            if g > g_score.get(u, 1e18):
                continue
            for nbr, w, seg_pts in graph[u]:
                ng = g + w
                if ng > max_cost:
                    continue
                if ng < g_score.get(nbr, 1e18):
                    nc = nbr[1] if isinstance(nbr[0], str) else nbr
                    h = _approx_km(nc, k1)
                    if ng + h > max_cost:
                        continue
                    g_score[nbr] = ng
                    parent[nbr] = (u, seg_pts)
                    tie_seq += 1
                    heapq.heappush(pq, (ng + h, tie_seq, ng, nbr))

        seg_cache[key] = found
        if found is None:
            return None
        return found if a == key[0] else list(reversed(found))

    routed_segs = 0
    total_segs = 0
    for t in trains_list:
        if t.get("type") in ("VB", "VBS"):
            continue
        orig = t["coords"]
        if len(orig) < 2:
            continue
        new_coords = []
        for i in range(len(orig) - 1):
            a = (round(orig[i][0], 4), round(orig[i][1], 4))
            b = (round(orig[i + 1][0], 4), round(orig[i + 1][1], 4))
            if a == b:
                continue
            total_segs += 1
            seg = astar_segment(a, b)
            if seg:
                routed_segs += 1
            else:
                seg = [list(a), list(b)]
            if not new_coords:
                new_coords.extend(seg)
            elif new_coords[-1] == seg[0]:
                new_coords.extend(seg[1:])
            else:
                new_coords.extend(seg)
        if len(new_coords) >= 2:
            t["coords"] = new_coords

    print(f"OSM rail routing: {routed_segs}/{total_segs} train segments routed ({len(seg_cache)} unique pairs)")


route_trains_on_osm(compact_trains, rw_raw)

with open(os.path.join(SERVER_DATA, "trains.json"), "w", encoding="utf-8") as f:
    json.dump(compact_trains, f, separators=(",", ":"))

# Iconic pan-India stations (tier 1) matching geographic balance in reference screenshot
TIER1_CODES = {
    "BRML", "JAT", "ASR", "LDH", "UMB", "SGNR", "NDLS", "MB", "LKO", "CNB",
    "DDU", "MGS", "PNBE", "NJP", "GHY", "LMG", "TSK", "JP", "BKN", "JSM",
    "JU", "AII", "KOTA", "JHS", "BINA", "BPL", "ET", "JBP", "ADI", "BRC",
    "ST", "DWK", "VRL", "MNB", "CSTM", "PUNE", "MMR", "NGP", "NED", "R",
    "JSG", "BBS", "VSKP", "RNC", "ASN", "JMP", "HWH", "HYB", "SC", "BZA",
    "GTL", "MAS", "SBC", "MYS", "CBE", "ERS", "MDU", "TPJ", "TEN", "TVC",
    "SVDK", "SINA",
}

clean_stations = {"type": "FeatureCollection", "features": []}
server_stations = []
seen_station_codes = set()


def add_station_record(code, name, zone, state, address, lon, lat):
    if not zone:
        zone = nearest_geo_zone(lon, lat)
    if not state:
        state = find_state_for_point(lon, lat, state_polys)
    od = orig_dest_counts.get(code, 0)
    passing = coord_hits.get((round(lon, 2), round(lat, 2)), 0)
    is_jn = any(k in name.lower() for k in ("jn", "junction", "ctrl", "central", "terminus", "trm"))

    if code in TIER1_CODES:
        tier = 1
    elif od >= 12 or (is_jn and (od >= 4 or passing >= 35)):
        tier = 2
    elif od >= 2 or is_jn or passing >= 15:
        tier = 3
    else:
        tier = 4

    clean_stations["features"].append({
        "type": "Feature",
        "properties": {
            "code": code,
            "name": name,
            "zone": zone,
            "state": state,
            "od": od,
            "pass": passing,
            "tier": tier,
        },
        "geometry": {
            "type": "Point",
            "coordinates": [round(lon, 5), round(lat, 5)],
        },
    })
    server_stations.append({
        "code": code,
        "name": name,
        "zone": zone,
        "state": state,
        "address": address,
        "od": od,
        "pass": passing,
        "tier": tier,
        "lon": round(lon, 5),
        "lat": round(lat, 5),
        "train_numbers": list(dict.fromkeys(station_trains.get(code, [])))[:120],
    })


for feat in stations_raw["features"]:
    geom = feat.get("geometry")
    if not geom or not geom.get("coordinates"):
        continue
    lon, lat = geom["coordinates"][:2]
    if not (65.0 <= lon <= 99.0 and 5.0 <= lat <= 38.0):
        continue
    p = feat["properties"]
    code = (p.get("code") or "").strip().upper()
    if code:
        seen_station_codes.add(code)
    add_station_record(
        code,
        (p.get("name") or "").strip(),
        (p.get("zone") or "").strip(),
        (p.get("state") or "").strip(),
        p.get("address") or "",
        lon,
        lat,
    )

# Also add any new 2026 stations from IVB that weren't in DataMeet
for code, info in ivb_stations.items():
    code_u = code.strip().upper()
    if code_u in seen_station_codes:
        continue
    seen_station_codes.add(code_u)
    sname, ilat, ilon = info[0], float(info[1]), float(info[2])
    if code_u in STATION_COORD_OVERRIDES:
        ilon, ilat = STATION_COORD_OVERRIDES[code_u]
    istate = info[4] if len(info) > 4 else ""
    add_station_record(code_u, sname, "", istate, f"{sname}, {istate}" if istate else sname, ilon, ilat)

with open(os.path.join(OUT, "stations.geojson"), "w", encoding="utf-8") as f:
    json.dump(clean_stations, f, separators=(",", ":"))

with open(os.path.join(SERVER_DATA, "stations.json"), "w", encoding="utf-8") as f:
    json.dump(server_stations, f, separators=(",", ":"))

# 5. Also create a lightweight trunk network GeoJSON (from trains.json unique edges)
# so pan-India zoom 3-5 always renders full uninterrupted corridors cleanly alongside PMTiles
edge_set = set()
trunk_features = []
for t in compact_trains:
    coords = t["coords"]
    for i in range(len(coords) - 1):
        a = (round(coords[i][0], 3), round(coords[i][1], 3))
        b = (round(coords[i + 1][0], 3), round(coords[i + 1][1], 3))
        if a == b:
            continue
        key = (a, b) if a < b else (b, a)
        if key not in edge_set:
            edge_set.add(key)
            trunk_features.append({
                "type": "Feature",
                "properties": {"zone": t["zone"]},
                "geometry": {"type": "LineString", "coordinates": [list(a), list(b)]},
            })

with open(os.path.join(OUT, "trunk_network.geojson"), "w", encoding="utf-8") as f:
    json.dump({"type": "FeatureCollection", "features": trunk_features}, f, separators=(",", ":"))

# 5b. Route corridors categorized by highest passenger service tier + train count
# (Note: physical tracks are Broad Gauge; this represents highest train service operating on the corridor.)
TIER_PRIORITY = {"passenger": 1, "express": 2, "superfast": 3, "premium": 4, "vb": 5}

NARROW_STATION_SETS = [
    ({"KLK", "SML"}, "Kalka–Shimla Railway (Narrow Gauge)"),
    ({"NRL", "MAE"}, "Matheran Hill Railway (Narrow Gauge)"),
    ({"DJ", "DJRZ", "KGN"}, "Darjeeling Himalayan Railway (Narrow Gauge)"),
    ({"PTK", "JDNX", "BJPL", "JMKR"}, "Kangra Valley Railway (Narrow Gauge)"),
    ({"MTP", "UAM", "ONR"}, "Nilgiri Mountain Railway (Metre Gauge)"),
    ({"GWO", "SOE", "SBL"}, "Gwalior Light Railway (Narrow Gauge)"),
]


def get_narrow_line_name(t):
    tt = (t.get("type") or "").lower()
    fc = (t.get("from_code") or "").upper()
    tc = (t.get("to_code") or "").upper()
    codes = {fc, tc}
    for st_set, label in NARROW_STATION_SETS:
        if fc in st_set and tc in st_set:
            return label
    if tt == "toy":
        return f"{t.get('name') or 'Heritage Hill Railway'} (Narrow Gauge)"
    return None


def classify_train_tier(t_type):
    tt = (t_type or "").lower()
    if tt in ("vb", "vbs"):
        return "vb"
    if tt in ("raj", "shtb", "drnt", "klkt"):
        return "premium"
    if tt in ("sf", "skr", "gr"):
        return "superfast"
    if tt in ("exp", "mail", "jshtb", "del"):
        return "express"
    return "passenger"


corridor_edges = {}
narrow_train_edges = {}
for t in compact_trains:
    narrow_label = get_narrow_line_name(t)
    coords = t["coords"]
    if narrow_label:
        for i in range(len(coords) - 1):
            a = (round(coords[i][0], 4), round(coords[i][1], 4))
            b = (round(coords[i + 1][0], 4), round(coords[i + 1][1], 4))
            if a == b:
                continue
            key = (a, b) if a < b else (b, a)
            if key not in narrow_train_edges:
                narrow_train_edges[key] = narrow_label
        continue

    tier = classify_train_tier(t["type"])
    prio = TIER_PRIORITY[tier]
    for i in range(len(coords) - 1):
        a = (round(coords[i][0], 4), round(coords[i][1], 4))
        b = (round(coords[i + 1][0], 4), round(coords[i + 1][1], 4))
        if a == b:
            continue
        key = (a, b) if a < b else (b, a)
        entry = corridor_edges.get(key)
        if not entry:
            corridor_edges[key] = {
                "tier": tier,
                "prio": prio,
                "count": 1,
                "tiers": {tier},
                "zone": t["zone"],
            }
        else:
            entry["count"] += 1
            entry["tiers"].add(tier)
            if prio > entry["prio"]:
                entry["tier"] = tier
                entry["prio"] = prio

corridor_features = []
for (a, b), info in corridor_edges.items():
    corridor_features.append({
        "type": "Feature",
        "properties": {
            "tier": info["tier"],
            "count": info["count"],
            "tiers": ",".join(sorted(info["tiers"], key=lambda x: -TIER_PRIORITY[x])),
            "zone": info["zone"],
        },
        "geometry": {"type": "LineString", "coordinates": [list(a), list(b)]},
    })

with open(os.path.join(OUT, "route_corridors.geojson"), "w", encoding="utf-8") as f:
    json.dump({"type": "FeatureCollection", "features": corridor_features}, f, separators=(",", ":"))

# 5c. Physical track & special infrastructure lines (DFC freight, under-construction/proposed, narrow/mountain, suburban, bypass/siding)
special_features = []
for feat in rw_raw["features"]:
    p = feat.get("properties") or {}
    if p.get("railway") != "rail":
        continue
    geom = feat.get("geometry") or {}
    if geom.get("type") != "LineString":
        continue
    name = (p.get("name") or p.get("name_en") or "").strip()
    if not name:
        continue
    if PAT_BYPASS.search(name):
        kind = "bypass"
    elif PAT_FREIGHT.search(name):
        kind = "freight"
    elif PAT_UC.search(name):
        kind = "construction"
    elif PAT_NARROW.search(name):
        kind = "narrow"
    elif PAT_SUBURBAN.search(name):
        kind = "suburban"
    else:
        continue

    coords = round_coords(geom["coordinates"], 4)
    if len(coords) > 20:
        coords = simplify_ring(coords, 2)
    special_features.append({
        "type": "Feature",
        "properties": {"kind": kind, "name": name, "state": p.get("adm1_name") or ""},
        "geometry": {"type": "LineString", "coordinates": coords},
    })

for (a, b), label in narrow_train_edges.items():
    special_features.append({
        "type": "Feature",
        "properties": {"kind": "narrow", "name": label, "state": ""},
        "geometry": {"type": "LineString", "coordinates": [list(a), list(b)]},
    })

with open(os.path.join(OUT, "special_lines.geojson"), "w", encoding="utf-8") as f:
    json.dump({"type": "FeatureCollection", "features": special_features}, f, separators=(",", ":"))

# 6. Process schedules.json into compact per-train stopping & passing lists (+ 2026 Vande Bharat schedules)
compact_schedules = {}
schedules_path = os.path.join(RAW, "schedules.json")
if os.path.exists(schedules_path):
    with open(schedules_path, "r", encoding="utf-8") as f:
        schedules_raw = json.load(f)

    srv_station_codes = {s["code"].upper() for s in server_stations if s.get("code")}
    raw_station_meta = {}
    for feat in stations_raw["features"]:
        p = feat.get("properties") or {}
        c = (p.get("code") or "").strip().upper()
        if c:
            raw_station_meta[c] = ((p.get("name") or "").strip(), (p.get("zone") or "").strip())

    train_endpoints = {
        t["number"].upper(): (t["from_code"].upper(), t["to_code"].upper())
        for t in compact_trains
        if t.get("number")
    }

    sched_by_train = defaultdict(list)
    for row in schedules_raw:
        tnum = str(row.get("train_number") or "").strip().upper()
        if tnum in train_endpoints:
            sched_by_train[tnum].append(row)

    for tnum, rows in sched_by_train.items():
        rows_sorted = sorted(
            enumerate(rows),
            key=lambda x: (0, x[1]["id"]) if x[1].get("id") is not None else (1, x[0]),
        )
        fc, tc = train_endpoints[tnum]
        seen_codes = set()
        entries = []
        for _, r in rows_sorted:
            code = (r.get("station_code") or "").strip().upper()
            if not code or code in seen_codes:
                continue
            seen_codes.add(code)

            arr_raw = r.get("arrival")
            dep_raw = r.get("departure")
            arr = "" if arr_raw in (None, "None", "") else str(arr_raw)[:5]
            dep = "" if dep_raw in (None, "None", "") else str(dep_raw)[:5]
            day = r.get("day") if isinstance(r.get("day"), int) else 0
            is_stop = 1 if (code == fc or code == tc or arr != dep or bool(arr) != bool(dep)) else 0

            if code in srv_station_codes:
                sname = ""
                szone = ""
            else:
                meta_name, meta_zone = raw_station_meta.get(code, ("", ""))
                sname = meta_name or (r.get("station_name") or "").strip() or code
                szone = meta_zone

            entries.append([code, sname, szone, arr, dep, day, is_stop])
        compact_schedules[tnum] = entries

for tnum, entries in ivb_schedules.items():
    compact_schedules[tnum.upper()] = entries

with open(os.path.join(SERVER_DATA, "schedules.json"), "w", encoding="utf-8") as f:
    json.dump(compact_schedules, f, separators=(",", ":"))

for folder in (OUT, SERVER_DATA):
    print("===", folder, "===")
    for fn in sorted(os.listdir(folder)):
        sz = os.path.getsize(os.path.join(folder, fn))
        print(f"  {fn}: {sz / 1024:.1f} KB")
