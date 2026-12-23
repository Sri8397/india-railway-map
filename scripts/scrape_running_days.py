#!/usr/bin/env python3
"""Populate running-day information for trains from ConfirmTkt schedule pages.

Usage:
  python3 scripts/scrape_running_days.py --limit 20
  python3 scripts/scrape_running_days.py
"""
import argparse
import json
import os
import re
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, as_completed

from scrape_trains import fetch_text

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw_data")
SERVER_DATA = os.path.join(ROOT, "server_data")
CACHE_PATH = os.path.join(RAW, "train_days.json")
IVB_PATH = os.path.join(RAW, "ivb", "timetables.json")

DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
DAY_RE = re.compile(
    r'aria-hidden="true">(Mon|Tue|Wed|Thu|Fri|Sat|Sun)</span>\s*'
    r'<span class="sr-only">[^<]*?(runs|no service)',
    re.I,
)


def parse_days(number):
    url = f"https://www.confirmtkt.com/train-schedule/{urllib.parse.quote(str(number))}"
    html = fetch_text(url, timeout=20)
    idx = html.find("Running Days")
    if idx < 0:
        return None
    segment = html[idx:idx + 4000]
    found = {}
    for day, status in DAY_RE.findall(segment):
        if status.lower() == "runs":
            found[day.title()] = True
    if not found:
        return None
    return [d for d in DAY_ORDER if d in found]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()

    cache = {}
    if os.path.exists(CACHE_PATH):
        try:
            cache = json.load(open(CACHE_PATH, encoding="utf-8"))
        except Exception:
            cache = {}

    # Seed from the Vande Bharat timetable source, which already includes days.
    if os.path.exists(IVB_PATH):
        try:
            ivb = json.load(open(IVB_PATH, encoding="utf-8")).get("trains", {})
            for num, train in ivb.items():
                days = train.get("days") or []
                if days:
                    cache[str(num)] = [d for d in DAY_ORDER if d in days]
        except Exception:
            pass

    trains = json.load(open(os.path.join(SERVER_DATA, "trains.json"), encoding="utf-8"))
    numbers = [str(t.get("number")) for t in trains if t.get("number")]
    todo = [n for n in numbers if n not in cache]
    if args.limit:
        todo = todo[: args.limit]

    print(f"known={len(cache)} todo={len(todo)}", flush=True)
    if not todo:
        json.dump(cache, open(CACHE_PATH, "w", encoding="utf-8"), ensure_ascii=False)
        return

    done = 0
    errors = 0

    def work(number):
        try:
            return number, parse_days(number)
        except Exception:
            return number, None

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = [pool.submit(work, n) for n in todo]
        for fut in as_completed(futures):
            number, days = fut.result()
            done += 1
            if days:
                cache[number] = days
            else:
                errors += 1
            if done % 50 == 0:
                json.dump(cache, open(CACHE_PATH, "w", encoding="utf-8"), ensure_ascii=False)
                print(f"progress {done}/{len(todo)} known={len(cache)} errors={errors}", flush=True)

    json.dump(cache, open(CACHE_PATH, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"done known={len(cache)} errors={errors}", flush=True)


if __name__ == "__main__":
    main()
