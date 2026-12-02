# Risk Management for Android (APK)

A shell around the published web app: a WebView that opens <https://motascientist.github.io/Risk-Management/>
and nothing else. The APK is 18 KB.

## Why the APK carries neither the app nor the data

The data changes every trading session and the screens are built on its shape. Bundling the app would freeze
its code inside each installed APK while the data kept moving. Opening the published address keeps screens and
numbers from the same build, and an improvement to the app reaches the phone without a new APK.

The cost is stated plainly: the app needs a connection to open. Without one the shell shows its own screen
(`assets/offline.html`, the only page inside the APK) with a retry button.

## What the shell does

`MainActivity.java`, about 80 lines:

- only the app's address opens inside it; any other link goes to the browser;
- the offline screen above;
- the phone's back button goes back a screen before leaving the app;
- the phone's dark mode reaches the web app (`values-night/themes.xml`).

**One permission: internet.** No JavaScript bridge is exposed, so the page has no access to the device beyond
its own storage. The portfolio lives in that storage, on the phone; Android's backup to the Google account is off.

The address is compiled in (`MainActivity.HOME`). If the site moves, the APK has to be rebuilt.

## Build

```bash
RM_KEYSTORE=/path/risk-management.keystore RM_KEYSTORE_PASSWORD=... bash android/build.sh
# or: RM_ENV=/path/.env bash android/build.sh   (a .env file holding both variables)
```

The APK lands in `android/out/risk-management-<version>.apk`. It needs JDK 17, the Android SDK (platform 34 +
build-tools 34.0.0) and Gradle 8.7; by default the script looks for them in `%LOCALAPPDATA%\Android` (override
with `RM_TOOLS`).

To create a key (once):

```bash
keytool -genkeypair -keystore risk-management.keystore -storetype PKCS12 -alias riskmanagement -keyalg RSA -keysize 2048 -validity 10950
```

## The signing key

**It never goes into the repository.** Android only installs an update on top of the old app when the new APK
carries the same signature. Without the key the way out is uninstalling, and uninstalling deletes the portfolio,
which exists only on the device.

## Shipping an update

Only the shell itself needs one: bump `versionCode` and `versionName` in `app/build.gradle`, run
`bash android/build.sh` and install the new APK on top. Changes to the app or to the data need no APK.
