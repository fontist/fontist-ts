import type { FontistContext } from '../context.js';
import type { FormatMatcher } from '../formula/formatMatcher.js';
import type { SystemIndexFont } from '../index/installed/systemIndexFont.js';
import { FontistIndex, SystemIndex, UserIndex } from '../index/installed/collectionIndexes.js';
import { scanFontPaths, scanFontTargets } from './pathScanning.js';
import { systemFontScanTargets } from './systemFontsData.js';
import { defaultUserFontPath } from './fontDirs.js';
import { equalsIgnoreCase } from '../util/compare.js';
import { pureWeightName } from '../formula/weights.js';
import type { LocatedFontEntry } from '../formula/manifestSelection.js';

export interface FoundStyle extends LocatedFontEntry {
  path: string;
  fullName: string | null;
  familyName: string | null;
  subfamily: string | null;
  preferredFamilyName: string | null;
  preferredSubfamilyName: string | null;
  format: string | null;
  variableFont: boolean;
  variableAxes: string[];
  collectionIndex: number | null;
}

function toFoundStyle(entry: SystemIndexFont): FoundStyle {
  return {
    path: entry.path,
    fullName: entry.fullName,
    familyName: entry.familyName,
    subfamily: entry.subfamily,
    preferredFamilyName: entry.preferredFamilyName,
    preferredSubfamilyName: entry.preferredSubfamilyName,
    format: entry.format,
    variableFont: entry.isVariable,
    variableAxes: entry.variableAxes,
    collectionIndex: entry.collectionIndex,
  };
}

interface IndexSet {
  fontist: FontistIndex;
  user: UserIndex;
  system: SystemIndex;
}

/** System-wide font discovery over the three installed-font indexes.
 * Index instances and find results are memoized per instance (Ruby's
 * Singleton indexes + `find_styles` cache). */
export class SystemFont {
  private readonly ctx: FontistContext;
  private indexSet: IndexSet | null = null;
  private findStylesCache: Map<string, FoundStyle[]> | null = null;
  private findStylesCacheEnabled = false;

  constructor(ctx: FontistContext) {
    this.ctx = ctx;
  }

  /** Paths of fonts with the given family name across all scopes. */
  async find(name: string): Promise<string[] | null> {
    const styles = await this.findStyles(name);
    if (styles === null) return null;
    const paths = Array.from(new Set(styles.map((entry) => entry.path)));
    return paths.length > 0 ? paths : null;
  }

  /** Styles matching name/style across all scopes, deduped by path.
   * Results are memoized per (name, style) like Ruby's find_styles cache. */
  async findStyles(
    name: string,
    style: string | null = null,
    formatMatcher: FormatMatcher | null = null,
  ): Promise<FoundStyle[] | null> {
    const cacheKey = `${name}:${style ?? ''}:${formatMatcher ? 'fmt' : ''}`;
    if (this.findStylesCacheEnabled) {
      const cached = this.findStylesCache?.get(cacheKey);
      if (cached) return cached;
    }
    const entries = await this.findEntries(name, style, formatMatcher);
    const byFace = new Map<string, FoundStyle>();
    for (const entry of entries) {
      // Every face of a font collection shares the path but carries its own
      // weight (metanorma/metanorma-pdfa#134), so identity is path + face.
      const key = `${entry.path}\u0000${entry.collectionIndex ?? ''}`;
      if (!byFace.has(key)) {
        byFace.set(key, toFoundStyle(entry));
      }
    }
    const results = Array.from(byFace.values());
    if (this.findStylesCacheEnabled) {
      this.findStylesCache?.set(cacheKey, results);
    }
    return results.length > 0 ? results : null;
  }

  /** Cuts whose typographic family (name ID 16) is the requested family.
   * The v5 Google formulas declare each named instance as its own family
   * ("Source Sans 3 SemiBold"), which the default family bucket does not
   * reach; a locate request for the family wants them (fontist/fontist#591). */
  async typographicFamilyCuts(font: string, style: string | null = null): Promise<FoundStyle[]> {
    try {
      const entries = await this.allIndexEntries();
      return entries
        .filter(
          (entry) =>
            equalsIgnoreCase(entry.preferredFamilyName, font) &&
            (style === null || equalsIgnoreCase(entry.subfamily, style)),
        )
        .map(toFoundStyle);
    } catch {
      return [];
    }
  }

  /** Cuts whose RIBBI family extends the requested one by a pure weight
   * name: a width-combined family's weight instances carry the width-less
   * typographic family ("Noto Sans"), so a "Noto Sans Condensed" lookup
   * reaches its Light cut only through the cut's own family ("Noto Sans
   * Condensed Light") — the same shape the installer's named-instance
   * selection matches (fontist/fontist#607). A suffix that names more than
   * a weight ("Condensed Light") belongs to another family's tree and does
   * not join the plain one. */
  async siblingFamilyCuts(font: string, style: string | null = null): Promise<FoundStyle[]> {
    try {
      const prefix = `${font} `.toLowerCase();
      const entries = await this.allIndexEntries();
      return entries
        .filter((entry) => {
          const down = (entry.familyName ?? '').toLowerCase();
          if (!down.startsWith(prefix)) return false;
          const suffix = down.slice(prefix.length);
          return (
            pureWeightName(suffix) &&
            (style === null || equalsIgnoreCase(entry.subfamily, style))
          );
        })
        .map(toFoundStyle);
    } catch {
      return [];
    }
  }

  /** Every indexed installed face in index order (fontist, user, system) —
   * the candidate pool the manifest and weights kernels look families up
   * in. */
  async locatedEntries(): Promise<FoundStyle[]> {
    return (await this.allIndexEntries()).map(toFoundStyle);
  }

  private async allIndexEntries(): Promise<SystemIndexFont[]> {
    const set = this.indexSet ?? (this.indexSet = this.buildIndexes(null));
    const entries: SystemIndexFont[] = [];
    for (const index of [set.fontist, set.user, set.system]) {
      entries.push(...(await index.entries()));
    }
    return entries;
  }

  /** All font files visible to the system/user scopes. */
  async fontPaths(): Promise<string[]> {
    const targets = await systemFontScanTargets(this.ctx);
    targets.push({ dir: defaultUserFontPath(this.ctx.platform, this.ctx.env) });
    const systemFonts = await scanFontTargets(targets);
    const fontistFonts = await scanFontPaths([this.ctx.paths.fontsPath()]);
    return [...new Set([...systemFonts, ...fontistFonts])];
  }

  enableFindStylesCache(): this {
    this.findStylesCache = new Map();
    this.findStylesCacheEnabled = true;
    return this;
  }

  resetFindStylesCache(): void {
    this.findStylesCache = new Map();
  }

  disableFindStylesCache(): void {
    this.findStylesCache = null;
    this.findStylesCacheEnabled = false;
  }

  /** Memoized indexes are reused only for the plain (matcher-less) case;
   * a matcher changes filtering, matching Ruby's fixed-per-process singletons. */
  private async findEntries(
    name: string,
    style: string | null,
    formatMatcher: FormatMatcher | null,
  ): Promise<SystemIndexFont[]> {
    const set =
      formatMatcher === null
        ? (this.indexSet ??= this.buildIndexes(null))
        : this.buildIndexes(formatMatcher);
    const results: SystemIndexFont[] = [];
    for (const index of [set.fontist, set.user, set.system]) {
      results.push(...((await index.find(name, style)) ?? []));
    }
    return results;
  }

  private buildIndexes(formatMatcher: FormatMatcher | null): IndexSet {
    const userDir = defaultUserFontPath(this.ctx.platform, this.ctx.env);
    return {
      fontist: new FontistIndex(this.ctx, formatMatcher),
      user: new UserIndex(this.ctx, userDir, formatMatcher),
      system: new SystemIndex(this.ctx, formatMatcher),
    };
  }
}
