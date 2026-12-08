#!/usr/bin/env python3
"""Make a restored build tree configurable again.

Saved build states used to leave out every directory named `web_tests`. That also
dropped `third_party/blink/tools/blinkpy/web_tests`, a Python package that GN reads,
so `gn gen` failed after a restore. This script runs GN's regeneration step and,
whenever GN reports an unreadable file inside a missing `web_tests` directory,
downloads what it needs from the pinned Chromium tag (Gitiles) and tries again:
the single file for Blink's huge `third_party/blink/web_tests`, the whole directory
for any other `web_tests` folder. It does nothing when GN already succeeds.

Exit codes: 0 = tree configures, 1 = could not repair it.
"""

from __future__ import annotations

import base64
import io
import re
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.request
from pathlib import Path

from common import CHROMIUM_VERSION, host_platform, log, src_dir
from build import tool

OUT = "out/Ignite"
ARCHIVE = "https://chromium.googlesource.com/chromium/src/+archive/refs/tags/{version}/{path}.tar.gz"
RAW_FILE = "https://chromium.googlesource.com/chromium/src/+/refs/tags/{version}/{path}?format=TEXT"
BLINK_WEB_TESTS = "third_party/blink/web_tests"  # thousands of files; only individual files are fetched
MAX_ROUNDS = 80
# Gitiles answers 429/5xx now and then; a saved build is worth a few minutes of waiting.
FETCH_ATTEMPTS = 7
FETCH_BACKOFF = [5, 15, 30, 60, 90, 120]  # seconds between attempts
# "Could not read file ... I resolved this to "<path>"" and "Unable to load "<path>""
RESOLVED = re.compile(r'(?:I resolved this to|Unable to load) "([^"]+)"')


def regenerate() -> subprocess.CompletedProcess:
    cmd = [tool("gn", host_platform()), "--root=../..", "-q", "--fail-on-unused-args", "--regeneration", "gen", "."]
    return subprocess.run(
        cmd, cwd=src_dir() / OUT, capture_output=True, text=True, encoding="utf-8", errors="replace"
    )


def missing_item(output: str) -> tuple[str, str] | None:
    """What GN could not read: ("file", rel) inside Blink's web_tests, or ("dir", rel) for another web_tests folder."""
    src = src_dir().resolve().as_posix().rstrip("/") + "/"
    for m in RESOLVED.finditer(output):
        path = m.group(1).replace("\\", "/")
        if not path.lower().startswith(src.lower()):
            continue
        rel = path[len(src):]
        parts = rel.split("/")
        if "web_tests" not in parts:
            continue
        web_tests = "/".join(parts[: parts.index("web_tests") + 1])
        if web_tests == BLINK_WEB_TESTS:
            return ("file", rel)
        return ("dir", web_tests)
    return None


def fetch(url: str, timeout: int) -> bytes:
    """GET url, retrying rate limits, server errors and dropped connections; 4xx (but 429) fails at once."""
    for attempt in range(1, FETCH_ATTEMPTS + 1):
        try:
            with urllib.request.urlopen(url, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as exc:
            if exc.code != 429 and exc.code < 500:
                raise
            error: Exception = exc
            retry_after = exc.headers.get("Retry-After", "") if exc.headers else ""
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            error, retry_after = exc, ""
        if attempt == FETCH_ATTEMPTS:
            raise error
        wait = FETCH_BACKOFF[min(attempt - 1, len(FETCH_BACKOFF) - 1)]
        if retry_after.isdigit():
            wait = max(wait, min(int(retry_after), 300))
        print(f"  {error}; retrying in {wait}s (attempt {attempt + 1} of {FETCH_ATTEMPTS})", flush=True)
        time.sleep(wait)
    raise AssertionError("unreachable")


def download_file(rel: str) -> None:
    url = RAW_FILE.format(version=CHROMIUM_VERSION, path=rel)
    log(f"Restoring {rel}")
    data = base64.b64decode(fetch(url, 120))
    dest = src_dir() / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    print(f"  wrote {len(data):,} bytes to {rel}")


def download_dir(rel: str) -> None:
    url = ARCHIVE.format(version=CHROMIUM_VERSION, path=rel)
    log(f"Restoring {rel} from {url}")
    data = fetch(url, 300)
    dest = src_dir() / rel
    dest.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tf:
        for member in tf.getmembers():
            target = (dest / member.name).resolve()
            if dest.resolve() not in target.parents and target != dest.resolve():
                raise RuntimeError(f"unsafe path in archive: {member.name}")
        try:
            tf.extractall(dest, filter="data")
        except TypeError:  # Python < 3.12
            tf.extractall(dest)
    print(f"  extracted {len(data):,} bytes into {rel}")


def main() -> int:
    if not (src_dir() / OUT / "build.ninja").exists():
        print(f"{OUT} is not configured")
        return 1
    tried: set[str] = set()
    for round_no in range(1, MAX_ROUNDS + 1):
        res = regenerate()
        if res.returncode == 0:
            print("gn regeneration succeeds" + (f" after restoring {len(tried)} item(s)" if tried else ""))
            return 0
        output = res.stdout + "\n" + res.stderr
        item = missing_item(output)
        if item is None or item in tried:
            print("gn regeneration failed and it is not a missing web_tests file or directory:")
            print(output[-2500:])
            return 1
        tried.add(item)
        kind, rel = item
        try:
            (download_file if kind == "file" else download_dir)(rel)
        except Exception as exc:  # network, 404, bad archive
            print(f"could not restore {rel}: {exc}")
            return 1
    print("gave up after too many rounds")
    return 1


if __name__ == "__main__":
    sys.exit(main())
