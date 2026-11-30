#!/usr/bin/env python3
"""Regenerate chromium/patches/ from edits made directly in the Chromium checkout.

Workflow when rebasing or changing a patched file:
    1. python3 scripts/apply.py          (patches applied)
    2. edit files under src/ …
    3. python3 scripts/update_patches.py               # refresh existing patches
       python3 scripts/update_patches.py chrome/x.cc   # add a new patched file

One patch per file keeps conflicts small when Chromium moves.
"""

from __future__ import annotations

import subprocess
import sys

from common import PATCHES_DIR, log, patch_targets, src_dir


def main() -> None:
    targets = {t for p in PATCHES_DIR.glob("*.patch") for t in patch_targets(p)}
    targets |= set(sys.argv[1:])
    for path in sorted(targets):
        diff = subprocess.run(
            ["git", "diff", "--no-color", "--", path], cwd=src_dir(), capture_output=True, text=True, check=True
        ).stdout
        patch = PATCHES_DIR / (path.replace("/", "-") + ".patch")
        if diff.strip():
            patch.write_bytes(diff.replace("\r\n", "\n").encode("utf-8"))  # always LF
            log(f"wrote {patch.name}")
        elif patch.exists():
            patch.unlink()
            log(f"removed {patch.name} (no changes)")


if __name__ == "__main__":
    main()
