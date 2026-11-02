#!/usr/bin/env bash
# Build Kinora's web app, copy it into the iPhone project, and open Xcode.
# Run on a Mac from the chromatic-lut-tool folder:  bash scripts/ios-setup.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "$(uname)" != "Darwin" ]]; then
  echo "This script needs a Mac with Xcode installed." >&2
  exit 1
fi
command -v xcodebuild >/dev/null || { echo "Install Xcode from the App Store first, then open it once." >&2; exit 1; }

echo "› Installing packages"
npm install

echo "› Building the web app (bundled into the iPhone app so it works offline)"
npx vite build

if [[ ! -d ios/App/App.xcodeproj ]]; then
  echo "› Creating the iOS project"
  npx cap add ios
fi

echo "› Copying the web app into the iOS project"
npx cap sync ios

echo "› Opening Xcode"
npx cap open ios
echo
echo "In Xcode: pick your iPhone at the top, set your Team under Signing & Capabilities, press ▶."
echo "Full steps: docs/IOS.md"
