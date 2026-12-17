# Clone X Pro IDE (`com.clonex.pro`)

Antigravity-inspired dark-themed multi-AI aggregator & autonomous mobile coding IDE built with React, TypeScript, Vite, and Capacitor 9.

## Features

- **Antigravity Pro IDE Theme (`#0b0d12` / `#12161f`):** Crisp 1px `#1e2433` panel borders, electric cyan (`#38bdf8`) & emerald (`#10b981`) accents, monospace code/file-path/agent logs, collapsible **Thought Process** and **Action / Step Log** execution cards.
- **11-Agent Autonomous Pipeline (`src/lib/agentPipeline.ts`):** Sequential orchestration across Product Planner → System Architect → UI/UX Designer → Core Frontend Engineer → Logic & API Engineer → Android/Capacitor Engineer → Security & Compliance Auditor → QA & Static Analyzer → Auto-Fixer → Git & CI/CD Engineer → Release Reporter.
- **Live Files Drawer & Direct GitHub Push:** Preview generated files with syntax highlighting, copy/download files, and push commits atomically via GitHub REST API (`src/lib/githubClient.ts`).
- **344+ Provider Catalog & Multi-Key Rotation:** OpenCode-style searchable directory (`models.dev` live sync + custom OpenAI-compatible endpoints), `key` / `sign in` / `server login` / `keyless` auth modes, and automatic `Failover` / `Round-Robin` key rotation.
- **Free-Tier Countdown UX:** Glowing **`FREE • No Key Needed`** badges, out-of-the-box keyless Pollinations routing, single-lane queuing, and live ticking cooldown countdowns (`Wait 17s...`) instead of raw HTTP 429 error dumps.

## Local Development

```bash
pnpm install
pnpm test
pnpm run build
pnpm run sync:android
```

## Automated APK Builds

Every push to `main` triggers [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml), running Vitest unit tests, building the bundle, syncing Capacitor Android, compiling and signing `CloneXPro-v1.1.0.apk`, uploading workflow artifacts, and publishing the GitHub Release.
