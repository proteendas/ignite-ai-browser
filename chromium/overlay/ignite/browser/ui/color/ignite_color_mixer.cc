// Copyright 2026 IgniteAI. All rights reserved.

#include "ignite/browser/ui/color/ignite_color_mixer.h"

#include <cstdint>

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

// IgniteAI palette — matches the IgniteAI pages (extension/src/ui/styles.css):
// calm near-black / zinc neutrals with Ignite Red (#ED1515) as the only accent.
//   Dark  surfaces  #0C0C0E → #141416 → #1C1C1F → #232326, text #EDEDF0
//   Light surfaces  #FFFFFF → #F4F4F5 → #E9E9EC,          text #121214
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
    {ui::kColorSysPrimaryContainer, {Rgb(0x3A0A0A), Rgb(0xFFE4E4)}},
    {ui::kColorSysOnPrimaryContainer, {Rgb(0xFFD9D9), Rgb(0x5C0808)}},
    {ui::kColorSysTonalContainer, {Rgb(0x2B1517), Rgb(0xFDECEC)}},
    {ui::kColorSysOnTonalContainer, {Rgb(0xFFD9D9), Rgb(0x6B0F0F)}},
    {ui::kColorSysGradientPrimary, {Rgb(0x5C0808), Rgb(0xFFD9D9)}},
    {ui::kColorSysInversePrimary, {Rgb(0xB30F0F), Rgb(0xFF8080)}},

    // Window frame / tab strip ("header").
    {ui::kColorSysHeader, {Rgb(0x0A0A0B), Rgb(0xEDEDEF)}},
    {ui::kColorSysHeaderInactive, {Rgb(0x111113), Rgb(0xF4F4F5)}},
    {ui::kColorSysHeaderContainer, {Rgb(0x1C1C1F), Rgb(0xFFFFFF)}},
    {ui::kColorSysHeaderContainerInactive, {Rgb(0x161618), Rgb(0xFAFAFA)}},
    {ui::kColorSysOnHeaderPrimary, {Rgb(0xEDEDF0), Rgb(0x121214)}},
    {ui::kColorSysOnHeaderPrimaryInactive, {Rgb(0x8E8E96), Rgb(0x6B6B73)}},
    {ui::kColorSysOnHeaderDivider, {Rgb(0x2A2A2E), Rgb(0xD4D4D8)}},
    {ui::kColorSysOnHeaderDividerInactive, {Rgb(0x222226), Rgb(0xE4E4E7)}},
    {ui::kColorSysStateHeaderHover, {Rgb(0x1F1F22), Rgb(0xE1E1E4)}},
    {ui::kColorSysStateHeaderHoverInactive, {Rgb(0x1A1A1D), Rgb(0xE8E8EB)}},
    {ui::kColorSysStateHeaderSelect, {Rgb(0x26262A), Rgb(0xD9D9DD)}},

    // Toolbar, active tab, omnibox, bookmarks bar.
    {ui::kColorSysBase, {Rgb(0x141416), Rgb(0xFFFFFF)}},
    {ui::kColorSysBaseContainer, {Rgb(0x1C1C1F), Rgb(0xF4F4F5)}},
    {ui::kColorSysBaseContainerElevated, {Rgb(0x232326), Rgb(0xFFFFFF)}},
    {ui::kColorSysOmniboxContainer, {Rgb(0x1C1C1F), Rgb(0xF2F2F3)}},

    // Surfaces (menus, bubbles, dialogs, side panel, chrome:// pages).
    {ui::kColorSysSurface, {Rgb(0x141416), Rgb(0xFFFFFF)}},
    {ui::kColorSysSurface1, {Rgb(0x161618), Rgb(0xFAFAFA)}},
    {ui::kColorSysSurface2, {Rgb(0x19191B), Rgb(0xF7F7F8)}},
    {ui::kColorSysSurface3, {Rgb(0x1C1C1F), Rgb(0xF4F4F5)}},
    {ui::kColorSysSurface4, {Rgb(0x202023), Rgb(0xEFEFF1)}},
    {ui::kColorSysSurface5, {Rgb(0x232326), Rgb(0xE9E9EC)}},
    {ui::kColorSysSurfaceContainerLowest, {Rgb(0x0C0C0E), Rgb(0xFFFFFF)}},
    {ui::kColorSysSurfaceContainerLow, {Rgb(0x121214), Rgb(0xFAFAFA)}},
    {ui::kColorSysSurfaceContainer, {Rgb(0x161618), Rgb(0xF4F4F5)}},
    {ui::kColorSysSurfaceContainerHigh, {Rgb(0x1C1C1F), Rgb(0xEFEFF1)}},
    {ui::kColorSysSurfaceContainerHighest, {Rgb(0x232326), Rgb(0xE9E9EC)}},
    {ui::kColorSysSurfaceVariant, {Rgb(0x1C1C1F), Rgb(0xF4F4F5)}},
    {ui::kColorSysNeutralContainer, {Rgb(0x1C1C1F), Rgb(0xF4F4F5)}},

    // Content on surfaces.
    {ui::kColorSysOnSurface, {Rgb(0xEDEDF0), Rgb(0x121214)}},
    {ui::kColorSysOnSurfaceVariant, {Rgb(0xA1A1AA), Rgb(0x52525B)}},
    {ui::kColorSysOnSurfaceSecondary, {Rgb(0xA1A1AA), Rgb(0x5B5B63)}},
    {ui::kColorSysOnSurfaceSubtle, {Rgb(0x8E8E96), Rgb(0x6B6B73)}},
    {ui::kColorSysOnSurfacePrimary, {Rgb(0xFF5C5C), Rgb(0xD20C0C)}},

    // Lines.
    {ui::kColorSysOutline, {Rgb(0x5A5A62), Rgb(0x8E8E96)}},
    {ui::kColorSysNeutralOutline, {Rgb(0x3A3A40), Rgb(0xD4D4D8)}},
    {ui::kColorSysTonalOutline, {Rgb(0x5C0808), Rgb(0xFFB3B3)}},
    {ui::kColorSysDivider, {Rgb(0x26262A), Rgb(0xE4E4E7)}},

    // States.
    {ui::kColorSysStateFocusRing, {Rgb(0xFF5C5C), Rgb(0xD20C0C)}},
    {ui::kColorSysStateTextHighlight, {Rgb(0x6B1414), Rgb(0xFFD0D0)}},
    {ui::kColorSysStateOnTextHighlight, {Rgb(0xFFFFFF), Rgb(0x121214)}},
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
}

}  // namespace ignite
