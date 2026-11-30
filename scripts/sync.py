#!/usr/bin/env python3
"""Fetch the Chromium source at the pinned version (CHROMIUM_VERSION).

    python3 scripts/sync.py            # first checkout (~30 GB without history) or update
    IGNITE_CHROMIUM_ROOT=/big/disk/chromium python3 scripts/sync.py

Linux only: afterwards run `src/build/install-build-deps.sh` once.
"""

from __future__ import annotations

from common import CHROMIUM_VERSION, chromium_root, ensure_depot_tools, log, run, src_dir


def main() -> None:
    ensure_depot_tools()
    root = chromium_root()
    root.mkdir(parents=True, exist_ok=True)

    if not (src_dir() / ".git").exists():
        log(f"Fetching Chromium into {root} (this takes a while)")
        run(["fetch", "--nohooks", "--no-history", "chromium"], cwd=root)

    tag = CHROMIUM_VERSION
    log(f"Checking out Chromium {tag}")
    run(["git", "fetch", "--depth=1", "origin", f"refs/tags/{tag}:refs/tags/{tag}"], cwd=src_dir())
    run(["git", "checkout", "-f", f"tags/{tag}"], cwd=src_dir())

    log("Syncing dependencies")
    run(["gclient", "sync", "-D", "--force", "--reset", "--no-history", "--with_tags", "--nohooks"], cwd=root)
    run(["gclient", "runhooks"], cwd=root)
    log(f"Chromium {tag} ready at {src_dir()}. Next: python3 scripts/apply.py")


if __name__ == "__main__":
    main()
