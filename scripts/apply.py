#!/usr/bin/env python3
"""Turn a pristine Chromium checkout into IgniteAI Browser sources.

Idempotent — every run first restores the files it touches, then:
  1. copies chromium/overlay/ignite → src/ignite
  2. builds the IgniteAI extension and packs it (dist/ + generated resources.grd)
  3. applies chromium/patches/*.patch
  4. applies branding (BRANDING, logos, app icons, product-name strings)

    python3 scripts/apply.py            # full apply
    python3 scripts/apply.py --check    # only verify patches apply (for rebases / CI)
    python3 scripts/apply.py --skip-extension-build   # reuse extension/dist as-is

Resuming a saved build (CI):
    python3 scripts/apply.py --update-in-place
        Brings an already-patched tree (restored from a saved build, no .git)
        up to date with this repo: reverses patches that changed or were
        removed, applies new/changed ones, syncs the overlay, the extension and
        branding — touching only files whose content actually differs, so
        ninja recompiles just those. Exit codes: 10 = the saved tree can't be
        reused (Chromium version or build args changed), 12 = a patch could not
        be updated in place.
"""

from __future__ import annotations

import argparse
import filecmp
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from xml.sax.saxutils import quoteattr

from common import (
    ARGS_DIR,
    BRANDING_DIR,
    CHROMIUM_VERSION,
    EXTENSION_DIR,
    OVERLAY_DIR,
    PATCHES_DIR,
    die,
    host_platform,
    log,
    patch_targets,
    run,
    src_dir,
)

THEME_DIR = Path("chrome/app/theme/chromium")
EXIT_INCOMPATIBLE = 10
EXIT_PATCH_FAILED = 12
PRODUCT_NAME = "IgniteAI Browser"


def git(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    return run(["git", *args], cwd=src_dir(), check=check)


def git_checkout(paths: list[str], check: bool = True) -> None:
    """`git checkout -- <paths>` in batches: with hundreds of patched files
    (the Studio icon set) one command line would exceed cmd.exe's 8191-char
    limit on Windows."""
    batch: list[str] = []
    size = 0
    for path in paths:
        if batch and size + len(path) + 1 > 6000:
            git("checkout", "--", *batch, check=check)
            batch, size = [], 0
        batch.append(path)
        size += len(path) + 1
    if batch:
        git("checkout", "--", *batch, check=check)


def patches() -> list[Path]:
    return sorted(PATCHES_DIR.glob("*.patch"))


def string_files(src: Path) -> list[Path]:
    files = list((src / "chrome/app").glob("*chromium_strings*.grd*"))
    files += list((src / "chrome/app/resources").glob("*chromium_strings*.xtb"))
    return files


def restore() -> None:
    log("Restoring files touched by a previous apply")
    src = src_dir()
    targets = sorted({t for p in patches() for t in patch_targets(p)})
    tracked = [t for t in targets if (src / t).exists()]
    git_checkout(tracked)
    git("checkout", "--", str(THEME_DIR), check=False)
    strings = [str(p.relative_to(src)) for p in string_files(src)]
    git_checkout(strings, check=False)
    shutil.rmtree(src / "ignite", ignore_errors=True)


def patch_bytes(p: Path) -> bytes:
    """Patch contents with LF line endings (a Windows checkout may have converted them to CRLF)."""
    return p.read_bytes().replace(b"\r\n", b"\n")


def git_apply(p: Path, *flags: str) -> subprocess.CompletedProcess:
    return subprocess.run(["git", "apply", *flags, "-"], cwd=src_dir(), input=patch_bytes(p), capture_output=True)


def check_patches() -> bool:
    ok = True
    for p in patches():
        res = git_apply(p, "--check")
        res.stderr = res.stderr.decode(errors="replace")
        status = "ok " if res.returncode == 0 else "FAIL"
        print(f"  [{status}] {p.name}")
        if res.returncode:
            ok = False
            print("        " + res.stderr.strip().replace("\n", "\n        "))
    return ok


def build_extension(skip_build: bool) -> Path:
    dist = EXTENSION_DIR / "dist"
    if not skip_build:
        log("Building the IgniteAI extension")
        npm = "npm.cmd" if os.name == "nt" else "npm"
        if not (EXTENSION_DIR / "node_modules").exists():
            run([npm, "ci"], cwd=EXTENSION_DIR)
        run([npm, "run", "build"], cwd=EXTENSION_DIR)
    if not (dist / "manifest.json").exists():
        die(f"{dist}/manifest.json missing — build the extension first.")
    return dist


def resource_id(rel: str) -> str:
    return "IDR_IGNITE_EXTENSION_" + re.sub(r"[^A-Za-z0-9]+", "_", rel).upper().strip("_")


def write_grd(ext_dir: Path) -> None:
    """Generates src/ignite/extension/resources.grd listing every file in dist/."""
    files = sorted(p for p in (ext_dir / "dist").rglob("*") if p.is_file())
    includes = []
    for f in files:
        rel = f.relative_to(ext_dir / "dist").as_posix()
        includes.append(
            f"      <include name={quoteattr(resource_id(rel))} file={quoteattr('dist/' + rel)} "
            f"resource_path={quoteattr('ignite_extension/' + rel)} type=\"BINDATA\" />"
        )
    grd = f"""<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated by ignite-ai-browser/scripts/apply.py — do not edit. -->
<grit latest_public_release="0" current_release="1">
  <outputs>
    <output filename="grit/ignite_extension_resources.h" type="rc_header">
      <emit emit_type='prepend'></emit>
    </output>
    <output filename="grit/ignite_extension_resources_map.cc" type="resource_file_map_source" />
    <output filename="grit/ignite_extension_resources_map.h" type="resource_map_header" />
    <output filename="ignite_extension_resources.pak" type="data_package" />
  </outputs>
  <release seq="1">
    <includes>
{chr(10).join(includes)}
    </includes>
  </release>
</grit>
"""
    if len(files) > 500:
        die("More than 500 extension files — raise the range in tools-gritsettings-resource_ids.spec.patch.")
    target = ext_dir / "resources.grd"
    data = grd.encode("utf-8")
    if target.exists() and target.read_bytes() == data:
        log(f"resources.grd unchanged ({len(files)} extension files)")
        return
    target.write_bytes(data)
    log(f"Packed {len(files)} extension files into resources.grd")


def apply_overlay(dist: Path) -> None:
    log("Copying //ignite overlay")
    shutil.copytree(OVERLAY_DIR / "ignite", src_dir() / "ignite")
    shutil.copytree(dist, src_dir() / "ignite/extension/dist")
    write_grd(src_dir() / "ignite/extension")


def explain_failure(p: Path) -> None:
    """Prints the checkout's actual lines for each target so a failed hunk is easy to diagnose in CI logs."""
    for target in patch_targets(p):
        f = src_dir() / target
        print(f"--- {target}: {'exists' if f.exists() else 'MISSING'}")
        if f.exists():
            raw = f.read_bytes()
            crlf = raw.count(b"\r\n")
            print(f"    {len(raw.splitlines())} lines, CRLF count: {crlf}")


def apply_patches() -> None:
    log(f"Applying {len(patches())} patches")
    for p in patches():
        res = git_apply(p, "--whitespace=nowarn")
        if res.returncode:
            explain_failure(p)
            die(f"{p.name} does not apply:\n{res.stderr.decode(errors='replace')}\nSee docs/REBASING.md (try `git apply --3way`).")
        print(f"  ✓ {p.name}")


def rewrite_strings() -> None:
    """Replaces the product name in user-visible strings (grd/xtb message text only, never attributes)."""
    word = re.compile(r"(?<![\w/.-])Chromium(?!\s?OS\b)(?![\w-])")
    text_node = re.compile(r">([^<>]+)<")
    count = 0
    for f in string_files(src_dir()):
        original = f.read_bytes().decode("utf-8")
        updated = text_node.sub(lambda m: ">" + word.sub(PRODUCT_NAME, m.group(1)) + "<", original)
        if updated != original:
            f.write_bytes(updated.encode("utf-8"))  # byte-exact: keep the file's own line endings
            count += 1
    log(f"Rebranded product name in {count} string files")


def build_assets_car(theme: Path) -> None:
    """macOS 26 reads the app icon from Assets.car; compile one from our logo with actool."""
    actool = shutil.which("xcrun") and subprocess.run(["xcrun", "--find", "actool"], capture_output=True).returncode == 0
    if not actool:
        print("  ! actool not found (needs full Xcode) — Assets.car left as upstream; app.icns is still rebranded.")
        return
    logo = BRANDING_DIR / "source/logo-1024.png"
    with tempfile.TemporaryDirectory() as tmp:
        xc = Path(tmp) / "Assets.xcassets"
        icon = xc / "AppIcon.appiconset"
        icon.mkdir(parents=True)
        (xc / "Contents.json").write_text('{"info":{"version":1,"author":"xcode"}}')
        images = []
        for size in (16, 32, 128, 256, 512):
            for scale in (1, 2):
                px = size * scale
                name = f"icon_{size}x{size}@{scale}x.png"
                subprocess.run(["sips", "-z", str(px), str(px), str(logo), "--out", str(icon / name)], check=True, capture_output=True)
                images.append(f'{{"size":"{size}x{size}","idiom":"mac","filename":"{name}","scale":"{scale}x"}}')
        (icon / "Contents.json").write_text('{"images":[' + ",".join(images) + '],"info":{"version":1,"author":"xcode"}}')
        out = Path(tmp) / "out"
        out.mkdir()
        run(["xcrun", "actool", "--compile", out, "--platform", "macosx", "--minimum-deployment-target", "12.0",
             "--app-icon", "AppIcon", "--output-partial-info-plist", Path(tmp) / "partial.plist", xc])
        shutil.copy2(out / "Assets.car", theme / "mac/Assets.car")


def copy_if_changed(src: Path, dest: Path) -> bool:
    """Copies src to dest unless dest already has identical bytes (keeps mtimes, so ninja skips it)."""
    if dest.exists() and filecmp.cmp(src, dest, shallow=False):
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dest)
    return True


def apply_branding() -> None:
    log("Applying branding")
    theme = src_dir() / THEME_DIR
    changed = 0
    changed += copy_if_changed(BRANDING_DIR / "BRANDING", theme / "BRANDING")
    changed += copy_if_changed(BRANDING_DIR / "source/logo.svg", theme / "product_logo.svg")
    for f in (BRANDING_DIR / "chromium").rglob("*"):
        if f.is_file():
            changed += copy_if_changed(f, theme / f.relative_to(BRANDING_DIR / "chromium"))
    for ico in ("app_list.ico", "chromium_doc.ico"):
        if (theme / "win" / ico).exists():
            changed += copy_if_changed(BRANDING_DIR / "chromium/win/chromium.ico", theme / "win" / ico)
    if host_platform() == "mac":
        build_assets_car(theme)
    rewrite_strings()
    log(f"Branding: {changed} file(s) updated")


# ---------------------------------------------------------------------------
# Saved-tree bookkeeping and in-place updates


def applied_dir() -> Path:
    return src_dir() / "ignite" / ".applied"


def args_hash() -> str:
    h = hashlib.sha256()
    for f in sorted(ARGS_DIR.glob("*.gn")):
        h.update(f.name.encode() + b"\0" + f.read_bytes().replace(b"\r\n", b"\n"))
    return h.hexdigest()


def record_applied() -> None:
    """Remembers exactly which patches/args this tree was built from (it is saved with the tree)."""
    d = applied_dir()
    shutil.rmtree(d, ignore_errors=True)
    (d / "patches").mkdir(parents=True)
    for p in patches():
        (d / "patches" / p.name).write_bytes(patch_bytes(p))
    (d / "info.json").write_text(json.dumps({"chromium_version": CHROMIUM_VERSION, "args_hash": args_hash()}, indent=2))


def sync_tree(src: Path, dst: Path, keep=lambda rel: False) -> tuple[int, int]:
    """Makes dst match src, touching only files that differ. `keep(rel)` protects generated files in dst.
    Returns (written, removed)."""
    written = removed = 0
    wanted: set[Path] = set()
    for f in src.rglob("*"):
        if f.is_file():
            rel = f.relative_to(src)
            wanted.add(rel)
            written += copy_if_changed(f, dst / rel)
    if dst.exists():
        for f in list(dst.rglob("*")):
            rel = f.relative_to(dst)
            if f.is_file() and rel not in wanted and not keep(rel):
                f.unlink()
                removed += 1
    return written, removed


def _generated_in_overlay(rel: Path) -> bool:
    """Files under src/ignite that are generated, not copied from chromium/overlay/ignite."""
    return rel.parts[0] == ".applied" or rel.parts[:2] == ("extension", "dist") or rel == Path("extension/resources.grd")


def update_in_place(skip_extension_build: bool) -> None:
    info_file = applied_dir() / "info.json"
    if not info_file.exists():
        print("Saved tree has no apply record; it cannot be updated in place.")
        raise SystemExit(EXIT_INCOMPATIBLE)
    info = json.loads(info_file.read_text())
    if info.get("chromium_version") != CHROMIUM_VERSION or info.get("args_hash") != args_hash():
        print(f"Saved tree was built with Chromium {info.get('chromium_version')} and different build args; starting fresh is required.")
        raise SystemExit(EXIT_INCOMPATIBLE)

    # 1. Patches: reverse the ones that changed or disappeared, then apply new/changed ones.
    old = {p.name: p.read_bytes() for p in sorted((applied_dir() / "patches").glob("*.patch"))}
    new = {p.name: patch_bytes(p) for p in patches()}
    stale = [n for n in old if new.get(n) != old[n]]
    fresh = [n for n in new if old.get(n) != new[n]]
    log(f"Patches: {len(stale)} to reverse, {len(fresh)} to apply, {len(new) - len(fresh)} unchanged")
    for name in reversed(sorted(stale)):
        res = subprocess.run(["git", "apply", "-R", "--whitespace=nowarn", "-"], cwd=src_dir(), input=old[name], capture_output=True)
        if res.returncode:
            print(f"Could not reverse {name}:\n{res.stderr.decode(errors='replace')}")
            raise SystemExit(EXIT_PATCH_FAILED)
        print(f"  reversed {name}")
    for name in sorted(fresh):
        res = subprocess.run(["git", "apply", "--whitespace=nowarn", "-"], cwd=src_dir(), input=new[name], capture_output=True)
        if res.returncode:
            print(f"{name} does not apply to the saved tree:\n{res.stderr.decode(errors='replace')}")
            raise SystemExit(EXIT_PATCH_FAILED)
        print(f"  applied  {name}")

    # 2. Overlay (our own sources), extension and branding — only files that differ.
    w, r_ = sync_tree(OVERLAY_DIR / "ignite", src_dir() / "ignite", keep=_generated_in_overlay)
    log(f"Overlay: {w} file(s) written, {r_} removed")
    dist = build_extension(skip_extension_build)
    w, r_ = sync_tree(dist, src_dir() / "ignite/extension/dist")
    log(f"Extension: {w} file(s) written, {r_} removed")
    write_grd(src_dir() / "ignite/extension")
    apply_branding()

    record_applied()
    log("Saved tree is up to date with this repository")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="only verify that the patches apply")
    ap.add_argument("--skip-extension-build", action="store_true", help="reuse extension/dist")
    ap.add_argument("--update-in-place", action="store_true", help="update an already-patched tree restored from a saved build")
    args = ap.parse_args()

    if args.update_in_place:
        update_in_place(args.skip_extension_build)
        return

    if not (src_dir() / ".git").exists():
        die(f"No Chromium checkout at {src_dir()}. Run scripts/sync.py first (or set IGNITE_CHROMIUM_ROOT).")

    restore()
    if args.check:
        ok = check_patches()
        raise SystemExit(0 if ok else 1)

    dist = build_extension(args.skip_extension_build)
    apply_overlay(dist)
    apply_patches()
    apply_branding()
    record_applied()
    log("Done. Next: python3 scripts/build.py")


if __name__ == "__main__":
    main()
