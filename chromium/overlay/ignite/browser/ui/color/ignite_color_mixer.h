// Copyright 2026 IgniteAI. All rights reserved.

#ifndef IGNITE_BROWSER_UI_COLOR_IGNITE_COLOR_MIXER_H_
#define IGNITE_BROWSER_UI_COLOR_IGNITE_COLOR_MIXER_H_

namespace ui {
class ColorProvider;
struct ColorProviderKey;
}  // namespace ui

namespace ignite {

// Returns true when the IgniteAI palette should theme the browser: the user
// has not installed a Chrome theme or picked a custom/system color, and no
// accessibility color mode (high contrast, forced colors) or GTK/Qt system
// theme is active. In those cases Chromium's own colors are left untouched.
bool ShouldApplyIgniteColors(const ui::ColorProviderKey& key);

// Overrides Chromium's Material "sys" color tokens with IgniteAI Studio's
// palette (ai-rag/app/globals.css): true-black / neutral-gray surfaces and
// Ignite Red (#ED1515) as the accent, for both light and dark mode.
//
// Must be added after every other chrome mixer. ColorMixer recipes resolve
// their references through the last-added mixer, so every native color and
// WebUI CSS variable derived from these tokens (frame, tabs, toolbar, omnibox,
// menus, bubbles, side panel, chrome://settings, …) follows automatically.
void AddIgniteColorMixer(ui::ColorProvider* provider,
                         const ui::ColorProviderKey& key);

}  // namespace ignite

#endif  // IGNITE_BROWSER_UI_COLOR_IGNITE_COLOR_MIXER_H_
