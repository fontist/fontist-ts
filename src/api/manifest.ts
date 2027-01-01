import * as yaml from 'yaml';
import type { FontistContext } from '../context.js';
import {
  ManifestCouldNotBeFoundError,
  ManifestCouldNotBeReadError,
  MissingFontError,
  PlatformMismatchError,
} from '../errors/errors.js';
import { type ModelDefinition, SerializableModel } from '../serialization/model.js';
import { FormatSpec, type FormatSpecFromOptions } from '../formula/formatSpec.js';
import { FormatMatcher } from '../formula/formatMatcher.js';
import { Font, type FontOptions } from './font.js';
import { SystemFont, type FoundStyle } from '../system/systemFont.js';
import { FormulaRepository } from '../formula/formulaRepository.js';
import { fileWeight } from '../formula/fileWeight.js';
import {
  fromKernelLocated,
  kernelEntriesForFamily,
  kernelManifestLocate,
  kernelManifestSelect,
  type KernelFileWeightRow,
  type KernelLocatedFont,
  type KernelManifestRequest,
} from '../kernel/api.js';

/** Font options a manifest entry can carry next to its styles (Ruby
 * `Manifest::FONT_OPTIONS`). */
export const FONT_OPTIONS: readonly string[] = [
  'format',
  'variable_axes',
  'prefer_variable',
  'variable',
  'all_variants',
  'transcode_path',
  'keep_original',
  'collection_index',
  'subset_unicodes',
  'subset_text',
  'fallback_to_original',
  'instance',
  'weights',
];

/** One manifest entry: a font name plus optional style list and format hints. */
export class ManifestFont extends SerializableModel {
  declare name: string | null;
  declare styles: string[];
  declare format: string | null;
  declare variableAxes: string[];
  declare preferVariable: boolean | null;
  declare variable: boolean | null;
  declare allVariants: boolean | null;
  declare transcodePath: string | null;
  declare keepOriginal: boolean | null;
  declare collectionIndex: number | null;
  declare subsetUnicodes: string | null;
  declare subsetText: string | null;
  declare fallbackToOriginal: boolean | null;
  declare instance: string | null;
  declare weights: number[];

  static override define(d: ModelDefinition) {
    d.attribute('name', 'string');
    d.attribute('styles', 'string', { collection: true, default: () => [] });
    d.attribute('format', 'string');
    d.attribute('variableAxes', 'string', { collection: true, default: () => [] });
    d.attribute('preferVariable', 'boolean', { default: () => false });
    d.attribute('variable', 'boolean');
    d.attribute('allVariants', 'boolean', { default: () => false });
    d.attribute('transcodePath', 'string');
    d.attribute('keepOriginal', 'boolean', { default: () => true });
    d.attribute('collectionIndex', 'integer');
    d.attribute('subsetUnicodes', 'string');
    d.attribute('subsetText', 'string');
    d.attribute('fallbackToOriginal', 'boolean', { default: () => false });
    d.attribute('instance', 'string');
    d.attribute('weights', 'integer', { collection: true, default: () => [] });

    d.mapping('name');
    d.mapping('styles');
    d.mapping('format');
    d.mapping('variableAxes', { to: 'variable_axes' });
    d.mapping('preferVariable', { to: 'prefer_variable' });
    d.mapping('variable');
    d.mapping('allVariants', { to: 'all_variants' });
    d.mapping('transcodePath', { to: 'transcode_path' });
    d.mapping('keepOriginal', { to: 'keep_original' });
    d.mapping('collectionIndex', { to: 'collection_index' });
    d.mapping('subsetUnicodes', { to: 'subset_unicodes' });
    d.mapping('subsetText', { to: 'subset_text' });
    d.mapping('fallbackToOriginal', { to: 'fallback_to_original' });
    d.mapping('instance');
    d.mapping('weights');
  }

  formatSpec(): FormatSpec {
    return FormatSpec.fromOptions(this as unknown as FormatSpecFromOptions);
  }

  /** Locates the entry's files: every style (or the untyped lookup when no
   * style is named), one static cut per style and weight, fontist-managed
   * first (Ruby `style_paths`). The selection runs in the fontist-rs
   * kernel over the installed-font pool; the host reads each candidate
   * face's OS/2 weight and supplies it. */
  async stylePaths(ctx: FontistContext, locations = false): Promise<FoundStyle[]> {
    const request = await this.manifestRequest(ctx, locations);
    return kernelManifestSelect(request).map((entry): FoundStyle => fromKernelLocated(entry));
  }

  /** Located cuts grouped by `[style label, weight]` (Ruby `group_paths`). */
  async groupPaths(
    ctx: FontistContext,
    locations = false,
  ): Promise<{ label: string; weight: number | null; fullName: string; paths: string[] }[]> {
    const request = await this.manifestRequest(ctx, locations);
    return kernelManifestLocate(request).map((cut) => ({
      label: cut.type,
      weight: cut.weight,
      fullName: cut.full_name,
      paths: cut.paths,
    }));
  }

  /** True when every located file fails the font's static/variant spec — so
   * installation must fetch files that actually match (Ruby
   * `unsatisfied_by_spec?`). */
  async unsatisfiedBySpec(ctx: FontistContext): Promise<boolean> {
    const located = await this.stylePaths(ctx, false);
    if (located.length === 0) return true;
    if (await this.staticDefaultShadowedByVariable(located, ctx)) return true;
    const spec = this.formatSpec();
    if (!spec.hasConstraints()) return false;
    const matcher = new FormatMatcher(spec);
    return located.every(
      (entry) =>
        !matcher.matchesIndexedFont({
          format: entry.format,
          isVariable: entry.variableFont,
          variableAxes: entry.variableAxes,
        }),
    );
  }

  async install(ctx: FontistContext, options: Omit<FontOptions, 'formatSpec' | 'force'> = {}): Promise<string[]> {
    return Font.install(this.name ?? '', ctx, {
      ...options,
      force: true,
      formatSpec: this.formatSpec(),
    });
  }

  async toResponse(ctx: FontistContext, locations = false): Promise<ManifestResponseFont> {
    const groups = await this.groupPaths(ctx, locations);
    return {
      name: this.name ?? '',
      styles: groups.map((group) => ({
        type: group.label,
        fullName: group.fullName,
        weight: group.weight,
        paths: group.paths,
      })),
    };
  }

  /** The kernel request for this entry: the full installed-font pool in
   * index order, the requested styles, the spec's selection contract and
   * the OS/2 weights the host read for the candidate faces. Per-style
   * missing lookups throw `MissingFontError` when `locations` is set, as
   * Ruby's `style_paths(locations: true)` does. */
  private async manifestRequest(
    ctx: FontistContext,
    locations: boolean,
  ): Promise<KernelManifestRequest> {
    const name = this.name ?? '';
    const systemFont = new SystemFont(ctx);
    const pool = await systemFont.locatedEntries();
    const requestedStyles = this.styles.length > 0 ? this.styles : [null];
    const candidates = new Map<string, KernelLocatedFont>();
    for (const style of requestedStyles) {
      const found = kernelEntriesForFamily(pool, name, style);
      if (found.length === 0) {
        if (locations) throw new MissingFontError(name, style);
        continue;
      }
      for (const entry of found) {
        candidates.set(`${entry.path}\u0000${entry.collection_index ?? ''}`, entry);
      }
    }
    const fileWeights: KernelFileWeightRow[] = [];
    for (const entry of candidates.values()) {
      const weight = await fileWeight(entry.path, entry.collection_index);
      if (weight !== null) fileWeights.push([entry.path, entry.collection_index, weight]);
    }
    const spec = this.formatSpec();
    return {
      family: name,
      styles: this.styles,
      located: pool,
      allVariants: spec.allVariants,
      variableRequested: spec.variableRequested(),
      fileWeights,
    };
  }

  private async staticDefaultShadowedByVariable(
    located: FoundStyle[],
    ctx: FontistContext,
  ): Promise<boolean> {
    const spec = this.formatSpec();
    if (spec.variableRequested()) return false;
    if (spec.allVariants) return false;
    if (!located.every((entry) => entry.variableFont)) return false;
    if (!located.some((entry) => entry.variableFont)) return false;
    return this.formulaOffersStaticVariant(ctx);
  }

  private async formulaOffersStaticVariant(ctx: FontistContext): Promise<boolean> {
    try {
      const formulas = await new FormulaRepository(ctx).findFormulasForFont(this.name ?? '');
      return formulas.some((formula) =>
        formula.allStyles().some((style) => !style.isVariableFont()),
      );
    } catch {
      return false;
    }
  }
}

export interface ManifestResponseStyle {
  type: string;
  fullName: string;
  weight: number | null;
  paths: string[];
}

export interface ManifestResponseFont {
  name: string;
  styles: ManifestResponseStyle[];
}

export interface ManifestLocateOptions {
  /** When true, missing fonts raise MissingFontError. */
  locations?: boolean;
  formatMatcher?: FormatMatcher | null;
}

/** A manifest of font requirements, loadable from YAML:
 * `{ "Crimson Text": { styles: [Regular, Italic] }, ... }`. */
export class Manifest {
  readonly fonts: ManifestFont[];

  constructor(fonts: ManifestFont[] = []) {
    this.fonts = fonts;
  }

  static fromObject(data: unknown): Manifest {
    const manifest = new Manifest();
    if (typeof data !== 'object' || data === null) return manifest;
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (Array.isArray(value)) {
        manifest.fonts.push(new ManifestFont({ styles: value, name: key }));
        continue;
      }
      if (typeof value !== 'object' || value === null) {
        manifest.fonts.push(new ManifestFont({ name: key }));
        continue;
      }
      const fields = value as Record<string, unknown>;
      const unknown = Object.keys(fields).filter(
        (option) => option !== 'styles' && !FONT_OPTIONS.includes(option),
      );
      if (unknown.length > 0) {
        throw new ManifestCouldNotBeReadError(
          `Unknown option(s) for '${key}': ${unknown.join(', ')}`,
        );
      }
      manifest.fonts.push(new ManifestFont({ ...fields, name: key }));
    }
    return manifest;
  }

  static fromYaml(text: string): Manifest {
    return Manifest.fromObject(yaml.parse(text));
  }

  static async fromFile(filePath: string): Promise<Manifest> {
    let text: string;
    try {
      text = await import('node:fs/promises').then((m) => m.readFile(filePath, 'utf8'));
    } catch {
      throw new ManifestCouldNotBeFoundError(`Manifest file not found: ${filePath}`);
    }
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      throw new ManifestCouldNotBeReadError(`Manifest file is empty: ${filePath}`);
    }
    try {
      return Manifest.fromYaml(trimmed);
    } catch (err) {
      if (err instanceof ManifestCouldNotBeReadError) throw err;
      throw new ManifestCouldNotBeReadError(`Manifest file could not be parsed: ${filePath} (${String(err)})`);
    }
  }

  toObject(): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const font of this.fonts) {
      const obj = font.toYamlObject();
      const name = obj.name;
      delete obj.name;
      result[String(name)] = obj;
    }
    return result;
  }

  /** Locates each requested font/style in the installed scopes. */
  async locate(ctx: FontistContext, options: ManifestLocateOptions = {}): Promise<ManifestResponseFont[]> {
    const response: ManifestResponseFont[] = [];
    for (const font of this.fonts) {
      response.push(await font.toResponse(ctx, options.locations ?? false));
    }
    return response;
  }

  /** Installs every font whose located files do not satisfy its spec, then
   * returns the located response. */
  async install(
    ctx: FontistContext,
    options: Omit<FontOptions, 'formatSpec' | 'force'> = {},
  ): Promise<ManifestResponseFont[]> {
    await this.validatePlatformCompatibility(ctx);
    for (const font of this.fonts) {
      const groups = await font.groupPaths(ctx, false);
      if (groups.length === 0 || (await font.unsatisfiedBySpec(ctx))) {
        await font.install(ctx, options);
      }
    }
    return this.locate(ctx, { locations: true });
  }

  private async validatePlatformCompatibility(ctx: FontistContext): Promise<void> {
    const repository = new FormulaRepository(ctx);
    for (const font of this.fonts) {
      const formulas = await repository.findFormulasForFont(font.name ?? '');
      if (formulas.length === 0) continue;
      if (!formulas.some((formula) => formula.compatibleWithPlatform(ctx.platform))) {
        throw new PlatformMismatchError(
          font.name ?? '',
          Array.from(new Set(formulas.flatMap((formula) => formula.platforms))),
          ctx.platform,
        );
      }
    }
  }
}
