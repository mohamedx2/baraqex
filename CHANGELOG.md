# Changelog

All notable changes to Baraqex will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.2.0] - 2026-12-10

### Added
- `<ErrorBoundary fallback onError>`: catches render errors in SSR, `render()` and `hydrate()`.
- `renderToStream` now streams in chunks while rendering (`chunkSize` option) instead of
  yielding the whole page once.
- `renderToStringWithData(vnode, data)` returns the data and a safe `__APP_DATA__` script tag
  (it used to return `data: {}`).
- CLI: real `add:page` and `add:api` generators (they only printed a message before),
  `routes`, `doctor`, `analyze`, `bench` and `info` commands, `create -y/--install`.
- New default `app` template (SSR pages, API routes, tests, Docker).

### Changed
- `generateDocument`/`generateErrorPage`/`generateLoadingPage` from `baraqex` are now the full
  implementations from `baraqex/server`, not simplified copies.
- Render errors without a boundary now throw from `renderToString`, so servers answer 500
  instead of sending a page with an HTML comment.
- `create` reads the template list and descriptions from the templates themselves and checks
  Node against `engines`.
- `add:component` generates code without React types, PropTypes or unused imports.

### Removed
- Simulated reports in `dev:tools` (fixed "performance", "quality", "config" and benchmark
  numbers that were never measured); the menu now runs the real tools.
- Unmeasured performance table and nonexistent commands from the README.

## [2.1.0] - 2026-12-10

### Added
- **Static site generation:** `generateStaticSite()` (from `baraqex/server`) and
  `baraqex export`. Supports `getStaticProps`, and `getStaticPaths` for dynamic
  routes. It writes `404.html`, copies `public/`, and skips pages that need a
  server (`getServerSideProps`).
- **App CLI:** `baraqex dev` (rebuild + restart on change), `baraqex build`
  (pages, API routes and a hydration bundle into `.baraqex/`), `baraqex start`
  (production SSR server), `baraqex export` (SSG), and `baraqex docker`
  (multi-stage Dockerfile, `.dockerignore`, `docker-compose.yml`).
- Page data loading: `getServerSideProps(ctx)` returning `{ props }`,
  `{ notFound: true }` or `{ redirect }`. Dynamic `[param]` and catch-all
  `[...param]` pages, custom `404` page, async page components.
- `/healthz` endpoint on the server, used by the generated Docker health check.

### Fixed
- **SSR path traversal:** `GET /../x` could make the server import and execute
  any `.js` file outside `pages/`. Paths are now validated segment by segment.
- **Context never worked:** `Provider` values were popped before children
  rendered, so `useContext` (and anything built on it) always got the default
  value. Renderers now scope Provider values while rendering children (SSR,
  render and hydrate).
- **Hydration data was corrupted:** props were HTML-escaped inside a JSON
  `<script>`, so `JSON.parse` failed on any string containing quotes or `&`.
  The data is now serialized safely and round-trips exactly.
- **Memory leak in production SSR:** every request re-imported the page module
  with a cache-busting query. Reloading now happens only in development.
- API routes are registered (and awaited) before the server starts, with
  static routes ahead of `[param]` routes. Unknown `/api/*` requests get a JSON
  404 instead of an HTML page.
- SSR pages receive real `query` and `params`. Page components render through
  the renderer (hooks work). Hydration names use `/` on Windows.
- Server entries share one runtime with the main entry, so SSR and user pages
  see the same hook and context state.

### Changed
- `__APP_DATA__` now contains `{ props, params, path }` (was `{ path, query, api }`).
- `esbuild` is now a dependency (used by `baraqex build` and `baraqex dev`).


### Fixed
- **Broken package exports.** `baraqex/hooks`, `/router`, `/store`, `/forms`,
  `/jsx-runtime`, `/server/database`, `/server/auth`, `/server/middleware`,
  `/server/api-router`, `/server/wasm` and the CommonJS `require` entry pointed
  at files the build never produced. All entry points are now built, and the
  build fails if any `exports` target is missing.
- **Automatic JSX runtime.** Added `baraqex/jsx-runtime` and
  `baraqex/jsx-dev-runtime` with the `jsx(type, props, key)` signature, so
  `"jsxImportSource": "baraqex"` works (keys are no longer treated as children).
- Subpath entries share one runtime (code-split chunks), so hook state is shared
  between `baraqex` and `baraqex/hooks`.
- Hook state is keyed by component function + occurrence, so state no longer
  leaks between pages on navigation.
- Store middleware now receives a `dispatch` that runs through the whole
  middleware chain (thunks that dispatch hit `logger` etc.), and
  `replaceReducer` works from middleware.
- `patterns.url` no longer has catastrophic backtracking (ReDoS);
  `patterns.password` now accepts symbols.
- SSR drops invalid attribute names instead of writing them into the HTML.
- Browser build: `renderToString` is the real renderer (it was a stub that
  printed `[object Object]`), and server-only exports throw a clear error
  instead of being `null`.

### Added (packaging)
- `npm run verify` (typecheck, tests, build, packed-consumer smoke test) and
  `npm run smoke`, which installs the packed tarball and imports every entry
  point via ESM and CJS.
- Core test suites: SSR, JSX runtime, store, form patterns.
- CI runs typecheck, tests, build and smoke test on Node 18, 20 and 22.

### Removed
- `lint`, `lint:fix`, `docs` and `size` scripts, whose tools were not installed.

## [2.0.9] - 2026-10-09

### Fixed
- **Critical: infinite re-render loop on hydration / any re-render.** Component
  ids were assigned with a counter that was never reset between render passes,
  so hooks (`useState`, `useEffect`, …) never kept their state across
  re-renders. Any `useEffect` that called `setState` (e.g. the fullstack
  template's `HomePage` fetching users on load) triggered an endless
  `render → effect → setState → render` microtask loop that starved the event
  loop — pages only ever appeared to load (the SSR HTML stayed visible) but
  never became interactive, kept the browser spinner spinning, and links/buttons
  did nothing ("takes big time to load" / "loads and doesn't open").
  Render passes now start with `beginRenderPass()`, which resets the
  component-id counter so ids (and therefore hook state) are stable across
  re-renders. Verified in-browser: DOMContentLoaded ~95 ms, navigation, state
  persistence, and the Go WASM demo all work.
- Added regression tests (`tests/client/hooks.test.ts`) that fail without the fix.

## [2.0.8] - 2026-10-09

### Changed
- **Fullstack template performance:** server bundle minified in production,
  HTML + WASM compressed by default, aggressive asset cache headers
  (`/wasm/*` immutable, `/build/*` 1 h in prod, `no-store` in dev), `wasm_exec.js`
  injected only on the WASM route (deferred), CSS bundled through
  Tailwind/PostCSS with instant rebuilds, and the client no longer imports
  the stylesheet (styles served via the server).

## [2.0.0] - 2026-01-09

### 🚀 Major Release

This release marks a significant upgrade to production-ready quality with improved testing, documentation, and developer experience.

### Added
- **Comprehensive Test Suite** - 140+ tests covering all server modules
- **Performance Benchmarks** - Automated benchmarks for server and middleware
- **GitHub Actions CI/CD** - Automated testing, linting, and releases
- **Database Tests** - Full test coverage for MongoDB, PostgreSQL, MySQL adapters
- **API Router Tests** - Tests for file-based routing system
- **CONTRIBUTING.md** - Contribution guidelines for open source
- **CHANGELOG.md** - Version history tracking
- **CODE_OF_CONDUCT.md** - Community standards
- Professional README with badges, examples, and documentation

### Changed
- **Package.json** - Updated metadata for npm publishing
  - Added `engines` (Node >= 18)
  - Added `repository`, `bugs`, `homepage` URLs
  - Added `funding` configuration
  - Added `sideEffects: false` for tree-shaking
  - Expanded `keywords` for discoverability
- **Jest Configuration** - Per-file coverage thresholds
- **Coverage Thresholds** - Realistic targets based on module type

### Fixed
- TypeScript errors in benchmark files
- Mock implementations in test files
- ServerConfig type definitions
- Flaky benchmark timing thresholds

### Improved
- Code coverage from ~40% to 56.66%
- Function coverage to 62.12%
- Test suite from 88 to 140 tests

---

## [1.0.76] - Previous Release

### Features
- Core JSX rendering engine
- Server-side rendering (SSR)
- WebAssembly (Go WASM) integration
- Express-based server with middleware
- File-based API routing
- JWT authentication
- Password hashing with bcrypt
- Database adapters (MongoDB, PostgreSQL, MySQL)
- Rate limiting middleware
- Request logging
- Error handling
- CLI with project scaffolding
- Multiple project templates

---

## [1.0.0] - Initial Release

### Features
- Basic JSX support
- useState, useEffect hooks
- Server module
- WASM loader for browser
