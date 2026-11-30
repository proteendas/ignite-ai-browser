#!/usr/bin/env python3
"""Build (and optionally package) IgniteAI Browser.

    python3 scripts/build.py                     # build for this machine
    python3 scripts/build.py --cpu x64           # e.g. Intel Mac from Apple Silicon
    python3 scripts/build.py --package           # also produce dist/IgniteAI-Browser-<ver>-<os>-<cpu>.(dmg|zip|tar.gz)

CI (resumable, see .github/workflows/build-windows.yml):
    python3 scripts/build.py --no-build          # gn gen only
    python3 scripts/build.py --skip-configure --timeout 16000   # exit 0 = finished, 3 = deadline hit (resume later)
    python3 scripts/build.py --package-only

Run scripts/apply.py first. Output goes to src/out/Ignite (override with --out).
"""

from __future__ import annotations

import argparse
import ast
import os
import shutil
import signal
import subprocess
import sys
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
    (out / "args.gn").write_bytes(("\n".join(lines) + "\n").encode("utf-8"))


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


EXIT_DEADLINE = 3


def build_with_deadline(out: str, timeout: int | None) -> int:
    """Runs autoninja; on timeout kills the whole process tree. Ninja resumes cleanly next run."""
    cmd = ["autoninja", "-C", out, "chrome"]
    print(f"  $ {' '.join(cmd)}" + (f"  (deadline {timeout}s)" if timeout else ""), flush=True)
    windows = os.name == "nt"
    proc = subprocess.Popen(
        cmd,
        cwd=src_dir(),
        shell=windows,
        start_new_session=not windows,
        creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if windows else 0,
    )
    try:
        return proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        log("Deadline reached — stopping the build so this stage can save its progress")
        if windows:
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], check=False)
        else:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait()
        return EXIT_DEADLINE


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--platform", choices=["mac", "win", "linux"], default=host_platform())
    ap.add_argument("--cpu", choices=["arm64", "x64"], default=host_cpu())
    ap.add_argument("--out", default="out/Ignite", help="output dir, relative to src/")
    ap.add_argument("--gn-arg", action="append", default=[], help='extra GN arg, e.g. --gn-arg "use_remoteexec=true"')
    ap.add_argument("--package", action="store_true")
    ap.add_argument("--no-build", action="store_true", help="only write args.gn and run gn gen")
    ap.add_argument("--skip-configure", action="store_true", help="reuse an existing out dir (resumed CI stages)")
    ap.add_argument("--timeout", type=int, default=None, help="stop the build after N seconds (exit code 3)")
    ap.add_argument("--package-only", action="store_true", help="package an already finished build")
    args = ap.parse_args()

    if not (src_dir() / "ignite").exists():
        die("src/ignite missing — run scripts/apply.py first.")
    ensure_depot_tools()
    out = src_dir() / args.out

    if not args.package_only:
        if not args.skip_configure:
            write_args(out, args.platform, args.cpu, args.gn_arg)
            log(f"Configuring {out}")
            run(["gn", "gen", args.out], cwd=src_dir())
        if args.no_build:
            return
        log("Building (expect several hours on a fast machine)")
        code = build_with_deadline(args.out, args.timeout)
        if code == EXIT_DEADLINE:
            sys.exit(EXIT_DEADLINE)
        if code != 0:
            die(f"Build failed (exit {code}).")

    if args.package or args.package_only:
        artifact = {"mac": package_mac, "win": package_win, "linux": package_linux}[args.platform](out, args.cpu)
        log(f"Package ready: {artifact}")
        log("Upload it to Google Drive and set the share link in ignite-ai-studio-site/.env.local")


if __name__ == "__main__":
    main()
