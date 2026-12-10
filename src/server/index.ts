import path from 'path';
import http from 'http';
import fs from 'fs';
import { renderToString } from '../core/server-renderer.js';
import { Database } from './database.js';
import { AuthService } from './auth.js';
import { ApiRouter } from './api-router.js';
import { requestLogger, errorHandler, notFoundHandler, rateLimit } from './middleware.js';

// Import the utility functions
import * as utils from './utils.js';
import * as templates from './templates.js';
import { initNodeWasm, loadGoWasmFromFile } from './wasm.js';
import { jsx } from '../core/jsx-runtime.js';
import { listPages, matchPage, renderPage as renderPageFile, type PageRoute } from './pages.js';
import type { DocumentOptions } from './templates.js';

export interface ServerConfig {
  port?: number;
  apiDir?: string;
  pagesDir?: string;
  staticDir?: string;
  enableCors?: boolean;
  corsOptions?: any;
  db?: {
    url: string;
    type: 'mongodb' | 'mysql' | 'postgres';
  };
  auth?: {
    secret: string;
    expiresIn?: string | number;
  };
  /**
   * Re-import page modules on every request so edits show up without a
   * restart. Defaults to true unless NODE_ENV=production. Leaks memory, so
   * never enable it in production.
   */
  devReload?: boolean;
  /** Document options for SSR pages (scripts, styles, lang, ...). */
  document?: DocumentOptions;
}

export class Server {
  private app: any;
  private server: http.Server | null = null;
  private config: ServerConfig;
  private db: Database | null = null;
  private auth: AuthService | null = null;
  private initialized: boolean = false;

  constructor(config: ServerConfig = {}) {
    this.config = {
      port: 3000,
      apiDir: './api',
      pagesDir: './pages',
      staticDir: './public',
      enableCors: true,
      ...config
    };

    // Don't call initializeApp here - call it in start() instead
  }

  private async initializeApp() {
    if (this.initialized) return;

    try {
      // Dynamic import of express to handle missing dependency
      const express = await import('express');
      this.app = express.default();
      
      // Basic middleware
      this.app.use(express.default.json());
      this.app.use(express.default.urlencoded({ extended: true }));
      
      // CORS setup
      if (this.config.enableCors) {
        try {
          const cors = await import('cors');
          this.app.use(cors.default(this.config.corsOptions));
        } catch (error) {
          console.warn('CORS not available - install with: npm install cors @types/cors');
        }
      }
      
      // Setup database if configured
      if (this.config.db) {
        this.db = new Database(this.config.db);
      }
      
      // Setup auth if configured
      if (this.config.auth) {
        this.auth = new AuthService({
          secret: this.config.auth.secret,
          expiresIn: this.config.auth.expiresIn
        });
        this.app.use(this.auth.initialize());
      }
      
      // Liveness probe for containers and load balancers
      this.app.get('/healthz', (_req: any, res: any) => {
        res.json({ status: 'ok', uptime: process.uptime() });
      });

      // Static files - setup before other routes
      const staticPath = path.resolve(process.cwd(), this.config.staticDir!);
      if (fs.existsSync(staticPath)) {
        this.app.use(express.default.static(staticPath));
      }
      
      // Setup API routes
      await this.setupApiRoutes();
      
      // Setup page routes (for SSR)
      this.setupPageRoutes();
      
      // Add error handlers at the end
      this.app.use(notFoundHandler);
      this.app.use(errorHandler);
      
      this.initialized = true;
      
    } catch (error: any) {
      if (error.code === 'MODULE_NOT_FOUND' && error.message.includes('express')) {
        throw new Error('Express not installed. Run: npm install express @types/express');
      }
      throw error;
    }
  }

  private async setupApiRoutes() {
    const apiRouter = new ApiRouter(this.config.apiDir!, this.auth);
    
    // Initialize the router properly and wait for completion
    await apiRouter.initialize();
    
    // Double-check if router was created successfully
    if (!apiRouter.isInitialized() || !apiRouter.router) {
      console.warn('⚠️ API router not initialized properly - skipping API routes');
      return;
    }
    
    console.log('✅ Setting up API routes...');
    this.app.use('/api', requestLogger, apiRouter.router);
    
    // Add API documentation route
    this.app.get('/api-docs', (req: any, res: any) => {
      const apiDocs = this.generateApiDocs();
      res.json(apiDocs);
    });
  }

  private generateApiDocs() {
    // Generate documentation based on API routes
    const apiDir = path.resolve(process.cwd(), this.config.apiDir!);
    const docs = { endpoints: [] as any[] };
    
    if (fs.existsSync(apiDir)) {
      this.scanApiDirectory(apiDir, '', docs.endpoints);
    }
    
    return docs;
  }
  
  private scanApiDirectory(dirPath: string, routePrefix: string, endpoints: any[]) {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      
      if (entry.isDirectory()) {
        this.scanApiDirectory(fullPath, `${routePrefix}/${entry.name}`, endpoints);
      } else if (entry.name.endsWith('.js') || entry.name.endsWith('.ts')) {
        const routePath = this.getRoutePath(entry.name, routePrefix);
        endpoints.push({
          path: routePath,
          file: path.relative(process.cwd(), fullPath),
          methods: this.detectApiMethods(fullPath)
        });
      }
    }
  }
  
  private getRoutePath(filename: string, routePrefix: string): string {
    const baseName = path.basename(filename, path.extname(filename));
    
    if (baseName === 'index') {
      return routePrefix || '/';
    }
    
    const paramMatch = baseName.match(/^\[(.+)\]$/);
    if (paramMatch) {
      return `${routePrefix}/:${paramMatch[1]}`;
    }
    
    return `${routePrefix}/${baseName}`;
  }
  
  private detectApiMethods(filePath: string): string[] {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const methods = ['get', 'post', 'put', 'delete', 'patch', 'options'];
      return methods.filter(method => 
        new RegExp(`export (async )?function ${method}\\s*\\(`).test(content) ||
        new RegExp(`export const ${method}\\s*=`).test(content)
      );
    } catch (error) {
      return [];
    }
  }

  private pageRoutes: PageRoute[] | null = null;

  private getPageRoutes(): PageRoute[] {
    const pagesDir = path.resolve(process.cwd(), this.config.pagesDir!);
    if (this.isDevReload() || !this.pageRoutes) {
      this.pageRoutes = listPages(pagesDir);
    }
    return this.pageRoutes;
  }

  private isDevReload(): boolean {
    return this.config.devReload ?? process.env.NODE_ENV !== 'production';
  }

  private setupPageRoutes() {
    const pagesPath = path.resolve(process.cwd(), this.config.pagesDir!);
    if (!fs.existsSync(pagesPath)) {
      return;
    }

    this.app.get('*', async (req: any, res: any, next: any) => {
      // Unknown /api/* requests get the JSON 404 from notFoundHandler, not an HTML page
      if (req.path === '/api' || req.path.startsWith('/api/')) return next();
      try {
        const result = await this.renderPage(req.path, { query: req.query ?? {}, req, res });
        if (result.redirect) {
          res.redirect(result.statusCode, result.redirect);
          return;
        }
        res.status(result.statusCode).type('html').send(result.html);
      } catch (error) {
        next(error);
      }
    });
  }

  /**
   * Render the page for a URL path. Public so it can be used from custom
   * routes and tests.
   */
  public async renderPage(
    routePath: string,
    extra: { query?: Record<string, any>; req?: any; res?: any } = {}
  ): Promise<{ html: string; statusCode: number; redirect?: string }> {
    const pagesDir = path.resolve(process.cwd(), this.config.pagesDir!);
    const notFound = async () => {
      const custom = matchPage(this.getPageRoutes(), '/404');
      if (custom && custom.route.pattern === '/404') {
        const r = await renderPageFile(custom, { path: routePath, params: {}, query: {} }, {
          mode: 'ssr', pagesDir, fresh: this.isDevReload(), document: this.config.document,
        });
        if (r.kind === 'html') return { html: r.html, statusCode: 404 };
      }
      return { html: templates.generateErrorPage(404, 'Page not found'), statusCode: 404 };
    };

    const match = matchPage(this.getPageRoutes(), routePath);
    if (!match || match.route.pattern === '/404') return notFound();

    try {
      const result = await renderPageFile(
        match,
        { path: routePath, params: match.params, query: extra.query ?? {}, req: extra.req, res: extra.res },
        { mode: 'ssr', pagesDir, fresh: this.isDevReload(), document: this.config.document }
      );
      if (result.kind === 'notFound') return notFound();
      if (result.kind === 'redirect') {
        return { html: '', statusCode: result.statusCode, redirect: result.destination };
      }
      return { html: result.html, statusCode: result.statusCode };
    } catch (error) {
      console.error(`Error rendering page ${routePath}:`, error);
      return {
        html: templates.generateErrorPage(500, 'Error rendering page', error instanceof Error ? error : undefined),
        statusCode: 500,
      };
    }
  }

  public getExpressApp(): any {
    return this.app;
  }

  public getDatabase(): Database | null {
    return this.db;
  }

  public getAuth(): AuthService | null {
    return this.auth;
  }

  public async start(): Promise<void> {
    // Initialize the app first if not already done
    await this.initializeApp();
    
    return new Promise((resolve) => {
      this.server = this.app.listen(this.config.port, () => {
        console.log(`Server running at http://localhost:${this.config.port}`);
        resolve();
      });
    });
  }

  public stop(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.server) {
        return resolve();
      }
      
      this.server.close((err: any) => {
        if (err) return reject(err);
        this.server = null;
        resolve();
      });
    });
  }

  public restart(): Promise<void> {
    return this.stop().then(() => this.start());
  }
  
  public enableSSR(options: { hydratable?: boolean } = {}): void {
    if (!fs.existsSync(path.resolve(process.cwd(), this.config.pagesDir!))) {
      fs.mkdirSync(path.resolve(process.cwd(), this.config.pagesDir!), { recursive: true });
    }
    
    // Set up client-side JS for hydration if needed
    if (options.hydratable) {
      const staticDir = path.resolve(process.cwd(), this.config.staticDir!);
      if (!fs.existsSync(staticDir)) {
        fs.mkdirSync(staticDir, { recursive: true });
      }
      
      // Generate or copy client hydration script
      // This is a simplified example - would need more implementation
      const clientJsPath = path.join(staticDir, 'client.js');
      if (!fs.existsSync(clientJsPath)) {
        const clientJsContent = `
          // Auto-generated hydration script
          import { hydrate } from 'baraqex';

          // Find SSR content and hydrate it
          document.addEventListener('DOMContentLoaded', () => {
            const ssrRoots = document.querySelectorAll('[data-ssr-root]');
            ssrRoots.forEach(root => {
              const componentPath = root.getAttribute('data-component');
              if (componentPath) {
                import(componentPath).then(module => {
                  hydrate(module.default, root);
                });
              }
            });
          });
        `;
        fs.writeFileSync(clientJsPath, clientJsContent);
      }
    }
  }

  public registerPlugin(plugin: (server: Server) => void): void {
    plugin(this);
  }
  
  public addShutdownHandler(): void {
    // Handle graceful shutdown
    const gracefulShutdown = async () => {
      console.log('Received shutdown signal, closing server...');
      try {
        await this.stop();
        if (this.db) {
          await this.db.disconnect();
        }
        console.log('Server shut down gracefully');
        process.exit(0);
      } catch (error) {
        console.error('Error during shutdown:', error);
        process.exit(1);
      }
    };
    
    // Listen for termination signals
    process.on('SIGTERM', gracefulShutdown);
    process.on('SIGINT', gracefulShutdown);
  }
}

// Add server utility functions

/**
 * Creates and configures a new server instance
 */
export function createServer(config: ServerConfig = {}): Server {
  return new Server(config);
}

/**
 * Creates a new server with sensible defaults for development
 */
export function createDevServer(options: {
  port?: number;
  enableCors?: boolean;
} = {}): Server {
  return new Server({
    port: options.port || 3000,
    enableCors: options.enableCors !== false,
    apiDir: './src/api',
    pagesDir: './src/pages',
    staticDir: './public'
  });
}

/**
 * Creates a production-ready server with optimized settings
 */
export function createProductionServer(config: ServerConfig): Server {
  const server = new Server({
    ...config,
    // Fix the PORT parsing
    port: config.port || (process.env.PORT ? parseInt(process.env.PORT) : 8080)
  });
  
  // Add shutdown handler for production environments
  server.addShutdownHandler();
  
  return server;
}

// Export additional utility functions
export function getRequestIp(req: any): string {
  return req.ip || 
    (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() || 
    req.socket.remoteAddress || 
    '';
}

export function parseCookies(req: any): Record<string, string> {
  const cookies: Record<string, string> = {};
  const cookieHeader = req.headers.cookie;
  
  if (cookieHeader) {
    cookieHeader.split(';').forEach((cookie: string) => {
      const [name, value] = cookie.split('=').map(c => c.trim());
      cookies[name] = value;
    });
  }
  
  return cookies;
}

/**
 * Render a component to an HTML string (synchronous). The component is
 * rendered through the renderer — not called directly — so hooks work.
 */
export const renderComponent = (Component: any, props: any = {}) => {
  try {
    const html = renderToString(jsx(Component, props));
    return {
      html: typeof html === 'string' ? html : String(html),
      success: true
    };
  } catch (error) {
    console.error('Error rendering component:', error);
    return {
      html: `<div class="error">Error rendering component</div>`,
      success: false,
      error
    };
  }
};

// Static site generation and file-based pages
export { generateStaticSite } from './ssg.js';
export type { StaticSiteOptions, StaticSiteResult } from './ssg.js';
export { listPages, matchPage, renderPage, buildPath } from './pages.js';
export type { PageRoute, PageMatch, PageContext, PageResult } from './pages.js';

// Export WASM utilities for server-side usage
export { initNodeWasm, loadGoWasmFromFile } from './wasm.js';

// Import and export server utilities
export * from './utils.js';
export * from './templates.js';

// Export the Database and AuthService classes
export { Database } from './database.js';
export { AuthService } from './auth.js';
export { ApiRouter } from './api-router.js';
export { 
  requestLogger, 
  errorHandler, 
  notFoundHandler, 
  rateLimit 
} from './middleware.js';

// Export renderToString for convenient SSR
export { renderToString };

// Ensure the default export includes all required functions
export default {
  Server,
  createServer,
  createDevServer,
  createProductionServer,
  rateLimit,
  requestLogger,
  errorHandler,
  notFoundHandler,
  loadGoWasmFromFile,
  // Template utilities
  templates,
  // Server utilities
  utils,
  // Additional exports
  renderComponent,
  renderToString,
  getRequestIp,
  parseCookies,
  Database,
  AuthService,
  ApiRouter
};

