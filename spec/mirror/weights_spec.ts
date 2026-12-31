// Mirrors spec/fontist/weights_spec.rb (Ruby gem).
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canonicalFor,
  pureWeightName,
  resolveWeight,
} from '../../src/formula/weights.js';
import { fileWeight } from '../../src/formula/fileWeight.js';
import { makeTtc, makeTtf, testEnv, writeFontFixture } from '../helpers/index.js';

describe('Weights.canonicalFor', () => {
  it('maps canonical CSS keywords', () => {
    expect(canonicalFor('Regular')).toBe(400);
    expect(canonicalFor('Bold')).toBe(700);
    expect(canonicalFor('Light')).toBe(300);
    expect(canonicalFor('Medium')).toBe(500);
    expect(canonicalFor('SemiBold')).toBe(600);
    expect(canonicalFor('Black')).toBe(900);
    expect(canonicalFor('Thin')).toBe(100);
  });

  it('maps multi-word and spaced variants', () => {
    expect(canonicalFor('Semi Bold')).toBe(600);
    expect(canonicalFor('ExtraLight')).toBe(200);
    expect(canonicalFor('Extra Bold')).toBe(800);
    expect(canonicalFor('Normal')).toBe(400);
  });

  it('extracts the weight from a combined style name', () => {
    expect(canonicalFor('Bold Italic')).toBe(700);
    expect(canonicalFor('Light Oblique')).toBe(300);
  });

  it('returns null for nonstandard names', () => {
    expect(canonicalFor('Book')).toBeNull();
    expect(canonicalFor('Text')).toBeNull();
    expect(canonicalFor('Display')).toBeNull();
    expect(canonicalFor(null)).toBeNull();
  });
});

describe('Weights.fileWeight', () => {
  it('reads OS/2.usWeightClass from a font file', async () => {
    const e = await testEnv();
    const regular = await writeFontFixture(
      e,
      'overpass-regular.otf',
      makeTtf({ family: 'Overpass', subfamily: 'Regular', fullName: 'Overpass Regular' }),
    );
    expect(await fileWeight(regular)).toBe(400);
  });

  it('reads a non-regular weight', async () => {
    const e = await testEnv();
    const heavy = await writeFontFixture(
      e,
      'Lato-Heavy.ttf',
      makeTtf({ family: 'Lato', subfamily: 'Heavy', fullName: 'Lato Heavy', weight: 800 }),
    );
    expect(await fileWeight(heavy)).toBe(800);
  });

  it('returns null for a missing path', async () => {
    expect(await fileWeight(null)).toBeNull();
    expect(await fileWeight('/nonexistent.ttf')).toBeNull();
  });

  it('reads the weight of the requested face in a font collection', async () => {
    const e = await testEnv();
    const collection = await writeFontFixture(
      e,
      'NotoSansOriya.ttc',
      makeTtc([
        { family: 'Noto Sans Oriya', subfamily: 'Regular', fullName: 'Noto Sans Oriya', weight: 400 },
        { family: 'Noto Sans Oriya', subfamily: 'Bold', fullName: 'Noto Sans Oriya Bold', weight: 700 },
      ]),
    );
    expect(await fileWeight(collection)).toBe(400);
    expect(await fileWeight(collection, 1)).toBe(700);
  });
});

describe('Weights.resolve', () => {
  it('prefers the declared weight over everything (Layer 2 wins)', () => {
    expect(resolveWeight('Bold', 400, 400)).toBe(400);
  });

  it('falls back to the file OS/2 value (Tier 1)', () => {
    expect(resolveWeight('Bold', null, 400)).toBe(400);
  });

  it('lets the file value win over a disagreeing name mapping', () => {
    expect(resolveWeight('Heavy', null, 800)).toBe(800);
  });

  it('falls back to the canonical name mapping when no file (Tier 2)', () => {
    expect(resolveWeight('SemiBold', null, null)).toBe(600);
  });

  it('returns null when nothing can establish a weight', () => {
    expect(resolveWeight('Book', null, null)).toBeNull();
  });
});

describe('Weights.pureWeightName', () => {
  it('accepts a weight, with or without an italic token', () => {
    expect(pureWeightName('Light')).toBe(true);
    expect(pureWeightName('SemiBold')).toBe(true);
    expect(pureWeightName('Extra Light')).toBe(true);
    expect(pureWeightName('SemiBold Italic')).toBe(true);
  });

  it('rejects a suffix that names more than a weight', () => {
    expect(pureWeightName('Condensed Light')).toBe(false);
    expect(pureWeightName('SemiCondensed ExtraLight')).toBe(false);
    expect(pureWeightName('Display')).toBe(false);
  });

  it('rejects a nil suffix', () => {
    expect(pureWeightName(null)).toBe(false);
  });
});

describe('FontFile OS/2 weight', () => {
  it('is exposed through the FontFile facade', async () => {
    const e = await testEnv();
    const file = await writeFontFixture(
      e,
      'w.ttf',
      makeTtf({ family: 'W', subfamily: 'Bold', fullName: 'W Bold', weight: 700 }),
    );
    const { FontFile } = await import('../../src/fonts/fontFile.js');
    const font = await FontFile.fromPath(file);
    expect(font.weightClass).toBe(700);
    await fsp.rm(path.dirname(file), { recursive: true, force: true });
  });
});
