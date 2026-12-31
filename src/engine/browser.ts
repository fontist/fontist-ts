import { Fontisan } from './fontisan.js';
import { WASM_SHA256 } from './integrity.js';
import { Engine } from './wasm.js';

export { Fontisan } from './fontisan.js';
export type { ConvertTarget, ReadOptions } from './fontisan.js';
export { EngineTrapError, FontisanError, UnsupportedError } from './wasm.js';
export type { ErrorCause } from './wasm.js';
export { ENGINE_REV, WASM_SHA256 } from './integrity.js';

/** The vendored wasm artifact does not match the checksum compiled into this package. */
export class IntegrityError extends Error {
  constructor(readonly expected: string, readonly actual: string) {
    super(`fontisan.wasm sha256 ${actual} != expected ${WASM_SHA256}; refusing to load a tampered or stale artifact`);
    this.name = 'IntegrityError';
  }
}

export interface LoadOptions {
  /** Override the artifact URL (still checksum-verified). Defaults to the vendored file. */
  url?: string | URL;
  /** Pass the artifact bytes directly (still checksum-verified). */
  wasmBytes?: Uint8Array;
  /** Injectable fetch implementation (tests). */
  fetch?: typeof fetch;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** Load the vendored wasm in a browser: fetch it (or take the bytes), verify
 * its sha256, and return the engine. */
export async function loadFontisan(options: LoadOptions = {}): Promise<Fontisan> {
  let bytes: Uint8Array;
  if (options.wasmBytes) {
    bytes = options.wasmBytes;
  } else {
    const fetcher = options.fetch ?? fetch;
    const url = options.url ?? new URL('../../vendor/fontisan.wasm', import.meta.url);
    const response = await fetcher(url);
    if (!response.ok) {
      throw new Error(`fontisan.wasm could not be fetched: HTTP ${response.status}`);
    }
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  const actual = await sha256Hex(bytes);
  if (actual !== WASM_SHA256) throw new IntegrityError(WASM_SHA256, actual);
  return new Fontisan(new Engine(await WebAssembly.compile(bytes as unknown as BufferSource)));
}

let shared: Promise<Fontisan> | null = null;

/** Lazily-loaded engine (the wasm compiles once per page). */
export function sharedFontisan(): Promise<Fontisan> {
  return (shared ??= loadFontisan());
}
