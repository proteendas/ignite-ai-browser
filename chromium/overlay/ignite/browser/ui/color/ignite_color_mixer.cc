// Copyright 2026 IgniteAI. All rights reserved.

#include "ignite/browser/ui/color/ignite_color_mixer.h"

#include <cstdint>

#include "chrome/browser/ui/color/chrome_color_id.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/color/color_id.h"
#include "ui/color/color_mixer.h"
#include "ui/color/color_provider.h"
#include "ui/color/color_provider_key.h"
#include "ui/color/color_recipe.h"
#include "ui/color/color_transform.h"
#include "ui/color/system_theme.h"

namespace ignite {

namespace {

// IgniteAI palette — the IgniteAI Studio design tokens, shared with the
// IgniteAI pages (extension/src/ui/styles.css): pure black / neutral greys with
// Ignite Red (#ED1515) as the only accent.
//   Dark  surfaces  #000000 → #0A0A0A → #1A1A1A → #262626, text #F5F5F5
//   Light surfaces  #FFFFFF → #F5F5F5 → #EBEBEB → #D4D4D4, text #0A0A0A
struct Tone {
  SkColor dark;
  SkColor light;
};

constexpr SkColor Rgb(uint32_t rgb) {
  return SkColorSetRGB((rgb >> 16) & 0xFF, (rgb >> 8) & 0xFF, rgb & 0xFF);
}

struct Token {
  ui::ColorId id;
  Tone tone;
};

// clang-format off
constexpr Token kTokens[] = {
    // Accent — the only colour; everything else is neutral.
    {ui::kColorSysPrimary, {Rgb(0xED1515), Rgb(0xD20C0C)}},
    {ui::kColorSysOnPrimary, {Rgb(0xFFFFFF), Rgb(0xFFFFFF)}},
    {ui::kColorSysPrimaryContainer, {Rgb(0x2A0606), Rgb(0xFFE4E4)}},
    {ui::kColorSysOnPrimaryContainer, {Rgb(0xFFD9D9), Rgb(0x5C0808)}},
    {ui::kColorSysTonalContainer, {Rgb(0x230303), Rgb(0xFDECEC)}},
    {ui::kColorSysOnTonalContainer, {Rgb(0xFFD9D9), Rgb(0x6B0F0F)}},
    {ui::kColorSysGradientPrimary, {Rgb(0x5C0808), Rgb(0xFFD9D9)}},
    {ui::kColorSysInversePrimary, {Rgb(0xB30F0F), Rgb(0xFF8080)}},

    // Window frame / tab strip ("header").
    {ui::kColorSysHeader, {Rgb(0x000000), Rgb(0xF5F5F5)}},
    {ui::kColorSysHeaderInactive, {Rgb(0x0A0A0A), Rgb(0xEBEBEB)}},
    {ui::kColorSysHeaderContainer, {Rgb(0x1A1A1A), Rgb(0xFFFFFF)}},
    {ui::kColorSysHeaderContainerInactive, {Rgb(0x141414), Rgb(0xFAFAFA)}},
    {ui::kColorSysOnHeaderPrimary, {Rgb(0xF5F5F5), Rgb(0x0A0A0A)}},
    {ui::kColorSysOnHeaderPrimaryInactive, {Rgb(0x808080), Rgb(0x5A5A5A)}},
    {ui::kColorSysOnHeaderDivider, {Rgb(0x262626), Rgb(0xD4D4D4)}},
    {ui::kColorSysOnHeaderDividerInactive, {Rgb(0x1A1A1A), Rgb(0xEBEBEB)}},
    {ui::kColorSysStateHeaderHover, {Rgb(0x1A1A1A), Rgb(0xEBEBEB)}},
    {ui::kColorSysStateHeaderHoverInactive, {Rgb(0x141414), Rgb(0xF0F0F0)}},
    {ui::kColorSysStateHeaderSelect, {Rgb(0x262626), Rgb(0xD4D4D4)}},

    // Toolbar, active tab, omnibox, bookmarks bar.
    {ui::kColorSysBase, {Rgb(0x0A0A0A), Rgb(0xFFFFFF)}},
    {ui::kColorSysBaseContainer, {Rgb(0x1A1A1A), Rgb(0xF5F5F5)}},
    {ui::kColorSysBaseContainerElevated, {Rgb(0x262626), Rgb(0xFFFFFF)}},
    {ui::kColorSysOmniboxContainer, {Rgb(0x1A1A1A), Rgb(0xF5F5F5)}},

    // Surfaces (menus, bubbles, dialogs, side panel, chrome:// pages).
    {ui::kColorSysSurface, {Rgb(0x0A0A0A), Rgb(0xFFFFFF)}},
    {ui::kColorSysSurface1, {Rgb(0x0F0F0F), Rgb(0xFAFAFA)}},
    {ui::kColorSysSurface2, {Rgb(0x141414), Rgb(0xF7F7F7)}},
    {ui::kColorSysSurface3, {Rgb(0x1A1A1A), Rgb(0xF5F5F5)}},
    {ui::kColorSysSurface4, {Rgb(0x202020), Rgb(0xF0F0F0)}},
    {ui::kColorSysSurface5, {Rgb(0x262626), Rgb(0xEBEBEB)}},
    {ui::kColorSysSurfaceContainerLowest, {Rgb(0x000000), Rgb(0xFFFFFF)}},
    {ui::kColorSysSurfaceContainerLow, {Rgb(0x0A0A0A), Rgb(0xFAFAFA)}},
    {ui::kColorSysSurfaceContainer, {Rgb(0x141414), Rgb(0xF5F5F5)}},
    {ui::kColorSysSurfaceContainerHigh, {Rgb(0x1A1A1A), Rgb(0xF0F0F0)}},
    {ui::kColorSysSurfaceContainerHighest, {Rgb(0x262626), Rgb(0xEBEBEB)}},
    {ui::kColorSysSurfaceVariant, {Rgb(0x1A1A1A), Rgb(0xF5F5F5)}},
    {ui::kColorSysNeutralContainer, {Rgb(0x1A1A1A), Rgb(0xF5F5F5)}},

    // Content on surfaces.
    {ui::kColorSysOnSurface, {Rgb(0xF5F5F5), Rgb(0x0A0A0A)}},
    {ui::kColorSysOnSurfaceVariant, {Rgb(0xA3A3A3), Rgb(0x5A5A5A)}},
    {ui::kColorSysOnSurfaceSecondary, {Rgb(0xA3A3A3), Rgb(0x5A5A5A)}},
    {ui::kColorSysOnSurfaceSubtle, {Rgb(0x808080), Rgb(0x737373)}},
    {ui::kColorSysOnSurfacePrimary, {Rgb(0xFF4D4D), Rgb(0xD20C0C)}},

    // Lines.
    {ui::kColorSysOutline, {Rgb(0x525252), Rgb(0x8C8C8C)}},
    {ui::kColorSysNeutralOutline, {Rgb(0x383838), Rgb(0xD4D4D4)}},
    {ui::kColorSysTonalOutline, {Rgb(0x5C0808), Rgb(0xFFB3B3)}},
    {ui::kColorSysDivider, {Rgb(0x262626), Rgb(0xEBEBEB)}},

    // States.
    {ui::kColorSysStateFocusRing, {Rgb(0xED1515), Rgb(0xD20C0C)}},
    {ui::kColorSysStateTextHighlight, {Rgb(0x6B1414), Rgb(0xFFD0D0)}},
    {ui::kColorSysStateOnTextHighlight, {Rgb(0xFFFFFF), Rgb(0x121214)}},
};

// Chrome-level colours that shape the IgniteAI Studio look of the tab strip
// and omnibox (see the tab/omnibox patches in chromium/patches):
//  - the active tab is a floating pill tinted Ignite Red with a red ring and
//    red title, like Studio's active navigation item (nav-active);
//  - tab separators take the frame colour, i.e. disappear, as in Studio's nav;
//  - the omnibox has Studio's input border (surface-3).
constexpr Token kChromeTokens[] = {
    {kColorTabBackgroundActiveFrameActive, {Rgb(0x210B0B), Rgb(0xFEE8E8)}},
    {kColorTabBackgroundActiveFrameInactive, {Rgb(0x170A0A), Rgb(0xFBEFEF)}},
    {kColorTabForegroundActiveFrameActive, {Rgb(0xFF4D4D), Rgb(0xD20C0C)}},
    {kColorTabForegroundActiveFrameInactive, {Rgb(0xC24545), Rgb(0xA83A3A)}},
    {kColorTabStrokeFrameActive, {Rgb(0x5C0A0A), Rgb(0xF5B5B5)}},
    {kColorTabStrokeFrameInactive, {Rgb(0x3A0A0A), Rgb(0xF8D0D0)}},
    {kColorTabBackgroundInactiveHoverFrameActive, {Rgb(0x1A1A1A), Rgb(0xEBEBEB)}},
    {kColorTabBackgroundInactiveHoverFrameInactive, {Rgb(0x141414), Rgb(0xF0F0F0)}},
    {kColorTabBackgroundSelectedFrameActive, {Rgb(0x1A1A1A), Rgb(0xEBEBEB)}},
    {kColorTabBackgroundSelectedFrameInactive, {Rgb(0x141414), Rgb(0xF0F0F0)}},
    {kColorTabBackgroundSelectedHoverFrameActive, {Rgb(0x202020), Rgb(0xE5E5E5)}},
    {kColorTabBackgroundSelectedHoverFrameInactive, {Rgb(0x1A1A1A), Rgb(0xEBEBEB)}},
    {kColorTabForegroundInactiveFrameActive, {Rgb(0xA3A3A3), Rgb(0x5A5A5A)}},
    {kColorTabForegroundInactiveFrameInactive, {Rgb(0x808080), Rgb(0x737373)}},
    {kColorTabForegroundInactiveHoverFrameActive, {Rgb(0xF5F5F5), Rgb(0x0A0A0A)}},
    {kColorTabForegroundInactiveHoverFrameInactive, {Rgb(0xA3A3A3), Rgb(0x5A5A5A)}},
    // Same as kColorSysHeader / kColorSysHeaderInactive above.
    {kColorTabDividerFrameActive, {Rgb(0x000000), Rgb(0xF5F5F5)}},
    {kColorTabDividerFrameInactive, {Rgb(0x0A0A0A), Rgb(0xEBEBEB)}},
    {kColorLocationBarBackground, {Rgb(0x1A1A1A), Rgb(0xF5F5F5)}},
    {kColorLocationBarBackgroundHovered, {Rgb(0x202020), Rgb(0xEBEBEB)}},
    {kColorLocationBarBorder, {Rgb(0x262626), Rgb(0xD4D4D4)}},
};
// clang-format on

}  // namespace

bool ShouldApplyIgniteColors(const ui::ColorProviderKey& key) {
  return !key.custom_theme && !key.user_color.has_value() &&
         key.forced_colors == ui::ColorProviderKey::ForcedColors::kNone &&
         key.contrast_mode == ui::ColorProviderKey::ContrastMode::kNormal &&
         key.system_theme == ui::SystemTheme::kDefault;
}

void AddIgniteColorMixer(ui::ColorProvider* provider,
                         const ui::ColorProviderKey& key) {
  if (!ShouldApplyIgniteColors(key)) {
    return;
  }
  const bool dark = key.color_mode == ui::ColorProviderKey::ColorMode::kDark;
  ui::ColorMixer& mixer = provider->AddMixer();
  for (const Token& token : kTokens) {
    mixer[token.id] = {dark ? token.tone.dark : token.tone.light};
  }
  for (const Token& token : kChromeTokens) {
    mixer[token.id] = {dark ? token.tone.dark : token.tone.light};
  }
}

}  // namespace ignite
