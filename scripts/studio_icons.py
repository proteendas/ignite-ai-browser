#!/usr/bin/env python3
"""Regenerates the IgniteAI Studio icon patches (chromium/patches/*.icon.patch).

IgniteAI Browser replaces Chromium's vector icons with the Bootstrap Icons that
IgniteAI Studio uses. chromium/icons/studio_icons.json maps each upstream .icon
file to a Bootstrap icon name; this script converts the SVG into Chromium's
.icon command format at every canvas size the upstream file defines, and writes
one full-replacement patch per icon.

Run it after changing the mapping or rebasing onto a new Chromium version
(upstream icon files changed, so the old patches no longer apply):

    python3 scripts/studio_icons.py                 # uses the Chromium checkout
    python3 scripts/studio_icons.py --check         # only verify, write nothing

Needs: a Chromium src/ checkout at the pinned version (see common.src_dir()),
and extension/node_modules/bootstrap-icons (npm install in extension/).

Icons deliberately left out of the mapping keep Chromium's glyph: coloured or
brand icons (logos, payment networks), form controls whose geometry encodes
state (checkboxes, radio buttons), scroll/resize handles, and icons whose
"off"/"disabled"/"paused" state the plain Studio glyph would lose.
"""

from __future__ import annotations

import argparse
import difflib
import importlib.util
import io
import contextlib
import json
import re
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

from common import EXTENSION_DIR, PATCHES_DIR, REPO, die, log, src_dir

MAPPING = REPO / "chromium" / "icons" / "studio_icons.json"
BOOTSTRAP = EXTENSION_DIR / "node_modules" / "bootstrap-icons" / "icons"

HEADER = """// Copyright 2026 IgniteAI. All rights reserved.
// IgniteAI Browser: Bootstrap Icons "{name}" (MIT, the IgniteAI Studio icon
// set), converted from SVG by scripts/studio_icons.py. Replaces Chromium's
// glyph so the native UI matches IgniteAI Studio.
"""


def transform_for(canvas: int) -> tuple[float, float]:
    """Scale/offset from the 16-unit Bootstrap box into a Chromium canvas.

    Bootstrap glyphs are drawn with 1-unit strokes at 16; keeping them at full
    size on the 20 DIP toolbar canvas keeps Studio's 1 px line weight.
    """
    glyph = {20: 16.0, 16: 14.0}.get(canvas, canvas * 0.8)
    return glyph / 16.0, (canvas - glyph) / 2.0


NUM = re.compile(r"[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?")


class _Path:
    def __init__(self, d: str):
        self.d, self.i = d, 0

    def _ws(self) -> None:
        while self.i < len(self.d) and self.d[self.i] in " \t\r\n,":
            self.i += 1

    def done(self) -> bool:
        self._ws()
        return self.i >= len(self.d)

    def command(self) -> str | None:
        self._ws()
        if self.i < len(self.d) and self.d[self.i].isalpha():
            self.i += 1
            return self.d[self.i - 1]
        return None

    def num(self) -> float:
        self._ws()
        m = NUM.match(self.d, self.i)
        if not m:
            raise ValueError(f"number expected at {self.i}: {self.d[self.i:self.i + 20]!r}")
        self.i = m.end()
        return float(m.group())

    def flag(self) -> int:
        self._ws()
        ch = self.d[self.i]
        if ch not in "01":
            raise ValueError(f"arc flag expected at {self.i}")
        self.i += 1
        return int(ch)


def absolute_commands(d: str) -> list[tuple[str, list[float]]]:
    """SVG path data -> absolute M/L/C/Q/A/Z (H/V and S/T expanded)."""
    p = _Path(d)
    out: list[tuple[str, list[float]]] = []
    cx = cy = sx = sy = 0.0
    last_c = last_q = None
    cmd = None
    while not p.done():
        cmd = p.command() or cmd
        if cmd is None:
            raise ValueError("path data must start with a command")
        rel = cmd.islower()
        c = cmd.upper()
        dx, dy = (cx, cy) if rel else (0.0, 0.0)
        if c == "Z":
            out.append(("Z", []))
            cx, cy = sx, sy
            last_c = last_q = None
            cmd = None
            continue
        if c == "M":
            x, y = p.num() + dx, p.num() + dy
            out.append(("M", [x, y]))
            cx, cy = sx, sy = x, y
            cmd = "l" if rel else "L"  # further pairs are implicit linetos
            last_c = last_q = None
        elif c in "LHV":
            x = p.num() + dx if c in "LH" else cx
            y = (p.num() + dy) if c in "LV" else cy
            out.append(("L", [x, y]))
            cx, cy = x, y
            last_c = last_q = None
        elif c in "CS":
            if c == "C":
                x1, y1 = p.num() + dx, p.num() + dy
            else:
                x1, y1 = (2 * cx - last_c[0], 2 * cy - last_c[1]) if last_c else (cx, cy)
            x2, y2 = p.num() + dx, p.num() + dy
            x, y = p.num() + dx, p.num() + dy
            out.append(("C", [x1, y1, x2, y2, x, y]))
            cx, cy, last_c, last_q = x, y, (x2, y2), None
        elif c in "QT":
            if c == "Q":
                x1, y1 = p.num() + dx, p.num() + dy
            else:
                x1, y1 = (2 * cx - last_q[0], 2 * cy - last_q[1]) if last_q else (cx, cy)
            x, y = p.num() + dx, p.num() + dy
            out.append(("Q", [x1, y1, x, y]))
            cx, cy, last_q, last_c = x, y, (x1, y1), None
        elif c == "A":
            rx, ry, rot = p.num(), p.num(), p.num()
            large, sweep = p.flag(), p.flag()
            x, y = p.num() + dx, p.num() + dy
            out.append(("A", [rx, ry, rot, large, sweep, x, y]))
            cx, cy = x, y
            last_c = last_q = None
        else:
            raise ValueError(f"unsupported path command {cmd!r}")
    return out


def _fmt(v: float) -> str:
    v = round(v, 3)
    if v == int(v):
        return str(int(v))
    return f"{v:.3f}".rstrip("0").rstrip(".") + "f"


def representation(svg: Path, canvas: int) -> list[str]:
    s, o = transform_for(canvas)
    pt = lambda v: _fmt(v * s + o)  # noqa: E731
    ns = "{http://www.w3.org/2000/svg}"
    root = ET.parse(svg).getroot()
    shapes = [e for e in root.iter() if e.tag in (ns + "path", ns + "circle", ns + "rect")]
    lines = [f"CANVAS_DIMENSIONS, {canvas},"]
    for n, el in enumerate(shapes):
        if n:
            lines.append("NEW_PATH,")
        if el.get("fill-rule") != "evenodd":  # Chromium paths default to even-odd
            lines.append("FILL_RULE_NONZERO,")
        tag = el.tag[len(ns):]
        if tag == "circle":
            lines.append(f"CIRCLE, {pt(float(el.get('cx')))}, {pt(float(el.get('cy')))}, {_fmt(float(el.get('r')) * s)},")
            continue
        if tag == "rect":
            x, y = float(el.get("x", 0)), float(el.get("y", 0))
            w, h, r = float(el.get("width")), float(el.get("height")), float(el.get("rx", 0))
            lines.append(f"ROUND_RECT, {pt(x)}, {pt(y)}, {_fmt(w * s)}, {_fmt(h * s)}, {_fmt(r * s)},")
            continue
        for op, a in absolute_commands(el.get("d")):
            if op == "M":
                lines.append(f"MOVE_TO, {pt(a[0])}, {pt(a[1])},")
            elif op == "L":
                lines.append(f"LINE_TO, {pt(a[0])}, {pt(a[1])},")
            elif op == "C":
                lines.append("CUBIC_TO, " + ", ".join(pt(v) for v in a) + ",")
            elif op == "Q":
                lines.append("QUADRATIC_TO, " + ", ".join(pt(v) for v in a) + ",")
            elif op == "A":
                rx, ry, rot, large, sweep, x, y = a
                lines.append(f"ARC_TO, {_fmt(rx * s)}, {_fmt(ry * s)}, {_fmt(rot)}, {int(large)}, {int(sweep)}, {pt(x)}, {pt(y)},")
            else:
                lines.append("CLOSE,")
    lines[-1] = lines[-1].rstrip(",")
    return lines


def load_aggregator(src: Path):
    """Chromium's own .icon parser (components/vector_icons/aggregate_vector_icons.py)."""
    spec = importlib.util.spec_from_file_location(
        "aggregate_vector_icons", src / "components/vector_icons/aggregate_vector_icons.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def canvas_sizes(agg, path: Path) -> list[int]:
    with contextlib.redirect_stdout(io.StringIO()):
        return sorted(agg.ExtractIconReps(str(path)).keys(), reverse=True)


def git_diff(rel: str, old: str, new: str) -> str:
    out = [f"diff --git a/{rel} b/{rel}\n"]
    for line in difflib.unified_diff(old.splitlines(True), new.splitlines(True), f"a/{rel}", f"b/{rel}", n=3):
        out.append(line if line.endswith("\n") else line + "\n\\ No newline at end of file\n")
    return "".join(out)


def pristine(src: Path, rel: str) -> str:
    """The upstream file, even if a previous apply already patched it."""
    import subprocess
    res = subprocess.run(["git", "show", f"HEAD:{rel}"], cwd=src, capture_output=True, text=True)
    if res.returncode == 0:
        return res.stdout
    return (src / rel).read_text()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--src", type=Path, default=None, help="Chromium src/ (default: common.src_dir())")
    ap.add_argument("--check", action="store_true", help="verify only; write nothing")
    args = ap.parse_args()
    src = (args.src or src_dir()).resolve()
    if not (src / "components/vector_icons/aggregate_vector_icons.py").exists():
        die(f"{src} is not a Chromium src/ checkout")
    if not BOOTSTRAP.is_dir():
        die("extension/node_modules/bootstrap-icons is missing — run `npm install` in extension/")
    agg = load_aggregator(src)
    mapping: dict[str, str] = json.loads(MAPPING.read_text())
    tmp = REPO / ".studio_icons_check.icon"
    changed = 0
    try:
        for rel, name in mapping.items():
            old = pristine(src, rel)
            tmp.write_text(old)
            sizes = canvas_sizes(agg, tmp)
            new = HEADER.format(name=name) + "\n" + "\n\n".join(
                "\n".join(representation(BOOTSTRAP / f"{name}.svg", c)) for c in sizes) + "\n"
            tmp.write_text(new)
            if canvas_sizes(agg, tmp) != sizes:
                die(f"{rel}: generated icon has different sizes than upstream")
            patch = PATCHES_DIR / (rel.replace("/", "-") + ".patch")
            text = git_diff(rel, old, new)
            if not patch.exists() or patch.read_text() != text:
                changed += 1
                if not args.check:
                    patch.write_text(text)
    finally:
        tmp.unlink(missing_ok=True)
    verb = "would change" if args.check else "updated"
    log(f"{len(mapping)} Studio icons; {changed} patch(es) {verb}")
    if args.check and changed:
        sys.exit(1)


if __name__ == "__main__":
    main()
