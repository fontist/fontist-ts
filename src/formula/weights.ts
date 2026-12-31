/**
 * Numeric font-weight resolution, mirroring the Ruby gem's `Fontist::Weights`
 * (fontist/fontist#575).
 *
 * Two layers:
 * - Layer 2 — a formula style's `weight:` declaration (the override channel
 *   for file-metadata disagreements and nonstandard style names).
 * - Layer 1 — the installed file's OS/2.usWeightClass (Tier 1), cross-checked
 *   against the canonical CSS name mapping of the style name (Tier 2). A
 *   disagreement without a declaration is the file's value standing.
 *
 * `fileWeight()` lives in `./fileWeight.ts` (it reads font binaries); this
 * module is pure and browser-safe.
 */

/** CSS font-weight keywords to numeric weights (CSS Fonts Level 3 absolute
 * keyword mappings). Tokens are matched case-insensitively against the words
 * of a style name; "italic"/"oblique" carry no weight and are skipped. Names
 * outside this table ("Book", "Text", vendor inventions) have no canonical
 * number by definition. */
export const CANONICAL: Readonly<Record<string, number>> = Object.freeze({
  thin: 100,
  hairline: 100,
  'extra light': 200,
  extralight: 200,
  'ultra light': 200,
  ultralight: 200,
  light: 300,
  regular: 400,
  normal: 400,
  medium: 500,
  'semi bold': 600,
  semibold: 600,
  'demi bold': 600,
  demibold: 600,
  bold: 700,
  'extra bold': 800,
  extrabold: 800,
  'ultra bold': 800,
  ultrabold: 800,
  black: 900,
  heavy: 900,
});

const NON_WEIGHT_TOKENS: readonly string[] = ['italic', 'oblique'];

function hasWeight(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(CANONICAL, name);
}

function weightTokens(value: string): string[] {
  return value
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0 && !NON_WEIGHT_TOKENS.includes(word));
}

/** Whether a family-name suffix names a weight and nothing else
 * ("Light", "SemiBold Italic" → true; "Condensed Light" → false). The
 * compound must be a canonical key outright, without the per-word fallback
 * `canonicalFor` allows: a width token beside a weight token names a
 * different family's cut, and only a pure weight suffix lets a sibling
 * family join a requested one (fontist/fontist#607). */
export function pureWeightName(suffix: string | null | undefined): boolean {
  if (suffix === null || suffix === undefined) return false;
  const words = weightTokens(suffix);
  return hasWeight(words.join(' '));
}

/** Canonical CSS number for a style name ("Bold Italic" → 700), or null
 * when the name carries no canonical weight keyword. */
export function canonicalFor(styleName: string | null | undefined): number | null {
  if (styleName === null || styleName === undefined) return null;
  const words = weightTokens(styleName);
  if (words.length === 0) return null;
  const joined = words.join(' ');
  if (hasWeight(joined)) return CANONICAL[joined]!;
  for (const word of words) {
    if (hasWeight(word)) return CANONICAL[word]!;
  }
  return null;
}

/** Resolution order: the formula declaration (Layer 2) wins; otherwise the
 * file's own OS/2 value (Tier 1); otherwise the canonical name mapping
 * (Tier 2); otherwise null. */
export function resolveWeight(
  styleName: string | null | undefined,
  declaredWeight: number | null | undefined,
  fileWeightValue: number | null | undefined,
): number | null {
  return declaredWeight ?? fileWeightValue ?? canonicalFor(styleName);
}

/** One declared weight: the style's family, its type and its weight. */
export interface DeclaredWeightEntry {
  familyName: string;
  styleType: string | null;
  weight: number;
}

/** The declared weights of one formula: one entry per style that declares a
 * `weight:`. A declaration belongs to the style that made it — its family
 * name and style type, both lowercased (fontist/formulas#327). */
export class DeclaredWeights {
  readonly entries: DeclaredWeightEntry[];
  private readonly byKey: Map<string, number>;

  constructor(rows: [string, string | null, number][] = []) {
    this.entries = rows.map(([familyName, styleType, weight]) => ({
      familyName: familyName.toLowerCase(),
      styleType: styleType === null ? null : styleType.toLowerCase(),
      weight,
    }));
    this.byKey = new Map(
      this.entries.map((entry) => [
        DeclaredWeights.key(entry.familyName, entry.styleType),
        entry.weight,
      ]),
    );
  }

  /** The declared weight for the family and style type, or null. */
  for(familyName: string | null | undefined, styleType: string | null | undefined): number | null {
    return this.byKey.get(DeclaredWeights.key(familyName ?? '', styleType)) ?? null;
  }

  get size(): number {
    return this.entries.length;
  }

  get empty(): boolean {
    return this.entries.length === 0;
  }

  /** Rows from a formula's styles: `[family_name, type, weight]` triples. */
  static fromStyles(
    styles: { familyName: string | null; type: string | null; weight?: number | null }[],
  ): DeclaredWeights {
    const rows: [string, string | null, number][] = [];
    for (const style of styles) {
      if (style.weight !== null && style.weight !== undefined) {
        rows.push([style.familyName ?? '', style.type, style.weight]);
      }
    }
    return new DeclaredWeights(rows);
  }

  /** The `FontStyle`-shaped rows a formula carries, sorted the way Ruby's
   * specs compare them. */
  private static key(familyName: string, styleType: string | null | undefined): string {
    return `${familyName.toLowerCase()}\u0000${(styleType ?? '').toLowerCase()}`;
  }
}

export interface LocatedCut {
  family: string;
  style: string;
  path: string;
  weight: number;
}
