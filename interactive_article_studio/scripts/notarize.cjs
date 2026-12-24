// electron-builder "afterSign" hook: notarize the macOS app with Apple.
//
// Runs only when ALL of these environment variables are set:
//   APPLE_ID                     Apple ID e-mail of the developer account
//   APPLE_APP_SPECIFIC_PASSWORD  app-specific password (appleid.apple.com)
//   APPLE_TEAM_ID                10-character Team ID
// and the app was signed with a real "Developer ID Application" certificate
// (CSC_LINK + CSC_KEY_PASSWORD, or the identity in the login keychain).
// Otherwise it prints why it skipped and the build stays un-notarized.
//
// @electron/notarize is a dependency of electron-builder, so nothing extra is
// installed for it.
"use strict";

const path = require("node:path");

module.exports = async function notarizeHook(context) {
  const { electronPlatformName, appOutDir, packager } = context;
  if (electronPlatformName !== "darwin") return;

  const { APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID } = process.env;
  if (!APPLE_ID || !APPLE_APP_SPECIFIC_PASSWORD || !APPLE_TEAM_ID) {
    console.log(
      "  • notarization skipped: APPLE_ID / APPLE_APP_SPECIFIC_PASSWORD / APPLE_TEAM_ID not set " +
        "(the app is NOT notarized; see docs/DESKTOP.md > Gatekeeper)",
    );
    return;
  }
  if (process.env.CSC_IDENTITY_AUTO_DISCOVERY === "false" && !process.env.CSC_LINK) {
    console.log("  • notarization skipped: the app was not signed with a Developer ID certificate");
    return;
  }

  let notarize;
  try {
    ({ notarize } = require("@electron/notarize"));
  } catch (err) {
    throw new Error(`@electron/notarize is not available (comes with electron-builder): ${err.message}`);
  }

  const appName = packager.appInfo.productFilename;
  const appPath = path.join(appOutDir, `${appName}.app`);
  console.log(`  • notarizing ${appPath} (this can take several minutes)`);
  await notarize({
    appPath,
    appleId: APPLE_ID,
    appleIdPassword: APPLE_APP_SPECIFIC_PASSWORD,
    teamId: APPLE_TEAM_ID,
  });
  console.log("  • notarization done (ticket stapled to the .app)");
};
