# Rebasing onto a new Chromium release

Chromium ships a new stable milestone every four weeks, and security fixes come weekly. Stay within one or two releases of stable.

```bash
# 1. Pick the new version (Stable, your OS) from https://chromiumdash.appspot.com/releases
echo 160.0.XXXX.YY > CHROMIUM_VERSION

# 2. Check out that version
python3 scripts/sync.py

# 3. See which patches still apply
python3 scripts/apply.py --check
```

For each `FAIL`:

```bash
cd $IGNITE_CHROMIUM_ROOT/src
git apply --3way ../../ignite-ai-browser/chromium/patches/<name>.patch   # resolve conflicts in the file
cd -
python3 scripts/update_patches.py     # rewrites every patch from the checkout
```

Icon patches (`*.icon.patch`, the IgniteAI Studio icon set) are generated, not hand-edited. If any of them fail, or upstream renamed or added icons, regenerate them from the new checkout instead of resolving conflicts:

```bash
(cd extension && npm install)          # provides bootstrap-icons
python3 scripts/studio_icons.py        # rewrites every *.icon.patch from chromium/icons/studio_icons.json
```

Drop mapping entries for icons that no longer exist upstream. Add entries for new icons that have a Studio equivalent.

Then run `python3 scripts/apply.py` and `python3 scripts/build.py`. Smoke-test:

- [ ] A new tab opens the IgniteAI chat page. No "change back" dialog appears.
- [ ] The toolbar IgniteAI button opens the assistant side panel.
- [ ] The agent can run on a page without Chromium's debugging infobar.
- [ ] macOS 26 (Apple Silicon): the tab strip / title bar is translucent Liquid Glass.
- [ ] About page and menus say "IgniteAI Browser".
- [ ] Toolbar, omnibox, menus and tab strip show the Studio (Bootstrap) icons; active tab is a red pill.

## Where things usually move

- `component_loader.cc`: new built-in extensions get added around `AddContextualTasksExtension()`. Keep our `Add(...)` call next to them.
- `allowlist.cc`: the set and the `switch` are kept alphabetical. Our lines sit after Glic.
- `resource_ids.spec`: the `THIS_IS_A_PLACEHOLDER.grd` entry moves as the file grows. Keep our range past it.
- `GlassFrame`: it's still a feature flag in 159. If upstream enables it by default, drop `ui-base-ui_base_features.cc.patch`.
