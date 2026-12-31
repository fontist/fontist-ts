// Mirrors spec/fontist/manifest_locate_selection_spec.rb (Ruby gem):
// fontist/fontist#591/#601/#607 locate contract — one static cut per style
// and weight, fontist-managed first, a variable file only where the label has
// no static or the request asked for it.
import { describe, expect, it } from 'vitest';
import { ManifestFont, type ManifestResponseFont } from '../../src/api/manifest.js';
import type { TestEnv } from '../helpers/index.js';
import {
  makeTtc,
  makeTtf,
  testEnv,
  writeFontFixture,
  writeInstalledIndex,
} from '../helpers/index.js';

interface Cuts {
  fontistRegular: string;
  userRegular: string;
  vfRegular: string;
  vfItalic: string;
  heavyCut: string;
  collection: string;
}

async function setup(env: TestEnv, options: { variableWeight?: number } = {}): Promise<Cuts> {
  const variableWeight = options.variableWeight ?? 400;
  const fontistRegular = await writeFontFixture(
    env,
    'inter/Inter-Regular.ttf',
    makeTtf({ family: 'Inter', subfamily: 'Regular', fullName: 'Inter Regular', weight: 400 }),
  );
  const userRegular = await writeFontFixture(
    env,
    'user/Inter-Regular.otf',
    makeTtf({ family: 'Inter', subfamily: 'Regular', fullName: 'Inter Regular', weight: 400 }),
  );
  const vfRegular = await writeFontFixture(
    env,
    'inter/Inter[opsz,wght].ttf',
    makeTtf(
      { family: 'Inter', subfamily: 'Regular', fullName: 'Inter Regular', weight: variableWeight },
      [{ tag: 'wght' }],
    ),
  );
  const vfItalic = await writeFontFixture(
    env,
    'inter/Inter-Italic[opsz,wght].ttf',
    makeTtf(
      { family: 'Inter', subfamily: 'Italic', fullName: 'Inter Italic', weight: variableWeight },
      [{ tag: 'wght' }],
    ),
  );
  const heavyCut = await writeFontFixture(
    env,
    'inter/Inter-SemiBold.ttf',
    makeTtf({ family: 'Inter Heavy', subfamily: 'Regular', fullName: 'Inter Heavy', weight: 800 }),
  );
  const collection = await writeFontFixture(
    env,
    'noto/NotoSansOriya.ttc',
    makeTtc([
      { family: 'Noto Sans Oriya', subfamily: 'Regular', fullName: 'Noto Sans Oriya Regular', weight: 400 },
      { family: 'Noto Sans Oriya', subfamily: 'Bold', fullName: 'Noto Sans Oriya Bold', weight: 700 },
    ]),
  );

  await writeInstalledIndex(env, 'fontist', [
    { path: fontistRegular, family_name: 'Inter', type: 'Regular' },
    { path: vfRegular, family_name: 'Inter', type: 'Regular', variable_font: true, variable_axes: ['wght'] },
    { path: vfItalic, family_name: 'Inter', type: 'Italic', variable_font: true, variable_axes: ['wght'] },
    {
      path: heavyCut,
      family_name: 'Inter Heavy',
      type: 'Regular',
      preferred_family_name: 'Inter',
      preferred_subfamily_name: 'Heavy',
    },
    {
      path: collection,
      family_name: 'Noto Sans Oriya',
      type: 'Regular',
      format: 'ttc',
      collection_index: 0,
    },
    {
      path: collection,
      family_name: 'Noto Sans Oriya',
      type: 'Bold',
      format: 'ttc',
      collection_index: 1,
    },
  ]);
  await writeInstalledIndex(env, 'user', [
    { path: userRegular, family_name: 'Inter', type: 'Regular' },
  ]);
  await writeInstalledIndex(env, 'system', []);

  return { fontistRegular, userRegular, vfRegular, vfItalic, heavyCut, collection };
}

async function response(
  env: TestEnv,
  font: ManifestFont,
): Promise<ManifestResponseFont> {
  return font.toResponse(env.ctx, true);
}

function cut(
  res: ManifestResponseFont,
  label: string,
  weight: number,
): { type: string; fullName: string; weight: number | null; paths: string[] } | undefined {
  return res.styles.find((style) => style.type === label && style.weight === weight);
}

describe('ManifestFont locate selection', () => {
  it('returns the fontist static cut, one path per style and weight', async () => {
    const e = await testEnv();
    const cuts = await setup(e);
    const res = await response(e, new ManifestFont({ name: 'Inter' }));

    expect(cut(res, 'Regular', 400)?.paths).toEqual([cuts.fontistRegular]);
    expect(cut(res, 'Italic', 400)?.paths).toEqual([cuts.vfItalic]);
  });

  it('includes the weight a named-instance family carries, under its own label', async () => {
    const e = await testEnv();
    const cuts = await setup(e);
    const res = await response(e, new ManifestFont({ name: 'Inter' }));

    expect(cut(res, 'Heavy', 800)?.paths).toEqual([cuts.heavyCut]);
  });

  it('carries each cut weight into the response', async () => {
    const e = await testEnv();
    await setup(e);
    const res = await response(e, new ManifestFont({ name: 'Inter' }));

    expect(res.styles.find((s) => s.type === 'Regular')?.weight).toBe(400);
    expect(res.styles.find((s) => s.type === 'Heavy')?.weight).toBe(800);
  });

  it('a variable request returns the variable file of each style', async () => {
    const e = await testEnv();
    const cuts = await setup(e);
    const res = await response(e, new ManifestFont({ name: 'Inter', variable: true }));

    expect(cut(res, 'Regular', 400)?.paths).toEqual([cuts.vfRegular]);
    expect(cut(res, 'Italic', 400)?.paths).toEqual([cuts.vfItalic]);
  });

  it('an all_variants request keeps every file', async () => {
    const e = await testEnv();
    await setup(e);
    const res = await response(e, new ManifestFont({ name: 'Inter', all_variants: true }));

    expect(cut(res, 'Regular', 400)?.paths).toHaveLength(3);
  });

  it('a request naming styles returns one path per named style', async () => {
    const e = await testEnv();
    const cuts = await setup(e);
    const font = new ManifestFont({ name: 'Inter', styles: ['Regular'] });
    const paths = (await font.stylePaths(e.ctx, true)).map((entry) => entry.path);

    expect(paths).toContain(cuts.fontistRegular);
    expect(paths).toContain(cuts.heavyCut);
    expect(paths).not.toContain(cuts.vfItalic);
  });

  it('keeps the fontist static cut and drops the variable file covering it', async () => {
    const e = await testEnv();
    const cuts = await setup(e, { variableWeight: 100 });
    const font = new ManifestFont({ name: 'Inter' });
    const res = await response(e, font);

    expect(cut(res, 'Regular', 400)?.paths).toEqual([cuts.fontistRegular]);
    expect(res.styles.some((s) => s.type === 'Regular' && s.weight === 100)).toBe(false);
    expect(cut(res, 'Italic', 100)?.paths).toEqual([cuts.vfItalic]);
  });

  it('reports the style from the static file when the variable font reports another weight', async () => {
    const e = await testEnv();
    const cuts = await setup(e, { variableWeight: 100 });
    const res = await response(e, new ManifestFont({ name: 'Inter' }));
    const regular = res.styles.find((style) => style.type === 'Regular');

    expect(regular?.paths).toEqual([cuts.fontistRegular]);
    expect(regular?.weight).toBe(400);
  });

  describe('when faces share a font collection file', () => {
    it('weights each collection face by its own face data', async () => {
      const e = await testEnv();
      const cuts = await setup(e);
      const res = await response(e, new ManifestFont({ name: 'Noto Sans Oriya' }));

      expect(cut(res, 'Regular', 400)?.paths).toEqual([cuts.collection]);
      expect(cut(res, 'Bold', 700)?.paths).toEqual([cuts.collection]);
    });

    it('keeps every face of the collection when no style is named', async () => {
      const e = await testEnv();
      await setup(e);
      const res = await response(e, new ManifestFont({ name: 'Noto Sans Oriya' }));

      expect(res.styles.map((s) => [s.type, s.weight])).toEqual([
        ['Regular', 400],
        ['Bold', 700],
      ]);
    });

    it('answers a named style from the matching collection face', async () => {
      const e = await testEnv();
      await setup(e);
      const res = await response(e, new ManifestFont({ name: 'Noto Sans Oriya', styles: ['Bold'] }));
      const bold = res.styles[0];

      expect(bold?.type).toBe('Bold');
      expect(bold?.weight).toBe(700);
    });
  });
});
