/**
 * Numeric font-weight resolution, mirroring the Ruby gem's `Fontist::Weights`
 * (fontist/fontist#575). The decisions live in the shared fontist-rs kernel
 * (wasm32): the canonical CSS name table and mapping, the pure-weight suffix
 * check, the two-layer resolution order and the declared-weight lookup.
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
import {
  kernelCanonicalFor,
  kernelCanonicalWeights,
  kernelDeclaredWeightFor,
  kernelDeclaredWeights,
  kernelPureWeightName,
  kernelResolveWeight,
} from '../kernel/api.js';

/** CSS font-weight keywords to numeric weights (CSS Fonts Level 3 absolute
 * keyword mappings; `fontist::weights::CANONICAL` in the shared kernel).
 * Tokens are matched case-insensitively against the words of a style name;
 * "italic"/"oblique" carry no weight and are skipped. Names outside this
 * table ("Book", "Text", vendor inventions) have no canonical number by
 * definition. */
export const CANONICAL: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(kernelCanonicalWeights()),
);

/** Whether a family-name suffix names a weight and nothing else
 * ("Light", "SemiBold Italic" → true; "Condensed Light" → false). The
 * compound must be a canonical key outright, without the per-word fallback
 * `canonicalFor` allows: a width token beside a weight token names a
 * different family's cut, and only a pure weight suffix lets a sibling
 * family join a requested one (fontist/fontist#607). */
export function pureWeightName(suffix: string | null | undefined): boolean {
  return kernelPureWeightName(suffix);
}

/** Canonical CSS number for a style name ("Bold Italic" → 700), or null
 * when the name carries no canonical weight keyword. */
export function canonicalFor(styleName: string | null | undefined): number | null {
  return kernelCanonicalFor(styleName);
}

/** Resolution order: the formula declaration (Layer 2) wins; otherwise the
 * file's own OS/2 value (Tier 1); otherwise the canonical name mapping
 * (Tier 2); otherwise null. */
export function resolveWeight(
  styleName: string | null | undefined,
  declaredWeight: number | null | undefined,
  fileWeightValue: number | null | undefined,
): number | null {
  return kernelResolveWeight(styleName, declaredWeight, fileWeightValue);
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

  constructor(rows: [string, string | null, number][] = []) {
    this.entries = kernelDeclaredWeights(rows).map(([familyName, styleType, weight]) => ({
      familyName,
      styleType,
      weight,
    }));
  }

  /** The declared weight for the family and style type, or null. */
  for(familyName: string | null | undefined, styleType: string | null | undefined): number | null {
    const rows = this.entries.map(
      (entry): [string, string | null, number] => [entry.familyName, entry.styleType, entry.weight],
    );
    return kernelDeclaredWeightFor(rows, familyName ?? null, styleType ?? null);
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
}

export interface LocatedCut {
  family: string;
  style: string;
  path: string;
  weight: number;
}
