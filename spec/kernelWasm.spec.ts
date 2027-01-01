// The vendored fontist-rs kernel wasm (the shared decision core compiled to
// wasm32 and embedded in the package): provenance, checksum, synchronous
// load, and the Node/browser entries consuming the kernel-backed decisions.
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DeclaredWeights,
  FormatSpec,
  KERNEL_ABI_VERSION,
  KERNEL_REV,
  KERNEL_WASM_SHA256,
  KernelError,
  KernelIntegrityError,
  canonicalFor,
  cssFaces,
  groupLocated,
  pureWeightName,
  resolveWeight,
  selectLocated,
  styleLabel,
  type LocatedFontEntry,
} from '../src/browser.js';
import {
  Op,
  embeddedKernelBytes,
  kernel,
  kernelFromBytes,
} from '../src/kernel/kernel.js';
import { sha256Hex } from '../src/kernel/sha256.js';
import { FontStyle } from '../src/formula/models.js';
import * as nodeEntry from '../src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));

function sha256Node(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function entry(path: string, variableFont: boolean): LocatedFontEntry {
  return {
    path,
    fullName: 'Inter Regular',
    familyName: 'Inter',
    subfamily: 'Regular',
    preferredFamilyName: null,
    preferredSubfamilyName: null,
    format: 'ttf',
    variableFont,
    variableAxes: variableFont ? ['wght'] : [],
    collectionIndex: null,
  };
}

describe('vendored fontist-rs kernel wasm', () => {
  it('provenance, pin, embedded bytes and checksum agree', async () => {
    const built = JSON.parse(
      await fsp.readFile(path.join(root, 'vendor', 'FONTIST_KERNEL_BUILT_FROM.json'), 'utf8'),
    ) as { kernel_rev: string; abi_version: number; files: Record<string, string> };
    const vendorBytes = new Uint8Array(
      await fsp.readFile(path.join(root, 'vendor', 'fontist-kernel.wasm')),
    );
    expect(built.kernel_rev).toBe(KERNEL_REV);
    expect(built.abi_version).toBe(KERNEL_ABI_VERSION);
    expect(built.files['fontist-kernel.wasm']).toBe(KERNEL_WASM_SHA256);
    expect(sha256Node(vendorBytes)).toBe(KERNEL_WASM_SHA256);
    expect(Array.from(embeddedKernelBytes())).toEqual(Array.from(vendorBytes));
  });

  it('the synchronous sha256 matches node:crypto', () => {
    const samples = [
      new Uint8Array(),
      new TextEncoder().encode('abc'),
      new Uint8Array(1000).map((_, index) => (index * 31) & 0xff),
    ];
    for (const sample of samples) {
      expect(sha256Hex(sample)).toBe(sha256Node(sample));
    }
    expect(sha256Hex(embeddedKernelBytes())).toBe(KERNEL_WASM_SHA256);
  });

  it('loads at the kernel ABI and refuses tampered bytes', async () => {
    expect(kernel().abiVersion).toBe(KERNEL_ABI_VERSION);
    const bytes = embeddedKernelBytes();
    const fromBytes = await kernelFromBytes(bytes);
    expect(fromBytes.call(Op.CANONICAL_FOR, 'SemiBold Italic')).toBe(600);
    const tampered = bytes.slice();
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
    await expect(kernelFromBytes(tampered)).rejects.toBeInstanceOf(KernelIntegrityError);
  });

  it('reports kernel op failures as KernelError', () => {
    expect(() => kernel().call(9999)).toThrow(KernelError);
    expect(() =>
      kernel().call(Op.FORMAT_SPEC_INSTANCE_COORDINATES, 'wght'),
    ).toThrow(KernelError);
  });
});

describe('browser entry decisions backed by the kernel', () => {
  it('resolves weights through the shared kernel', () => {
    expect(canonicalFor('SemiBold Italic')).toBe(600);
    expect(canonicalFor('Book')).toBeNull();
    expect(pureWeightName('SemiBold Italic')).toBe(true);
    expect(pureWeightName('Condensed Light')).toBe(false);
    expect(resolveWeight('Bold', 400, 800)).toBe(400);
    expect(resolveWeight('Bold', null, 800)).toBe(800);

    const declared = new DeclaredWeights([
      ['Nacelle SemiBold', 'Regular', 600],
      ['Nacelle', 'Regular', 400],
    ]);
    expect(declared.entries).toEqual([
      { familyName: 'nacelle semibold', styleType: 'regular', weight: 600 },
      { familyName: 'nacelle', styleType: 'regular', weight: 400 },
    ]);
    expect(declared.for('Nacelle', 'Regular')).toBe(400);
    expect(declared.for('Nacelle SemiBold', 'Regular')).toBe(600);
    expect(declared.for('Nacelle', 'Italic')).toBeNull();
  });

  it('selects and groups manifest cuts through the kernel', () => {
    const staticCut = entry('/a/Inter-Regular.ttf', false);
    const variableCut = entry('/b/Inter-VF.ttf', true);
    const entries = [staticCut, variableCut];

    const plain = selectLocated(entries, { allVariants: false, variableRequested: false }, () => 400);
    expect(plain).toEqual([staticCut]);
    const variable = selectLocated(entries, { allVariants: false, variableRequested: true }, () => 400);
    expect(variable).toEqual([variableCut]);
    const all = selectLocated(entries, { allVariants: true, variableRequested: false }, () => 400);
    expect(all).toEqual(entries);

    expect(styleLabel(entries[0]!)).toBe('Regular');
    expect(groupLocated(plain, () => 400)).toEqual([
      { label: 'Regular', weight: 400, entries: [staticCut] },
    ]);
  });

  it('builds CSS faces through the kernel', () => {
    const faces = cssFaces([
      new FontStyle({ family_name: 'F', type: 'Bold', font: 'b.ttf' }),
      new FontStyle({ family_name: 'F', type: 'Regular', font: 'r.ttf' }),
      new FontStyle({ family_name: 'F', type: 'Display', font: 'd.ttf' }),
    ]);
    expect(faces.map((face) => [face.weight, face.italic, face.style.font])).toEqual([
      [400, false, 'r.ttf'],
      [700, false, 'b.ttf'],
    ]);
  });

  it('evaluates the format spec contract through the kernel', () => {
    const spec = FormatSpec.fromOptions({
      static: true,
      preferVariable: true,
      weights: '400,600',
    });
    expect(spec.staticRequested()).toBe(true);
    expect(spec.variableRequested()).toBe(false);
    expect(spec.weights).toEqual([400, 600]);

    const variable = new FormatSpec({ variableAxes: ['wght'], instance: 'wght=300' });
    expect(variable.variableRequested()).toBe(true);
    expect(variable.hasConstraints()).toBe(true);
    expect(variable.instanceCoordinates()).toEqual({ wght: 300 });
    expect(variable.needsTranscode(['ttf'])).toBe(false);
    expect(new FormatSpec({ format: 'woff2' }).needsTranscode(['ttf'])).toBe(true);
    expect(() => new FormatSpec({ instance: 'wght' }).instanceCoordinates()).toThrow(
      "Invalid instance 'wght'. Use e.g. wght=300,wdth=90",
    );
  });

  it('the Node entry exports the same kernel provenance and decisions', () => {
    expect(nodeEntry.KERNEL_REV).toBe(KERNEL_REV);
    expect(nodeEntry.KERNEL_WASM_SHA256).toBe(KERNEL_WASM_SHA256);
    const spec = new nodeEntry.FormatSpec({ variable: true, weights: [400] });
    expect(spec.variableRequested()).toBe(true);
    expect(spec.weights).toEqual([400]);
  });
});
