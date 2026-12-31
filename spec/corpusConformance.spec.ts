// Formula corpus conformance: the Ruby tier (`fontist/fontist`) generates the
// goldens (scripts/generate-corpus-goldens.rb) over the fontist/formulas v5
// corpus pinned at FORMULAS_REV; the TypeScript port must decide identically.
//   - declared weights: [family, type, weight] per formula
//   - css faces: [weight, italic, font] per formula
//   - formula indexes: default-family, preferred-family, filename
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Formula } from '../src/formula/formula.js';
import { FormulaRepository } from '../src/formula/formulaRepository.js';
import { cssFaces } from '../src/formula/cssStyles.js';
import {
  DefaultFamilyFontIndex,
  FormulaFilenameIndex,
  PreferredFamilyFontIndex,
} from '../src/index/formula/formulaFontIndex.js';
import { loadIndexEntries } from '../src/index/formula/indexFile.js';
import { cleanup, testEnv } from './helpers/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const corpusDir = process.env.FONTIST_CORPUS_DIR ?? path.join(root, '.corpus', 'formulas');
const formulasDir = path.join(corpusDir, 'Formulas');
const goldensPath = path.join(root, 'spec', 'fixtures', 'corpus-goldens.json.gz');
const rev = (
  await fsp.readFile(path.join(root, 'FORMULAS_REV'), 'utf8')
).trim();

interface Goldens {
  formulas_rev: string;
  indexes: {
    default_family: Record<string, string[]>;
    preferred_family: Record<string, string[]>;
    filename: Record<string, string[]>;
    unreadable: unknown[];
  };
  declared_weights: Record<string, [string, string | null, number][]>;
  faces: Record<string, [number, boolean, string | null][]>;
  errors: unknown[];
}

let goldens: Goldens | null = null;
try {
  await fsp.access(formulasDir);
  goldens = JSON.parse(
    gunzipSync(await fsp.readFile(goldensPath)).toString('utf8'),
  ) as Goldens;
} catch (err) {
  if (err instanceof Error && 'code' in err && (err as { code?: string }).code === 'ENOENT') {
    if (process.env.FONTIST_REQUIRE_CORPUS === '1') {
      throw new Error(`formulas corpus missing at ${formulasDir}; run node scripts/corpus-fetch.mjs`);
    }
  } else {
    throw err;
  }
}

function compareCodePoints(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const corpusDescribe = goldens === null ? describe.skip : describe;

corpusDescribe('formula corpus conformance', () => {
  const g = goldens as Goldens;
  const envPromise = testEnv();
  let formulas: Formula[] = [];
  let repository: FormulaRepository;

  async function loadCorpus(): Promise<void> {
    if (formulas.length > 0) return;
    const env = await envPromise;
    repository = new FormulaRepository(env.ctx, { root: formulasDir });
    formulas = await repository.all();
  }

  it('pins the golden revision to FORMULAS_REV', () => {
    expect(g.formulas_rev).toBe(rev);
  });

  it('parses every corpus formula and declares the same weights', async () => {
    await loadCorpus();
    const declared = new Map<string, [string, string | null, number][]>();
    for (const formula of formulas) {
      const rows = formula
        .allFonts()
        .flatMap((font) => font.styles)
        .filter((style) => style.weight !== null && style.weight !== undefined)
        .map(
          (style): [string, string | null, number] => [
            (style.familyName ?? '').toLowerCase(),
            style.type === null ? null : style.type.toLowerCase(),
            style.weight as number,
          ],
        )
        .sort((a, b) => {
          const ac = compareCodePoints(a[0], b[0]);
          if (ac !== 0) return ac;
          const tc = compareCodePoints(a[1] ?? '', b[1] ?? '');
          if (tc !== 0) return tc;
          return a[2] - b[2];
        });
      if (rows.length > 0) declared.set(formula.key(), rows);
    }
    expect(Object.fromEntries(declared)).toEqual(g.declared_weights);
  }, 600_000);

  it('resolves the same css faces', async () => {
    await loadCorpus();
    const faces = new Map<string, [number, boolean, string | null][]>();
    for (const formula of formulas) {
      const rows = cssFaces(formula.allStyles()).map(
        (face): [number, boolean, string | null] => [
          face.weight,
          face.italic,
          face.style.font,
        ],
      );
      if (rows.length > 0) faces.set(formula.key(), rows);
    }
    expect(Object.fromEntries(faces)).toEqual(g.faces);
  }, 600_000);

  it('builds the same default-family, preferred-family and filename indexes', async () => {
    await loadCorpus();
    const env = await envPromise;
    try {
      const defaultIndex = new DefaultFamilyFontIndex(env.ctx, repository);
      const preferredIndex = new PreferredFamilyFontIndex(env.ctx, repository);
      const filenameIndex = new FormulaFilenameIndex(env.ctx, repository);

      await defaultIndex.rebuildWithFormulas(formulas);
      await preferredIndex.rebuildWithFormulas(formulas);
      await filenameIndex.rebuildWithFormulas(formulas);

      const normalise = (entries: Map<string, string[]> | null): Record<string, string[]> => {
        const out: Record<string, string[]> = {};
        for (const [key, paths] of entries ?? []) {
          out[key] = paths.map((p) => p.replace(/\.yml$/, ''));
        }
        return out;
      };
      const strip = (entries: Record<string, string[]>): Record<string, string[]> => {
        const out: Record<string, string[]> = {};
        for (const [key, paths] of Object.entries(entries)) {
          out[key] = paths.map((p) => p.replace(/\.yml$/, ''));
        }
        return out;
      };

      expect(normalise(await loadIndexEntries(env.ctx.paths.formulaDefaultFamilyIndexPath()))).toEqual(
        strip(g.indexes.default_family),
      );
      expect(
        normalise(await loadIndexEntries(env.ctx.paths.formulaPreferredFamilyIndexPath())),
      ).toEqual(strip(g.indexes.preferred_family));
      expect(normalise(await loadIndexEntries(env.ctx.paths.formulaFilenameIndexPath()))).toEqual(
        strip(g.indexes.filename),
      );
    } finally {
      await cleanup(env);
    }
  }, 600_000);
});
