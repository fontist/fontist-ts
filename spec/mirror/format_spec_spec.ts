// Mirrors spec/fontist/format_spec_spec.rb (Ruby gem).
import { describe, expect, it } from 'vitest';
import { FormatSpec } from '../../src/formula/formatSpec.js';

describe('FormatSpec', () => {
  it('has no constraints by default', () => {
    const spec = new FormatSpec();
    expect(spec.hasConstraints()).toBe(false);
    expect(spec.variableRequested()).toBe(false);
    expect(spec.axes()).toEqual([]);
  });

  it('treats axes and variable preference as constraints', () => {
    expect(new FormatSpec({ variableAxes: ['wght'] }).hasConstraints()).toBe(true);
    expect(new FormatSpec({ preferVariable: true }).variableRequested()).toBe(true);
  });

  it('detects collection index requirements', () => {
    expect(new FormatSpec().hasSpecificCollectionIndex()).toBe(false);
    expect(new FormatSpec({ collectionIndex: 2 }).hasSpecificCollectionIndex()).toBe(true);
  });

  it('treats prefer_format as a constraint', () => {
    expect(new FormatSpec({ preferFormat: 'woff2' }).hasConstraints()).toBe(true);
  });

  it('records static/variable preference and all_variants', () => {
    const plain = new FormatSpec();
    expect(plain.variable).toBeNull();
    expect(plain.staticRequested()).toBe(false);
    expect(plain.variableRequested()).toBe(false);
    expect(plain.allVariants).toBe(false);

    const staticSpec = new FormatSpec({ variable: false });
    expect(staticSpec.staticRequested()).toBe(true);
    expect(staticSpec.hasConstraints()).toBe(true);

    const variableSpec = new FormatSpec({ variable: true });
    expect(variableSpec.variableRequested()).toBe(true);
    expect(variableSpec.hasConstraints()).toBe(true);

    const bothSpec = new FormatSpec({ allVariants: true });
    expect(bothSpec.variable).toBeNull();
    expect(bothSpec.staticRequested()).toBe(false);
    expect(bothSpec.variableRequested()).toBe(false);
    expect(bothSpec.hasConstraints()).toBe(true);
  });

  it('maps CLI flags through fromOptions', () => {
    expect(FormatSpec.fromOptions({ static: true }).variable).toBe(false);
    expect(FormatSpec.fromOptions({ variable: true }).variable).toBe(true);
    expect(FormatSpec.fromOptions({ both: true }).allVariants).toBe(true);
    expect(FormatSpec.fromOptions({ preferVariable: true }).variableRequested()).toBe(true);
    const staticWins = FormatSpec.fromOptions({ preferVariable: true, static: true });
    expect(staticWins.staticRequested()).toBe(true);
    expect(staticWins.variableRequested()).toBe(false);
  });

  it('reads subset/instance/fallback options without making them format constraints', () => {
    const spec = FormatSpec.fromOptions({
      subsetUnicodes: 'U+0041',
      subsetText: 'ab',
      fallbackToOriginal: true,
      instance: 'wght=300',
    });
    expect(spec.subsetRequested()).toBe(true);
    expect(spec.fallbackToOriginal).toBe(true);
    expect(spec.instanceRequested()).toBe(true);
    expect(spec.instanceCoordinates()).toEqual({ wght: 300 });
    expect(FormatSpec.fromOptions({ subsetText: 'ab' }).hasConstraints()).toBe(false);
    expect(FormatSpec.fromOptions({}).subsetRequested()).toBe(false);
    expect(FormatSpec.fromOptions({}).instanceRequested()).toBe(false);
  });

  it('parses requested weights', () => {
    expect(new FormatSpec({ weights: [400, 600] }).weights).toEqual([400, 600]);
    expect(FormatSpec.fromOptions({ weights: '400,600' }).weights).toEqual([400, 600]);
    expect(new FormatSpec().weights).toEqual([]);
  });
});
