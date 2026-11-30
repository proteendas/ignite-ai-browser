#!/usr/bin/env python3
"""Build (and optionally package) IgniteAI Browser.

    python3 scripts/build.py                     # build for this machine
    python3 scripts/build.py --cpu x64           # e.g. Intel Mac from Apple Silicon
    python3 scripts/build.py --package           # also produce dist/IgniteAI-Browser-<ver>-<os>-<cpu>.(dmg|zip|tar.gz)

Run scripts/apply.py first. Output goes to src/out/Ignite (override with --out).
"""

from __future__ import annotations

import argparse
import ast
import shutil
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path

from common import (
    ARGS_DIR,
    CHROMIUM_VERSION,
    INITIAL_PREFS,
    REPO,
    die,
    ensure_depot_tools,
    host_cpu,
    host_platform,
    log,
    run,
    src_dir,
)

APP_NAME = "IgniteAI Browser"
DIST = REPO / "dist"


def write_args(out: Path, plat: str, cpu: str, extra: list[str]) -> None:
    lines = [(ARGS_DIR / "common.gn").read_text(), (ARGS_DIR / f"{plat}.gn").read_text()]
    lines.append(f'target_cpu = "{cpu}"')  # last assignment wins
    lines += extra
    out.mkdir(parents=True, exist_ok=True)
    (out / "args.gn").write_text("\n".join(lines) + "\n")


def files_cfg_entries(plat: str, out: Path) -> list[str]:
    """Runtime files from Chromium's own archive manifest (chrome/tools/build/<os>/FILES.cfg)."""
    cfg = src_dir() / "chrome/tools/build" / plat / "FILES.cfg"
    tree = ast.parse(cfg.read_text())
    files: list[dict] = []
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", "") == "FILES" for t in node.targets):
            files = ast.literal_eval(node.value)
    names = []
    for entry in files:
        if "archive" in entry:  # symbols / separate archives
            continue
        if "official" not in entry.get("buildtype", []):
            continue
        path = out / entry["filename"]
        if path.exists():
            names.append(entry["filename"])
        elif "optional" not in entry:
            print(f"  ! missing {entry['filename']}")
    return names


def stage(plat: str, out: Path, staging: Path) -> None:
    for name in files_cfg_entries(plat, out):
        src = out / name
        dest = staging / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        if src.is_dir():
            shutil.copytree(src, dest, symlinks=True, dirs_exist_ok=True)
        else:
            shutil.copy2(src, dest)
    shutil.copy2(INITIAL_PREFS, staging / "initial_preferences")


def package_mac(out: Path, cpu: str) -> Path:
    app = out / f"{APP_NAME}.app"
    if not app.exists():
        die(f"{app} not found — did the build finish?")
    shutil.copy2(INITIAL_PREFS, app / "Contents/Resources/initial_preferences")
    log("Ad-hoc signing (replace with your Developer ID + notarization for public releases)")
    run(["codesign", "--force", "--deep", "--sign", "-", app])
    DIST.mkdir(exist_ok=True)
    dmg = DIST / f"IgniteAI-Browser-{CHROMIUM_VERSION}-mac-{cpu}.dmg"
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp) / APP_NAME
        root.mkdir()
        subprocess.run(["ditto", str(app), str(root / app.name)], check=True)
        (root / "Applications").symlink_to("/Applications")
        dmg.unlink(missing_ok=True)
        run(["hdiutil", "create", "-volname", APP_NAME, "-srcfolder", root, "-ov", "-format", "UDZO", dmg])
    return dmg


def package_win(out: Path, cpu: str) -> Path:
    DIST.mkdir(exist_ok=True)
    archive = DIST / f"IgniteAI-Browser-{CHROMIUM_VERSION}-win-{cpu}.zip"
    with tempfile.TemporaryDirectory() as tmp:
        staging = Path(tmp) / "IgniteAI Browser"
        stage("win", out, staging)
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for f in staging.rglob("*"):
                z.write(f, f.relative_to(staging.parent))
    return archive


def package_linux(out: Path, cpu: str) -> Path:
    DIST.mkdir(exist_ok=True)
    archive = DIST / f"IgniteAI-Browser-{CHROMIUM_VERSION}-linux-{cpu}.tar.gz"
    with tempfile.TemporaryDirectory() as tmp:
        staging = Path(tmp) / "ignite-browser"
        stage("linux", out, staging)
        shutil.copy2(REPO / "branding/chromium/product_logo_256.png", staging / "ignite-browser.png")
        (staging / "ignite-browser.desktop").write_text(
            "[Desktop Entry]\nType=Application\nName=IgniteAI Browser\nComment=AI browser for IgniteAI Studio\n"
            "Exec=sh -c 'exec \"$(dirname \"$(readlink -f \"%k\")\")/chrome\" %U'\nIcon=ignite-browser\n"
            "Categories=Network;WebBrowser;\nMimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;\n"
        )
        with tarfile.open(archive, "w:gz") as t:
            t.add(staging, arcname=staging.name)
    return archive


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--platform", choices=["mac", "win", "linux"], default=host_platform())
    ap.add_argument("--cpu", choices=["arm64", "x64"], default=host_cpu())
    ap.add_argument("--out", default="out/Ignite", help="output dir, relative to src/")
    ap.add_argument("--gn-arg", action="append", default=[], help='extra GN arg, e.g. --gn-arg "use_remoteexec=true"')
    ap.add_argument("--package", action="store_true")
    args = ap.parse_args()

    if not (src_dir() / "ignite").exists():
        die("src/ignite missing — run scripts/apply.py first.")
    ensure_depot_tools()
    out = src_dir() / args.out
    write_args(out, args.platform, args.cpu, args.gn_arg)
    log(f"Configuring {out}")
    run(["gn", "gen", args.out], cwd=src_dir())
    log("Building (expect several hours on a fast machine)")
    run(["autoninja", "-C", args.out, "chrome"], cwd=src_dir())

    if args.package:
        artifact = {"mac": package_mac, "win": package_win, "linux": package_linux}[args.platform](out, args.cpu)
        log(f"Package ready: {artifact}")
        log("Upload it to Google Drive and set the share link in ignite-ai-studio-site/.env.local")


if __name__ == "__main__":
    main()
