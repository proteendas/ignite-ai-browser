"""Shared helpers for the IgniteAI Browser build scripts (stdlib only)."""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
CHROMIUM_VERSION = (REPO / "CHROMIUM_VERSION").read_text().strip()
PATCHES_DIR = REPO / "chromium" / "patches"
OVERLAY_DIR = REPO / "chromium" / "overlay"
ARGS_DIR = REPO / "chromium" / "args"
BRANDING_DIR = REPO / "branding"
EXTENSION_DIR = REPO / "extension"
INITIAL_PREFS = REPO / "chromium" / "initial_preferences"


def chromium_root() -> Path:
    """The gclient root (contains .gclient and src/). Override with IGNITE_CHROMIUM_ROOT."""
    env = os.environ.get("IGNITE_CHROMIUM_ROOT")
    return Path(env).expanduser().resolve() if env else (REPO.parent / "chromium").resolve()


def src_dir() -> Path:
    return chromium_root() / "src"


def host_platform() -> str:
    return {"Darwin": "mac", "Windows": "win", "Linux": "linux"}[platform.system()]


def host_cpu() -> str:
    m = platform.machine().lower()
    return "arm64" if m in ("arm64", "aarch64") else "x64"


def log(msg: str) -> None:
    try:
        print(f"\033[1;31m▸\033[0m {msg}", flush=True)
    except UnicodeEncodeError:  # legacy Windows console code pages (cp1252)
        print(f"> {msg}", flush=True)


def die(msg: str) -> "None":
    print(f"\033[1;31merror:\033[0m {msg}", file=sys.stderr)
    sys.exit(1)


def run(cmd: list[str], cwd: Path | None = None, check: bool = True, env: dict | None = None) -> subprocess.CompletedProcess:
    print(f"  $ {' '.join(str(c) for c in cmd)}", flush=True)
    merged = {**os.environ, **(env or {})}
    return subprocess.run([str(c) for c in cmd], cwd=cwd, check=check, env=merged, shell=(os.name == "nt"))


def ensure_depot_tools() -> None:
    """Puts depot_tools on PATH, cloning it next to the Chromium checkout if needed."""
    if shutil.which("gclient"):
        return
    dt = chromium_root().parent / "depot_tools"
    if not dt.exists():
        log(f"Cloning depot_tools into {dt}")
        run(["git", "clone", "https://chromium.googlesource.com/chromium/tools/depot_tools.git", dt])
    os.environ["PATH"] = f"{dt}{os.pathsep}{os.environ['PATH']}"


def patch_targets(patch: Path) -> list[str]:
    """Paths a unified diff modifies (from its '+++ b/...' lines)."""
    out = []
    for line in patch.read_text().splitlines():
        if line.startswith("+++ b/"):
            out.append(line[len("+++ b/"):].strip())
    return out
