# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Beekeeper Studio is a cross-platform SQL editor and database manager built with Electron, Vue.js 2, and TypeScript. It supports 15+ databases and offers both community (GPLv3) and paid editions.

## Architecture

### Monorepo Structure
- **`apps/studio/`** - Main Electron application
- **`apps/ui-kit/`** - Reusable UI components library (`@beekeeperstudio/ui-kit`), a `workspace:*` dependency of studio
- **`apps/studio/src/lib/rpc/`** - JSON-RPC layer for the CLI socket (`@/lib/rpc`): the wire protocol, `RpcClient`/`RpcServer`, socket ports and socket path. Must not import electron or app code.
- **`apps/studio/src/cli/`** - The `bks` commands (commander) and the CLI protocol (`protocol.ts`), with the entrypoint at `src-commercial/entrypoints/cli.ts`

### CLI and MCP
- `bks mcp` (`src/cli/mcp.ts`) serves the tools in `tools` (`src/cli/tools.ts`) on stdin and stdout, so it works while the app is closed. It forwards each call to the app as an MCP client of the same socket.
- The app imports `tools` and the param schemas (`src/cli/params.ts`) from `src/cli`, since `src/cli` can't import app code.
- In the app, `RpcServer` (given an `mcp` option and a `SocketServerPort`) takes that connection over and serves each method registered with an `mcpTool` as a tool.
- `RpcServer` handles a request in this order: `onRequest`, `beforeValidation`, the params check against `paramsSchema` (or the tool's `inputSchema`), the method, `afterRequest`, the reply.
- A tool call runs through `handleRequest`, the same permission and audit path as `bks` commands.
- An MCP approval is tied to the socket (`mcpId`) instead of a token.

### Technology Stack
- **Frontend**: Vue.js 2.7, TypeScript, Vuex for state management
- **Desktop**: Electron 44.9.1
- **Build**: ESBuild (main process), Vite (renderer process)
- **Testing**: Vitest for unit and integration tests (specs live in `apps/studio/tests/vitest/`); Playwright for e2e.
- **Styling**: SCSS with multiple themes

### Key Entry Points
All entrypoints are listed under src-commercial/entrypoints
- **Main Process**: `src-commercial/entrypoints/main.ts` (Electron main)
- **Renderer Process**: `src-commercial/entrypoints/renderer.ts` & `src/App.vue` (Vue application)
- **Preload Script**: `src-commercial/entrypoints/preload.ts`
- **Utility Process*: `src-commercial/entrypoints/utility.ts`

### Core Interfaces
- **ConnectionInterface** - Database connection screen
- **CoreInterface** - Main database interaction interface (when connected)

## Development Commands

**Package Manager**: This project uses pnpm (not npm or yarn). The pnpm version is pinned by `packageManager` in the root `package.json`; `mise.toml` pins Node and pnpm for local setup and CI.

- Run a script in one workspace with `pnpm -F <package-name> <script>` (e.g. `pnpm -F beekeeper-studio lint`), or `cd` into the workspace and run `pnpm <script>`.
- pnpm's `node_modules` is strict: a package can only import what its own `package.json` declares. If an import fails with "Cannot find module" after adding code, add the dependency to that workspace (`pnpm -F beekeeper-studio add <pkg>`) instead of relying on it being installed transitively.
- Workspace-wide settings live in `pnpm-workspace.yaml`: `overrides` (forced dependency versions) and `allowBuilds` (which packages may run install scripts). A new dependency with a native build or postinstall script must be added to `allowBuilds`.

### Root-level Commands (from project root)
```bash
# Development
pnpm bks:dev              # Start development server (builds ui-kit + starts electron)
pnpm electron:serve       # Alias for bks:dev

# Building
pnpm bks:build            # Build complete app (ui-kit + electron)
pnpm electron:build       # Alias for bks:build
pnpm lib:build            # Build UI kit library only
pnpm lib:dev              # Start UI kit in development/watch mode

# Testing
pnpm test:unit            # Unit tests (Vitest, tests/vitest/unit) + ui-kit tests
pnpm test:integration:setup # One-time: download the Oracle instant client (needed for oracle specs and full runs)
pnpm test:integration     # Integration tests
pnpm test:e2e             # End-to-end tests with Playwright
pnpm test:ci              # Non-DB integration tests (alias for vitest:ci)
pnpm test:codemirror      # CodeMirror-specific tests
pnpm vitest:integration   # Vitest integration tests (tests/vitest/integration)
pnpm vitest:ci            # Vitest integration tests minus docker-DB specs

# Linting
pnpm all:lint             # Lint all workspaces
```

### Studio App Commands (from apps/studio/)
```bash
# Development
pnpm electron:serve       # Build ui-kit, then start development with hot reload
pnpm dev:esbuild          # Watch main process (ESBuild)
pnpm dev:vite             # Watch renderer process (Vite)

# Building
pnpm build                # Build ui-kit (build:deps), then main and renderer processes
pnpm build:deps           # Build studio's workspace dependencies (ui-kit) only
pnpm build:esbuild        # Build main process only
pnpm build:vite           # Build renderer process only
pnpm electron:build       # Full production build with electron-builder

# Test Build (Agents - use this to test the build, also good for CI)
pnpm run electron:build --linux AppImage  # Create Linux AppImage for testing

# Testing
pnpm test:unit            # Unit tests
pnpm test:integration     # Integration tests
pnpm test:e2e             # E2E tests
pnpm lint                 # ESLint
```

## Code Architecture

### Source Structure (apps/studio/src/)
```
components/          # Vue components organized by feature
├── common/         # Shared/reusable components
├── connection/     # Database connection forms
├── editor/         # Query editor components
├── export/         # Data export functionality
├── sidebar/        # Sidebar navigation components
└── ...

lib/                # Core business logic
├── db/            # Database clients and connection logic
├── editor/        # Text editor functionality (CodeMirror)
├── export/        # Data export functionality
├── cloud/         # Cloud/workspace features
└── ...

background/         # Electron main process code
common/            # Shared utilities and models
store/             # Vuex store modules
migration/         # Database migration scripts
assets/            # Styles, fonts, images
```

### Database Client Architecture
- Supports 15+ database types through unified client interface
- Database-specific clients in `src/lib/db/`
- Connection pooling and SSH tunneling support
- TypeORM used for app's internal SQLite database

### License Model
- Community features: GPLv3 license
- Paid features: Commercial EULA (code in `src-commercial/`)
- Both editions share the same codebase

### Vuex Store Initialization
- A store module's `init` action is dispatched only from `initRootStates` in `apps/studio/src/store/index.ts`, never from components, mixins or other modules.
- To update module state later, commit a mutation instead of dispatching `init` again.

### Plugin System
- Extensible architecture for third-party plugins
- Plugin manager with install/update capabilities
- Plugin code in `src/services/plugin/`

## Key Configuration Files

- **ESBuild**: `apps/studio/esbuild.mjs` (main process build)
- **Vite**: `apps/studio/vite.config.mjs` (renderer process build)
- **TypeScript**: `apps/studio/tsconfig.json`
- **Vitest**: `apps/studio/vitest.config.mjs` family + `vitest.shared.mjs` (runs everything under `apps/studio/tests/vitest/`)
- **Electron Builder**: `apps/studio/electron-builder-config.js`

## Running Tests

Always run tests from the appropriate directory:
- From root: `pnpm test:unit`, `pnpm test:integration`, `pnpm test:e2e`
- From apps/studio: `pnpm test:unit`, `pnpm test:integration`, `pnpm test:e2e`

Studio's tests resolve `@beekeeperstudio/ui-kit/vue/*` imports from ui-kit's built output, so run `pnpm lib:build` first if ui-kit hasn't been built.

Test files are organized in `apps/studio/tests/`:
- `vitest/unit/` - Unit tests
- `vitest/integration/` - Integration tests
- `e2e/` - End-to-end tests with Playwright

## Development Workflow

1. **Setup**: `mise install` (or Node 24 + pnpm via nvm/corepack), then `pnpm install` from root
2. **Start development**: `pnpm bks:dev` (from root) or `pnpm electron:serve` (from apps/studio)
3. **Run tests**: `pnpm test:unit` before committing
4. **Build**: `pnpm bks:build` for production build

## Running the App to Check a Change (Agents)

Check a UI change in the real app, not only in unit tests:

- **Build and launch headless**: `pnpm build` in `apps/studio`, then launch
  `dist/main.js` with Playwright's `_electron` (as `e2e/helpers/launchElectron.ts`
  does), with `TEST_MODE=1`, under `xvfb-run -a` when there is no display.
  Run the script from `apps/studio` so it resolves `playwright`.
- **A database without Docker**: SQLite. Click `new-connection`, then
  `connection-type-sqlite`, then `connection-type-picker-next` (test ids), fill
  `#Database` with a file path and click Connect.
- **Clipboard**: read it in the main process,
  `app.evaluate(({ clipboard }) => clipboard.readText())`.
- **Downloads** ("Download as ..."): in the main process, add a `will-download`
  listener on `session.defaultSession` that calls `item.setSavePath(...)`.
- **Paid features** (Query to File, export, JSON sidebar, ...): click
  **Start free trial** in any upgrade prompt, e.g. the one Run ▸ "Run All to
  File" opens in the free version. The trial is local, with no network call. It
  persists in the app's data across launches, and the title bar then reads
  "Free Trial (14 days left)".
- **Export modal**: its Output Directory opens a native dialog. Set
  `localStorage['export/directory']` to the folder you want before opening the
  modal, and it starts there.
- **Install in a Claude Code cloud session**: some dependencies are GitHub
  tarballs from other `beekeeper-studio/*` repos (xel, noty, ini,
  cassandra-knex, node-sqlanywhere, vue-web-component-wrapper). The proxy
  refuses them (403) until those repos are attached to the session, read-only.

## UI Copy Style

User-facing strings (button labels, tooltips, alerts, helper text, form hints) should be written as **neutral statements**, not first-person plural narration.

- Don't use "we", "we'll", "we found", "we couldn't", "we didn't". Don't address the app as if it's a person reporting back.
- Prefer terse statements about state or behaviour: `Resolved /path/to/key`, `No ssh-agent found`, `Falls back to User from ~/.ssh/config`.
- Don't anthropomorphise: `The agent will be queried` is fine, `we'll ask the agent` is not.
- This applies to copy, not to code comments — internal comments may use "we" if it improves clarity.

Examples:

| Avoid                                                   | Prefer                                            |
| ------------------------------------------------------- | ------------------------------------------------- |
| "We found your ssh-agent socket: /tmp/agent.123"        | "ssh-agent socket: /tmp/agent.123"                |
| "We couldn't find an ssh config at /home/u/.ssh/config" | "No ssh config at /home/u/.ssh/config"            |
| "If blank, we use User from ~/.ssh/config"              | "If blank, falls back to User from ~/.ssh/config" |
| "We'll resolve HostName from your config"               | "Resolves HostName from the matching entry"       |

## Path Aliases (Vite/TypeScript)

```typescript
"@" -> "./src"
"@commercial" -> "./src-commercial"
"@shared" -> "./src/shared"
"assets" -> "./src/assets"
"@bksLogger" -> resolved per-build:
  - esbuild main+preload → "./src/lib/log/mainLogger"
  - esbuild utility      → "./src/lib/log/utilityLogger"
  - vite renderer        → "./src/lib/log/rendererLogger"
  - vitest               → "./src/lib/log/mainLogger"
  - tsc / IDE            → "./src/lib/log/bksLogger.d.ts" (ambient declaration; no runtime file)
```

## Database Support

The app supports 15+ databases including PostgreSQL, MySQL, SQLite, SQL Server, Oracle, BigQuery, MongoDB, and more. Database-specific connection logic is in `src/components/connection/` with corresponding client implementations in `src/lib/db/`.

## Documentation Build Rules

The docs site (`docs/`, built by MkDocs from `mkdocs.yml`) builds in **strict mode**: any
MkDocs warning fails `mkdocs build`, the pull request check (`.github/workflows/docs-check.yml`)
and the deploy. Run `pip install -r requirements.txt && mkdocs build --strict` before pushing
docs changes.

- Link to other docs pages with relative `.md` paths (`../purchasing/license-types.md`,
  `manifest.md#pluginviewtype`), never a bare path (`../purchasing/license-types`) or an old
  `/docs/...` URL. MkDocs validates the file and anchor and rewrites the link to a URL.
- Site-root paths such as `/assets/images/foo.png` are resolved against `docs/` and validated.
- Full `https://docs.beekeeperstudio.io/...` URLs are only for content reused outside the site:
  the supported-databases table in `docs/includes/`, which is copied into the README files.
  `bin/mkdocs_hooks/check_site_links.py` checks that those pages and anchors exist.
- In-page anchors are the lowercased, hyphenated heading text (`## Multi-Table Export` is
  `#multi-table-export`). Translated pages have translated anchors; give a heading an explicit
  id with `## Heading { #stable-id }` when a link must work across languages.

## Documentation Translation Guidelines

The documentation site (`docs/`) uses MkDocs Material with the `mkdocs-static-i18n` plugin for multi-language support. See `mkdocs.yml` for the list of 10 target languages.

### File Structure

Translations use **suffix-based naming**:
- English (default): `filename.md`
- Spanish: `filename.es.md`
- Portuguese (Brazil): `filename.pt-BR.md`
- Other languages: `filename.{locale}.md`

Translation files live alongside the original English files in the same directory.

### Creating Translations

1. **Copy the English file** as a starting point
2. **Keep the same frontmatter structure** (title, summary, icons, etc.) but translate the values
3. **Translate all content** including:
   - Frontmatter `title` and `summary`
   - All body text and headings
   - Alt text for images
   - Admonition titles (e.g., `!!! note "Translated Title"`)
4. **Do NOT translate**:
   - File paths and URLs
   - Code blocks (unless comments need translation)
   - Technical terms that are commonly used in English (e.g., "plugin", "SQL")
   - Brand names (e.g., "Beekeeper Studio", "GitHub")

### Navigation Translations

Add `nav_translations` in `mkdocs.yml` under each language locale to translate menu items:

```yaml
- locale: es
  name: Espanol
  nav_translations:
    Introduction: Introduccion
    Features: Caracteristicas
```

### Adding a New Language

1. Add the locale to `mkdocs.yml` under `plugins > i18n > languages`
2. Include `site_name`, `site_description`, and `nav_translations`
3. Create `.{locale}.md` files for each page in `docs/`
4. Test with `mkdocs serve` from the `studio/` directory

### Finding Files to Translate

English is the primary language. To find all files needing translation for a new language:

1. Scan `docs/` recursively for all `.md` files
2. Exclude files that already have a locale suffix (e.g., `.es.md`, `.de.md`)
3. For each English file found, create the corresponding `.{locale}.md` translation

Example: If you find `docs/user_guide/security.md`, create `docs/user_guide/security.es.md` for Spanish.

### README Translations

The main `README.md` has translations in the repo root using the pattern `README-{locale}.md` or `README.{locale}.md`:
- `README.md` - English (primary)
- `README-es.md` - Spanish
- `README.pt-br.md` - Portuguese (Brazil)

When adding a new README translation:
1. Create `README-{locale}.md` in the repo root
2. Add a link to it in the translation line at the top of `README.md`

The first line of `README.md` links to all translations using the format:
```markdown
🌐 [ES](README-es.md) | [PT-BR](README.pt-br.md)
```
