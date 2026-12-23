#!/usr/bin/env python3
"""Checks that a bad page or a failing site never damages a saved timetable. Uses no network."""
import io
import json
import os
import tempfile
import urllib.error

import scrape_trains as s


def page(number, stops, days=("Mon", "Fri")):
    rows = "".join(
        f"<tr><td>{i}</td><td>Stop {c} - {c}</td><td>{a}</td><td>{d}</td><td>2m</td><td>{i * 10} km</td><td>1</td><td>{day}</td></tr>"
        for i, (c, a, d, day) in enumerate(stops, 1)
    )
    week = "".join(
        f'<span aria-hidden="true">{d}</span> <span class="sr-only">{d}: {"runs" if d in days else "no service"}</span>'
        for d in s.DAY_NAMES
    )
    return f"<h1>{number} Test Express: Train Route</h1><table>{rows}</table>Running Days {week}"


GOOD = [("AAA", "Start", "22:00", 1), ("BBB", "23:55", "00:05", 2), ("CCC", "01:00", "End", 2)]
refused = lambda code: urllib.error.HTTPError("u", code, "no", {}, io.BytesIO())
PAGES = {
    "10001": page("10001", GOOD),
    "10002": "<h1>Page not found</h1>",
    "10003": page("99999", GOOD),
    "10004": page("10004", [("AAA", "Start", "22:00", 2), ("BBB", "10:00", "End", 1)]),
    "10005": page("10005", [("AAA", "Start", "25:99", 1), ("BBB", "10:00", "End", 2)]),
    "10006": TimeoutError(),
    "10007": refused(404),
    "10008": refused(429),
}


def fake_fetch(url, timeout=0):
    asked.append(url.rsplit("/", 1)[1])
    answer = PAGES[asked[-1]]
    if isinstance(answer, Exception):
        raise answer
    return answer


asked = []
s.fetch_text = fake_fetch
with tempfile.TemporaryDirectory() as folder:
    s.SAVED_DIR, s.SCRAPED_PATH, s.CHECKS_PATH = folder, f"{folder}/trains.json", f"{folder}/checks.json"
    saved = {n: {"number": n, "stops": ["old"]} for n in [*PAGES, "20000"]}
    json.dump(saved, open(s.SCRAPED_PATH, "w"))

    out = s.update_batch(list(PAGES)[:7], 0)
    now = json.load(open(s.SCRAPED_PATH))
    assert list(out["records"]) == ["10001"] and out["stopped"] is None
    assert now["10001"]["days"] == ["Mon", "Fri"] and len(now["10001"]["stops"]) == 3
    assert all(now[n] == saved[n] for n in saved if n != "10001"), "a saved timetable was lost"
    why = {n: f["why"] for n, f in json.load(open(s.CHECKS_PATH)).items()}
    assert why == {"10002": "not listed", "10003": "not listed", "10004": "times run backwards",
                   "10005": "a stop has no usable time", "10006": "no answer", "10007": "not listed"}, why

    asked.clear()
    out = s.update_batch(["10008", "10001"], 0)
    assert out["stopped"] == "refused (429)" and asked == ["10008"] and not out["failed"], "kept asking after a refusal"

    asked.clear()
    out = s.update_batch(["10006"] * 5 + ["10001"], 0)
    assert out["stopped"] == "no answer" and len(asked) == 3, "kept asking a site that is down"

    open(s.SCRAPED_PATH, "w").write("{broken")
    try:
        s.update_batch(["10001"], 0)
        raise SystemExit("replaced an unreadable file")
    except json.JSONDecodeError:
        assert open(s.SCRAPED_PATH).read() == "{broken"
    assert not [f for f in os.listdir(folder) if f.endswith(".tmp")]
print("Timetable updates: all checks passed.")
