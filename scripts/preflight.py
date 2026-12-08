#!/usr/bin/env python3
"""Cheap checks that catch build problems before a multi-hour compile.

Run after `apply.py` and `build.py --no-build` (so out/Ignite is configured):

    python3 scripts/preflight.py

It
  1. lists the targets the real build will produce (installer helpers, etc.),
  2. compiles every C++ file IgniteAI patched or added, plus builds the grit
     resource pack for the built-in extension — exactly the parts of this fork
     that stock Chromium never compiles,
  3. dry-runs `ninja chrome mini_installer` to validate the whole build graph
     (missing inputs, unknown targets) and reports how many steps it contains.

Compiling single objects only builds the generated headers they depend on, not
the libraries, so this takes minutes rather than hours.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import time
from pathlib import Path

from common import die, host_platform, log, src_dir
from build import BUILD_TARGETS, ensure_temp_dirs, tool

OUT = "out/Ignite"

# Our C++: files we add (overlay) or patch. Matched by object-file name.
SOURCES = [
    "ignite_color_mixer",
    "chrome_color_mixers",
    "component_loader",
    "allowlist",
    "chrome_component_extension_resource_manager",
    "debugger_api",
    "settings_overridden_params_providers",
    "ui_base_features",
    "theme_service",
    "extension_prefs",
    "first_run_service",
    "browser_ui_prefs",
    # chrome.igniteBrowserPrivate (toolbar avatar): implementation, its
    # generated schema code, the permission table and the function registry.
    "ignite_browser_private_api",
    "ignite_browser_private",
    "chrome_api_permissions",
    "generated_api_registration",
    # Native IgniteAI Studio look: floating tab pills, omnibox border, Studio
    # corner radii, and the Bootstrap toolbar icons (compiled into the
    # generated vector_icons.cc files).
    "horizontal_tab_style_views",
    "tab_style",
    "location_bar_view",
    "layout_provider",
    "layout_constants",
    "vector_icons",
]
# Generated outputs of our grit target.
GRIT_OUTPUTS = ["ignite_extension_resources.pak", "ignite_extension_resources_map"]
# Helpers the Windows installer ships; reported so we know what the build covers.
WIN_HELPERS = [
    "mini_installer.exe",
    "notification_helper.exe",
    "elevation_service.exe",
    "chrome_proxy.exe",
    "chrome_pwa_launcher.exe",
    "chrome_wer.dll",
    "eventlog_provider.dll",
]


def ninja(*args: str, capture: bool = False, check: bool = True) -> subprocess.CompletedProcess:
    cmd = [tool("ninja", host_platform()), "-C", OUT, *args]
    print(f"  $ {' '.join(cmd[:8])}{' …' if len(cmd) > 8 else ''}", flush=True)
    return subprocess.run(
        cmd,
        cwd=src_dir(),
        check=check,
        capture_output=capture,
        text=True,
        encoding="utf-8",
        errors="replace",
    )


def all_targets() -> list[str]:
    res = ninja("-t", "targets", "all", capture=True)
    return [line.split(":", 1)[0] for line in res.stdout.splitlines() if ":" in line]


def main() -> None:
    plat = host_platform()
    if not (src_dir() / OUT / "build.ninja").exists():
        die("out/Ignite is not configured — run `python scripts/build.py --no-build` first.")
    ensure_temp_dirs()
    failures: list[str] = []

    log("1/3  Build graph: what will be produced")
    targets = all_targets()
    print(f"  {len(targets):,} targets in the graph")
    if plat == "win":
        for helper in WIN_HELPERS:
            found = [t for t in targets if t.endswith(helper) or t == helper]
            print(f"  {'ok     ' if found else 'MISSING'} {helper}")
            if not found and helper in ("mini_installer.exe", "notification_helper.exe"):
                failures.append(f"{helper} is not a target of this build")

    log("2/3  Compile the code IgniteAI adds or patches")
    to_build: list[str] = []
    for name in SOURCES:
        objs = [t for t in targets if re.search(rf"/{re.escape(name)}\.(obj|o)$", t)]
        if not objs:
            failures.append(f"no object target found for {name}.cc (is it part of this platform's build?)")
            print(f"  MISSING  {name}")
            continue
        print(f"  {name}: {len(objs)} object(s)")
        to_build += objs
    for name in GRIT_OUTPUTS:
        outs = [t for t in targets if name in t]
        if not outs:
            failures.append(f"grit output {name} is not a target — the extension is not wired into the build")
            print(f"  MISSING  {name}")
        to_build += [t for t in outs if t.endswith((".pak", ".obj", ".o"))]
    to_build = list(dict.fromkeys(to_build))
    print(f"  building {len(to_build)} targets")
    t0 = time.time()
    res = ninja("-k", "0", *to_build, check=False)
    print(f"  finished in {(time.time() - t0) / 60:.1f} min, exit code {res.returncode}")
    if res.returncode != 0:
        failures.append("compiling the IgniteAI-specific sources failed (see the log above)")

    log("3/3  Dry run of the real build")
    res = ninja("-n", *BUILD_TARGETS[plat], capture=True, check=False)
    tail = [l for l in res.stdout.splitlines() if l.strip()][-3:]
    for line in tail:
        print("  " + line[:200])
    first = next((l for l in res.stdout.splitlines() if re.match(r"\[0/\d+\]", l)), "")
    m = re.match(r"\[0/(\d+)\]", first)
    if m:
        print(f"  the build has {int(m.group(1)):,} steps")
    if res.returncode != 0:
        failures.append("dry run of the full build failed")
        print(res.stderr[-1500:])

    print()
    if failures:
        print("PREFLIGHT FAILED:")
        for f in failures:
            print(f"  - {f}")
        sys.exit(1)
    print("PREFLIGHT PASSED")


if __name__ == "__main__":
    main()
