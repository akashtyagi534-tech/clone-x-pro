# Clone X Pro IDE (`com.clonex.pro`)

Antigravity-inspired dark-themed multi-AI aggregator, autonomous 11-agent mobile coding studio, and clean-room app cloner built with React, TypeScript, Vite, and Capacitor 9.

## Features

- **Accounts & Engines Manager (`src/components/AccountsModal.tsx`):** Glassmorphic modal with live status dots (`• Ready` / `• Not connected`), latency ping checks, 1-click engine switching (`Pollinations Free Keyless`, `Google AI Studio`, `OpenRouter / Groq / OpenCode`, `Codex / GitHub Copilot`, and `GitHub Auto-Push`), and `Auto-Fallback if Busy`.
- **Bottom Quick-Dock & Themes:** Gear (`Settings`), Palette (`Obsidian Dark`, `Midnight Purple`, `Neon Cyan`), Grid launcher (`11-Agent`, `Clone App`, `Live Files`, `344+ AI`), and overlapping avatars + `Accounts` pill inside the Sessions drawer.
- **Clean-Room APK / App Cloner (`src/lib/appCloner.ts`):** Uses `jszip` client-side inside Android WebView to inspect uploaded `.apk`, `.zip`, `.aab`, or source files (extracting stack, manifest permissions, screens, assets, and color palette while redacting secrets) and drives the 11-agent rebuild pipeline (`Flutter`, `Capacitor + React`, or `HTML5 Game`).
- **11-Agent Autonomous Pipeline & GitHub Push:** Runs all 11 specialist agents automatically end-to-end with zero confirmation popups, pushes generated Live Files atomically to GitHub, and polls GitHub Actions for the built APK release link.
- **Voice Controls & Execution Stats:** Native Android `SpeechRecognizer` + `TextToSpeech` (`NativeSpeechPlugin`) with Web Speech fallback, plus monospace execution stats (`↓ input · ↑ output · context % · elapsed time`), Copy, Listen, and Regenerate actions.

## Local Development

```bash
pnpm install
pnpm test
pnpm run build
pnpm run sync:android
```

## Automated APK Builds

Every push to `main` triggers [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml), running Vitest unit tests, building the bundle, syncing Capacitor Android, compiling and signing `CloneXPro-v1.3.0.apk`, uploading workflow artifacts, and publishing the GitHub Release.
