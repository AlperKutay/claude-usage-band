#!/usr/bin/env python3
"""Sums one session's tokens and every session's last 24 hours of cost.

    python3 usage.py <session-id>

Reads the Claude Code transcripts, ~/.claude/projects/*/<id>.jsonl and
*/<id>/subagents/*.jsonl. The transcript writes one row per content block
of a response, each with the response's usage, so rows are folded by
message id and request id, keeping the largest value of each field.

A cache in ~/.cache/usage-band.json remembers how far each file was read,
so a run reads only what was appended since. Prints one JSON object:
{"session": {uncached, cacheWrite, cacheRead, output, requests},
 "day": {costUsd, requests, unknown}}.

Runs on Python 3.8 and newer.
"""

import glob
import json
import os
import re
import sys
import time
from datetime import datetime

DAY_MS = 24 * 60 * 60 * 1000
CACHE_VERSION = 1

# US dollars per million tokens at API list prices: input, output, cache read.
# Cache writes are 1.25x input for the 5-minute TTL and 2x for the 1-hour one.
# A new model needs a line here; until then its requests count as "unknown".
# Source: https://platform.claude.com/docs/en/about-claude/pricing (2026-12-25)
PRICES = {
    ("fable", "5-2"): (8.0, 40.0, 0.20),
    ("mythos", "5-2"): (8.0, 40.0, 0.20),
    ("fable", "5-1"): (10.0, 50.0, 0.25),
    ("mythos", "5-1"): (10.0, 50.0, 0.25),
    ("fable", "5"): (10.0, 50.0, 1.0),
    ("mythos", "5"): (10.0, 50.0, 1.0),
    ("opus", "5-6"): (4.0, 20.0, 0.20),
    ("opus", "5-5"): (4.0, 20.0, 0.20),
    ("opus", "5"): (5.0, 25.0, 0.50),
    ("opus", "4-8"): (5.0, 25.0, 0.50),
    ("opus", "4-7"): (5.0, 25.0, 0.50),
    ("opus", "4-6"): (5.0, 25.0, 0.50),
    ("opus", "4-5"): (5.0, 25.0, 0.50),
    ("opus", "4-1"): (15.0, 75.0, 1.50),
    ("opus", "4"): (15.0, 75.0, 1.50),
    ("sonnet", "5-6"): (2.0, 10.0, 0.10),
    ("sonnet", "5-5"): (2.0, 10.0, 0.10),
    ("sonnet", "5"): (2.0, 10.0, 0.20),
    ("sonnet", "4-6"): (3.0, 15.0, 0.30),
    ("sonnet", "4-5"): (3.0, 15.0, 0.30),
    ("sonnet", "4"): (3.0, 15.0, 0.30),
    ("haiku", "5-5"): (0.10, 0.50, 0.01),
    ("haiku", "4-5"): (1.0, 5.0, 0.10),
}

# Models that cost more once a request's whole prompt (uncached, cache writes
# and cache reads together) is over a limit: that limit, and the prices then.
LONG_PROMPT = {
    ("haiku", "5-5"): (100_000, (0.50, 2.50, 0.05)),
}

# claude-opus-5-5, us.anthropic.claude-opus-5-5, claude-haiku-4-5-20251001
MODEL = re.compile(r"(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?![\d])")

# One request: [timestamp ms, model, uncached, write 5m, write 1h, read, output]
FIELDS = range(2, 7)


def price_of(model, prompt=0):
    """The model's prices for a request whose prompt is `prompt` tokens long."""
    found = MODEL.search(model or "")
    if found is None:
        return None
    family, major, minor = found.groups()
    key = (family, major if minor is None else f"{major}-{minor}")
    if key in LONG_PROMPT:
        limit, prices = LONG_PROMPT[key]
        if prompt > limit:
            return prices
    return PRICES.get(key)


def stamp_ms(text):
    try:
        return int(datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp() * 1000)
    except (AttributeError, ValueError):
        return 0


def fold(requests, line):
    """Adds one transcript line's usage to `requests`, by request."""
    if '"usage"' not in line:
        return
    try:
        row = json.loads(line)
    except ValueError:
        return
    message = row.get("message") if isinstance(row, dict) else None
    if row.get("type") != "assistant" or not isinstance(message, dict):
        return
    usage = message.get("usage")
    if not isinstance(usage, dict):
        return
    written = int(usage.get("cache_creation_input_tokens") or 0)
    split = usage.get("cache_creation") if isinstance(usage.get("cache_creation"), dict) else {}
    hour = int(split.get("ephemeral_1h_input_tokens") or 0)
    seen = [
        stamp_ms(row.get("timestamp")),
        message.get("model") or "",
        int(usage.get("input_tokens") or 0),
        max(0, written - hour),
        hour,
        int(usage.get("cache_read_input_tokens") or 0),
        int(usage.get("output_tokens") or 0),
    ]
    key = f"{message.get('id') or row.get('uuid')}|{row.get('requestId') or ''}"
    held = requests.get(key)
    if held is None:
        requests[key] = seen
    else:
        for field in FIELDS:
            held[field] = max(held[field], seen[field])


def read_new(path, entry, size, mtime):
    """Brings one file's cache entry up to date; True when it changed."""
    if entry.get("size") == size and entry.get("mtime") == mtime:
        return False
    offset = entry.get("offset", 0)
    if size < offset:  # rewritten, not appended: start over
        offset = 0
        entry["requests"] = {}
    requests = entry.setdefault("requests", {})
    with open(path, "rb") as handle:
        handle.seek(offset)
        data = handle.read()
    end = data.rfind(b"\n") + 1  # a line still being written waits
    for line in data[:end].decode("utf-8", "replace").splitlines():
        fold(requests, line)
    entry.update(size=size, mtime=mtime, offset=offset + end)
    return True


def is_real(request):
    return any(request[field] for field in FIELDS)


def merged(entries):
    """The requests of several files, one per request: a resumed or forked
    session copies earlier rows into its own file."""
    requests = {}
    for entry in entries:
        for key, request in entry.get("requests", {}).items():
            held = requests.get(key)
            if held is None:
                requests[key] = list(request)
            else:
                for field in FIELDS:
                    held[field] = max(held[field], request[field])
    return [request for request in requests.values() if is_real(request)]


def main():
    session = sys.argv[1] if len(sys.argv) > 1 else ""
    if not re.fullmatch(r"[\w-]+", session):
        sys.stderr.write("usage: python3 usage.py <session-id>\n")
        return 2

    config = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")
    projects = os.path.join(config, "projects")
    cache_dir = os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache")
    cache_path = os.path.join(cache_dir, "usage-band.json")
    now = int(time.time() * 1000)
    since = now - DAY_MS

    try:
        with open(cache_path, encoding="utf-8") as handle:
            cache = json.load(handle)
        if cache.get("version") != CACHE_VERSION:
            raise ValueError
    except (OSError, ValueError):
        cache = {"version": CACHE_VERSION, "files": {}}
    files = cache["files"]

    mine = set(glob.glob(os.path.join(glob.escape(projects), "*", f"{session}.jsonl")))
    mine.update(
        glob.glob(os.path.join(glob.escape(projects), "*", session, "subagents", "*.jsonl"))
    )
    candidates = set(glob.glob(os.path.join(glob.escape(projects), "*", "*.jsonl")))
    candidates.update(
        glob.glob(os.path.join(glob.escape(projects), "*", "*", "subagents", "*.jsonl"))
    )

    is_changed = False
    kept = {}
    for path in candidates | mine:
        try:
            info = os.stat(path)
        except OSError:
            continue
        mtime = int(info.st_mtime * 1000)
        # A file untouched for a day holds no row of the last 24 hours.
        if mtime < since and path not in mine:
            continue
        entry = files.get(path, {})
        try:
            is_changed = read_new(path, entry, info.st_size, mtime) or is_changed
        except OSError:
            continue
        kept[path] = entry
    if set(kept) != set(files):
        is_changed = True
    cache["files"] = kept

    totals = {"uncached": 0, "cacheWrite": 0, "cacheRead": 0, "output": 0, "requests": 0}
    for request in merged(kept[path] for path in mine if path in kept):
        totals["uncached"] += request[2]
        totals["cacheWrite"] += request[3] + request[4]
        totals["cacheRead"] += request[5]
        totals["output"] += request[6]
        totals["requests"] += 1

    day = {"costUsd": 0.0, "requests": 0, "unknown": 0}
    for request in merged(kept.values()):
        if request[0] < since:
            continue
        price = price_of(request[1], sum(request[2:6]))
        if price is None:
            day["unknown"] += 1
            continue
        given, made, read = price
        day["costUsd"] += (
            request[2] * given
            + request[3] * given * 1.25
            + request[4] * given * 2
            + request[5] * read
            + request[6] * made
        ) / 1_000_000
        day["requests"] += 1
    day["costUsd"] = round(day["costUsd"], 4)

    if is_changed:
        try:
            os.makedirs(cache_dir, exist_ok=True)
            partial = f"{cache_path}.{os.getpid()}"
            with open(partial, "w", encoding="utf-8") as handle:
                json.dump(cache, handle, separators=(",", ":"))
            os.replace(partial, cache_path)
        except OSError:
            pass  # the next run reads everything again

    print(json.dumps({"session": totals, "day": day}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
