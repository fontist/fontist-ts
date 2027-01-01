import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { FontistContext } from '../context.js';
import { FONTIST_VERSION } from '../context.js';
import {
  FontistVersionError,
  InvalidResourceError,
  LicensingError,
  PlatformMismatchError,
  TranscodeLicenseNotAcceptedError,
} from '../errors/errors.js';
import { compareVersions, equalsIgnoreCase, fnmatchSuffix } from '../util/compare.js';
import { safeFilenameTruncate } from '../util/safeFilename.js';
import { FormatMatcher } from '../formula/formatMatcher.js';
import type { FormatSpec } from '../formula/formatSpec.js';
import type { Formula } from '../formula/formula.js';
import type { FontStyle, Resource } from '../formula/models.js';
import {
  createInstallLocation,
  type BaseLocation,
  type InstallLocationType,
} from '../locations/installLocation.js';
import { FontistIndex } from '../index/installed/collectionIndexes.js';
import { FontFile } from '../fonts/fontFile.js';
import { SfntFont } from '../fonts/sfnt/sfntFont.js';
import { fileWeight } from '../formula/fileWeight.js';
import {
  kernelFormulaFrom,
  kernelPlanInstall,
  type KernelInstancingRequest,
  type KernelPlanStyle,
} from '../kernel/api.js';
import { sharedFontisan } from '../engine/node.js';
import {
  defaultTranscoderRegistry,
  checkTranscodeLicense,
} from './transcode.js';
import { ResourceInstallerRegistry } from './resourceInstallers.js';

export interface FontInstallerOptions {
  fontName?: string | null;
  noProgress?: boolean;
  location?: InstallLocationType | null;
  formatSpec?: FormatSpec | null;
  confirmation?: string | null;
}

/** Installs a formula: gates (platform, fontist version, license) followed by
 * resource download/extraction, per-style resource resolution, static/variable
 * selection, weights requests (fontist/fontist#591/#607), and copying matched
 * files into the location. */
export class FontInstaller {
  private readonly ctx: FontistContext;
  private readonly formula: Formula;
  private readonly fontName: string | null;
  private readonly noProgress: boolean;
  private readonly location: BaseLocation;
  private readonly formatSpec: FormatSpec | null;
  private readonly confirmationOption: string | null;
  private readonly resourceInstallers = new ResourceInstallerRegistry();
  private confirmation: string | null = null;
  private targetFilenamesCache: Map<string, string> | null = null;

  constructor(ctx: FontistContext, formula: Formula, options: FontInstallerOptions = {}) {
    this.ctx = ctx;
    this.formula = formula;
    this.fontName = options.fontName ?? null;
    this.noProgress = options.noProgress ?? false;
    this.location = createInstallLocation(options.location ?? null, ctx, formula);
    this.formatSpec = options.formatSpec ?? null;
    this.confirmationOption = options.confirmation ?? null;
  }

  async install(confirmation: string | null = null): Promise<string[] | null> {
    this.confirmation = confirmation ?? this.confirmationOption;
    this.checkPlatform();
    this.checkFontistVersion();
    this.checkLicense();
    return this.installFont();
  }

  private checkPlatform(): void {
    if (!this.formula.compatibleWithPlatform(this.ctx.platform)) {
      throw new PlatformMismatchError(
        this.fontName ?? this.formula.name ?? this.formula.key(),
        this.formula.platforms,
        this.ctx.platform,
      );
    }
  }

  private checkFontistVersion(): void {
    const min = this.formula.minFontist;
    if (min !== null && compareVersions(FONTIST_VERSION, min) < 0) {
      throw new FontistVersionError(
        `Formula "${this.formula.key()}" requires fontist >= ${min}, ` +
          `but the current version is ${FONTIST_VERSION}. Please upgrade fontist.`,
      );
    }
  }

  private checkLicense(): void {
    if (!this.formula.licenseRequired()) return;
    if (this.formula.licensedForCurrentPlatform(this.ctx.platform)) return;
    if (this.confirmation?.toLowerCase() !== 'yes') {
      throw new LicensingError();
    }
  }

  private async installFont(): Promise<string[] | null> {
    const fontsPaths = await this.doInstallFont();
    await this.removeStaleVariableFiles(fontsPaths);
    return fontsPaths.length > 0 ? fontsPaths : null;
  }

  private async doInstallFont(): Promise<string[]> {
    this.ctx.ui.say(`Installing from formula "${this.formula.key()}".`);
    const fontsPaths: string[] = [];
    if (this.formula.resources.length === 0) return fontsPaths;

    for (const [resource, styles] of this.styleResourceGroups()) {
      await this.installStyleGroup(resource, styles, fontsPaths);
    }
    await this.satisfyRequestedWeights(fontsPaths);
    return fontsPaths;
  }

  // ── style selection ─────────────────────────────────────────────────────

  private styles(): FontStyle[] {
    return this.formula
      .allFonts()
      .filter(
        (font) =>
          this.fontName === null ||
          equalsIgnoreCase(font.name, this.fontName),
      )
      .flatMap((font) => font.styles);
  }

  private selectedStyles(): FontStyle[] {
    let styles = this.styles();
    if (this.formula.isV5()) {
      styles = this.stylesInRequestedFormat(styles);
    }
    return this.preferStaticStyles(styles);
  }

  /** With no explicit static/variable request, styles of a font that offers
   * both variants collapse to the static ones. */
  private preferStaticStyles(styles: FontStyle[]): FontStyle[] {
    if (this.formatSpec?.variable === true) return styles;
    if (this.formatSpec?.allVariants) return styles;
    if (!this.formula.isV5()) return styles;

    const byFamily = new Map<string, FontStyle[]>();
    for (const style of styles) {
      const key = (style.familyName ?? '').toLowerCase();
      const group = byFamily.get(key) ?? [];
      group.push(style);
      byFamily.set(key, group);
    }
    return styles.filter((style) => {
      const siblings = byFamily.get((style.familyName ?? '').toLowerCase()) ?? [];
      return !(siblings.some((s) => !s.isVariableFont()) && style.isVariableFont());
    });
  }

  private stylesInRequestedFormat(styles: FontStyle[]): FontStyle[] {
    if (!this.formatSpec?.hasConstraints()) return styles;
    const matching = new FormatMatcher(this.formatSpec).filterStyles(styles);
    if (matching.length > 0 || this.formatSpec.variableRequested()) return matching;
    return this.formatSpec.format ? styles : matching;
  }

  /** Groups the selected styles by the resource each one's file lives in. */
  private styleResourceGroups(): [Resource, FontStyle[]][] {
    const groups = new Map<Resource, FontStyle[]>();
    for (const style of this.selectedStyles()) {
      const resource = this.resourceForStyle(style);
      const group = groups.get(resource) ?? [];
      group.push(style);
      groups.set(resource, group);
    }
    return Array.from(groups.entries());
  }

  /** Resolution order: named by the style, then by file membership, then by
   * the requested format (conversion path), then the first resource. */
  private resourceForStyle(style: FontStyle): Resource {
    const resources = this.formula.resources;
    if (style.sourceResource) {
      const named = resources.find((r) => r.name === style.sourceResource);
      if (named) return named;
    }
    const byFile = resources.find((r) =>
      r.files.some(
        (f) =>
          safeFilenameTruncate(path.basename(f)) === this.sourceName(style),
      ),
    );
    if (byFile) return byFile;
    const byFormat = this.formatSpec?.format
      ? resources.find((r) => r.format === this.formatSpec?.format)
      : undefined;
    const chosen = byFormat ?? resources[0];
    if (!chosen) {
      throw new InvalidResourceError(
        `Formula "${this.formula.key()}" has no resource for style ${style.font ?? ''}`,
      );
    }
    return chosen;
  }

  /** The name the style's source file is written under: the 255-byte cut of
   * source_font (or font), which is what the download cache produces. */
  private sourceName(style: FontStyle): string {
    return safeFilenameTruncate(style.sourceFont ?? style.font ?? '');
  }

  private targetFilenames(): Map<string, string> {
    if (!this.targetFilenamesCache) {
      const map = new Map<string, string>();
      for (const font of this.formula.allFonts()) {
        for (const style of font.styles) {
          const source = style.sourceFont ?? style.font;
          if (source && style.font) map.set(safeFilenameTruncate(source), style.font);
        }
      }
      this.targetFilenamesCache = map;
    }
    return this.targetFilenamesCache;
  }

  // ── style groups ────────────────────────────────────────────────────────

  private async installStyleGroup(
    resource: Resource,
    styles: FontStyle[],
    fontsPaths: string[],
  ): Promise<void> {
    const expected = styles.map((style) => this.sourceName(style));
    const seen = new Set<string>();
    const installer = this.resourceInstallers.create(
      resource.source,
      this.ctx,
      resource,
      { noProgress: this.noProgress },
    );

    await installer.files(expected, async (filePath) => {
      const basename = safeFilenameTruncate(path.basename(filePath));
      seen.add(basename);
      if (!expected.includes(basename)) return;
      if (!this.isInFontDirectory(filePath)) return;
      const installed = await this.installFontFile(filePath);
      if (installed) fontsPaths.push(installed);
    });

    for (const name of expected) {
      if (!seen.has(name)) {
        this.ctx.ui.warn(`Font file not found in ${resource.name ?? ''}: ${name}`);
      }
    }
  }

  private isInFontDirectory(filePath: string): boolean {
    const pattern = this.subdirectoryPattern();
    if (pattern === null) return true;
    return fnmatchSuffix(pattern, path.dirname(filePath));
  }

  private subdirectoryPattern(): string | null {
    const subdirs = this.formula.extract
      .flatMap((extract) => extract.options)
      .map((option) => option.fontsSubDir)
      .filter((dir): dir is string => dir !== null)
      .map((dir) => dir.replace(/\/+$/, ''));
    if (subdirs.length === 0) return null;
    return `*${subdirs[0]}`;
  }

  // ── file install / preparation ──────────────────────────────────────────

  private async installFontFile(
    sourcePath: string,
    explicitTargetName?: string,
  ): Promise<string> {
    const base = path.basename(sourcePath);
    const mapped =
      this.targetFilenames().get(base) ??
      this.targetFilenames().get(safeFilenameTruncate(base));
    let currentName = explicitTargetName ?? mapped ?? safeFilenameTruncate(base);
    let currentPath = sourcePath;

    const workdir = await fsp.mkdtemp(path.join(os.tmpdir(), 'fontist-prep-'));
    try {
      if (this.formatSpec?.instanceRequested()) {
        this.checkTranscodeLicenseWarning();
        const coordinates = this.formatSpec.instanceCoordinates();
        currentName = instanceFileName(currentName, coordinates);
        const out = path.join(workdir, currentName);
        const bytes = await fsp.readFile(currentPath);
        const instance = (await sharedFontisan()).instance(bytes, coordinates);
        await fsp.writeFile(out, instance);
        currentPath = out;
      }

      const sourceFormat = detectFontFormat(currentPath);
      const requestedFormat = this.formatSpec?.format ?? null;
      if (requestedFormat !== null && requestedFormat !== sourceFormat) {
        checkTranscodeLicense(this.confirmation);
        const transcoder = defaultTranscoderRegistry().require(
          sourceFormat,
          requestedFormat,
        );
        const converted = await transcoder.convert(currentPath, requestedFormat, {
          outputDir: workdir,
          keepOriginal: true,
        });
        currentName = currentName.replace(/\.[^.]*$/, `.${requestedFormat}`);
        currentPath = converted;
      }

      return await this.location.installFont(currentPath, currentName);
    } finally {
      await fsp.rm(workdir, { recursive: true, force: true });
    }
  }

  /** Check and warn about license implications for instancing (Ruby
   * `check_transcode_license_warning!`). */
  private checkTranscodeLicenseWarning(): void {
    if (!this.formula.licenseRequired()) return;
    if (this.confirmation?.toLowerCase() !== 'yes') {
      throw new TranscodeLicenseNotAcceptedError();
    }
    this.ctx.ui.warn(
      '\n============================================================\n' +
        'LICENSE TRANSCODING NOTICE\n' +
        '============================================================\n' +
        'You are transcoding a font that requires a license agreement.\n' +
        'Some font licenses do not permit conversion or modification,\n' +
        'of which transcoding is a type. Please ensure your use of\n' +
        'this font complies with the license terms.\n' +
        '============================================================\n',
    );
  }

  // ── weights request (fontist/fontist#591/#607) ──────────────────────────

  /** A weights request names cuts the formula may not ship. Every weight a
   * named-instance family (or width-combined sibling) declares is installed
   * from its own static files; a weight none reaches is instanced from the
   * family's variable file; a weight the file cannot reach warns, never
   * raises. The plan (which styles satisfy the request, which variable
   * instancing requests remain, which weights are unreachable) is the
   * fontist-rs kernel's decision; this method performs the IO. */
  private async satisfyRequestedWeights(fontsPaths: string[]): Promise<void> {
    const requested = this.formatSpec?.weights ?? [];
    if (requested.length === 0) return;

    const present = await this.weightsInFormulaDirectory();
    const family = this.fontName ?? this.formula.name ?? '';
    const plan = kernelPlanInstall(kernelFormulaFrom(this.formula), family, requested, present);

    const namedStyles = this.planStyles(plan.styles);
    if (namedStyles.length > 0) {
      const groups = new Map<Resource, FontStyle[]>();
      for (const style of namedStyles) {
        const resource = this.resourceForStyle(style);
        const group = groups.get(resource) ?? [];
        group.push(style);
        groups.set(resource, group);
      }
      for (const [resource, group] of groups) {
        await this.installStyleGroup(resource, group, fontsPaths);
      }
    }

    const successfulWeights = new Set<number>();
    for (const request of plan.instances) {
      const style = this.variableStyleFor(request);
      if (style === null) continue;
      try {
        const cut = await this.instanceStyleAtWeight(style, request.weight);
        if (cut) {
          fontsPaths.push(cut);
          successfulWeights.add(request.weight);
        }
      } catch (err) {
        this.ctx.ui.warn(
          `Could not instance ${style.familyName ?? ''} at weight ${request.weight}: ` +
            `${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const stillMissing =
      plan.unreachable.length > 0
        ? plan.unreachable
        : [...new Set(plan.instances.map((request) => request.weight))].filter(
            (weight) => !successfulWeights.has(weight),
          );
    if (stillMissing.length === 0) return;
    this.ctx.ui.warn(
      `Formula ${this.formula.key()} cannot reach weight ${stillMissing.join(', ')} ` +
        `for ${this.fontName ?? this.formula.name ?? this.formula.key()}; installed what it has`,
    );
  }

  /** The formula styles the kernel's plan selected for installation. */
  private planStyles(planned: KernelPlanStyle[]): FontStyle[] {
    const styles = this.formula.allFonts().flatMap((font) => font.styles);
    const used = new Set<FontStyle>();
    const result: FontStyle[] = [];
    for (const entry of planned) {
      const exact = styles.find(
        (style) =>
          !used.has(style) &&
          (style.familyName ?? '') === entry.family_name &&
          (style.type ?? '') === entry.type &&
          (style.font ?? null) === (entry.font ?? null) &&
          (style.sourceFont ?? null) === (entry.source_font ?? null),
      );
      const loose =
        exact ??
        styles.find(
          (style) =>
            !used.has(style) &&
            (style.familyName ?? '') === entry.family_name &&
            (style.type ?? '') === entry.type,
        );
      if (loose) {
        used.add(loose);
        result.push(loose);
      }
    }
    return result;
  }

  /** The formula style an instancing request names. */
  private variableStyleFor(request: KernelInstancingRequest): FontStyle | null {
    const styles = this.formula
      .allFonts()
      .flatMap((font) => font.styles)
      .filter((style) => style.isVariableFont());
    return (
      styles.find(
        (style) =>
          (style.familyName ?? '') === request.family_name &&
          (style.type ?? '') === request.type &&
          (style.font ?? null) === (request.font ?? null) &&
          (style.sourceFont ?? null) === (request.source_font ?? null),
      ) ??
      styles.find(
        (style) =>
          (style.familyName ?? '') === request.family_name &&
          (style.type ?? '') === request.type,
      ) ??
      null
    );
  }

  private async weightsInFormulaDirectory(): Promise<number[]> {
    const weights: number[] = [];
    try {
      const base = this.location.basePath();
      const prefix = base.endsWith(path.sep) ? base : base + path.sep;
      const entries = await new FontistIndex(this.ctx).entries();
      for (const font of entries) {
        if (font.isVariable) continue;
        if (!font.path.startsWith(prefix)) continue;
        const weight = await fileWeight(font.path, font.collectionIndex);
        if (weight !== null) weights.push(weight);
      }
    } catch {
      return [];
    }
    return weights;
  }

  private async instanceStyleAtWeight(
    style: FontStyle,
    weight: number,
  ): Promise<string | null> {
    const name = style.sourceFont ?? style.font;
    if (!name) return null;
    const resource = this.resourceForStyle(style);
    const installer = this.resourceInstallers.create(
      resource.source,
      this.ctx,
      resource,
      { noProgress: this.noProgress },
    );
    let installed: string | null = null;
    await installer.files([name], async (filePath) => {
      installed = await this.installInstance(filePath, weight);
    });
    return installed;
  }

  /** Produce a static cut at `wght=weight` through the vendored fontisan
   * engine and install it under its own PostScript name (Ruby
   * `install_instance`), so it is never mistaken for the variable file it
   * was made from. */
  private async installInstance(
    sourcePath: string,
    weight: number,
  ): Promise<string | null> {
    const bytes = await fsp.readFile(sourcePath);
    const out = (await sharedFontisan()).instance(bytes, { wght: weight });
    const ext = path.extname(sourcePath);
    let name = '';
    try {
      name = new SfntFont(out).postScriptName() ?? '';
    } catch {
      name = '';
    }
    if (!name) name = path.basename(sourcePath, ext);
    const safe = name.replace(/[^A-Za-z0-9._-]/g, '_');
    const filename = `${safe}${ext}`;
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'fontist-weights-'));
    try {
      const named = path.join(dir, filename);
      await fsp.writeFile(named, out);
      return await this.installFontFile(named, filename);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  }

  // ── stale variable migration (fontist/fontist#591) ──────────────────────

  private async removeStaleVariableFiles(installedPaths: string[]): Promise<void> {
    if (this.formatSpec?.variableRequested() || this.formatSpec?.allVariants) return;
    if (this.location.locationType() !== 'fontist') return;
    if (this.formula.key().length === 0) return;
    let installedStatic = false;
    for (const fontPath of installedPaths) {
      if (!(await this.variableFile(fontPath))) {
        installedStatic = true;
        break;
      }
    }
    if (!installedStatic) return;

    const written = new Set(installedPaths.map((fontPath) => path.resolve(fontPath)));
    const base = this.location.basePath();
    const prefix = base.endsWith(path.sep) ? base : base + path.sep;
    try {
      const entries = await new FontistIndex(this.ctx).entries();
      for (const font of entries) {
        if (!font.isVariable) continue;
        if (!font.path.startsWith(prefix)) continue;
        if (written.has(path.resolve(font.path))) continue;
        await this.location.uninstallFont(path.basename(font.path));
      }
    } catch (err) {
      this.ctx.ui.debug(`Stale variable cleanup skipped: ${String(err)}`);
    }
  }

  private async variableFile(fontPath: string): Promise<boolean> {
    try {
      return (await FontFile.fromPath(fontPath)).isVariable;
    } catch {
      return false;
    }
  }

  locationType(): InstallLocationType {
    return this.location.locationType();
  }

  /** The target location (for permission warnings before install). */
  getLocation(): BaseLocation {
    return this.location;
  }
}

function detectFontFormat(filePath: string): string {
  const extension = path.extname(filePath).replace('.', '').toLowerCase();
  return ['ttf', 'otf', 'woff', 'woff2', 'ttc', 'otc', 'dfont'].includes(extension)
    ? extension
    : 'ttf';
}

/** Ruby `FontOperations::Instance.file_name`: "Font[wght].ttf" at wght=300 →
 * "Font-wght300.ttf". */
function instanceFileName(name: string, coordinates: Record<string, number>): string {
  const ext = path.extname(name);
  const base = path.basename(name, ext).replace(/\[[^\]]*\]$/, '');
  const suffix = Object.entries(coordinates)
    .map(([tag, value]) => `${tag}${String(Number(value))}`)
    .join('-');
  return `${base}-${suffix}${ext}`;
}
