# ScreenWell for Mac

## Install ScreenWell

1. Open **Apple menu → About This Mac** and check **Chip** or **Processor**.
2. Download the matching `.pkg`. [Apple Silicon installer](https://github.com/Tech-Adii/ScreenWell-3.0/releases/download/v3.0.0/ScreenWell-3.0.0-mac-arm64.pkg) · [Intel installer](https://github.com/Tech-Adii/ScreenWell-3.0/releases/download/v3.0.0/ScreenWell-3.0.0-mac-x64.pkg)
3. Open the package and follow macOS Installer's prompts. Then open **ScreenWell** from **Applications**.

Check the release notes for the notarization status of the downloads. Ad-hoc signed previews may be blocked on computers that require Apple notarization. [Apple Developer ID and notarization](https://developer.apple.com/developer-id/)

If your Mac is already running ScreenWell, quit it before running the installer. The Mac release also has disk images with drag-to-Applications setup. [Mac release](https://github.com/Tech-Adii/ScreenWell-3.0/releases/tag/v3.0.0)

## Build on a Mac

Install Node.js 24 LTS or newer, then clone or extract the repository on your Mac. Open **Build-on-Mac.command** or run `bash Build-on-Mac.command` from the project folder. [Node.js downloads](https://nodejs.org/)

The script installs build dependencies, prepares/checks bundled assets, runs unit tests, builds both architectures, verifies package contents/signatures, and runs a camera-free launch check for the current Mac's architecture. Build-time internet access is needed. The resulting app runs offline.

When successful, the `release` folder contains:

- `ScreenWell-<version>-mac-arm64.dmg` for M-series MacBooks.
- `ScreenWell-<version>-mac-x64.dmg` for Intel MacBooks.
- Matching ZIP packages and architecture-specific validation records.

Open the matching DMG and copy ScreenWell to Applications. These are **ad-hoc signed local previews, not Apple-notarized distribution releases**. A school-managed Mac may reject them. Do not disable device security; use an approved signed/notarized build for distribution.

## Build without owning a Mac

In the ScreenWell repository, open **Actions → Build Mac previews → Run workflow**. Successful jobs provide verified disk images and installers for Apple Silicon and Intel.

## Mac-specific behavior

The app declares why it needs the camera. It only requests video after the user selects checks and gives session consent; audio capture stays off. If macOS denies camera access, allow ScreenWell under System Settings → Privacy & Security → Camera, then quit and reopen it. macOS—not the app—controls that permission.

The menu bar includes normal Mac application/edit/window menus. The Dock reopens the hidden main window. Command-K opens navigation. Closing the window stops the camera but leaves timers running in the menu-bar tray; Quit ScreenWell ends the app. Notification permission is managed in macOS System Settings; unknown delivery is not labelled blocked. Voice uses installed local English system voices, when available.

## Before presenting to your teacher

The macOS builds use separate Apple Silicon and Intel runners for signature, architecture, package-content and offline launch checks. On your Mac, test any features you plan to demonstrate that use the physical webcam, spoken audio, or other Spaces and fullscreen apps. [macOS verification run](https://github.com/Tech-Adii/ScreenWell-3.0/actions/workflows/macos-preview.yml)

## Sign and notarize a GitHub release

An Apple Developer Program team needs a **Developer ID Application** certificate and a **Developer ID Installer** certificate. Export each certificate with its private key as a password-protected `.p12`. Create an App Store Connect **team API key** with notarization access. [Apple notarization setup](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow)

Add these as [repository Actions secrets](https://github.com/Tech-Adii/ScreenWell-3.0/settings/secrets/actions):

| Secret | Value |
| --- | --- |
| `CSC_LINK` | Base64-encoded Developer ID Application `.p12` |
| `CSC_KEY_PASSWORD` | Application `.p12` export password |
| `CSC_INSTALLER_LINK` | Base64-encoded Developer ID Installer `.p12` |
| `CSC_INSTALLER_KEY_PASSWORD` | Installer `.p12` export password |
| `APPLE_API_KEY_BASE64` | Base64-encoded App Store Connect `.p8` key |
| `APPLE_API_KEY_ID` | App Store Connect key ID |
| `APPLE_API_ISSUER` | App Store Connect issuer ID |

Run **Sign and notarize Mac installers** from the default branch, with the published release tag as input. The workflow rebuilds the tagged source on Apple Silicon and Intel. After both jobs pass Gatekeeper, install and launch checks, it replaces the four Mac downloads and their checksums on that release. [Mac signing workflow](https://github.com/Tech-Adii/ScreenWell-3.0/actions/workflows/macos-notarize.yml)

References: [electron-builder platform requirements](https://www.electron.build/docs/features/multi-platform-build/), [Electron camera permission API](https://www.electronjs.org/docs/latest/api/system-preferences), [GitHub macOS runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).
