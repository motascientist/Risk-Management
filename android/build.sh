#!/usr/bin/env bash
# Builds the signed Risk Management APK. Run from Git Bash or any POSIX shell:  bash android/build.sh
#
# Tools: JDK 17, Android SDK (platform 34 + build-tools 34.0.0) and Gradle 8.7.
#   Looked up in %LOCALAPPDATA%\Android by default; override with RM_TOOLS.
# Signing: RM_KEYSTORE (path to the .keystore) and RM_KEYSTORE_PASSWORD, from the environment
#   or from a .env file pointed to by RM_ENV (a relative keystore path in that file is relative to the file).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TOOLS="${RM_TOOLS:-${LOCALAPPDATA:-$HOME}/Android}"

if [ -n "${RM_ENV:-}" ]; then
  BASE="$(cd "$(dirname "$RM_ENV")" && pwd)"
  : "${RM_KEYSTORE:=$(grep '^RM_KEYSTORE=' "$RM_ENV" | cut -d= -f2-)}"
  : "${RM_KEYSTORE_PASSWORD:=$(grep '^RM_KEYSTORE_PASSWORD=' "$RM_ENV" | cut -d= -f2-)}"
  case "$RM_KEYSTORE" in /*|?:*) ;; *) RM_KEYSTORE="$BASE/$RM_KEYSTORE" ;; esac
fi
[ -f "${RM_KEYSTORE:-}" ] || { echo "Set RM_KEYSTORE and RM_KEYSTORE_PASSWORD (or RM_ENV). See android/README.md"; exit 1; }

topath() { command -v cygpath >/dev/null && cygpath -w "$1" || echo "$1"; }
export JAVA_HOME="$(topath "$(ls -d "$TOOLS"/jdk-17* | head -1)")"
export ANDROID_HOME="$(topath "$TOOLS/Sdk")"
export RM_KEYSTORE="$(topath "$RM_KEYSTORE")"
export RM_KEYSTORE_PASSWORD

GRADLE="$TOOLS/gradle-8.7/bin/gradle"; [ -f "$GRADLE.bat" ] && GRADLE="$GRADLE.bat"
SIGNER="$TOOLS/Sdk/build-tools/34.0.0/apksigner"; [ -f "$SIGNER.bat" ] && SIGNER="$SIGNER.bat"

cd "$HERE"
"$GRADLE" assembleRelease --console=plain -q
VERSION="$(grep versionName app/build.gradle | sed "s/.*'\(.*\)'.*/\1/")"
mkdir -p out
cp app/build/outputs/apk/release/app-release.apk "out/risk-management-$VERSION.apk"
"$SIGNER" verify "$(topath "out/risk-management-$VERSION.apk")" && echo "Signed APK: $HERE/out/risk-management-$VERSION.apk"
