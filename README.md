# Clone X Pro IDE (`com.clonex.pro`)

Antigravity-inspired dark-themed multi-AI aggregator, autonomous 11-agent mobile coding studio, and clean-room app cloner built with React, TypeScript, Vite, and Capacitor 9.

## Features

- **Accounts & Engines Manager (`src/components/AccountsModal.tsx`):** Glassmorphic modal with live status dots (`• Ready` / `• Not connected`), latency ping checks, 1-click engine switching (`Pollinations Free Keyless`, `Google AI Studio`, `OpenRouter / Groq / OpenCode`, `Codex / GitHub Copilot`, and `GitHub Auto-Push`), and `Auto-Fallback if Busy`.
- **Bottom Quick-Dock & Themes:** Gear (`Settings`), Palette (`Obsidian Dark`, `Midnight Purple`, `Neon Cyan`), Grid launcher (`11-Agent`, `Clone App`, `Live Files`, `344+ AI`), and overlapping avatars + `Accounts` pill inside the Sessions drawer.
- **Clean-Room APK / App Cloner (`src/lib/appCloner.ts`):** Uses `jszip` client-side inside Android WebView to inspect uploaded `.apk`, `.zip`, `.aab`, or source files (extracting stack, manifest permissions, screens, assets, and color palette while redacting secrets) and drives the 11-agent rebuild pipeline (`Flutter`, `Capacitor + React`, or `HTML5 Game`).
- **11-Agent Autonomous Pipeline & GitHub Push:** Runs all 11 specialist agents automatically end-to-end with zero confirmation popups, pushes generated Live Files atomically to GitHub, and polls GitHub Actions for the built APK release link.
- **Dynamic N-Agent Collaborative Pipeline (`runDynamicNAgentPipeline` in `src/lib/agentPipeline.ts`):** Auto-detects every provider with saved keys (Gemini, DeepSeek, OpenRouter, Hugging Face, Groq, …) and assigns roles on the fly: 1 key → solo Plan→Build→Verify, 2 keys → Architect + Reviewer, 3 keys → Architect + Coder + Reviewer, 4+ keys → Architect + Coder + Auditor + Verifier (extra keys act as live failover). Speed pill switches `Turbo` (fast single lane), `Standard` (classic 11-agent) and `Auto N-Agent`.
- **Live Agent Timeline & Pro Control Bar:** Sticky execution header (`Working 23s · 6 tool calls · 1 thought`) with animated status labels, expandable thought-process card, per-step timeline cards (plan, build, verify, file writes with line ranges and previews, durations in ms/s), plus Speed / Thinking-Effort / live Context% pills above the composer.
- **Live Model Self-Healing (`src/lib/modelHealing.ts`):** Auto-fetches each connected provider's live `/models` list on startup and whenever a key is saved, ignores non-chat models (embeddings/TTS/whisper), heals 404/deprecated selections to the best working model, and persists verified provider+model pairs so a stale ID never blocks the user again.
- **Plan → Build → Verify Loop:** `/plan` or the Plan chip produces an architecture plan with a one-tap **Build This Plan** button, `/build` executes it, and every generated workspace is re-checked for placeholders, missing imports, truncated HTML and syntax errors (with an automatic targeted self-fix pass).
- **Project Memory & One-Tap Undo:** A token-efficient `PROJECT_MEMORY.md` per workspace (stack, file tree, build command, conventions, recent changes) replaces bloated chat history, and every build auto-saves a checkpoint so `/undo` or **Checkpoint Undo** instantly rolls back.
- **Background-Safe Builds:** Foreground service + WakeLock/WifiLock (`AiKeepAliveService`) keep streams alive when switching apps, `onResume` clears stale route cooldowns and resumes queued jobs, and heavy builds can be offloaded to a Railway worker.
- **Human-Like Neural Voice (`src/lib/voice.ts`):** Natural neural TTS with 0.92× rate and natural clause pauses (Google Neural2 `hi-IN-Neural2-A/B` → ElevenLabs → OpenAI TTS → keyless Edge Neural via native WebSocket → Web Speech fallback), plus native Android `SpeechRecognizer` dictation and monospace execution stats (`↓ input · ↑ output · context % · elapsed time`) with Copy, Listen and Regenerate actions.
- **Signed Updates & In-App Auto-Update:** Persistent release signing via `CXP_KEYSTORE_BASE64` secrets, plus an on-launch (and manual ⟳) GitHub Releases check with changelog dialog, APK download progress bar and Android package installer (`AppUpdaterPlugin` + `FileProvider`).

## Permanent Release Signing (seamless in-app updates)

Run this **once** (in Termux: `pkg install openjdk-17` for `keytool`):

```bash
keytool -genkeypair -v -keystore clonexpro-release.jks -alias clonexpro -keyalg RSA -keysize 2048 -validity 10000 -storepass 'YOUR_STORE_PASSWORD' -keypass 'YOUR_KEY_PASSWORD' -dname "CN=Clone X Pro, O=Clone X Pro, C=IN" && base64 -w 0 clonexpro-release.jks > clonexpro-release.jks.b64
```

Then GitHub Repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Exact value |
| --- | --- |
| `CXP_KEYSTORE_BASE64` | Contents of `clonexpro-release.jks.b64` |
| `CXP_KEYSTORE_PASSWORD` | `YOUR_STORE_PASSWORD` |
| `CXP_KEY_ALIAS` | `clonexpro` |
| `CXP_KEY_PASSWORD` | `YOUR_KEY_PASSWORD` |

Keep `clonexpro-release.jks` backed up safely: with it every future APK updates in place; lose it and Android will refuse all future updates.

> **One-time note:** APKs released before this keystore existed were signed with ephemeral keys, so install the first permanently-signed APK once with uninstall/reinstall. Every update after that installs directly over the app — no uninstall ever again.
>
> If the signing secrets are missing, the CI build now **stops with a clear error** listing the missing secret(s). For a throwaway test APK you can run the workflow manually with `allow_ephemeral_signing=true` (that APK still cannot update an installed app).

### Versioning & one-tap updates
- `versionName` = `package.json` version and matches the GitHub release tag `v<version>`.
- `versionCode` = semver code × 10000 + `GITHUB_RUN_NUMBER`, so every CI build is strictly newer than the last.
- On launch (and via the header ⟳ button) the app checks `releases/latest`, shows release notes, downloads the APK with live progress and launches Android's installer through `FileProvider` + `REQUEST_INSTALL_PACKAGES`.

## Local Development

```bash
pnpm install
pnpm test
pnpm run build
pnpm run sync:android
```

## Automated APK Builds

Every push to `main` triggers [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml), running Vitest unit tests, building the bundle, syncing Capacitor Android, compiling and signing `CloneXPro-v<version>.apk` (version from `package.json`, monotonic `versionCode` from the CI run number), uploading workflow artifacts, and publishing the GitHub Release `v<version>`.
