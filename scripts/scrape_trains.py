#!/usr/bin/env python3
"""Polite live timetable scraper for Indian Railways using public eRail & ConfirmTkt pages.

Usage:
  python3 scripts/scrape_trains.py --station SVDK
  python3 scripts/scrape_trains.py --trains 12445 12446 14609 20433
"""

import argparse
import fcntl
import html as htmllib
import json
import os
import re
import time
import ssl
import urllib.parse
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw_data")
SERVER_DATA = os.path.join(ROOT, "server_data")
# Everything the running server saves; server.js reads the same setting.
SAVED_DIR = os.path.join(ROOT, os.environ.get("SAVED_DIR") or "saved")
SCRAPED_PATH = os.path.join(SAVED_DIR, "scraped_trains.json")
STATION_CACHE_PATH = os.path.join(SAVED_DIR, "station_scrape_cache.json")
TTL_SECONDS = 24 * 60 * 60

CHECKS_PATH = os.path.join(SAVED_DIR, "train_checks.json")
BATCH_LOCK_PATH = os.path.join(SAVED_DIR, ".update_batch.lock")
DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
DAY_RE = re.compile(
    r'aria-hidden="true">(Sun|Mon|Tue|Wed|Thu|Fri|Sat)</span>\s*<span class="sr-only">[^<]*?(runs|no service)', re.I
)
CLOCK_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

HEADERS = {"User-Agent": "timetable-updater/1.0", "Accept-Language": "en-US,en;q=0.9"}


def verified_context():
    """TLS that checks who we are talking to, also on Pythons without a CA list."""
    ctx = ssl.create_default_context()
    if not ctx.cert_store_stats()["x509_ca"]:
        try:
            import certifi
            ctx.load_verify_locations(certifi.where())
        except ImportError:
            ctx.load_verify_locations("/etc/ssl/cert.pem")
    return ctx


SSL_CTX = verified_context()


def fetch_text(url, timeout=15):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as resp:
        return resp.read().decode("utf-8", "ignore")


def load_station_lookup():
    lookup = {}
    srv_path = os.path.join(SERVER_DATA, "stations.json")
    if os.path.exists(srv_path):
        for s in json.load(open(srv_path, "r", encoding="utf-8")):
            c = (s.get("code") or "").strip().upper()
            if c:
                lookup[c] = s
    else:
        raw_st = json.load(open(os.path.join(RAW, "stations.json"), "r", encoding="utf-8"))
        for f in raw_st.get("features", []):
            p = f.get("properties") or {}
            g = f.get("geometry") or {}
            c = (p.get("code") or "").strip().upper()
            if c and g.get("coordinates"):
                lookup[c] = {
                    "code": c,
                    "name": p.get("name") or c,
                    "zone": p.get("zone") or "",
                    "lon": g["coordinates"][0],
                    "lat": g["coordinates"][1],
                    "od": 0,
                    "pass": 0,
                }
    return lookup


def infer_train_type(name, number, erail_type=""):
    n = (name or "").lower()
    if "vande bharat" in n and "sleeper" in n:
        return "VBS"
    if "vande bharat" in n or "vande" in n:
        return "VB"
    if "rajdhani" in n or "tejas" in n:
        return "Raj"
    if "jan shatabdi" in n or "janshatabdi" in n:
        return "JShtb"
    if "shatabdi" in n or "gatimaan" in n:
        return "Shtb"
    if "duronto" in n:
        return "Drnt"
    if "garib rath" in n:
        return "GR"
    if "sampark kranti" in n or "s kranti" in n:
        return "SKr"
    if "memu" in n:
        return "MEMU"
    if "demu" in n:
        return "DEMU"
    if "passenger" in n or "pass" in n:
        return "Pass"
    if "mail" in n:
        return "Mail"
    if "amrit bharat" in n:
        return "SF"
    if "sf" in n or "superfast" in n or str(number).startswith(("12", "22", "20")):
        return "SF"
    if erail_type == "1":
        return "SF"
    return "Exp"


def discover_trains_for_station(code, station_lookup):
    code = code.upper()
    target = station_lookup.get(code)
    hubs = ["NDLS", "HWH", "CSMT", "MAS", "SBC", "ADI", "JAT", "LKO", "PNBE", "BZA"]

    if target:
        # Pick 8 closest busy stations so regional/terminating trains are also discovered
        candidates = [
            s for s in station_lookup.values()
            if s.get("code") and s["code"] != code and (s.get("od", 0) >= 2 or s.get("pass", 0) >= 10)
        ]
        candidates.sort(key=lambda s: (s["lon"] - target["lon"]) ** 2 + (s["lat"] - target["lat"]) ** 2)
        near_hubs = [s["code"] for s in candidates[:8]]
        hubs = list(dict.fromkeys(near_hubs + hubs))[:14]

    pairs = []
    for h in hubs:
        if h != code:
            pairs.append((h, code))
            pairs.append((code, h))

    discovered = {}

    def query_pair(a, b):
        url = f"https://erail.in/rail/getTrains.aspx?Station_From={urllib.parse.quote(a)}&Station_To={urllib.parse.quote(b)}&DataSource=0&Language=0&Cache=true"
        try:
            txt = fetch_text(url, timeout=12)
        except Exception:
            return []
        found = []
        for row in txt.split("^")[1:]:
            if "~" not in row:
                continue
            cols = row.split("~")
            if len(cols) < 15:
                continue
            num = cols[0].strip()
            if not re.match(r"^\d{4,5}$", num):
                continue
            found.append({
                "number": num,
                "name": cols[1].strip(),
                "from_name": cols[2].strip(),
                "from_code": cols[3].strip().upper(),
                "to_name": cols[4].strip(),
                "to_code": cols[5].strip().upper(),
                "erail_type": cols[34].strip() if len(cols) > 34 else "",
            })
        return found

    with ThreadPoolExecutor(max_workers=6) as ex:
        futures = [ex.submit(query_pair, a, b) for a, b in pairs]
        for fut in as_completed(futures):
            for item in fut.result():
                discovered[item["number"]] = item

    return discovered


def parse_hhmm(s):
    if not s or ":" not in s:
        return None
    try:
        h, m = s.strip().split(":")[:2]
        return int(h) * 60 + int(m)
    except Exception:
        return None


def problem_with(record):
    """Why a timetable can't be trusted, or None. A bad one never replaces a saved one."""
    prev = None
    for i, stop in enumerate(record["stops"]):
        times = [t for t in (stop["arr"], stop["dep"]) if t]
        if not times or not all(CLOCK_RE.match(t) for t in times):
            return "a stop has no usable time"
        # The day is that of the departure, so an arrival late in the evening
        # before a halt over midnight belongs to the day before.
        base = (stop["day"] - 1) * 1440
        dep = base + parse_hhmm(times[-1])
        arr = base + parse_hhmm(times[0])
        if arr > dep:
            arr -= 1440
        if prev is not None and arr < prev:
            return "times run backwards"
        prev = dep
    return None


def scrape_confirmtkt_schedule(number, hint=None):
    url = f"https://www.confirmtkt.com/train-schedule/{urllib.parse.quote(str(number))}"
    return parse_schedule(fetch_text(url, timeout=15), number, hint)


def parse_schedule(raw, number, hint=None):
    """Read a schedule page, or return None when it isn't this train's timetable."""
    h1_m = re.search(r"<h1[^>]*>(.*?)</h1>", raw, re.S)
    name = (hint or {}).get("name") or f"Train {number}"
    if h1_m:
        h1_txt = " ".join(htmllib.unescape(re.sub(r"<[^>]+>", " ", h1_m.group(1))).split())
        if not re.match(rf"^{re.escape(str(number))}\b", h1_txt):
            return None
        # e.g. "12445 Uttar S Kranti: Train Route & Timetable"
        m_name = re.match(rf"^{re.escape(str(number))}\s+(.+?)(?::|\s+Train Route|$)", h1_txt, re.I)
        if m_name:
            name = m_name.group(1).strip()

    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", raw, re.S)
    stops = []
    seen_codes = set()
    for r in rows:
        cells = [
            " ".join(htmllib.unescape(re.sub(r"<[^>]+>", " ", c)).split())
            for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", r, re.S)
        ]
        if len(cells) < 7 or not cells[0].isdigit():
            continue
        # cells[1] e.g. "Shri Mata Vaishno Devi Katra - SVDK"
        st_parts = cells[1].rsplit(" - ", 1)
        if len(st_parts) != 2:
            continue
        st_name = st_parts[0].strip()
        st_code = st_parts[1].strip().upper()
        if not st_code or st_code in seen_codes:
            continue
        seen_codes.add(st_code)

        arr = "" if cells[2].lower() in ("start", "-", "") else cells[2][:5]
        dep = "" if cells[3].lower() in ("end", "-", "") else cells[3][:5]
        km_m = re.search(r"([\d.]+)", cells[5])
        km = int(round(float(km_m.group(1)))) if km_m else 0
        day = int(cells[7]) if cells[7].isdigit() else 1

        stops.append({
            "code": st_code,
            "name": st_name,
            "arr": arr,
            "dep": dep,
            "km": km,
            "day": day,
        })

    if len(stops) < 2:
        return None

    week = raw[raw.find("Running Days"):][:4000] if "Running Days" in raw else ""
    runs = {day.title() for day, status in DAY_RE.findall(week) if status.lower() == "runs"}

    first, last = stops[0], stops[-1]
    dep0 = parse_hhmm(first["dep"] or first["arr"])
    arr1 = parse_hhmm(last["arr"] or last["dep"])
    dur_mins = 0
    if dep0 is not None and arr1 is not None:
        day_diff = max(0, (last["day"] - first["day"]))
        dur_mins = day_diff * 1440 + (arr1 - dep0)
        if dur_mins < 0:
            dur_mins += 1440
    dur_h, dur_m = divmod(dur_mins, 60)

    return {
        "number": str(number),
        "name": name,
        "type": infer_train_type(name, number, (hint or {}).get("erail_type", "")),
        "from_code": first["code"],
        "from_name": first["name"],
        "to_code": last["code"],
        "to_name": last["name"],
        "departure": f"{first['dep'] or first['arr']}:00" if (first["dep"] or first["arr"]) else "",
        "arrival": f"{last['arr'] or last['dep']}:00" if (last["arr"] or last["dep"]) else "",
        "duration_h": dur_h,
        "duration_m": dur_m,
        "distance": last["km"],
        "stops": stops,
        "days": [d for d in DAY_NAMES if d in runs] or None,
        "scraped_at": time.strftime("%Y-%m-%d"),
        "scraped_at_ts": int(time.time()),
    }


def merge_into(path, records):
    """Atomically merge records into a JSON file, whoever else is saving to it."""
    if not records:
        return
    os.makedirs(SAVED_DIR, exist_ok=True)
    with open(os.path.join(SAVED_DIR, ".scraped_trains.lock"), "w", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        current = {}
        if os.path.exists(path):
            # An unreadable file stops the save: better than replacing it all.
            with open(path, encoding="utf-8") as f:
                current = json.load(f)
        current.update(records)
        tmp_path = path + ".tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(current, f, separators=(",", ":"))
        os.replace(tmp_path, path)


def update_batch(numbers, delay):
    """Update trains one at a time, pausing between requests.

    Stops early when the site turns us away or stops answering. Trains that
    could not be updated keep their saved timetable.
    """
    records, failed, stopped, in_a_row = {}, {}, None, 0
    for i, number in enumerate(numbers):
        if i:
            time.sleep(delay)
        why = None
        try:
            record = scrape_confirmtkt_schedule(number)
            why = "not listed" if not record else problem_with(record)
        except urllib.error.HTTPError as err:
            if err.code in (401, 403, 429):
                stopped = f"refused ({err.code})"
                break
            why = "not listed" if err.code in (404, 410) else "no answer"
        except Exception:
            why = "no answer"
        in_a_row = in_a_row + 1 if why == "no answer" else 0
        if why:
            failed[number] = {"at": int(time.time()), "why": why}
        else:
            records[number] = record
        if in_a_row == 3:
            stopped = "no answer"
            break
    merge_into(SCRAPED_PATH, records)
    merge_into(CHECKS_PATH, failed)
    return {"records": records, "failed": failed, "stopped": stopped}


def main():
    parser = argparse.ArgumentParser(description="Scrape up-to-date Indian Railways timetables")
    parser.add_argument("--station", help="Station code to discover & scrape trains for (e.g. SVDK)")
    parser.add_argument("--trains", nargs="*", help="Specific train numbers to scrape")
    parser.add_argument("--force", action="store_true", help="Ignore 24-hour cache")
    parser.add_argument("--batch", nargs="+", help="Update these trains slowly, one at a time")
    parser.add_argument("--delay", type=float, default=1.0, help="Seconds between requests in a batch")
    parser.add_argument("--quiet", action="store_true", help="Print JSON summary only")
    args = parser.parse_args()

    if args.batch:
        os.makedirs(SAVED_DIR, exist_ok=True)
        with open(BATCH_LOCK_PATH, "w", encoding="utf-8") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                print(json.dumps({"records": {}, "failed": {}, "stopped": "another updater is running"}))
                return
            print(json.dumps(update_batch(args.batch, args.delay)))
        return

    now_ts = int(time.time())
    station_cache = {}
    if os.path.exists(STATION_CACHE_PATH):
        try:
            station_cache = json.load(open(STATION_CACHE_PATH, "r", encoding="utf-8"))
        except Exception:
            station_cache = {}

    station_code = args.station.strip().upper() if args.station else ""
    if station_code and not args.force:
        last_ts = station_cache.get(station_code, 0)
        if now_ts - last_ts < TTL_SECONDS:
            if args.quiet:
                print(json.dumps({"scraped": 0, "skipped": True, "reason": "within_24h", "records": {}}))
            else:
                print(f"Skipped {station_code}: already scraped within the last 24 hours.")
            return

    station_lookup = load_station_lookup()
    existing = {}
    if os.path.exists(SCRAPED_PATH):
        try:
            existing = json.load(open(SCRAPED_PATH, "r", encoding="utf-8"))
        except Exception:
            existing = {}

    targets = {}
    if station_code:
        found = discover_trains_for_station(station_code, station_lookup)
        targets.update(found)
    if args.trains:
        for num in args.trains:
            targets.setdefault(str(num).strip(), {"number": str(num).strip()})

    if not targets:
        if station_code:
            station_cache[station_code] = now_ts
            os.makedirs(SAVED_DIR, exist_ok=True)
            with open(STATION_CACHE_PATH, "w", encoding="utf-8") as f:
                json.dump(station_cache, f, separators=(",", ":"))
        print(json.dumps({"scraped": 0, "records": {}}) if args.quiet else "No trains found to scrape.")
        return

    scraped = {}
    cached_fresh_list = []

    to_fetch = {}
    for num, hint in targets.items():
        prev = existing.get(num)
        if not args.force and prev and (now_ts - prev.get("scraped_at_ts", 0) < TTL_SECONDS):
            cached_fresh_list.append(num)
        else:
            to_fetch[num] = hint

    def worker(num, hint):
        try:
            res = scrape_confirmtkt_schedule(num, hint)
            return num, None if res and problem_with(res) else res
        except Exception:
            return num, None

    if to_fetch:
        with ThreadPoolExecutor(max_workers=5) as ex:
            futs = [ex.submit(worker, num, hint) for num, hint in to_fetch.items()]
            for fut in as_completed(futs):
                num, res = fut.result()
                if res:
                    scraped[num] = res
                    if not args.quiet:
                        print(f"Scraped {num}: {res['name']} ({res['from_code']}->{res['to_code']}, {len(res['stops'])} stops, {res['type']})")

    merge_into(SCRAPED_PATH, scraped)

    if station_code:
        station_cache[station_code] = int(time.time())
        with open(STATION_CACHE_PATH, "w", encoding="utf-8") as f:
            json.dump(station_cache, f, separators=(",", ":"))

    if args.quiet:
        print(json.dumps({"scraped": len(scraped), "reused_24h": len(cached_fresh_list), "records": scraped}))
    else:
        print(f"Done. Scraped {len(scraped)} new/stale trains, reused {len(cached_fresh_list)} (<24h) into {SCRAPED_PATH}")


if __name__ == "__main__":
    main()
