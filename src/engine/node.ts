import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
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
  /** Override the artifact location (still checksum-verified). Defaults to the vendored file. */
  wasmPath?: string | URL;
  /** Pass the artifact bytes directly (still checksum-verified). */
  wasmBytes?: Uint8Array;
}

/** Load the vendored wasm, verify its sha256, and return the engine. Writes nothing to disk. */
export async function loadFontisan(options: LoadOptions = {}): Promise<Fontisan> {
  const bytes =
    options.wasmBytes ??
    (await readFile(options.wasmPath ?? new URL('../../vendor/fontisan.wasm', import.meta.url)));
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== WASM_SHA256) throw new IntegrityError(WASM_SHA256, actual);
  return new Fontisan(new Engine(await WebAssembly.compile(bytes as unknown as BufferSource)));
}

let shared: Promise<Fontisan> | null = null;

/** Process-wide lazily-loaded engine (the wasm compiles once per process). */
export function sharedFontisan(): Promise<Fontisan> {
  return (shared ??= loadFontisan());
}
