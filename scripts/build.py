#!/usr/bin/env python3
"""Build (and optionally package) IgniteAI Browser.

    python3 scripts/build.py                     # build for this machine
    python3 scripts/build.py --cpu x64           # e.g. Intel Mac from Apple Silicon
    python3 scripts/build.py --package           # also produce dist/IgniteAI-Browser-<ver>-<os>-<cpu>.*

Resumable CI mode (see .github/workflows/build-windows.yml):
    python3 scripts/build.py --no-build                         # write args.gn + gn gen only
    python3 scripts/build.py --skip-configure --timeout 15000   # exit 0 = finished, 3 = deadline hit (resume later)
    python3 scripts/build.py --package-only

Run scripts/apply.py first. Output goes to src/out/Ignite (override with --out).
"""

from __future__ import annotations

import argparse
import ast
import glob
import os
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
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
EXIT_DEADLINE = 3

# What to ask ninja for. On Windows `mini_installer` builds Chromium's real
# installer (setup.exe + the compressed payload) in addition to the browser.
BUILD_TARGETS = {
    "win": ["chrome", "mini_installer"],
    "mac": ["chrome"],
    "linux": ["chrome"],
}

# A package missing any of these is broken, so packaging fails loudly.
MUST_HAVE = {
    "win": ["chrome.exe", "chrome.dll", "chrome_elf.dll", "resources.pak", "chrome_100_percent.pak", "locales/en-US.pak"],
    "linux": ["chrome", "resources.pak", "chrome_100_percent.pak", "locales/en-US.pak"],
}


# ---------------------------------------------------------------------------
# Tooling (prefer the copies inside the Chromium checkout, so a resumed CI stage
# needs nothing but the restored tree)


def tool(name: str, plat: str) -> str:
    exe = ".exe" if plat == "win" else ""
    candidates = {
        "gn": src_dir() / "buildtools" / {"win": "win", "mac": "mac", "linux": "linux64"}[plat] / f"gn{exe}",
        "ninja": src_dir() / "third_party" / "ninja" / f"ninja{exe}",
    }
    path = candidates[name]
    if path.exists():
        return str(path)
    ensure_depot_tools()  # falls back to depot_tools' gn / ninja on PATH
    return name


def write_args(out: Path, plat: str, cpu: str, extra: list[str]) -> None:
    lines = [(ARGS_DIR / "common.gn").read_text(), (ARGS_DIR / f"{plat}.gn").read_text()]
    lines.append(f'target_cpu = "{cpu}"')  # last assignment wins
    lines += extra
    out.mkdir(parents=True, exist_ok=True)
    (out / "args.gn").write_bytes(("\n".join(lines) + "\n").encode("utf-8"))


def ensure_temp_dirs() -> None:
    """Chromium's tools need TMP/TEMP to exist (CI points them at the big drive)."""
    for var in ("TMP", "TEMP", "TMPDIR"):
        value = os.environ.get(var)
        if value:
            Path(value).mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------------------------
# Building


def stop_process_tree(proc: subprocess.Popen, plat: str) -> None:
    """Asks ninja to stop cleanly (it removes half-written outputs), then forces it."""
    if plat == "win":
        import ctypes

        for _ in range(3):  # CTRL_BREAK_EVENT to the whole process group, like Ctrl+Break
            ctypes.windll.kernel32.GenerateConsoleCtrlEvent(1, proc.pid)
            time.sleep(1)
        try:
            proc.wait(60)
            return
        except subprocess.TimeoutExpired:
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], check=False)
    else:
        os.killpg(proc.pid, signal.SIGINT)
        try:
            proc.wait(60)
            return
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
    proc.wait()


def build_with_deadline(plat: str, out: str, timeout: int | None, jobs: str | None) -> int:
    cmd = [tool("ninja", plat)]
    if jobs:
        cmd += ["-j", jobs]
    cmd += ["-C", out, *BUILD_TARGETS[plat]]
    print(f"  $ {' '.join(cmd)}" + (f"   (deadline {timeout}s)" if timeout else ""), flush=True)
    kwargs: dict = {"cwd": src_dir()}
    if plat == "win":
        kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    proc = subprocess.Popen(cmd, **kwargs)
    try:
        return proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        log("Deadline reached — stopping ninja so this stage can save its progress")
        stop_process_tree(proc, plat)
        return EXIT_DEADLINE


# ---------------------------------------------------------------------------
# Packaging


def files_cfg_entries(plat: str, out: Path) -> list[str]:
    """Runtime files of the browser itself, taken from Chromium's own FILES.cfg.

    FILES.cfg is Google's full release manifest — installer, remoting host,
    symbols and more. The browser's own payload is the entries that go into the
    default archive (no `archive`/`direct_archive` key) and aren't debug symbols.
    Entries may be globs (e.g. *.manifest); missing optional files are normal.
    """
    cfg = src_dir() / "chrome/tools/build" / plat / "FILES.cfg"
    tree = ast.parse(cfg.read_text(encoding="utf-8"))
    files: list[dict] = []
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", "") == "FILES" for t in node.targets):
            files = ast.literal_eval(node.value)
    names: list[str] = []
    for entry in files:
        name = entry["filename"]
        if "archive" in entry or "direct_archive" in entry:
            continue
        if "official" not in entry.get("buildtype", []):
            continue
        if name.endswith((".pdb", "_tests.exe")) or name.startswith("gen/"):
            continue
        matches = sorted(glob.glob(str(out / name)))
        if matches:
            names += [Path(m).relative_to(out).as_posix() for m in matches]
        elif "optional" not in entry:
            print(f"  note: {name} is not in the build output")
    return names


def stage(plat: str, out: Path, staging: Path) -> None:
    names = files_cfg_entries(plat, out)
    missing = [m for m in MUST_HAVE.get(plat, []) if m not in names and not (out / m).exists()]
    if missing:
        die(f"Build output is incomplete, missing: {', '.join(missing)}")
    for name in dict.fromkeys(names):
        src = out / name
        dest = staging / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        if src.is_dir():
            shutil.copytree(src, dest, symlinks=True, dirs_exist_ok=True)
        else:
            shutil.copy2(src, dest)
    shutil.copy2(INITIAL_PREFS, staging / "initial_preferences")
    total = sum(f.stat().st_size for f in staging.rglob("*") if f.is_file())
    log(f"Staged {len(list(staging.rglob('*')))} entries ({total / 1e6:.0f} MB)")


def package_mac(out: Path, cpu: str) -> list[Path]:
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
    return [dmg]


def package_win(out: Path, cpu: str) -> list[Path]:
    """An installer (Chromium's mini_installer) and a portable zip."""
    produced: list[Path] = []
    with tempfile.TemporaryDirectory() as tmp:
        staging = Path(tmp) / "IgniteAI Browser"
        stage("win", out, staging)  # validates the output first, so a bad build leaves nothing in dist/
        DIST.mkdir(exist_ok=True)

        installer = out / "mini_installer.exe"
        if installer.exists():
            target = DIST / f"IgniteAI-Browser-{CHROMIUM_VERSION}-win-{cpu}-installer.exe"
            shutil.copy2(installer, target)
            produced.append(target)
        else:
            print("  ! mini_installer.exe was not produced — shipping the portable zip only")

        archive = DIST / f"IgniteAI-Browser-{CHROMIUM_VERSION}-win-{cpu}-portable.zip"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            for f in sorted(staging.rglob("*")):
                if f.is_file():
                    z.write(f, f.relative_to(staging.parent))
        produced.append(archive)
    return produced


def package_linux(out: Path, cpu: str) -> list[Path]:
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
    return [archive]


# ---------------------------------------------------------------------------


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--platform", choices=["mac", "win", "linux"], default=host_platform())
    ap.add_argument("--cpu", choices=["arm64", "x64"], default=None, help="default: x64 for Windows/Linux, this machine's CPU on macOS")
    ap.add_argument("--out", default="out/Ignite", help="output dir, relative to src/")
    ap.add_argument("--gn-arg", action="append", default=[], help='extra GN arg, e.g. --gn-arg "use_remoteexec=true"')
    ap.add_argument("-j", dest="jobs", default=os.environ.get("IGNITE_JOBS"), help="parallel jobs for ninja")
    ap.add_argument("--package", action="store_true")
    ap.add_argument("--no-build", action="store_true", help="only write args.gn and run gn gen")
    ap.add_argument("--skip-configure", action="store_true", help="reuse an existing out dir (resumed CI stages)")
    ap.add_argument("--timeout", type=int, default=None, help="stop the build after N seconds (exit code 3)")
    ap.add_argument("--package-only", action="store_true", help="package an already finished build")
    args = ap.parse_args()

    if not (src_dir() / "ignite").exists():
        die("src/ignite missing — run scripts/apply.py first.")
    if args.platform == "win":
        os.environ.setdefault("DEPOT_TOOLS_WIN_TOOLCHAIN", "0")
    ensure_temp_dirs()
    out = src_dir() / args.out
    args.cpu = args.cpu or (host_cpu() if args.platform == "mac" else "x64")

    if not args.package_only:
        if not args.skip_configure:
            write_args(out, args.platform, args.cpu, args.gn_arg)
            log(f"Configuring {out}")
            run([tool("gn", args.platform), "gen", args.out, "--fail-on-unused-args"], cwd=src_dir())
        if args.no_build:
            return
        log("Building (this takes many hours; progress is saved by ninja as it goes)")
        code = build_with_deadline(args.platform, args.out, args.timeout, args.jobs)
        if code == EXIT_DEADLINE:
            sys.exit(EXIT_DEADLINE)
        if code != 0:
            die(f"Build failed (ninja exit code {code}).")

    if args.package or args.package_only:
        artifacts = {"mac": package_mac, "win": package_win, "linux": package_linux}[args.platform](out, args.cpu)
        for a in artifacts:
            log(f"Package ready: {a} ({a.stat().st_size / 1e6:.0f} MB)")


if __name__ == "__main__":
    main()
