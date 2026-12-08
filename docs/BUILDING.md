# Building IgniteAI Browser

## Machine requirements

| | Minimum | Recommended |
|---|---|---|
| RAM | 16 GB | 32–64 GB |
| Free disk | 150 GB (SSD) | 250 GB |
| CPU | 8 cores | 16+ cores |
| Time (first build) | ~8 h | 2–4 h |

- **macOS:** full Xcode (not just Command Line Tools) with the macOS SDK Chromium 159 expects, and Python 3. Build on Apple Silicon for `arm64`; add `--cpu x64` for Intel.
- **Windows:** Visual Studio 2022 with the "Desktop development with C++" workload and the Windows 11 SDK. Debugging Tools for Windows must be installed. Set `DEPOT_TOOLS_WIN_TOOLCHAIN=0`.
- **Linux:** Ubuntu 22.04+ or Debian 12. Run `src/build/install-build-deps.sh` once after syncing.
- **All:** Node.js 20+ and npm (for the extension), git, Python 3.9+.

A cloud VM is fine: for example a 16-vCPU / 64 GB instance with a 300 GB disk. Builds can be sped up with Chromium's remote-execution (Siso/Reclient) via `--gn-arg`.

## Steps

```bash
# Optional: put the checkout on a big disk (default is ../chromium next to this repo)
export IGNITE_CHROMIUM_ROOT=/Volumes/Build/chromium

python3 scripts/sync.py        # depot_tools + Chromium 159.0.8154.34 (~30 GB, no history)
python3 scripts/apply.py       # copies //ignite, builds + packs the extension, applies patches, brands
python3 scripts/build.py       # gn gen out/Ignite + autoninja chrome
python3 scripts/build.py --package
```

Outputs:

| OS | Build output | Package |
|---|---|---|
| macOS | `src/out/Ignite/IgniteAI Browser.app` | `dist/IgniteAI-Browser-159.0.8154.34-mac-arm64.dmg` |
| Windows | `src\out\Ignite\chrome.exe` | `dist\IgniteAI-Browser-159.0.8154.34-win-x64.zip` |
| Linux | `src/out/Ignite/chrome` | `dist/IgniteAI-Browser-159.0.8154.34-linux-x64.tar.gz` |

The default Studio server compiled into the extension comes from `extension/.env` (`VITE_STUDIO_URL`). Users can change it later in Settings.

## Building on GitHub Actions (Windows)

`.github/workflows/build-windows.yml` builds the Windows x64 browser on GitHub-hosted runners. Start it from **Actions → Build Windows → Run workflow**, or with:

```bash
gh workflow run build-windows.yml -f publish=true
```

How it works:

1. **Stage 1** restores the newest saved build (see below) or, on a first run, syncs Chromium at `CHROMIUM_VERSION` (shallow, no history), runs `apply.py` and `gn gen`. Then it compiles.
2. Each stage compiles until about 65 minutes before the 6-hour job limit, then saves the whole tree (source, toolchains, partial `out/`) as one zip artifact named `chromium-build-state-<run>-<attempt>-<stage>`. The next stage restores it and resumes. Ninja only rebuilds what isn't finished yet.
3. The stage that finishes packages the installer (`mini_installer.exe`) and a portable zip, and uploads them as the `IgniteAI-Browser-windows-x64` artifact.
4. With **publish** ticked, a GitHub Release is created with both files attached. Its download link is stable and direct, and works in the marketing site's `.env.local`.

Expect around 2–3 stages, or 10–15 hours end to end. Hosted runners are free and unlimited for **public** repositories. On a private repository each stage uses Actions minutes, and Windows minutes count double.

### If a run fails, the next run continues where it stopped

A stage saves its tree whenever it stops: at the time limit, on a compile error, **and** after a finished build (so the next build with new patches or a new extension recompiles only what changed). So nothing is lost to a failure:

1. Fix the problem (a patch, the overlay, the extension, the workflow) and push.
2. Run **Build Windows** again. Stage 1 finds the newest saved state from *any* earlier run (saved states are kept for 7 days) and downloads it.
3. `apply.py --update-in-place` brings the restored tree up to date with the new commit. It reverses patches that were removed or edited, applies the new ones and copies only changed overlay/extension files. Ninja then recompiles only what depends on those files.
4. If the saved tree cannot be updated safely (the Chromium version or the build arguments changed, or a patch fails against it), stage 1 prints a warning, discards it and starts from scratch.

Tick **start_fresh** to ignore saved states. Untick **preflight** when resuming, since the checks only matter for a fresh tree. If a stage fails *inside* a run, you can also use **Re-run failed jobs**: later stages look for the state saved earlier in the same run.

The **Preflight Windows** workflow with `roundtrip` ticked proves this chain end to end (save, restore, update in place, resume) in about two hours, using its own `chromium-preflight-state` artifact.

## Releasing

1. **macOS:** `build.py` ad-hoc signs the app. For public downloads, sign with a *Developer ID Application* certificate (`codesign --deep --options runtime --timestamp`) and notarize the DMG with `xcrun notarytool submit --wait`, then `xcrun stapler staple`. Without notarization, Gatekeeper blocks the app.
2. **Windows:** sign `chrome.exe` and the DLLs with your code-signing certificate (`signtool`) before zipping, to avoid SmartScreen warnings.
3. Upload the packages to Google Drive and set **Anyone with the link** as viewer.
4. In `ignite-ai-studio-site/.env.local`, set `NEXT_PUBLIC_BROWSER_DOWNLOAD_MAC`, `NEXT_PUBLIC_BROWSER_DOWNLOAD_WIN` and `NEXT_PUBLIC_BROWSER_DOWNLOAD_LINUX` to the share links, plus `NEXT_PUBLIC_BROWSER_VERSION`. Then rebuild the site.

> Google Drive shows a "can't scan for viruses" page for files over ~100 MB, and browser packages are larger than that. The site sends users to Drive's direct-download URL, so they confirm once on that page. For a smoother experience later, consider GitHub Releases or object storage.

## Troubleshooting

- **A patch doesn't apply:** see [REBASING.md](REBASING.md).
- **`IDR_IGNITE_EXTENSION_MANIFEST_JSON` is undefined:** `src/ignite/extension/resources.grd` is missing. Re-run `apply.py`.
- **grit says "resource ids overlap":** upstream added a grd in the 12800+ range. Move ours in `tools-gritsettings-resource_ids.spec.patch`.
- **The new tab shows Chromium's page:** check `chrome://extensions` for **IgniteAI** (ID `jlemfefmeapccchdbenfapijomhlbolj`) and `chrome://version` for `--disable-component-extensions-with-background-pages`.
