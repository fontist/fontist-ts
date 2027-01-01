/**
 * The vendored fontist-rs kernel: the Rust decision core (weights, manifest
 * locate, install planning, CSS faces, format spec) compiled to wasm32 and
 * embedded in the package, the same way `src/engine/` vendors the fontisan
 * engine. The module is compiled asynchronously once per module graph and
 * its evaluation awaits the compilation (top-level await), so the exported
 * decision API stays synchronous in Node and in the browser — browsers
 * restrict synchronous `WebAssembly.Module` compilation of large modules to
 * workers.
 *
 * The C ABI is JSON in / JSON out: `fontist_kernel_alloc` reserves the
 * request buffer, `fontist_kernel_call(op, ptr, len)` returns 0 (response)
 * or 1 (error message) in the module-owned result buffer, read with
 * `fontist_kernel_result_ptr/len`. The bytes are checksum-verified against
 * the sha256 compiled into `./integrity.ts` before instantiation.
 */
import { KERNEL_REV, KERNEL_WASM_SHA256 } from './integrity.js';
import { sha256Hex } from './sha256.js';
import { KERNEL_WASM_BASE64_CHUNKS } from './wasmBytes.js';

export { KERNEL_REV, KERNEL_WASM_SHA256 };

/** ABI version implemented by `src/wasm.rs`. */
export const KERNEL_ABI_VERSION = 1;

/** Kernel operations, mirroring `wasm::op`. */
export const Op = {
  CANONICAL_FOR: 1,
  PURE_WEIGHT_NAME: 2,
  RESOLVE_WEIGHT: 3,
  DECLARED_WEIGHTS: 4,
  DECLARED_WEIGHT_FOR: 5,
  STYLE_LABEL: 6,
  WEIGHT_FOLDED_INTO_FAMILY: 7,
  SELECT_STATIC_DEFAULT_CUTS: 8,
  SELECT_LOCATED: 9,
  GROUP_LOCATED: 10,
  CUT_WEIGHT: 11,
  ENTRIES_FOR_FAMILY: 12,
  MANIFEST_SELECT: 13,
  MANIFEST_LOCATE: 14,
  WEIGHTS_FOR: 15,
  PLAN_INSTALL: 16,
  CSS_STYLE_WEIGHTS: 17,
  FACE_FOR: 18,
  CSS_FACES: 19,
  CSS_FACE_TOKEN: 20,
  PARSE_VARIABLE_AXES: 21,
  FORMAT_SPEC_BUILD: 22,
  FORMAT_SPEC_FROM_OPTIONS: 23,
  FORMAT_SPEC_NEEDS_TRANSCODE: 24,
  FORMAT_SPEC_INSTANCE_COORDINATES: 25,
  CANONICAL_WEIGHTS: 26,
  FORMULA_METADATA: 27,
} as const;

/** A kernel operation failed (the message is the Rust-side error). */
export class KernelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KernelError';
  }
}

/** The embedded kernel bytes do not match the checksum compiled into this package. */
export class KernelIntegrityError extends Error {
  constructor(
    readonly expected: string,
    readonly actual: string,
  ) {
    super(
      `fontist-kernel.wasm sha256 ${actual} != expected ${expected}; refusing to load a tampered or stale artifact`,
    );
    this.name = 'KernelIntegrityError';
  }
}

interface Exports {
  memory: WebAssembly.Memory;
  fontist_kernel_abi_version(): number;
  fontist_kernel_alloc(len: number): number;
  fontist_kernel_free(ptr: number, len: number): void;
  fontist_kernel_call(op: number, ptr: number, len: number): number;
  fontist_kernel_result_ptr(): number;
  fontist_kernel_result_len(): number;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Decode base64 without `atob`/`Buffer` so the same code runs in Node and browsers. */
export function decodeBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/=]/g, '');
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  const out = new Uint8Array((clean.length * 3) / 4 - padding);
  let outIndex = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charAt(i);
    if (ch === '=') break;
    const value = BASE64_ALPHABET.indexOf(ch);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[outIndex++] = (buffer >> bits) & 0xff;
    }
  }
  return out;
}

export class Kernel {
  readonly #exports: Exports;
  readonly #encoder = new TextEncoder();
  readonly #decoder = new TextDecoder();

  constructor(module: WebAssembly.Module) {
    const instance = new WebAssembly.Instance(module, {});
    const exports = instance.exports as unknown as Exports;
    const abi = exports.fontist_kernel_abi_version();
    if (abi !== KERNEL_ABI_VERSION) {
      throw new KernelError(
        `fontist kernel wasm ABI ${abi} != expected ${KERNEL_ABI_VERSION}`,
      );
    }
    this.#exports = exports;
  }

  get abiVersion(): number {
    return this.#exports.fontist_kernel_abi_version();
  }

  /** Run one kernel op with a JSON request and return the decoded JSON response. */
  call(op: number, request?: unknown): unknown {
    const ex = this.#exports;
    const requestText = request === undefined ? 'null' : JSON.stringify(request);
    const input = this.#encoder.encode(requestText);
    const len = input.length;
    const ptr = ex.fontist_kernel_alloc(len);
    if (ptr === 0) throw new KernelError('fontist kernel alloc failed');
    try {
      new Uint8Array(ex.memory.buffer, ptr, len).set(input);
      const status = ex.fontist_kernel_call(op, ptr, len);
      const outPtr = ex.fontist_kernel_result_ptr();
      const outLen = ex.fontist_kernel_result_len();
      const out = new Uint8Array(ex.memory.buffer, outPtr, outLen).slice();
      const text = this.#decoder.decode(out);
      if (status !== 0) throw new KernelError(text);
      return JSON.parse(text);
    } finally {
      ex.fontist_kernel_free(ptr, len);
    }
  }
}

/** The embedded wasm bytes (base64-decoded). */
export function embeddedKernelBytes(): Uint8Array {
  return decodeBase64(KERNEL_WASM_BASE64_CHUNKS.join(''));
}

/** Verify the sha256 and instantiate a kernel from raw wasm bytes. */
export async function kernelFromBytes(bytes: Uint8Array): Promise<Kernel> {
  const actual = sha256Hex(bytes);
  if (actual !== KERNEL_WASM_SHA256) {
    throw new KernelIntegrityError(KERNEL_WASM_SHA256, actual);
  }
  const module = await WebAssembly.compile(bytes as unknown as BufferSource);
  return new Kernel(module);
}

const shared: Kernel = await kernelFromBytes(embeddedKernelBytes());

/** The embedded kernel, compiled once per module graph. */
export function kernel(): Kernel {
  return shared;
}
