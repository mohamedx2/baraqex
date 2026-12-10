<div align="center">

<img src="https://raw.githubusercontent.com/mohamedx2/baraqex/main/assets/logo.svg" alt="Baraqex Logo" width="180" height="180">

# Baraqex

### ⚡ The Full-Stack Framework with WASM Superpowers

Build universal web applications with React-like syntax and Go-powered performance.

[![npm version](https://img.shields.io/npm/v/baraqex?color=blue&label=npm)](https://www.npmjs.com/package/baraqex)
[![npm downloads](https://img.shields.io/npm/dm/baraqex?color=blue)](https://www.npmjs.com/package/baraqex)
[![GitHub stars](https://img.shields.io/github/stars/mohamedx2/baraqex?style=social)](https://github.com/mohamedx2/baraqex)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue?logo=typescript)](https://www.typescriptlang.org/)
[![Docs](https://img.shields.io/badge/Docs-baraqex.tech-blue)](https://www.baraqex.tech)

[Get Started](#-quick-start) · [Documentation](https://www.baraqex.tech/docs) · [Examples](#-examples) · [Contributing](#-contributing)

</div>

---

## Why Baraqex?

| Feature | Baraqex | Others |
|---------|---------|--------|
| 🚀 **WASM Integration** | Native Go/WASM support | Manual setup required |
| 🔄 **Universal Rendering** | SSR + CSR + Static | Framework-specific |
| ⚡ **Zero Config** | Works out of the box | Complex configuration |
| 🎯 **Full-Stack** | Frontend + Backend + API | Separate tools needed |
| 📦 **Tiny Bundle** | < 15KB gzipped | Often 50KB+ |

---

## ✨ Features

- **🔥 WebAssembly First** - Run Go code in the browser at near-native speed
- **⚛️ React-like Syntax** - Familiar JSX with hooks (`useState`, `useEffect`, etc.)
- **🌐 Universal Rendering** - SSR, CSR, and Static Generation
- **🛣️ File-based Routing** - Automatic API routes from your file structure
- **🔐 Built-in Auth** - JWT authentication with password hashing
- **🗄️ Database Adapters** - MongoDB, PostgreSQL, MySQL out of the box
- **📡 Real-time** - WebSocket support for live updates
- **🎨 TypeScript** - Full type safety and IntelliSense
- **🧪 Tested** - 140+ tests with 56% coverage

> **Built on [frontend-hamroun](https://www.npmjs.com/package/frontend-hamroun)** - The lightweight React-like core (~8KB gzipped)

---

## 🚀 Quick Start

### Create a New Project

```bash
npx baraqex create my-app -y --install
cd my-app
npm run dev
```

`-y` uses the recommended `app` template (SSR pages, API routes, tests, Docker); leave it out to pick a template.

### Or Install Manually

```bash
npm install baraqex
```

### Configure JSX

Use the automatic runtime in `tsconfig.json` (or the equivalent esbuild/Vite/Babel option):

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "baraqex"
  }
}
```

### Entry Points

| Import | Contents |
| --- | --- |
| `baraqex` | Everything universal: components, hooks, renderer, SSR, router, store, forms |
| `baraqex/hooks` · `/router` · `/store` · `/forms` | Focused subsets (same runtime as `baraqex`) |
| `baraqex/jsx-runtime` · `/jsx-dev-runtime` | Automatic JSX runtime |
| `baraqex/wasm` | Browser Go/WASM loader |
| `baraqex/server` | Express-based server, SSR, API routing |
| `baraqex/server/database` · `/auth` · `/middleware` · `/api-router` · `/wasm` | Individual server modules |

ESM and CommonJS (`require('baraqex')`) are both supported.

### App Commands

Put pages in `src/pages`, API routes in `src/api` and static files in `public/`, then:

| Command | What it does |
| --- | --- |
| `baraqex dev` | Development server; rebuilds and restarts on change |
| `baraqex build` | Production build into `.baraqex/` (server modules + hydration bundle) |
| `baraqex start` | Production server: SSR, API routes, static files, `/healthz` (`PORT` or `--port`) |
| `baraqex export` | Static site (SSG) into `out/` |
| `baraqex docker` | Writes a multi-stage `Dockerfile`, `.dockerignore` and `docker-compose.yml` |

Generators and tools:

| Command | What it does |
| --- | --- |
| `baraqex add:page <name>` | Page in `src/pages` (`about`, `blog/[slug]`, `docs/[...path]`); `--ssr` or `--static` add data functions |
| `baraqex add:api <name>` | API route in `src/api` with `-m get,post,put,patch,delete` handlers |
| `baraqex add:component <Name>` | Component in `src/components` (`--effect`, `--no-state`) |
| `baraqex add:wasm [name]` | Go WebAssembly module with build scripts |
| `baraqex routes` | Lists pages (SSR or static) and API routes with their methods |
| `baraqex doctor` | Checks the project (deps, config, routes, build freshness, port); exits 1 on problems |
| `baraqex analyze` | Client bundle sizes (raw and gzip) measured from the last build |
| `baraqex bench` | Measures `renderToString`/`renderToStream` speed on your machine |
| `baraqex info` | Node, npm, OS, Go, Docker and baraqex versions |

`routes`, `analyze`, `bench` and `info` accept `--json`.

Optional `baraqex.config.js`: `{ port, title, lang, styles, srcDir, outDir, exportDir }`.

### Pages, SSR and SSG

```tsx
// src/pages/posts/[slug].tsx  →  /posts/:slug
export async function getStaticPaths() {            // SSG: which pages to export
  return { paths: [{ params: { slug: 'hello' } }] };
}
export async function getStaticProps({ params }) {  // SSG and SSR
  return { props: { slug: params.slug } };          // or { notFound: true } / { redirect: { destination } }
}
export default function Post({ slug }) {
  return <h1>{slug}</h1>;
}
Post.title = 'My post';
```

Use `getServerSideProps(ctx)` instead for data that must be fresh on every request (`ctx` has `params`, `query`, `req`, `res`). Those pages are served by `baraqex start` and skipped by `baraqex export`. A `src/pages/404.tsx` page replaces the default not-found page.

Programmatic SSG: `import { generateStaticSite } from 'baraqex/server'`.

---

## 📖 Basic Usage

### Create a Component

```jsx
import { jsx, useState } from 'baraqex';

function Counter() {
  const [count, setCount] = useState(0);
  
  return (
    <div>
      <h1>Count: {count}</h1>
      <button onClick={() => setCount(count + 1)}>
        Increment
      </button>
    </div>
  );
}
```

### Create an API Route

```javascript
// api/users.js - automatically becomes /api/users
export async function get(req, res) {
  const users = await db.query('SELECT * FROM users');
  res.json(users);
}

export async function post(req, res) {
  const user = await db.insert('users', req.body);
  res.status(201).json(user);
}
```

### Use WebAssembly

```jsx
import { loadGoWasm, callWasmFunction } from 'baraqex';

// Load your Go WASM module
await loadGoWasm('/math.wasm');

// Call Go functions from JavaScript
const result = callWasmFunction('fibonacci', 1000000);
console.log(result); // Computed in milliseconds!
```

### Start a Server

```javascript
import { Server } from 'baraqex/server';

const server = new Server({
  port: 3000,
  apiDir: './api',
  pagesDir: './pages',
  db: {
    type: 'postgres',
    url: process.env.DATABASE_URL
  },
  auth: {
    secret: process.env.JWT_SECRET
  }
});

await server.start();
// 🚀 Server running at http://localhost:3000
```

---

## 📚 Documentation

### Core Concepts

| Topic | Description |
|-------|-------------|
| [Components](docs/components.md) | Creating and composing components |
| [Hooks](docs/hooks.md) | useState, useEffect, useContext, and more |
| [Routing](docs/routing.md) | File-based and programmatic routing |
| [Server](docs/server.md) | Express-based server with middleware |
| [Database](docs/database.md) | MongoDB, PostgreSQL, MySQL adapters |
| [Authentication](docs/auth.md) | JWT tokens and password hashing |
| [WebAssembly](docs/wasm.md) | Go WASM integration guide |
| [SSR](docs/ssr.md) | Server-side rendering |

### API Reference

```typescript
// Browser APIs
import {
  jsx,
  Fragment,
  render,
  useState,
  useEffect,
  useContext,
  useRef,
  useMemo,
  useCallback,
  loadGoWasm,
  callWasmFunction,
  getWasmExports
} from 'baraqex';

// Server APIs
import {
  Server,
  Database,
  AuthService,
  ApiRouter,
  rateLimit,
  requestLogger,
  errorHandler
} from 'baraqex/server';
```

---

## 🎯 Examples

### Todo App with WASM

```jsx
import { jsx, useState, loadGoWasm, callWasmFunction } from 'baraqex';

function TodoApp() {
  const [todos, setTodos] = useState([]);
  const [input, setInput] = useState('');

  const addTodo = () => {
    // Use WASM for validation/processing
    const validated = callWasmFunction('validateTodo', input);
    if (validated) {
      setTodos([...todos, { id: Date.now(), text: input }]);
      setInput('');
    }
  };

  return (
    <div className="todo-app">
      <h1>📝 WASM Todo</h1>
      <input 
        value={input} 
        onChange={(e) => setInput(e.target.value)}
        placeholder="Add a todo..."
      />
      <button onClick={addTodo}>Add</button>
      <ul>
        {todos.map(todo => (
          <li key={todo.id}>{todo.text}</li>
        ))}
      </ul>
    </div>
  );
}
```

### Full-Stack API

```javascript
// server.js
import { Server } from 'baraqex/server';

const server = new Server({
  port: 3000,
  db: { type: 'mongodb', url: 'mongodb://localhost:27017/myapp' },
  auth: { secret: 'your-secret-key' }
});

// Custom middleware
server.use((req, res, next) => {
  console.log(`${req.method} ${req.url}`);
  next();
});

await server.start();
```

```javascript
// api/posts/[id].js - Dynamic routes
export async function get(req, res, { db }) {
  const post = await db.query(`SELECT * FROM posts WHERE id = $1`, [req.params.id]);
  res.json(post);
}
```

---

## 🏗️ Project Structure

```
my-app/
├── api/                 # API routes (file-based)
│   ├── users.js        # → /api/users
│   └── posts/
│       ├── index.js    # → /api/posts
│       └── [id].js     # → /api/posts/:id
├── pages/               # Page components
│   ├── index.jsx       # → /
│   └── about.jsx       # → /about
├── public/              # Static assets
├── src/
│   ├── components/     # Reusable components
│   └── wasm/           # Go WASM source files
├── package.json
└── baraqex.config.js   # Optional configuration
```

---

## ⚡ Performance

Measure on your own machine and project instead of trusting a table:

```bash
npx baraqex bench            # SSR timings for a 1000-component tree
npx baraqex build && npx baraqex analyze   # real client bundle sizes
```

`renderToStream` sends the first HTML chunk before the rest of the page is rendered.

---

## 🧪 Testing

```bash
# Run all tests
npm test

# Run with coverage
npm run test:coverage

# Run specific tests
npm run test:unit
npm run test:integration

# Run benchmarks
npm run test:benchmarks
```

---

## 🤝 Contributing

We love contributions! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

```bash
# Clone the repo
git clone https://github.com/mohamedx2/baraqex.git
cd baraqex

# Install dependencies
npm install

# Run tests
npm test

# Start development
npm run dev
```

---

## 📦 Templates

`baraqex create` lists the templates shipped with the CLI. `app` is the default and is kept
in sync with the current version; older templates are marked as legacy in the list.

```bash
npx baraqex create my-app --template app
```

---

## 🗺️ Roadmap

- [x] Core framework with JSX support
- [x] WebAssembly integration
- [x] Server-side rendering
- [x] Database adapters (MongoDB, PostgreSQL, MySQL)
- [x] Authentication system
- [x] CLI with project scaffolding
- [ ] Edge runtime support
- [ ] GraphQL integration
- [ ] React Server Components
- [ ] Incremental Static Regeneration
- [ ] Built-in caching layer

---

## 📄 License

MIT © [Mohamed X](https://github.com/mohamedx2)

---

<div align="center">

**[⬆ Back to Top](#baraqex)**

Made with ❤️ by the Baraqex team

**One Culture, One Framework** | **ثقافة واحدة، إطار عمل واحد**

[Website](https://www.baraqex.tech) · [Docs](https://www.baraqex.tech/docs) · [GitHub](https://github.com/mohamedx2/baraqex) · [npm](https://www.npmjs.com/package/baraqex) · [Arabic Community](https://www.baraqex.tech/arabic)

</div>
