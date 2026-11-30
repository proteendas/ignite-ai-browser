#!/usr/bin/env python3
"""Fetch the Chromium source at the pinned version (CHROMIUM_VERSION).

    python3 scripts/sync.py            # first checkout (~30 GB, no history) or update
    IGNITE_CHROMIUM_ROOT=/big/disk/chromium python3 scripts/sync.py

Checks out the release tag directly (shallow, no history) instead of fetching
main first, which is much faster — and is what CI uses.

Linux only: afterwards run `src/build/install-build-deps.sh` once.
"""

from __future__ import annotations

from common import CHROMIUM_VERSION, chromium_root, ensure_depot_tools, log, run

GCLIENT = """solutions = [
  {
    "name": "src",
    "url": "https://chromium.googlesource.com/chromium/src.git",
    "managed": False,
    "custom_deps": {},
    "custom_vars": {
      # chrome_pgo_phase = 0 in our args, so the PGO profiles are never used.
      "checkout_pgo_profiles": False,
    },
  },
]
"""


def main() -> None:
    ensure_depot_tools()
    root = chromium_root()
    root.mkdir(parents=True, exist_ok=True)
    gclient_file = root / ".gclient"
    if not gclient_file.exists():
        gclient_file.write_text(GCLIENT)

    tag = CHROMIUM_VERSION
    log(f"Syncing Chromium {tag} into {root} (this takes a while)")
    run(
        ["gclient", "sync", "--revision", f"src@refs/tags/{tag}", "--no-history", "--nohooks", "-D", "--force", "--reset"],
        cwd=root,
    )
    log("Running hooks (toolchains, generated files)")
    run(["gclient", "runhooks"], cwd=root)
    log(f"Chromium {tag} ready at {root / 'src'}. Next: python3 scripts/apply.py")


if __name__ == "__main__":
    main()
