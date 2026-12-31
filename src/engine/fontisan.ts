import { type Engine, Op, UnsupportedError, unpackRows } from './wasm.js';

export interface ReadOptions {
  /** Metadata-only read (else full). */
  metadata?: boolean;
  /** Lazy table loading (else eager). */
  lazy?: boolean;
}

export type ConvertTarget = 'ttf' | 'otf' | 'woff' | 'woff2';
const TARGETS: Record<ConvertTarget, number> = { ttf: 0, otf: 1, woff: 2, woff2: 3 };

const utf8 = new TextEncoder();

function u32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, false);
  return b;
}

function i32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setInt32(0, n | 0, false);
  return b;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The wasm face of the fontisan engine (ABI 2). */
export class Fontisan {
  constructor(private readonly engine: Engine) {}

  get abiVersion(): number {
    return this.engine.abiVersion;
  }

  /** One document per face (the facade's canonical read document). */
  read(font: Uint8Array, options: ReadOptions = {}): unknown[] {
    const flags = (options.metadata ? 1 : 0) | (options.lazy ? 2 : 0);
    return unpackRows(this.engine.call(Op.READ, flags, font));
  }

  /** Convert to another container/outline format. woff2 output needs
   * `timestamp` here: wasm has no clock. */
  convert(font: Uint8Array, target: ConvertTarget, timestamp = 0n): Uint8Array {
    const prefix = new Uint8Array(16);
    const view = new DataView(prefix.buffer);
    view.setUint32(0, TARGETS[target], false);
    view.setBigInt64(8, timestamp, false);
    return this.engine.call(Op.CONVERT, 0, concat(prefix, font));
  }

  /** Static instance of a gvar variable font at `coordinates` (axis tag →
   * user value); axes left out take their fvar default. Returns the static
   * sfnt bytes, exactly as the Ruby gem's `Variable::Instancer#instance`. */
  instance(font: Uint8Array, coordinates: Record<string, number>): Uint8Array {
    const entries = Object.entries(coordinates);
    if (entries.length === 0) throw new Error('No axis values given');
    const parts: Uint8Array[] = [u32(entries.length)];
    for (const [tag, value] of entries) {
      if (!/^[A-Za-z0-9 ]{4}$/.test(tag)) {
        throw new Error(`Invalid axis tag '${tag}'`);
      }
      const tagBytes = new Uint8Array(4);
      for (let i = 0; i < 4; i++) tagBytes[i] = tag.charCodeAt(i);
      parts.push(tagBytes, i32(Math.round(value * 65536)));
    }
    parts.push(font);
    return this.engine.call(Op.INSTANCE, 0, concat(...parts));
  }

  /** Needs a file system: not available on wasm. */
  scan(): never {
    throw new UnsupportedError('scan needs a file system; the wasm face serves bytes only');
  }

  /** Needs a file system: not available on wasm. */
  auditDir(): never {
    throw new UnsupportedError('auditDir needs a file system; the wasm face serves bytes only');
  }
}

export { utf8 };
