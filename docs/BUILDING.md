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
