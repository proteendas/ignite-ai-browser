# IgniteAI Browser

A Chromium-based browser for **[IgniteAI Studio](../ai-rag)** users, built the same way as Brave, Edge and Comet: a pinned Chromium source tree, a small set of patches, and the browser's own code added on top.

- **The new tab is a chat.** Perplexity-style answers with live web sources and inline citations, plus Answer / Links / Images / Videos tabs, a Sources panel and related follow-up questions. Each answer has copy, share/export, 👍/👎 (sent to Studio's observability for account answers) and rewrite. Your chat history sits in a sidebar, with a "…" menu on each session (pin, rename, open in Studio, delete). Answers render as full Markdown: tables, task lists, and syntax-highlighted code with a copy button. You can attach text and code files.
- **Sign in with your IgniteAI Studio account.** Chats, AI preferences, API-key status, agent approvals and theme sync with the account. Chats answered by the account also appear in Studio's own Chat page.
- **Use any AI engine.** Use your Studio account, any of Studio's 12 cloud providers with your own key, or a local model (Ollama, LM Studio, or any OpenAI-compatible server).
- **Your tabs are context.** Type **@** in any composer to attach open tabs to a question ("compare @tab1 and @tab2"). The new tab shows your open tabs with one-click **Summarize my tabs** and **Compare them**, plus **Pick up where you left off**. Progress shows live as Searching → Reading N sources → Writing.
- **An agent that does the work.** In Agent mode the side panel operates your browser:
  - **Actions:** clicks, typing, dropdowns, keys, hover, drag-and-drop, and file uploads (you pick the file).
  - **Waiting:** waits for content to appear before moving on.
  - **Tabs:** lists, reads, switches and closes tabs, so it can compare pages across tabs.
  - **Page coverage:** works inside cross-origin iframes and web components.

  It uses real mouse and keyboard input, and every step is listed in plain words, like Click “Checkout”. Anything that changes a page waits for your approval. Finished runs can be **saved as workflows** and rerun in one click, and any answer can be handed over with **Act on this**.
- **One theme, everywhere.** A native color mixer puts IgniteAI's palette on the browser itself: near-black/zinc neutrals with Ignite Red as the only accent. That covers the tab strip, toolbar, address bar, bookmarks bar, menus and `chrome://` pages, in light and dark, matching the IgniteAI pages exactly. Liquid Glass shows up as a native glass frame on macOS 26+ and on floating controls (composer, menus, segmented controls). Icons are Lucide.

| New tab | Answer with history | Assistant — agent |
|---|---|---|
| ![](docs/screenshots/01-newtab-home-dark.png) | ![](docs/screenshots/02-newtab-thread-dark.png) | ![](docs/screenshots/08-panel-agent-approval.png) |

| Light theme | @ open tabs | Agent run |
|---|---|---|
| ![](docs/screenshots/03-newtab-thread-light.png) | ![](docs/screenshots/11-tab-mention.png) | ![](docs/screenshots/10-agent-lab-run.png) |

## How it's built

```
ignite-ai-browser/
├── CHROMIUM_VERSION          pinned upstream (159.0.8154.34)
├── extension/                the IgniteAI component extension — all product UI and logic (TypeScript + React)
├── chromium/
│   ├── patches/              13 small patches, one per upstream file (~60 lines in total)
│   ├── overlay/ignite/       //ignite — our own source tree (extension packaging, native color mixer)
│   ├── args/                 GN build args per platform
│   └── initial_preferences   first-run defaults (dark theme, pinned assistant, right-side panel)
├── branding/                 product name, logo, app icons (from Studio's icon.svg)
├── scripts/                  sync.py → apply.py → build.py (+ update_patches.py, generate_icons.sh)
└── docs/                     ARCHITECTURE · BUILDING · REBASING
```

Nearly all product code lives in **`extension/`**. Chromium bundles it into `resources.pak` and loads it as a *component extension*: built in, always on, and impossible to uninstall, like Chrome's PDF viewer. The patches only register it, brand the browser, theme the native UI, suppress two warnings that don't apply to a built-in feature, and turn on Chromium's native Liquid Glass frame. That keeps rebases onto new Chromium releases cheap. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Try it in 2 minutes (no Chromium build)

The extension runs in any Chromium browser, which is the fastest way to work on it:

```bash
cd extension
npm install
npm run build        # or: npm run dev  (rebuilds on change)
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick `extension/dist`. Open a new tab.

## Build the browser

Chromium needs a big machine: **16 GB+ RAM (32 GB recommended), ~150 GB of free disk, and several hours.** macOS also needs full Xcode. Full instructions are in [docs/BUILDING.md](docs/BUILDING.md).

```bash
python3 scripts/sync.py              # fetch Chromium at CHROMIUM_VERSION (+ depot_tools)
python3 scripts/apply.py             # overlay + extension + patches + branding
python3 scripts/build.py --package   # build, then dist/IgniteAI-Browser-<ver>-<os>-<cpu>.(dmg|zip|tar.gz)
```

Upload the package to Google Drive and put the share link in the marketing site's `.env.local` (`NEXT_PUBLIC_BROWSER_DOWNLOAD_MAC`, `…_WIN`, `…_LINUX`). The site's `/browser` page turns Drive share links into direct-download links.

## Account sync

The browser talks to IgniteAI Studio through its existing, documented API (`ai-rag/docs/api-reference.md`). **No Studio changes are needed.**

| What | How |
|---|---|
| Sign-in | NextAuth credentials flow (`/api/auth/csrf` → `/api/auth/callback/credentials`), or Studio's own login page for Google/GitHub. The session cookie lives in the browser profile, so signing in on the Studio website signs the browser in too. |
| Preferences | `GET/PUT /api/preferences`: theme, tone, connection type, default provider and model. Browser agent approvals ride in the `autoApprove` map under `browser.*` keys. |
| API keys | `POST /api/keys` when "Also save to my account" is ticked. Studio never returns keys, so the browser only shows previews. Browser-held keys are AES-256-GCM encrypted with a non-extractable WebCrypto key. |
| Chat history | Answers from the account engine go through `POST /api/chat` and are stored in the account (`/api/threads`). Answers from local or browser-key engines are stored on the device. The sidebar merges both lists. |

## Verification

- `extension/`: `npm run typecheck` and `npm run build` are clean. End-to-end runs in Chromium 159 used a mock OpenAI-compatible provider, a mock SearXNG and a mock IgniteAI Studio. They covered:
  - **Answers:** sourced answers with rich Markdown (highlighted code, task lists, tables, citations), the Sources panel, Links / Images / Videos tabs, related questions, 👍, rewrite and the share menus.
  - **History:** on-device history.
  - **Settings:** the provider test.
  - **Assistant:** page-context answers, and the agent completing a task on a live page through approvals.
  - **Agent lab:** typing inside a web component, a real click inside a cross-origin iframe, hover, drag-and-drop, a file upload, waiting for text, and reading another tab. Also saving a workflow and "Act on this".
  - **Tab context:** @-mentioning open tabs and answering from them.
  - **Account sync:** NextAuth sign-in (including a wrong-password rejection), preference pull, a push that keeps Studio's own settings intact, account threads, chatting through Studio and sign-out.
- `chromium/patches/`: all 13 apply cleanly (`git apply --check`) to the real upstream files at `159.0.8154.34`, and `apply.py` runs idempotently on a mock checkout. Every color token the mixer uses exists in Chromium 159's `color_id.h`. **The C++ has not been compiled yet.** That needs the build machine above, and the first full build is the real test.

## Known limitations

- The agent runs while the side panel is open. Workflows don't run in the background or on a schedule.
- It reads pages as text and structure, not screenshots, so canvas-only UIs, maps and image-only buttons are hard for it. HTML5 drag-and-drop widgets may not respond to its drag. Its drag works for mouse-driven sliders, sortable lists and kanban boards.
- The toolbar shows the IgniteAI assistant as a pinned icon button (with the `Ctrl+Shift+Space` shortcut), not a labeled "Assistant" button. A labeled button needs a native toolbar view.
- Web search defaults to keyless DuckDuckGo results. Add a Brave Search API key, or point at a SearXNG instance in Settings → Search, for sturdier results and full Images / Videos tabs.
- Voice input isn't included: Chromium's speech recognition needs Google API keys.
- Native Liquid Glass comes from Chromium's own `GlassFrame` feature: macOS 26+ on Apple Silicon only, and Chromium limits it to one window at a time. Windows and Linux get the glass UI inside IgniteAI surfaces only.
- The profile folder and Windows executable keep Chromium's names (`Chromium` user-data dir, `chrome.exe`). Renaming them takes more patches. That's a sensible next step before a public release.
- The macOS 26 app icon (`Assets.car`) is only rebranded when `apply.py` runs on a Mac with full Xcode (`actool`).
- Windows and Linux ship as portable archives. A signed Windows installer (`mini_installer`), notarized macOS builds and auto-update aren't set up yet.
- Agent mode needs a browser-held key or a local model. Studio's server-side keys can't drive a tab.
