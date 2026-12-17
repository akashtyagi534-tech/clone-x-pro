# Clone X Pro (`com.clonex.pro`)

Dark-themed multi-AI aggregator & coding assistant Android application built with React, TypeScript, Vite, and Capacitor 9.

## Features

- **Connect a Provider (343+ Catalog):** OpenCode-style bottom sheet with live search (`Search 340 providers`), `models.dev` live sync, auth badges (`key`, `sign in`, `key · server login`), and **Custom OpenAI-Compatible Provider** creation.
- **Free / Ready-to-Use Filter:** Dedicated chip at the top of the provider & model pickers to filter free-tier providers and zero-cost models, plus a **Use without an account / Free Built-in Endpoints** toggle for user-configured local/keyless gateways (Ollama, LM Studio, self-hosted proxies).
- **Multi-Key Rotation & 429 Fallback:** Store multiple API keys per provider with **Failover** or **Round-Robin** rotation, automatic `429` cooldowns (`Retry-After` parsing), and cross-provider auto-fallback.
- **Streaming Markdown & Developer UX:** `#0D0D12` / `#14141C` dark UI, collapsible reasoning traces, Highlight.js syntax-highlighted code blocks with one-tap Copy, custom system prompt presets, and local chat history export.
- **Native Android Streaming (`NativeAiHttpPlugin`):** Eliminates WebView CORS limits while streaming SSE tokens chunk-by-chunk on Android.

## Local Development

```bash
pnpm install
pnpm test
pnpm run build
pnpm run sync:android
```

## Automated APK Builds

Every push to `main` triggers [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml), which runs unit tests, builds the Vite bundle, syncs Capacitor Android, compiles and signs `CloneXPro-v1.0.0.apk`, uploads it as a GitHub Actions artifact, and attaches it to the `v1.0.0` GitHub Release.
