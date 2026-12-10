/**
 * Browser-specific exports for Baraqex
 * This file is used when building for the browser
 */

// Re-export everything from core for browser usage (standalone, no external dependencies)
export * from './core/index.js';
import { escapeHtml } from './core/utils.js';

// Export WASM functionality (browser-only functions)
export { loadGoWasm, callWasmFunction, isWasmReady, getWasmFunctions, useGoWasm } from './wasm.js';
export type { GoWasmOptions, GoWasmInstance } from './wasm.js';

// Export safe utilities that work in browser
export const safeJsonParse = (json: string, fallback: any) => {
  try {
    return JSON.parse(json);
  } catch {
    return fallback;
  }
};

export const generateToken = (length: number = 32) => {
  const array = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(array);
  } else {
    for (let i = 0; i < array.length; i++) {
      array[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
};

// Browser-safe template utilities
export const generateDocument = (content: string, options: any = {}) => 
  `<!DOCTYPE html><html><head><title>${escapeHtml(String(options.title || 'App'))}</title></head><body>${content}</body></html>`;

export const generateErrorPage = (code: number, message: string) => 
  `<div>Error ${code}: ${message}</div>`;

export const generateLoadingPage = (message: string = 'Loading...') => 
  `<div>${message}</div>`;

// ---------------------------------------------------------------------------
// Server-only APIs
//
// The browser bundle keeps the same export names as the main entry so that
// isomorphic code imports cleanly, but calling (or constructing) any of these
// fails with an explanation instead of "null is not a function".
// ---------------------------------------------------------------------------

function serverOnly(name: string): any {
  const fail = function (): never {
    throw new Error(
      `[baraqex] ${name} is server-only and cannot be used in the browser. ` +
        `Import it from 'baraqex/server' in Node.js code.`
    );
  };
  Object.defineProperty(fail, 'name', { value: name });
  return fail;
}

export const createServer = serverOnly('createServer');
export const createDevServer = serverOnly('createDevServer');
export const createProductionServer = serverOnly('createProductionServer');
export const BaraqexServer = serverOnly('BaraqexServer');
export const Database = serverOnly('Database');
export const AuthService = serverOnly('AuthService');
export const ApiRouter = serverOnly('ApiRouter');
export const requestLogger = serverOnly('requestLogger');
export const errorHandler = serverOnly('errorHandler');
export const notFoundHandler = serverOnly('notFoundHandler');
export const rateLimit = serverOnly('rateLimit');
export const initNodeWasm = serverOnly('initNodeWasm');
export const loadGoWasmFromFile = serverOnly('loadGoWasmFromFile');
export const hashString = serverOnly('hashString');
export const getPagination = serverOnly('getPagination');
export const sendSuccess = serverOnly('sendSuccess');
export const sendError = serverOnly('sendError');
export const validateFields = serverOnly('validateFields');
export const validateFileUpload = serverOnly('validateFileUpload');
export const getEnvironmentInfo = serverOnly('getEnvironmentInfo');
export const isDirectoryEmpty = serverOnly('isDirectoryEmpty');
export const ensureDirectory = serverOnly('ensureDirectory');
export const writeJsonFile = serverOnly('writeJsonFile');
export const readJsonFile = serverOnly('readJsonFile');
export const baraqexRenderToString = serverOnly('baraqexRenderToString');
export const renderComponent = serverOnly('renderComponent');

