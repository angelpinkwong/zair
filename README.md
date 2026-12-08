<div align="center">

# ZAIR

**Minimal Desktop Workspace Companion for Windows**

[![Platform](https://img.shields.io/badge/Platform-Windows-0078D6?style=flat-square&logo=windows&logoColor=white)](https://github.com/hyuka/zair)
[![Tauri](https://img.shields.io/badge/Tauri-v2-FFC131?style=flat-square&logo=tauri&logoColor=black)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-000000?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)](./LICENSE)

[Key Features](#-key-features) • [Tech Stack](#-tech-stack) • [Getting Started](#-getting-started) • [Shortcuts](#-keyboard-shortcuts)

![ZAIR UI Preview](./assets/preview.png)

</div>

**ZAIR** is an ultra-lightweight, frameless floating HUD inspired by Apple's Dynamic Island and visionOS glassmorphism. Built with **Tauri v2**, **Rust**, **React**, and **TypeScript**, it docks neatly along the top edge of your screen and expands on hover—giving you instant access to media controls, a focus timer, an arithmetic calculator, and ephemeral scratchpad notes without interrupting your workflow.

---

## ✨ Key Features

* **Auto-Docking Top-Edge Notch:** Collapses automatically into a sleek 4-dot pill at the top center of your monitor when idle, expanding smoothly with spring-physics animations on hover.
* **Multi-Session Media Carousel & Per-App Volume Mixer:**
  * **Zero-Polling SMTC Integration:** Event-driven connection to Windows System Media Transport Controls (`SMTC`) for near-zero idle CPU usage.
  * **Multi-Source Switching:** Swipe horizontally or click pagination dots to switch between active media sessions (Spotify, YouTube, Disney+, Netflix).
  * **Per-App Volume Control:** Real-time application volume slider powered by Windows Core Audio **WASAPI** (`ISimpleAudioVolume`).
  * **Smart Playback & Metadata:** Automatic `Prev`/`Next` track skipping for music, `±10s` seeking for video streams, live synced lyrics (`LRCLIB` + `lyrics.ovh`), and automatic show artwork (`TVMaze`).
* **Inline Arithmetic Calculator:** Single-line expression readout powered by a safe, pure-state parser (zero `eval()`), with full keyboard support.
* **Customizable Focus Timer:** Circular progress ring with one-click presets (`15m`, `25m`, `45m`, `60m`) and `±5m` adjustments that continues running silently when collapsed.
* **Ephemeral Quick Notes:** In-memory scratchpad that stays active during your session and wipes cleanly on shutdown, complete with rich-text shortcuts (`Ctrl+B`, `Ctrl+I`, `Ctrl+U`, `Ctrl+Q`) and one-click `Copy`/`Paste`.
* **Adaptive Dark & Light Themes:** Semi-opaque obsidian dark and frosted milky light themes accented with a warm `#FACC15` ambient border glow.

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Core & OS APIs** | Rust, Tauri v2, Windows WinRT (`Windows.Media.Control`), Win32 Core Audio (`WASAPI`) |
| **Frontend** | React 19, TypeScript, Vite, Pure CSS3 (hardware-accelerated transforms) |
| **Security & Architecture** | Strict Content Security Policy (`CSP`), pure state-machine math parser, zero UI library bloat |

---

## 🚀 Getting Started

### Option 1: Download Installer (End Users)
Download the latest `.exe` or `.msi` installer from the [Releases](../../releases) page.

### Option 2: Build from Source (Developers)

#### Prerequisites
* [Node.js](https://nodejs.org) (v18+)
* [Rust & Cargo](https://rust-lang.org)
* **Windows 10/11** with [Microsoft C++ Build Tools](https://microsoft.com) and WebView2

#### Installation & Development
```bash
# 1. Clone the repository (replace YOUR_USERNAME with your GitHub handle)
git clone https://github.com
cd zair

# 2. Install frontend dependencies
npm install

# 3. Launch in development mode with hot-reload
npm run tauri dev
```

#### Build Production Installer
```bash
npm run tauri build
```
Compiled `.exe` and `.msi` installers will be output to `src-tauri/target/release/bundle/`.

---

## ⌨️ Keyboard Shortcuts

| Context | Shortcut | Action |
| :--- | :--- | :--- |
| **Global** | `Esc` | Collapse expanded HUD back to compact pill |
| **Calculator** | `0–9`, `+`, `-`, `*`, `/` | Input numbers and operators |
| **Calculator** | `Enter` or `=` | Evaluate expression |
| **Calculator** | `Backspace`, `C`, `Delete` | Delete last character or clear screen |
| **Quick Notes** | `Ctrl + B` / `I` / `U` | Toggle Bold, Italic, or Underline |
| **Quick Notes** | `Ctrl + Q` | Toggle Blockquote |

---

## 🤝 Contributing

Contributions, issues, and feature requests are welcome! Feel free to check the [issues page](../../issues) if you want to contribute.

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](./LICENSE) for more information.

---

<p align="center">
  Crafted by <strong>Angel Pink Wong</strong>
</p>