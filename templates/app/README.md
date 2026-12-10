# Baraqex app

A task manager built with [Baraqex](https://github.com/mohamedx2/baraqex). It shows every part of the framework working together:

| Feature | Where |
| --- | --- |
| Server-side rendering with live data (`getServerSideProps`) | `src/pages/index.tsx`, `src/pages/tasks/[id].tsx` |
| Hydration and client interactivity (`useState`, events, `fetch`) | `src/pages/index.tsx` |
| REST API routes with validation | `src/api/tasks/index.ts`, `src/api/tasks/[id].ts` |
| Dynamic routes and a custom 404 | `src/pages/tasks/[id].tsx`, `src/pages/404.tsx` |
| Static generation (`getStaticPaths` / `getStaticProps`) | `src/pages/blog/[slug].tsx`, `src/pages/about.tsx` |
| Context (`createContext` / `Provider` / `useContext`) | `src/components/Theme.ts`, `src/components/Layout.tsx` |
| Production Docker image with a health check | `Dockerfile`, `docker-compose.yml` |
| End-to-end tests against the production server | `test/app.test.mjs` |

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000, rebuilds and restarts on change
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server; rebuilds pages, API routes and the client bundle on save |
| `npm run build` | Production build into `.baraqex/` |
| `npm start` | Production server (SSR + API + static files). Set `PORT` to change the port |
| `npm run export` | Static HTML for every page that doesn't need a server, written to `out/` |
| `npm test` | Builds the app, starts the production server and tests pages, API and export over HTTP |
| `npm run typecheck` | TypeScript check |
| `npm run docker:build` | Builds the Docker image |
| `npm run docker:run` | Runs the image on port 3000 |

## Project layout

```
src/
  pages/        one file per route: index.tsx → /, tasks/[id].tsx → /tasks/:id
  api/          API routes: export get/post/patch/delete(req, res)
  components/   shared components
  lib/          shared code used by pages and API routes
public/         static files served at /
baraqex.config.js
```

### Pages

```tsx
export async function getServerSideProps({ params, query }) {
  return { props: { ... } };                // or { notFound: true } / { redirect: { destination } }
}

export default function Page(props) { return <h1>...</h1>; }
Page.title = 'Shown in <title>';
```

- `getServerSideProps` runs on every request. Pages that use it are skipped by `npm run export`.
- `getStaticProps`, plus `getStaticPaths` for dynamic routes, run at export time (and per request under `npm start`).
- Async page components are rendered on the server only. Their HTML isn't hydrated.

### API routes

```ts
// src/api/tasks/[id].ts  →  /api/tasks/:id
export function get(req, res) { res.json({ id: req.params.id }); }
```

## Deploying

### Docker

```bash
docker build -t baraqex-app .
docker run -p 3000:3000 baraqex-app
# or
docker compose up --build
```

The image is multi-stage. It runs as the non-root `node` user, contains only production dependencies and the build output, and exposes a health check at `/healthz`. You can regenerate the Docker files with `npx baraqex docker --force`.

### Any Node host

```bash
npm ci && npm run build && npm start
```

### Static hosting

```bash
npm run export     # upload ./out to any static host
```
