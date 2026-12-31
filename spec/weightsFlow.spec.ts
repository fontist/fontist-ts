// Mirrors the weights/install-planning sections of spec/fontist/font_spec.rb,
// spec/fontist/font_installer_spec.rb and spec/fontist/manifest_spec.rb
// (Ruby gem): fontist/fontist#591, #601, #607.
import { createServer, type Server } from 'node:http';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Font } from '../src/api/font.js';
import { Manifest, ManifestFont } from '../src/api/manifest.js';
import { ManifestCouldNotBeReadError } from '../src/errors/errors.js';
import { FormatSpec } from '../src/formula/formatSpec.js';
import { FontInstaller } from '../src/installer/fontInstaller.js';
import { FormulaRepository } from '../src/formula/formulaRepository.js';
import {
  cleanup,
  makeTtf,
  testEnv,
  writeFormula,
  writeInstalledIndex,
  type TestEnv,
} from './helpers/index.js';

// Fixtures: WorkSans-VF.ttf and overpass-regular.otf (SIL OFL 1.1).
const examplesDir = fileURLToPath(new URL('./fixtures/fonts/', import.meta.url));
let staticFont: Buffer;
let variableFont: Buffer;
let server: Server;
let baseUrl = '';
const envs: TestEnv[] = [];

beforeAll(async () => {
  staticFont = await fsp.readFile(path.join(examplesDir, 'overpass-regular.otf'));
  variableFont = await fsp.readFile(path.join(examplesDir, 'WorkSans-VF.ttf'));
  server = createServer((req, res) => {
    const pathname = decodeURIComponent(req.url ?? '');
    const body = pathname.endsWith('WorkSans-VF.ttf')
      ? variableFont
      : /\.(ttf|otf)$/.test(pathname)
        ? staticFont
        : null;
    if (body === null) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Length': body.length });
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

afterEach(async () => {
  while (envs.length > 0) {
    await cleanup(envs.pop()!);
  }
});

async function env(): Promise<TestEnv> {
  const e = await testEnv();
  envs.push(e);
  await writeInstalledIndex(e, 'fontist', []);
  await writeInstalledIndex(e, 'user', []);
  await writeInstalledIndex(e, 'system', []);
  return e;
}

function workSansFormula(): Record<string, unknown> {
  return {
    name: 'work_sans',
    schema_version: 5,
    resources: {
      ttf_static: {
        name: 'ttf_static',
        source: 'google',
        family: 'Work Sans',
        files: [`${baseUrl}/work_sans/regular.ttf`],
        format: 'ttf',
      },
      ttf_variable: {
        name: 'ttf_variable',
        source: 'google',
        family: 'Work Sans',
        files: [`${baseUrl}/work_sans/WorkSans-VF.ttf`],
        format: 'ttf',
        variable_axes: ['wght'],
      },
    },
    fonts: [
      {
        name: 'Work Sans',
        styles: [
          {
            family_name: 'Work Sans',
            type: 'Regular',
            full_name: 'Work Sans Regular',
            font: 'WorkSans-Regular.ttf',
            source_font: 'regular.ttf',
            formats: ['ttf'],
            variable_font: false,
            source_resource: 'ttf_static',
          },
          {
            family_name: 'Work Sans',
            type: 'Regular',
            full_name: 'Work Sans',
            font: 'WorkSans[wght].ttf',
            source_font: 'WorkSans-VF.ttf',
            formats: ['ttf'],
            variable_font: true,
            variable_axes: ['wght'],
            source_resource: 'ttf_variable',
          },
        ],
      },
    ],
  };
}

describe('Font.weightsFor', () => {
  it('resolves the weight of each installed style', async () => {
    const e = await env();
    const fontPath = path.join(e.ctx.paths.fontsPath(), 'overpass', 'overpass-regular.otf');
    await fsp.mkdir(path.dirname(fontPath), { recursive: true });
    await fsp.writeFile(fontPath, staticFont);
    await writeFormula(e, 'overpass', {
      name: 'Overpass',
      fonts: [
        {
          name: 'Overpass',
          styles: [
            { family_name: 'Overpass', type: 'Regular', font: 'overpass-regular.otf' },
          ],
        },
      ],
    });
    await writeInstalledIndex(e, 'fontist', [
      { path: fontPath, family_name: 'Overpass', type: 'Regular', format: 'otf' },
    ]);

    const weights = await Font.weightsFor('Overpass', e.ctx);

    expect(weights).toEqual([
      { family: 'Overpass', style: 'Regular', path: fontPath, weight: 400 },
    ]);
  });

  it('returns an empty list for a family that is not installed', async () => {
    const e = await env();
    expect(await Font.weightsFor('No Such Family', e.ctx)).toEqual([]);
  });

  it('keeps each family its own declared weight', async () => {
    const e = await env();
    await writeFormula(e, 'nacelle', {
      name: 'Nacelle',
      schema_version: 5,
      resources: {
        nacelle: {
          urls: ['https://example.invalid/nacelle.zip'],
          sha256: '0'.repeat(64),
          format: 'otf',
        },
      },
      fonts: [
        {
          name: 'Nacelle',
          styles: [
            {
              family_name: 'Nacelle',
              type: 'Regular',
              font: 'Nacelle-Regular.otf',
              formats: ['otf'],
              weight: 400,
            },
          ],
        },
        {
          name: 'Nacelle SemiBold',
          styles: [
            {
              family_name: 'Nacelle SemiBold',
              type: 'Regular',
              font: 'Nacelle-SemiBold.otf',
              formats: ['otf'],
              weight: 600,
            },
          ],
        },
      ],
    });
    await writeInstalledIndex(e, 'fontist', [
      {
        path: '/installed/nacelle/Nacelle-Regular.otf',
        full_name: 'Nacelle Regular',
        family_name: 'Nacelle',
        type: 'Regular',
        format: 'otf',
      },
      {
        path: '/installed/nacelle/Nacelle-SemiBold.otf',
        full_name: 'Nacelle SemiBold',
        family_name: 'Nacelle SemiBold',
        preferred_family_name: 'Nacelle',
        preferred_subfamily_name: 'SemiBold',
        type: 'Regular',
        format: 'otf',
      },
    ]);

    const cuts = (await Font.weightsFor('Nacelle', e.ctx)).map((cut) => [
      cut.family,
      cut.style,
      cut.weight,
    ]);

    expect(cuts).toEqual([
      ['Nacelle', 'Regular', 400],
      ['Nacelle SemiBold', 'SemiBold', 600],
    ]);
  });

  it('reports a width-combined family cut at its file weight under its own label', async () => {
    const e = await env();
    const condensedLight = path.join(e.home, 'noto', 'NotoSansCondensed-Light.ttf');
    await fsp.mkdir(path.dirname(condensedLight), { recursive: true });
    await fsp.writeFile(
      condensedLight,
      makeTtf({
        family: 'Noto Sans Condensed Light',
        subfamily: 'Regular',
        fullName: 'Noto Sans Condensed Light',
        weight: 300,
      }),
    );
    await writeInstalledIndex(e, 'fontist', [
      {
        path: condensedLight,
        full_name: 'Noto Sans Condensed Light',
        family_name: 'Noto Sans Condensed Light',
        preferred_family_name: 'Noto Sans',
        preferred_subfamily_name: 'Condensed Light',
        type: 'Regular',
      },
    ]);

    const cuts = await Font.weightsFor('Noto Sans Condensed', e.ctx);

    expect(cuts).toEqual([
      {
        family: 'Noto Sans Condensed Light',
        style: 'Condensed Light',
        path: condensedLight,
        weight: 300,
      },
    ]);
  });

  it('reports only the static cut beside a stale variable file', async () => {
    const e = await env();
    const staticPath = path.join(e.ctx.paths.fontsPath(), 'overpass', 'overpass-regular.otf');
    await fsp.mkdir(path.dirname(staticPath), { recursive: true });
    await fsp.writeFile(staticPath, staticFont);
    const variablePath = path.join(e.home, 'Overpass[wght].ttf');
    await fsp.writeFile(variablePath, makeTtf(
      { family: 'Overpass', subfamily: 'Regular', fullName: 'Overpass Regular', weight: 400 },
      [{ tag: 'wght' }],
    ));
    await writeInstalledIndex(e, 'fontist', [
      { path: staticPath, family_name: 'Overpass', type: 'Regular', format: 'otf' },
      {
        path: variablePath,
        family_name: 'Overpass',
        type: 'Regular',
        format: 'ttf',
        variable_font: true,
        variable_axes: ['wght'],
      },
    ]);

    const paths = (await Font.weightsFor('Overpass', e.ctx)).map((cut) => cut.path);

    expect(paths).toEqual([staticPath]);
  });
});

describe('a weights request', () => {
  it('instances the family at the requested weight and reports the cut', async () => {
    const e = await env();
    await writeFormula(e, 'work_sans', workSansFormula());

    await Font.install('Work Sans', e.ctx, { confirmation: 'yes', weights: [600] });

    const installedCut = path.join(e.ctx.paths.fontsPath(), 'work_sans', 'WorkSans-SemiBold.ttf');
    await expect(fsp.access(installedCut)).resolves.toBeUndefined();
    const cuts = (await Font.weightsFor('Work Sans', e.ctx)).map((cut) => [cut.style, cut.weight]);
    expect(cuts).toContainEqual(['SemiBold', 600]);
  });

  it('leaves the cut alone once the directory holds the weight', async () => {
    const e = await env();
    await writeFormula(e, 'work_sans', workSansFormula());
    await Font.install('Work Sans', e.ctx, { confirmation: 'yes', weights: [600] });
    const installedCut = path.join(e.ctx.paths.fontsPath(), 'work_sans', 'WorkSans-SemiBold.ttf');
    const stamped = (await fsp.stat(installedCut)).mtimeMs;

    await Font.install('Work Sans', e.ctx, { confirmation: 'yes', weights: [600] });

    expect((await fsp.stat(installedCut)).mtimeMs).toBe(stamped);
  });
});

describe('a weights request the named-instance families satisfy', () => {
  function sourceSansFormula(): Record<string, unknown> {
    return {
      name: 'source_sans_3',
      schema_version: 5,
      resources: {
        ttf_static: {
          name: 'ttf_static',
          source: 'google',
          family: 'Source Sans 3',
          files: [`${baseUrl}/source_sans_3/regular.ttf`, `${baseUrl}/source_sans_3/semibold.ttf`],
          format: 'ttf',
        },
      },
      fonts: [
        {
          name: 'Source Sans 3',
          styles: [
            {
              family_name: 'Source Sans 3',
              type: 'Regular',
              font: 'SourceSans3-Regular.ttf',
              source_font: 'regular.ttf',
              formats: ['ttf'],
              weight: 400,
              source_resource: 'ttf_static',
            },
          ],
        },
        {
          name: 'Source Sans 3 SemiBold',
          styles: [
            {
              family_name: 'Source Sans 3 SemiBold',
              type: 'Regular',
              font: 'SourceSans3-SemiBold.ttf',
              source_font: 'semibold.ttf',
              formats: ['ttf'],
              weight: 600,
              source_resource: 'ttf_static',
            },
          ],
        },
      ],
    };
  }

  it('installs the named-instance family static cut for the requested weight', async () => {
    const e = await env();
    await writeFormula(e, 'source_sans_3', sourceSansFormula());

    await Font.install('Source Sans 3', e.ctx, { confirmation: 'yes', weights: [400, 600] });

    const dir = path.join(e.ctx.paths.fontsPath(), 'source_sans_3');
    await expect(fsp.access(path.join(dir, 'SourceSans3-Regular.ttf'))).resolves.toBeUndefined();
    await expect(fsp.access(path.join(dir, 'SourceSans3-SemiBold.ttf'))).resolves.toBeUndefined();
  });

  it('warns instead of raising for a weight the family cannot reach', async () => {
    const e = await env();
    await writeFormula(e, 'source_sans_3', sourceSansFormula());

    const paths = await Font.install('Source Sans 3', e.ctx, {
      confirmation: 'yes',
      weights: [650],
    });

    expect(paths.length).toBeGreaterThan(0);
    expect(e.ui.lines.some((line) => line.includes('cannot reach weight 650'))).toBe(true);
  });
});

describe('a weights request the width-combined families satisfy', () => {
  it('installs the sibling family static cut for the requested weight', async () => {
    const e = await env();
    await writeFormula(e, 'noto_sans_ext', {
      name: 'noto_sans_ext',
      schema_version: 5,
      resources: {
        noto: {
          name: 'noto',
          source: 'google',
          family: 'Noto Sans Condensed',
          files: [
            `${baseUrl}/noto/condensed.ttf`,
            `${baseUrl}/noto/condensed-light.ttf`,
          ],
          format: 'ttf',
        },
      },
      fonts: [
        {
          name: 'Noto Sans Condensed',
          styles: [
            {
              family_name: 'Noto Sans Condensed',
              type: 'Regular',
              font: 'NotoSans-Condensed.ttf',
              source_font: 'condensed.ttf',
              formats: ['ttf'],
              source_resource: 'noto',
            },
          ],
        },
        {
          name: 'Noto Sans Condensed Light',
          styles: [
            {
              family_name: 'Noto Sans Condensed Light',
              type: 'Regular',
              font: 'NotoSans-CondensedLight.ttf',
              source_font: 'condensed-light.ttf',
              formats: ['ttf'],
              source_resource: 'noto',
            },
          ],
        },
      ],
    });

    await Font.install('Noto Sans Condensed', e.ctx, { confirmation: 'yes', weights: [300] });

    const light = path.join(
      e.ctx.paths.fontsPath(),
      'noto_sans_ext',
      'NotoSans-CondensedLight.ttf',
    );
    await expect(fsp.access(light)).resolves.toBeUndefined();
  });
});

describe('static default install', () => {
  it('migrates a stale variable install when the formula offers statics', async () => {
    const e = await env();
    await writeFormula(e, 'work_sans', workSansFormula());
    const dir = path.join(e.ctx.paths.fontsPath(), 'work_sans');
    const stale = path.join(dir, 'WorkSans-VF.ttf');
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(stale, variableFont);
    await writeInstalledIndex(e, 'fontist', [
      {
        path: stale,
        family_name: 'Work Sans',
        type: 'Regular',
        format: 'ttf',
        variable_font: true,
        variable_axes: ['wght'],
      },
    ]);

    await Font.install('Work Sans', e.ctx, { confirmation: 'yes' });

    await expect(fsp.access(path.join(dir, 'WorkSans-Regular.ttf'))).resolves.toBeUndefined();
    await expect(fsp.access(stale)).rejects.toThrow();
  });

  it('keeps the variable file that is a style only cut', async () => {
    const e = await env();
    const formula = workSansFormula();
    // Only a variable style: no static for the family.
    (formula as { fonts: { styles: Record<string, unknown>[] }[] }).fonts[0]!.styles =
      (formula as { fonts: { styles: Record<string, unknown>[] }[] }).fonts[0]!.styles.filter(
        (style) => style['variable_font'] === true,
      );
    (formula as { resources: Record<string, unknown> }).resources = {
      ttf_variable: (formula as { resources: Record<string, Record<string, unknown>> }).resources['ttf_variable'],
    };
    await writeFormula(e, 'work_sans', formula);

    await Font.install('Work Sans', e.ctx, { confirmation: 'yes' });

    const installed = path.join(e.ctx.paths.fontsPath(), 'work_sans', 'WorkSans[wght].ttf');
    await expect(fsp.access(installed)).resolves.toBeUndefined();
  });
});

describe('Manifest surfaces', () => {
  it('rejects unknown font options in a manifest', () => {
    expect(() =>
      Manifest.fromObject({ 'Work Sans': { styles: ['Regular'], bogus: 1 } }),
    ).toThrow(ManifestCouldNotBeReadError);
  });

  it('accepts the plain styles-list form', () => {
    const manifest = Manifest.fromObject({ 'Work Sans': ['Regular', 'Bold'] });
    expect(manifest.fonts[0]!.styles).toEqual(['Regular', 'Bold']);
  });

  it('builds a FormatSpec with weights and variant options', () => {
    const manifest = Manifest.fromObject({
      'Work Sans': { styles: ['Regular'], weights: [400, 600], variable: true, all_variants: false },
    });
    const spec = manifest.fonts[0]!.formatSpec();
    expect(spec.weights).toEqual([400, 600]);
    expect(spec.variableRequested()).toBe(true);
  });

  it('does not reinstall a manifest font whose located cuts satisfy the spec', async () => {
    const e = await env();
    const fontPath = path.join(e.ctx.paths.fontsPath(), 'overpass', 'overpass-regular.otf');
    await fsp.mkdir(path.dirname(fontPath), { recursive: true });
    await fsp.writeFile(fontPath, staticFont);
    await writeFormula(e, 'overpass', {
      name: 'Overpass',
      schema_version: 5,
      fonts: [
        {
          name: 'Overpass',
          styles: [
            { family_name: 'Overpass', type: 'Regular', font: 'overpass-regular.otf' },
          ],
        },
      ],
      resources: { r: { urls: ['https://example.invalid/r.zip'] } },
    });
    await writeInstalledIndex(e, 'fontist', [
      { path: fontPath, family_name: 'Overpass', type: 'Regular', format: 'otf' },
    ]);
    const stamped = (await fsp.stat(fontPath)).mtimeMs;
    const manifest = Manifest.fromObject({ Overpass: null });

    const located = await manifest.install(e.ctx, { confirmation: 'yes', interactive: false });

    expect(located[0]!.styles[0]!.paths).toEqual([fontPath]);
    expect((await fsp.stat(fontPath)).mtimeMs).toBe(stamped);
  });

  it('installs a manifest weights option and locates the requested cut', async () => {
    const e = await env();
    await writeFormula(e, 'work_sans', workSansFormula());
    const manifest = Manifest.fromObject({
      'Work Sans': { styles: ['Regular'], weights: [600] },
    });

    const located = await manifest.install(e.ctx, { confirmation: 'yes', interactive: false });

    expect(
      located[0]!.styles.some((style) => style.type === 'SemiBold' && style.weight === 600),
    ).toBe(true);
  });

  it('locates one path per style and weight through the manifest response', async () => {
    const e = await env();
    const fontPath = path.join(e.ctx.paths.fontsPath(), 'overpass', 'overpass-regular.otf');
    await fsp.mkdir(path.dirname(fontPath), { recursive: true });
    await fsp.writeFile(fontPath, staticFont);
    await writeInstalledIndex(e, 'fontist', [
      { path: fontPath, family_name: 'Overpass', type: 'Regular', format: 'otf' },
    ]);

    const located = await new ManifestFont({ name: 'Overpass' }).toResponse(e.ctx, true);

    expect(located.styles[0]!.weight).toBe(400);
    expect(located.styles[0]!.paths).toEqual([fontPath]);
  });
});

describe('FontInstaller static/variable selection', () => {
  async function installerFor(
    e: TestEnv,
    spec: FormatSpec | null,
    fontName = 'Work Sans',
  ): Promise<FontInstaller> {
    await writeFormula(e, 'work_sans', workSansFormula());
    const formula = (await new FormulaRepository(e.ctx).findByKey('work_sans'))!;
    return new FontInstaller(e.ctx, formula, { fontName, formatSpec: spec });
  }

  it('installs only the static file for a plain request', async () => {
    const e = await env();
    const installer = await installerFor(e, null);
    const paths = await installer.install('yes');
    expect(paths!.map((p) => path.basename(p))).toEqual(['WorkSans-Regular.ttf']);
  });

  it('installs only the variable file when variable is requested', async () => {
    const e = await env();
    const installer = await installerFor(e, new FormatSpec({ variable: true }));
    const paths = await installer.install('yes');
    expect(paths!.map((p) => path.basename(p))).toEqual(['WorkSans[wght].ttf']);
  });

  it('installs both variants when all_variants is requested', async () => {
    const e = await env();
    const installer = await installerFor(e, new FormatSpec({ allVariants: true }));
    const paths = await installer.install('yes');
    expect(paths!.map((p) => path.basename(p)).sort()).toEqual([
      'WorkSans-Regular.ttf',
      'WorkSans[wght].ttf',
    ]);
  });

  it('installs only static when static is requested', async () => {
    const e = await env();
    const installer = await installerFor(e, new FormatSpec({ variable: false }));
    const paths = await installer.install('yes');
    expect(paths!.map((p) => path.basename(p))).toEqual(['WorkSans-Regular.ttf']);
  });
});
