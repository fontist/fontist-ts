// Kernel corpus conformance: the Ruby tier (`fontist/fontist`) generates the
// goldens (scripts/generate-kernel-goldens.rb) over the fontist/formulas v5
// corpus pinned at FORMULAS_REV; the shared fontist-rs kernel consumed by
// this package through wasm (`src/kernel/`) must decide identically.
// Decisions per formula (same encoding as fontist-rs's corpus goldens):
//   - declared:     declared weights [family, type, weight]
//   - weights_for:  the family cuts the weights kernel reports
//   - manifest:     the locate contract under the four format specs
//   - plan:         the install plan for the weights request derived from the formula
// Plus the canonical_for / pure_weight_name tables, readable samples and
// per-formula SHA-256 digests over the canonical decision encoding.
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Formula } from '../src/formula/formula.js';
import {
  kernelCanonicalFor,
  kernelDeclaredWeights,
  kernelFormulaFrom,
  kernelManifestLocate,
  kernelPlanInstall,
  kernelPureWeightName,
  kernelWeightsFor,
} from '../src/kernel/api.js';
import type { LocatedFontEntry } from '../src/formula/manifestSelection.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const corpusDir = process.env.FONTIST_CORPUS_DIR ?? path.join(root, '.corpus', 'formulas');
const formulasDir = path.join(corpusDir, 'Formulas');
const goldensPath = path.join(root, 'spec', 'fixtures', 'kernel-goldens.json.gz');
const rev = (await fsp.readFile(path.join(root, 'FORMULAS_REV'), 'utf8')).trim();

interface KernelGoldens {
  corpus: { repository: string; commit: string; formula_count: number };
  specs: string[];
  canonical_for: [string, number | null][];
  pure_weight_name: [string, boolean][];
  samples: Record<string, unknown>;
  digests: Record<string, string>;
  corpus_sha256: string;
}

let goldens: KernelGoldens | null = null;
try {
  await fsp.access(formulasDir);
  goldens = JSON.parse(
    gunzipSync(await fsp.readFile(goldensPath)).toString('utf8'),
  ) as KernelGoldens;
} catch (err) {
  if (err instanceof Error && 'code' in err && (err as { code?: string }).code === 'ENOENT') {
    if (process.env.FONTIST_REQUIRE_CORPUS === '1') {
      throw new Error(`formulas corpus missing at ${formulasDir}; run node scripts/corpus-fetch.mjs`);
    }
  } else {
    throw err;
  }
}

const SPEC_FLAGS: Record<string, { allVariants: boolean; variableRequested: boolean }> = {
  default: { allVariants: false, variableRequested: false },
  variable: { allVariants: false, variableRequested: true },
  all_variants: { allVariants: true, variableRequested: false },
  prefer_variable: { allVariants: false, variableRequested: true },
};

async function collectYml(dir: string, base: string, out: string[]): Promise<void> {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectYml(full, base, out);
    } else if (entry.name.endsWith('.yml')) {
      out.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
}

function compareBytes(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function canon(value: unknown, out: string[]): void {
  if (value === null || value === undefined) {
    out.push('n');
  } else if (value === true) {
    out.push('t');
  } else if (value === false) {
    out.push('f');
  } else if (typeof value === 'number') {
    out.push(`i${Math.trunc(value)};`);
  } else if (typeof value === 'string') {
    out.push(`s${Buffer.byteLength(value, 'utf8')}:${value}`);
  } else if (Array.isArray(value)) {
    out.push(`a${value.length}:[`);
    value.forEach((item, index) => {
      if (index > 0) out.push(',');
      canon(item, out);
    });
    out.push(']');
  } else {
    throw new Error(`unsupported golden value ${typeof value}`);
  }
}

function digestOf(value: unknown): string {
  const out: string[] = [];
  canon(value, out);
  return createHash('sha256').update(out.join(''), 'utf8').digest('hex');
}

function familiesOf(formula: Formula): string[] {
  const seen = new Set<string>();
  const families: string[] = [];
  for (const font of formula.allFonts()) {
    const name = font.name;
    if (name === null || name === undefined) continue;
    if (!seen.has(name)) {
      seen.add(name);
      families.push(name);
    }
  }
  return families;
}

function locatedEntries(formula: Formula): LocatedFontEntry[] {
  return formula.allFonts().flatMap((font) =>
    font.styles.map((style) => ({
      path: `/nonexistent/${style.font ?? ''}`,
      fullName: style.fullName ?? '',
      familyName: style.familyName ?? '',
      subfamily: style.type ?? '',
      preferredFamilyName: style.preferredFamilyName ?? null,
      preferredSubfamilyName: style.preferredType ?? null,
      format: style.formats?.[0] ?? null,
      variableFont: style.variableFont === true,
      variableAxes: style.variableAxes ?? [],
      collectionIndex: null,
    })),
  );
}

function declaredRows(formula: Formula): [string, string | null, number][] {
  const rows: [string, string | null, number][] = [];
  for (const style of formula.allFonts().flatMap((font) => font.styles)) {
    if (style.weight !== null && style.weight !== undefined) {
      rows.push([style.familyName ?? '', style.type, style.weight]);
    }
  }
  return rows;
}

function requestedWeights(formula: Formula, family: string): number[] {
  const base = family.toLowerCase();
  const prefix = `${base} `;
  const declared: number[] = [];
  const siblings: number[] = [];
  for (const style of formula.allFonts().flatMap((font) => font.styles)) {
    const weight = style.weight;
    if (weight !== null && weight !== undefined) declared.push(Number(weight));
    const familyName = (style.familyName ?? '').toLowerCase();
    const suffix = familyName.startsWith(prefix) ? familyName.slice(prefix.length) : familyName;
    if (weight !== null && weight !== undefined) continue;
    if (style.variableFont === true) continue;
    if (!kernelPureWeightName(suffix)) continue;
    const canonical = kernelCanonicalFor(suffix);
    if (canonical !== null) siblings.push(canonical);
  }
  return [...new Set([...declared, ...siblings, 650])].sort((a, b) => a - b);
}

function decisionFor(formula: Formula, specKeys: string[]): unknown[] {
  const located = locatedEntries(formula);
  const families = familiesOf(formula);

  const weightsForRows = declaredRows(formula).map(
    ([familyName, styleType, weight]): [string, string | null, number] => [
      familyName,
      styleType ?? '',
      weight,
    ],
  );
  const declared = kernelDeclaredWeights(weightsForRows);

  const weightsFor = families.map((family) => [
    family,
    kernelWeightsFor(family, located, weightsForRows, []).map((cut) => [
      cut.family,
      cut.style,
      cut.path,
      cut.weight,
    ]),
  ]);

  const manifest = families.map((family) => [
    family,
    specKeys.map((key) => {
      const flags = SPEC_FLAGS[key];
      if (!flags) throw new Error(`unknown golden spec key ${key}`);
      const cuts = kernelManifestLocate({
        family,
        styles: [],
        located,
        allVariants: flags.allVariants,
        variableRequested: flags.variableRequested,
        fileWeights: [],
      });
      return [
        key,
        cuts.map((cut) => [cut.type, cut.weight, cut.full_name, cut.paths]),
      ];
    }),
  ]);

  const kernelFormula = kernelFormulaFrom(formula);
  const plan = families.map((family) => {
    const requested = requestedWeights(formula, family);
    const result = kernelPlanInstall(kernelFormula, family, requested, []);
    return [
      family,
      requested,
      [
        result.styles.map((style) => [
          style.family_name,
          style.type,
          style.font,
          style.source_font,
          style.weight,
        ]),
        result.instances.map((instance) => [
          instance.family_name,
          instance.type,
          instance.font,
          instance.source_font,
          instance.weight,
        ]),
        result.unreachable,
      ],
    ];
  });

  return [declared, weightsFor, manifest, plan];
}

const corpusDescribe = goldens === null ? describe.skip : describe;

corpusDescribe('fontist-rs kernel corpus conformance', () => {
  const g = goldens as KernelGoldens;

  it('pins the golden corpus to FORMULAS_REV', () => {
    expect(g.corpus.repository).toBe('fontist/formulas');
    expect(g.corpus.commit).toBe(rev);
    expect(g.specs).toEqual(['default', 'variable', 'all_variants', 'prefer_variable']);
  });

  it('decides the canonical_for and pure_weight_name tables identically', () => {
    for (const [name, expected] of g.canonical_for) {
      expect(kernelCanonicalFor(name), `canonical_for(${JSON.stringify(name)})`).toBe(expected);
    }
    for (const [suffix, expected] of g.pure_weight_name) {
      expect(kernelPureWeightName(suffix), `pure_weight_name(${JSON.stringify(suffix)})`).toBe(
        expected,
      );
    }
    expect(g.canonical_for.length).toBeGreaterThan(0);
    expect(g.pure_weight_name.length).toBeGreaterThan(0);
  });

  it('matches the Ruby-tier decisions over the whole formula corpus', async () => {
    const relativePaths: string[] = [];
    await collectYml(formulasDir, formulasDir, relativePaths);
    relativePaths.sort(compareBytes);
    expect(relativePaths.length).toBe(g.corpus.formula_count);
    expect(relativePaths.length).toBe(Object.keys(g.digests).length);

    const aggregate = createHash('sha256');
    const mismatches: string[] = [];
    for (const relative of relativePaths) {
      const yaml = await fsp.readFile(path.join(formulasDir, relative), 'utf8');
      const formula = Formula.fromYaml(yaml) as Formula;
      const decision = decisionFor(formula, g.specs);
      const digest = digestOf(decision);
      const expected = g.digests[relative];
      if (digest !== expected) {
        mismatches.push(`${relative}: ${digest} != ${expected}`);
        if (mismatches.length >= 5) break;
      }
      const sample = g.samples[relative];
      if (sample !== undefined) {
        expect(decision, `sample divergence for ${relative}`).toEqual(sample);
      }
      aggregate.update(`${relative}\n${digest}\n`, 'utf8');
    }
    expect(mismatches).toEqual([]);
    expect(aggregate.digest('hex')).toBe(g.corpus_sha256);
  }, 600_000);
});
