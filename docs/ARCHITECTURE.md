# Architecture

## Layers

```
┌───────────────────────────────── IgniteAI Browser ─────────────────────────────────┐
│  Chromium 159 (pinned)                                                              │
│   ├─ browser UI, tabs, profiles, extensions, Safe Browsing, DevTools … (upstream)   │
│   ├─ GlassFrame (macOS 26 NSGlassEffectView)        ← enabled by ui_base_features   │
│   └─ ComponentLoader ── loads ──▶ IgniteAI component extension (resources.pak)     │
│                                    ├─ newtab.html     chrome_url_overrides.newtab   │
│                                    ├─ sidepanel.html  assistant (Ask / Agent)       │
│                                    ├─ settings.html   options page                  │
│                                    └─ background.js   sync alarm, cookies, menus    │
└────────────────────────────────────────────────────────────────────────────────────┘
          │ fetch (profile cookie jar, host permissions)          │ fetch
          ▼                                                       ▼
   IgniteAI Studio (ai-rag)                          AI providers / local runtimes
   /api/auth · /api/preferences · /api/keys          Groq, OpenAI, Gemini, … (OpenAI-compatible)
   /api/threads · /api/chat (SSE)                    Ollama :11434 · LM Studio :1234 · custom
```

## Why a component extension

Brave, Opera and Comet all ship browser features as built-in extensions. That gives us:

- **Small patches.** Product code stays out of Chromium's C++, so rebasing touches about 50 lines.
- **Full web tooling.** TypeScript, React, Vite and Tailwind, and the extension can be tested in stock Chrome.
- **Real browser APIs.** `chrome_url_overrides` (new tab), `sidePanel`, `scripting` and `debugger` (agent input through CDP, so events are trusted), `cookies` (to follow the Studio sign-in), `omnibox` (the `ai` keyword).

Component extensions are loaded by Chromium itself, have a fixed ID (from the `key` in `manifest.json`), can't be disabled or removed, and don't trigger Developer-mode warnings.

## The patches

| Patch | Why |
|---|---|
| `extension_constants.h` | `kIgniteExtensionId`, alongside Chromium's other built-in extension IDs |
| `component_extensions_allowlist/allowlist.cc` | Allow the ID and manifest resource |
| `component_loader.cc` | `Add(IDR_IGNITE_EXTENSION_MANIFEST_JSON, "ignite_extension")` |
| `chrome_component_extension_resource_manager.cc` | Serve the extension's files from `resources.pak` |
| `chrome/browser/extensions/BUILD.gn` · `chrome_paks.gni` | Build and pack `//ignite/extension:resources` |
| `tools/gritsettings/resource_ids.spec` | Resource ID range 12800–13299 for our `.grd` |
| `debugger_api.cc` | No "started debugging this browser" infobar for the built-in agent, which shows its own in-page indicator |
| `settings_overridden_params_providers.cc` | No "change back to Google?" dialog, because our new tab *is* the browser's new tab |
| `ui_base_features.cc` | `kGlassFrame` enabled by default, so macOS 26 gets Liquid Glass window chrome |
| `chrome/browser/ui/color/chrome_color_mixers.cc` · `BUILD.gn` | Runs `ignite::AddIgniteColorMixer()` (in `//ignite/browser/ui/color`) after Chromium's own mixers. It overrides 48 Material "sys" tokens with the IgniteAI palette, so every native surface and `chrome://` page re-themes. It does nothing when the user picks a Chrome theme or color, or uses high-contrast/forced colors or GTK. |
| `mac/initial_prefs.mm` | Read `initial_preferences` from inside the `.app`, so DMG installs get first-run defaults |

## Extension internals (`extension/src`)

| Path | Role |
|---|---|
| `lib/studio.ts` | Studio client: NextAuth sign-in and sign-out, session, preferences, keys, threads, SSE chat |
| `lib/sync.ts` | Field mapping and two-way preference sync. `updateSettings()` is the single write path |
| `lib/llm.ts` | Direct providers: one OpenAI-compatible streaming client, model discovery, `cloud`/`local`/`auto` candidate order and failover (same semantics as Studio) |
| `lib/engine.ts` | Chat orchestration: picks the engine, gathers web and page context, persists the thread to the account or device |
| `lib/websearch.ts` | Web results (DuckDuckGo HTML, then Bing; or the Brave Search API / SearXNG), readable-text and preview-image extraction, and the Images/Videos tabs (Brave, SearXNG, source images, Wikimedia Commons) |
| `lib/markdown.ts` | GFM via marked, highlight.js code blocks with copy, wrapped tables, citation chips; all sanitized with DOMPurify |
| `lib/secrets.ts` | AES-GCM key storage with a non-extractable CryptoKey in IndexedDB |
| `agent/loop.ts` | ReAct loop with the same strict-JSON protocol as Studio's agent, an approval gate and prompt-injection rules |
| `agent/tools.ts` · `agent/injected.ts` | 18 browser tools. Snapshots cover every frame and open shadow root, merged into one numbered list. Iframe points are mapped to page coordinates for trusted CDP mouse input. Also keyboard, hover, drag, file upload (via DataTransfer), wait-for-text, tab list/read/switch/close, and the in-page indicator |
| `lib/workflows.ts` | Saved agent workflows (task and optional start page), stored on the device |
| `ui/` | Studio's design tokens (identical RGB-triplet CSS variables), Liquid Glass material, shared components |

### Engine resolution

`auto` means the Studio account when signed in, otherwise the best direct provider: reachable local runtimes first, then cloud providers in Studio's priority order. An explicit choice in the composer always wins. Agent mode always uses a direct provider.

### Security model

- Extension pages are privileged, so model output is sanitized with DOMPurify, and the CSP forbids inline scripts.
- Page text is wrapped as untrusted data in prompts, and the agent's rules forbid following instructions found in it.
- Side-effecting agent tools need explicit approval unless the user allows a tool ahead of time.
- Only `http(s)` URLs can be navigated to, and `chrome://` and Web Store pages are never automated.
- Provider keys are encrypted at rest and are only ever sent to their own provider, or to the Studio key store if the user opts in.
