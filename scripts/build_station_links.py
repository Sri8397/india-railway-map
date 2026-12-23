#!/usr/bin/env python3
"""Build a fallback station-to-station link network from the timetable.

OpenStreetMap railway coverage has gaps.  Every consecutive pair of scheduled
stops is a real rail link, so drawing those pairs underneath the OSM layer keeps
the atlas visually connected wherever a track is missing.
"""
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER_DATA = os.path.join(ROOT, "server_data")
OUT = os.path.join(ROOT, "public", "data")


def main():
    stations = {}
    with open(os.path.join(SERVER_DATA, "stations.json"), encoding="utf-8") as f:
        for s in json.load(f):
            if s.get("code") and s.get("lon") is not None and s.get("lat") is not None:
                stations[s["code"]] = s

    with open(os.path.join(SERVER_DATA, "schedules.json"), encoding="utf-8") as f:
        schedules = json.load(f)

    links = {}
    for rows in schedules.values():
        prev = None
        for row in rows:
            code = str(row[0] or "").upper()
            station = stations.get(code)
            if not station:
                continue
            if prev and prev != code and prev in stations:
                a = stations[prev]
                b = station
                distance = math.hypot(a["lon"] - b["lon"], a["lat"] - b["lat"])
                if 0 < distance <= 2.0:
                    key = tuple(sorted([prev, code]))
                    if key in links:
                        links[key][0] += 1
                    else:
                        links[key] = [
                            1,
                            a["lon"],
                            a["lat"],
                            b["lon"],
                            b["lat"],
                            a.get("zone") or b.get("zone") or "",
                        ]
            prev = code

    features = []
    for (a_code, b_code), (count, lon1, lat1, lon2, lat2, zone) in links.items():
        features.append(
            {
                "type": "Feature",
                "properties": {"a": a_code, "b": b_code, "n": count, "zone": zone},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [round(lon1, 4), round(lat1, 4)],
                        [round(lon2, 4), round(lat2, 4)],
                    ],
                },
            }
        )

    os.makedirs(OUT, exist_ok=True)
    target = os.path.join(OUT, "station_links.geojson")
    with open(target, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": features}, f, separators=(",", ":"))
    print(f"station_links.geojson: {len(features):,} links")


if __name__ == "__main__":
    main()
