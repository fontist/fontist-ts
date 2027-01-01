// Formula v6 metadata (fontist/formulas#364): the TypeScript model and the
// shared fontist-rs kernel (`FORMULA_METADATA`, op 27) project the same
// catalog shape as the Ruby tier goldens in
// spec/fixtures/v6-formula-metadata.json.
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Formula } from '../src/formula/formula.js';
import { FontFinder } from '../src/formula/fontFinder.js';
import {
  FontStyle,
  FormulaMetadata,
  FormulaMetadataStyle,
  NamedInstance,
  UnicodeCoverage,
  VariationAxis,
} from '../src/formula/models.js';
import { kernelFormulaMetadata } from '../src/kernel/api.js';
import { Op } from '../src/kernel/kernel.js';
import * as browserEntry from '../src/browser.js';
import * as nodeEntry from '../src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtures = path.join(root, 'spec', 'fixtures', 'formulas');
const goldenPath = path.join(root, 'spec', 'fixtures', 'v6-formula-metadata.json');

function fixture(name: string): string {
  return readFileSync(path.join(fixtures, `${name}.yml`), 'utf8');
}

function golden(): Record<string, unknown> {
  return JSON.parse(readFileSync(goldenPath, 'utf8')) as Record<string, unknown>;
}

const V6 = fixture('v6_example');

describe('formula v6 metadata model', () => {
  it('parses the per-style v6 fields', () => {
    const formula = Formula.fromYaml(V6) as Formula;
    expect(formula.schemaVersion).toBe(6);
    expect(formula.isV6()).toBe(true);
    expect(formula.isV5()).toBe(true);
    expect(formula.isV5Compatible()).toBe(true);
    expect(formula.effectiveSchemaVersion()).toBe(6);

    const style = formula.allStyles()[0]!;
    expect(style).toBeInstanceOf(FontStyle);
    expect(style.hasV6Metadata()).toBe(true);
    expect(style.unicode).toBeInstanceOf(UnicodeCoverage);
    expect(style.unicode?.totalCodepoints).toBe(191);
    expect(style.unicode?.ranges).toEqual(['U+0020-007E', 'U+00A0-00FF']);
    expect(style.unicode?.blocks).toEqual(['Basic Latin', 'Latin-1 Supplement']);
    expect(style.unicode?.scripts).toEqual(['Latin']);
    expect(style.opentypeFeatures).toEqual(['calt', 'kern', 'liga']);
    expect(style.colorFormats).toEqual(['colr_v1', 'cpal']);
    expect(style.axes[0]).toBeInstanceOf(VariationAxis);
    expect(style.axes[0]!.tag).toBe('wght');
    expect(style.axes[0]!.name).toBe('Weight');
    expect(style.axes[0]!.min).toBe(100);
    expect(style.axes[0]!.default).toBe(400);
    expect(style.axes[0]!.max).toBe(900);
    expect(style.namedInstances[0]).toBeInstanceOf(NamedInstance);
    expect(style.namedInstances[0]!.name).toBe('Regular');
    expect(style.namedInstances[0]!.postscriptName).toBe('V6Example-Regular');
    expect(style.namedInstances[0]!.coordinates).toEqual({ wght: 400, opsz: 14 });
    expect(style.fsType).toBe(8);
    expect(style.embedding).toEqual(['editable']);
  });

  it('round-trips v6 metadata through YAML', () => {
    const formula = Formula.fromYaml(V6) as Formula;
    const again = Formula.fromYaml(formula.toYaml()) as Formula;

    expect(again.schemaVersion).toBe(6);
    expect(again.toYamlObject()).toEqual(formula.toYamlObject());
    expect(again.metadata().toYamlObject()).toEqual(formula.metadata().toYamlObject());
    expect(again.allStyles()[0]!.axes[0]!.default).toBe(400);
  });

  it('keeps v5 and v4 formulas backward compatible', () => {
    const v5 = Formula.fromYaml(fixture('v5_legacy')) as Formula;
    expect(v5.isV5()).toBe(true);
    expect(v5.isV6()).toBe(false);
    expect(v5.effectiveSchemaVersion()).toBe(5);
    expect(v5.allStyles()[0]!.embedding).toEqual(['restricted-license']);

    const v4 = Formula.fromYaml(fixture('v4_legacy')) as Formula;
    expect(v4.isV5()).toBe(false);
    expect(v4.isV5Compatible()).toBe(false);
    expect(v4.effectiveSchemaVersion()).toBe(4);
    expect(v4.metadata().hasMetadata).toBe(false);
    expect(v4.metadata().styles).toEqual([]);
    expect(v4.toYamlObject()).not.toHaveProperty('schema_version');
  });

  it('projects the catalog metadata shape', () => {
    const formula = Formula.fromYaml(V6) as Formula;
    const metadata = formula.metadata();
    expect(metadata).toBeInstanceOf(FormulaMetadata);
    expect(metadata.schemaVersion).toBe(6);
    expect(metadata.v5Compatible).toBe(true);
    expect(metadata.hasMetadata).toBe(true);
    expect(metadata.styles).toHaveLength(2);
    expect(metadata.styles[0]).toBeInstanceOf(FormulaMetadataStyle);
    expect(metadata.styles[0]!.familyName).toBe('V6 Example');
    expect(metadata.styles[0]!.variableFont).toBe(true);
    expect(metadata.styles[0]!.variableAxes).toEqual(['wght', 'opsz']);
    expect(metadata.styles[0]!.weight).toBe(400);
    expect(metadata.styles[1]!.font).toBe('V6Example.ttc');
    expect(metadata.styles[1]!.variableFont).toBe(false);
  });

  it('accepts v6 formulas in capability searches and exposes metadata', () => {
    const v6 = Formula.fromYaml(`---
schema_version: 6
name: V6 Finder
resources:
  v6_variable:
    source: google
    family: V6 Finder
    urls: [https://example.invalid/v6.ttf]
    format: ttf
    variable_axes: [wght]
fonts:
- name: V6 Finder
  styles:
  - family_name: V6 Finder
    type: Regular
    font: V6Finder-VF.ttf
    formats: [ttf]
    variable_font: true
    variable_axes: [wght]
    unicode:
      total_codepoints: 2
      ranges: [U+0041-0042]
    opentype_features: [kern]
`) as Formula;
    const finder = new FontFinder([v6]);
    const matches = finder.byAxes(['wght']);
    expect(matches).toHaveLength(1);
    const object = matches[0]!.toObject();
    expect(object['name']).toBe('V6 Finder');
    expect(object['metadata']).toMatchObject({
      schema_version: 6,
      v5_compatible: true,
      has_metadata: true,
      styles: [
        {
          family_name: 'V6 Finder',
          unicode: { total_codepoints: 2, ranges: ['U+0041-0042'] },
          opentype_features: ['kern'],
        },
      ],
    });
  });
});

describe('formula v6 metadata kernel and entry conformance', () => {
  it('projects the Ruby-tier golden shape in both the model and the kernel', () => {
    const expected = golden();
    for (const name of ['v4_legacy', 'v5_legacy', 'v6_example']) {
      const formula = Formula.fromYaml(fixture(name)) as Formula;
      expect(formula.metadata().toYamlObject(), `${name} model`).toEqual(expected[name]);
      expect(kernelFormulaMetadata(formula), `${name} kernel`).toEqual(expected[name]);
    }
  });

  it('exposes the v6 models and kernel op through the Node and browser entries', () => {
    expect(Op.FORMULA_METADATA).toBe(27);
    for (const entry of [browserEntry, nodeEntry]) {
      expect(entry.UnicodeCoverage).toBe(UnicodeCoverage);
      expect(entry.VariationAxis).toBe(VariationAxis);
      expect(entry.NamedInstance).toBe(NamedInstance);
      expect(entry.FormulaMetadata).toBe(FormulaMetadata);
      expect(entry.FormulaMetadataStyle).toBe(FormulaMetadataStyle);
    }
    const formula = Formula.fromYaml(V6) as Formula;
    const projection = kernelFormulaMetadata(formula);
    expect(projection.schema_version).toBe(6);
    expect(projection.v5_compatible).toBe(true);
    expect(projection.has_metadata).toBe(true);
    expect(projection.styles[0]!.axes?.[0]?.default).toBe(400);
  });
});
