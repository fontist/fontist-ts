// The browser entry of the package: pure format/weights/manifest selection
// plus the vendored fontisan wasm engine (fontisan-ts wasm32 vendor pattern).
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ENGINE_REV,
  FormatSpec,
  IntegrityError,
  WASM_SHA256,
  canonicalFor,
  cssFaces,
  groupLocated,
  loadFontisan,
  selectLocated,
  styleLabel,
  type LocatedFontEntry,
} from '../src/browser.js';
import { FontStyle } from '../src/formula/models.js';
import { SfntFont } from '../src/fonts/sfnt/sfntFont.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const examplesDir = path.join(root, 'fontist', 'spec', 'examples', 'fonts');

async function wasmBytes(): Promise<Uint8Array> {
  return new Uint8Array(await fsp.readFile(path.join(root, 'vendor', 'fontisan.wasm')));
}

describe('vendored fontisan wasm', () => {
  it('provenance, pin and compiled checksum agree', async () => {
    const built = JSON.parse(
      await fsp.readFile(path.join(root, 'vendor', 'BUILT_FROM.json'), 'utf8'),
    ) as { engine_rev: string; files: Record<string, string> };
    expect(built.engine_rev).toBe(ENGINE_REV);
    expect(built.files['fontisan.wasm']).toBe(WASM_SHA256);
  });

  it('loads at ABI 2 from bytes and from an injected fetch', async () => {
    const engine = await loadFontisan({ wasmBytes: await wasmBytes() });
    expect(engine.abiVersion).toBe(2);
    const fetched = await loadFontisan({
      url: 'https://example.invalid/fontisan.wasm',
      fetch: (async () => new Response((await wasmBytes()) as unknown as BodyInit)) as typeof fetch,
    });
    expect(fetched.abiVersion).toBe(2);
  });

  it('a tampered artifact fails loudly', async () => {
    const bytes = await wasmBytes();
    const last = bytes.length - 1;
    bytes[last] = (bytes[last] ?? 0) ^ 0xff;
    await expect(loadFontisan({ wasmBytes: bytes })).rejects.toBeInstanceOf(IntegrityError);
  });

  it('instances a variable font at a requested weight', async () => {
    const vf = await fsp.readFile(path.join(examplesDir, 'WorkSans-VF.ttf'));
    const engine = await loadFontisan({ wasmBytes: await wasmBytes() });
    const out = engine.instance(new Uint8Array(vf), { wght: 600 });
    const font = new SfntFont(out);
    expect(font.weightClass()).toBe(600);
    expect(font.postScriptName()).toBe('WorkSans-SemiBold');
    expect(font.preferredFamilyName()).toBe('Work Sans');
    expect(font.preferredSubfamilyName()).toBe('SemiBold');
  });

  it('reads metadata through the wasm face', async () => {
    const regular = await fsp.readFile(path.join(examplesDir, 'overpass-regular.otf'));
    const engine = await loadFontisan({ wasmBytes: await wasmBytes() });
    const rows = engine.read(new Uint8Array(regular), { metadata: true });
    expect(rows).toHaveLength(1);
  });
});

describe('browser pure api', () => {
  it('resolves canonical weights and css faces', () => {
    expect(canonicalFor('SemiBold Italic')).toBe(600);
    const faces = cssFaces([
      new FontStyle({ family_name: 'F', type: 'Bold', font: 'b.ttf' }),
      new FontStyle({ family_name: 'F', type: 'Regular', font: 'r.ttf' }),
    ]);
    expect(faces.map((face) => face.weight)).toEqual([400, 700]);
  });

  it('selects static cuts and knows format spec constraints', () => {
    const spec = FormatSpec.fromOptions({ static: true });
    expect(spec.staticRequested()).toBe(true);
    const entries: LocatedFontEntry[] = [
      {
        path: '/a.ttf',
        fullName: 'A',
        familyName: 'A',
        subfamily: 'Regular',
        preferredFamilyName: null,
        preferredSubfamilyName: null,
        format: 'ttf',
        variableFont: false,
        variableAxes: [],
        collectionIndex: null,
      },
      {
        path: '/b.ttf',
        fullName: 'A',
        familyName: 'A',
        subfamily: 'Regular',
        preferredFamilyName: null,
        preferredSubfamilyName: null,
        format: 'ttf',
        variableFont: true,
        variableAxes: ['wght'],
        collectionIndex: null,
      },
    ];
    const selected = selectLocated(entries, { allVariants: false, variableRequested: false });
    expect(selected.map((entry) => entry.path)).toEqual(['/a.ttf']);
    expect(styleLabel(entries[0]!)).toBe('Regular');
    expect(groupLocated(selected, () => 400)[0]!.weight).toBe(400);
  });
});
