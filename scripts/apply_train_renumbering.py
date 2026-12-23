#!/usr/bin/env python3
"""Apply the December 2025 train renumbering.

12149 Pune - Patliputra/Supaul Express -> 11401
12150 return                            -> 11402
11401 Nandigram Express                -> 11001
11402 return                            -> 11002

The script is idempotent: it only runs when the old 12149 record is present.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER_DATA = os.path.join(ROOT, "server_data")
RAW = os.path.join(ROOT, "raw_data")

RENUMBER = {
    "12149": "11401",
    "12150": "11402",
    "11401": "11001",
    "11402": "11002",
}


def load(path, default):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))


def main():
    trains_path = os.path.join(SERVER_DATA, "trains.json")
    schedules_path = os.path.join(SERVER_DATA, "schedules.json")
    stations_path = os.path.join(SERVER_DATA, "stations.json")
    days_path = os.path.join(RAW, "train_days.json")

    trains = load(trains_path, [])
    by_number = {str(t.get("number")): t for t in trains}

    # Already applied?
    if "11001" in by_number and "12149" not in by_number:
        print("Renumbering already applied; nothing to do.")
        return

    if "12149" not in by_number:
        print("12149 not found; renumbering skipped.")
        return

    for t in trains:
        old = str(t.get("number"))
        new = RENUMBER.get(old, old)
        if new == old:
            continue
        t["number"] = new
        ret = str(t.get("return_train") or "")
        if ret in RENUMBER:
            t["return_train"] = RENUMBER[ret]
        if new == "11401":
            t["name"] = "Pune - Supaul Express (PT)"
        elif new == "11001":
            t["name"] = "Nandigram Express"
    save(trains_path, trains)

    schedules = load(schedules_path, {})
    save(schedules_path, {RENUMBER.get(k, k): v for k, v in schedules.items()})

    stations = load(stations_path, [])
    for s in stations:
        nums = s.get("train_numbers")
        if isinstance(nums, list):
            s["train_numbers"] = list(dict.fromkeys(RENUMBER.get(str(n), str(n)) for n in nums))
    save(stations_path, stations)

    days = load(days_path, {})
    if isinstance(days, dict) and days:
        save(days_path, {RENUMBER.get(k, k): v for k, v in days.items()})

    print("Applied renumbering: 12149->11401, 12150->11402, 11401->11001, 11402->11002")


if __name__ == "__main__":
    main()
