// Copyright 2026 IgniteAI. All rights reserved.

#include "ignite/browser/extensions/ignite_browser_private_api.h"

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include "base/base64.h"
#include "base/hash/hash.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_attributes_entry.h"
#include "chrome/browser/profiles/profile_attributes_storage.h"
#include "chrome/browser/profiles/profile_manager.h"
#include "chrome/common/extensions/api/ignite_browser_private.h"
#include "ui/gfx/image/image.h"

namespace extensions {

namespace {

namespace ignite_api = api::ignite_browser_private;

constexpr size_t kMaxPictureBytes = 2 * 1024 * 1024;
constexpr size_t kMaxNameLength = 200;

ProfileAttributesEntry* GetProfileEntry(content::BrowserContext* context) {
  ProfileManager* manager = g_browser_process->profile_manager();
  if (!manager || !context) {
    return nullptr;
  }
  Profile* profile = Profile::FromBrowserContext(context)->GetOriginalProfile();
  return manager->GetProfileAttributesStorage().GetProfileAttributesWithPath(
      profile->GetPath());
}

std::u16string Clamp(const std::string& value) {
  return base::UTF8ToUTF16(value.substr(0, kMaxNameLength));
}

}  // namespace

ExtensionFunction::ResponseAction IgniteBrowserPrivateSetAccountFunction::Run() {
  std::optional<ignite_api::SetAccount::Params> params =
      ignite_api::SetAccount::Params::Create(args());
  EXTENSION_FUNCTION_VALIDATE(params);

  ProfileAttributesEntry* entry = GetProfileEntry(browser_context());
  if (!entry) {
    return RespondNow(Error("This profile has no attributes entry."));
  }

  const ignite_api::AccountDetails& details = params->details;
  gfx::Image image;
  std::string picture_key;
  if (details.picture_base64 && !details.picture_base64->empty()) {
    std::optional<std::vector<uint8_t>> png =
        base::Base64Decode(*details.picture_base64);
    if (!png || png->empty() || png->size() > kMaxPictureBytes) {
      return RespondNow(Error("The picture must be a base64 PNG under 2 MB."));
    }
    image = gfx::Image::CreateFrom1xPNGBytes(*png);
    if (image.IsEmpty()) {
      return RespondNow(Error("The picture is not a valid PNG."));
    }
    // SetGAIAPicture() skips the disk write when the key is unchanged, so the
    // key is derived from the bytes: same picture, no work.
    picture_key = "ignite:" + base::NumberToString(base::PersistentHash(*png));
  }

  entry->SetGAIAName(Clamp(details.name));
  entry->SetGAIAGivenName(Clamp(details.given_name.value_or(std::string())));
  if (!image.IsEmpty()) {
    entry->SetGAIAPicture(picture_key, image);
    entry->SetIsUsingGAIAPicture(true);
  }
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction
IgniteBrowserPrivateClearAccountFunction::Run() {
  ProfileAttributesEntry* entry = GetProfileEntry(browser_context());
  if (!entry) {
    return RespondNow(NoArguments());
  }
  entry->SetGAIAName(std::u16string());
  entry->SetGAIAGivenName(std::u16string());
  entry->SetGAIAPicture(std::string(), gfx::Image());
  entry->SetIsUsingGAIAPicture(false);
  return RespondNow(NoArguments());
}

}  // namespace extensions
