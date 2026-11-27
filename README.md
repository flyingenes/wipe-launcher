<div align="center">

<img src="src/assets/logo.png" alt="WIPE Launcher" width="108" height="108" />

# WIPE Launcher — V11.1

**Modern, High-Performance Open Source Minecraft Launcher for Windows x64**

[![Version](https://img.shields.io/badge/version-11.1.3-2f62ff.svg?style=flat-square)](https://github.com/flyingenes/wipe-launcher/releases)
[![Electron](https://img.shields.io/badge/Electron-34.5.8-1f1f24.svg?style=flat-square&logo=electron)](https://www.electronjs.org/)
[![License](https://img.shields.io/badge/license-GPL--3.0-22a05b.svg?style=flat-square)](https://www.gnu.org/licenses/gpl-3.0)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0a0a0a.svg?style=flat-square&logo=windows)](https://github.com/flyingenes/wipe-launcher/releases)

[Releases](https://github.com/flyingenes/wipe-launcher/releases) • [Features](#key-features) • [Getting Started](#getting-started) • [Building](#building-executables) • [Architecture](#project-structure)

</div>

---

## Overview

**WIPE Launcher V11.1** is a fast, lightweight, zero-telemetry Minecraft client launcher built on Electron and native vanilla JS/CSS. It features isolated multi-loader profiles, automatic Adoptium Java 8–25 provisioning, native Modrinth v2 browsing with dependency & shader resolution, Ely.by OAuth skin & cape sync, built-in GitHub Release auto-updates, fluid directional UI choreography, Discord Rich Presence, and instant English / Turkish localization.

---

## Key Features

### Isolated Profiles & Universal Mod Loaders
- **Every Loader Supported**: Create clean, isolated instances for **Fabric**, **Forge**, **NeoForge**, **Quilt**, and **Vanilla** directly from Mojang's official `version_manifest_v2.json`.
- **Automatic Java 8–25 Provisioning**: Detects system JDKs and automatically downloads matching Eclipse Adoptium x64 runtimes (**Java 8, 17, 21, 25**) per Minecraft version.
- **Per-Profile Memory & JVM Flags**: Dedicated `-Xmx` sliders and G1GC arguments with SHA-1 verified asset/library downloads.

### Native Modrinth v2 Browser
- Search and install **Mods**, **Resource Packs**, and **Shaders** directly into your active profile.
- Automatically resolves required mod dependencies and shader runtimes (**Iris + Sodium** on Fabric/Quilt, **Oculus** on Forge).

### Accounts, Skins & Ely.by Integration
- **Ely.by OAuth**: One-click account authorization with automatic HD skin and cape synchronization via `authlib-injector`.
- **Offline Profiles**: Instant offline player accounts using compliant **RFC 4122 v3 MD5 UUID** generation, plus local `64x64` PNG skin import and live paperdoll preview.

### Built-in Auto Updater
- Automatically checks [GitHub Releases](https://github.com/flyingenes/wipe-launcher/releases) on startup, displays release notes inside the launcher when a new version is published, and downloads + launches the matching **NSIS Setup** or **Portable** build with live progress.

### Pure Obsidian UI & Localization
- Crafted around pure obsidian dark surfaces and crisp high-contrast light mode with **Satoshi** & **JetBrains Mono** typography.
- Instant **English** and **Türkçe** switching without restarting.
- Live `stdout` / `stderr` console diagnostics and **Discord Rich Presence**.

---

## Getting Started

### Prerequisites
- **Node.js**: `v18.0.0+`
- **npm**: `v9.0.0+`
- **OS**: Windows 10 / 11 (x64)

### Run in Development

```bash
git clone https://github.com/flyingenes/wipe-launcher.git
cd wipe-launcher
npm install
npm start
```

---

## Building Executables

Build production Windows binaries (`NSIS Setup` and `Portable .exe`) via `electron-builder`:

```bash
# Build both Setup and Portable executables into dist/
npm run build

# Or build individual targets:
npm run dist:installer   # dist/WIPE V11.1 Setup.exe
npm run dist:portable    # dist/WIPE V11.1.exe
```

---

## Project Structure

```text
├── electron/
│   ├── main.js                  # Electron main process & IPC handlers
│   ├── preload.js               # Context-isolated preload bridge
│   ├── resources/               # Bundled authlib-injector runtime
│   └── services/
│       ├── auth.js              # Offline UUID & Ely.by OAuth manager
│       ├── config.js            # Persistent launcher configuration
│       ├── discord.js           # Discord Rich Presence service
│       ├── downloader.js        # Concurrent SHA-1 verified file downloader
│       ├── gallery.js           # Instance screenshot & media scanner
│       ├── instances.js         # Isolated version & loader manager
│       ├── java.js              # System Java scanner
│       ├── javaManager.js       # Eclipse Adoptium JRE 8-25 provisioner
│       ├── launcher.js          # Minecraft process spawner & JVM builder
│       ├── modrinth.js          # Modrinth v2 client & dependency resolver
│       ├── mojang.js            # Mojang version manifest service
│       ├── skins.js             # Skin & preset manager
│       ├── skinServer.js        # Local Yggdrasil skin/cape server
│       └── updater.js           # Native GitHub Releases auto-updater
├── src/
│   ├── index.html               # Launcher application shell & modals
│   ├── splash.html              # Startup splash window
│   ├── style.css                # Obsidian / Light design system & motion
│   ├── renderer.js              # UI state, animations & IPC controller
│   ├── i18n.js                  # English & Turkish translations
│   └── icons.js                 # Bundled vector icon set
└── package.json                 # Manifest & electron-builder config
```

---

## License

Licensed under the **GNU General Public License v3.0 (GPL-3.0)**.
