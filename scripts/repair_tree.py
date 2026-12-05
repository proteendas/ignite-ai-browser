#!/usr/bin/env python3
"""Make a restored build tree configurable again.

Saved build states used to leave out every directory named `web_tests`. That also
dropped `third_party/blink/tools/blinkpy/web_tests`, a Python package that GN reads,
so `gn gen` failed after a restore. This script runs GN's regeneration step and,
whenever GN reports an unreadable file inside a missing `web_tests` directory,
downloads exactly that directory from the pinned Chromium tag (Gitiles archive) and
tries again. It does nothing when GN already succeeds.

Exit codes: 0 = tree configures, 1 = could not repair it.
"""

from __future__ import annotations

import io
import re
import subprocess
import sys
import tarfile
import urllib.request
from pathlib import Path

from common import CHROMIUM_VERSION, host_platform, log, src_dir
from build import tool

OUT = "out/Ignite"
ARCHIVE = "https://chromium.googlesource.com/chromium/src/+archive/refs/tags/{version}/{path}.tar.gz"
MAX_ROUNDS = 25
RESOLVED = re.compile(r'I resolved this to "([^"]+)"')


def regenerate() -> subprocess.CompletedProcess:
    cmd = [tool("gn", host_platform()), "--root=../..", "-q", "--fail-on-unused-args", "--regeneration", "gen", "."]
    return subprocess.run(
        cmd, cwd=src_dir() / OUT, capture_output=True, text=True, encoding="utf-8", errors="replace"
    )


def missing_web_tests_dir(output: str) -> str | None:
    """The `.../web_tests` directory (relative to src, forward slashes) GN could not read from."""
    src = src_dir().resolve().as_posix().rstrip("/") + "/"
    for m in RESOLVED.finditer(output):
        path = m.group(1).replace("\\", "/")
        if not path.lower().startswith(src.lower()):
            continue
        parts = path[len(src):].split("/")
        if "web_tests" in parts:
            return "/".join(parts[: parts.index("web_tests") + 1])
    return None


def download_dir(rel: str) -> None:
    url = ARCHIVE.format(version=CHROMIUM_VERSION, path=rel)
    log(f"Restoring {rel} from {url}")
    with urllib.request.urlopen(url, timeout=300) as resp:
        data = resp.read()
    dest = src_dir() / rel
    dest.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tf:
        for member in tf.getmembers():
            target = (dest / member.name).resolve()
            if dest.resolve() not in target.parents and target != dest.resolve():
                raise RuntimeError(f"unsafe path in archive: {member.name}")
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
            print("gn regeneration succeeds" + (f" after restoring {len(tried)} directories" if tried else ""))
            return 0
        output = res.stdout + "\n" + res.stderr
        rel = missing_web_tests_dir(output)
        if rel is None or rel in tried:
            print("gn regeneration failed and it is not a missing web_tests directory:")
            print(output[-2500:])
            return 1
        tried.add(rel)
        try:
            download_dir(rel)
        except Exception as exc:  # network, 404, bad archive
            print(f"could not restore {rel}: {exc}")
            return 1
    print("gave up after too many rounds")
    return 1


if __name__ == "__main__":
    sys.exit(main())
