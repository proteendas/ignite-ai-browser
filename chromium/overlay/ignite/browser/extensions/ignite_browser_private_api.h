// Copyright 2026 IgniteAI. All rights reserved.

#ifndef IGNITE_BROWSER_EXTENSIONS_IGNITE_BROWSER_PRIVATE_API_H_
#define IGNITE_BROWSER_EXTENSIONS_IGNITE_BROWSER_PRIVATE_API_H_

#include "extensions/browser/extension_function.h"

namespace extensions {

// Shows the signed-in IgniteAI account on the toolbar avatar button. The
// account is stored in the profile's GAIA slots, which is what the avatar
// button, the profile menu and the profile picker already read.
class IgniteBrowserPrivateSetAccountFunction : public ExtensionFunction {
  DECLARE_EXTENSION_FUNCTION("igniteBrowserPrivate.setAccount",
                             IGNITEBROWSERPRIVATE_SETACCOUNT)
 protected:
  ~IgniteBrowserPrivateSetAccountFunction() override = default;

  // ExtensionFunction:
  ResponseAction Run() override;
};

// Puts the toolbar avatar back to the profile's own icon (sign-out).
class IgniteBrowserPrivateClearAccountFunction : public ExtensionFunction {
  DECLARE_EXTENSION_FUNCTION("igniteBrowserPrivate.clearAccount",
                             IGNITEBROWSERPRIVATE_CLEARACCOUNT)
 protected:
  ~IgniteBrowserPrivateClearAccountFunction() override = default;

  // ExtensionFunction:
  ResponseAction Run() override;
};

}  // namespace extensions

#endif  // IGNITE_BROWSER_EXTENSIONS_IGNITE_BROWSER_PRIVATE_API_H_
