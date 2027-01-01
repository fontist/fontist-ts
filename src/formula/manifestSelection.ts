/**
 * The font-index entry shape the manifest and weights selectors read
 * (Ruby `SystemIndexFont`). Pure data so the selection can run in a browser.
 * The selection decisions (style label, static/variable cuts, `[style label,
 * cut weight]` grouping) live in the shared fontist-rs kernel (wasm32).
 */
import {
  kernelGroupLocated,
  kernelSelectLocated,
  kernelSelectStaticDefaultCuts,
  kernelStyleLabel,
  kernelWeightFoldedIntoFamily,
} from '../kernel/api.js';

export interface LocatedFontEntry {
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

export interface SelectionSpec {
  allVariants: boolean;
  variableRequested: boolean;
}

/** A weight the RIBBI scheme cannot name as a subfamily is folded into the
 * family name; the typographic subfamily is the style's true label. */
export function weightFoldedIntoFamily(entry: LocatedFontEntry): boolean {
  return kernelWeightFoldedIntoFamily(entry);
}

/** A folded cut's label is its typographic subfamily; a plain style uses its
 * subfamily. Mirrors Ruby `ManifestFont#style_label`. */
export function styleLabel(entry: LocatedFontEntry): string {
  return kernelStyleLabel(entry);
}

/** Drop variable files where a static of the same label exists: a variable
 * file's own weight is one point on a range, not the cut it sits beside
 * (fontist/fontist#601). */
export function selectStaticDefaultCuts(
  located: LocatedFontEntry[],
): LocatedFontEntry[] {
  return kernelSelectStaticDefaultCuts(located).map((index) => located[index]!);
}

/** Group entries by `[style label, cut weight]` and pick one entry per cut
 * with `picker`, preserving first-seen cut order. */
export function selectPerCut(
  located: LocatedFontEntry[],
  picker: (entries: LocatedFontEntry[]) => LocatedFontEntry,
  weightOf: (entry: LocatedFontEntry) => number | null = () => null,
): LocatedFontEntry[] {
  const groups = kernelGroupLocated(
    located,
    located.map((entry) => weightOf(entry)),
  );
  return groups
    .map((group) => picker(group.indices.map((index) => located[index]!)))
    .filter((entry): entry is LocatedFontEntry => Boolean(entry));
}

/** One file per style and weight for a renderer to use: the fontist-managed
 * file first, a variable file only when the label has no static, or as the
 * variable request asks (fontist/fontist#591, #601). */
export function selectLocated(
  located: LocatedFontEntry[],
  spec: SelectionSpec,
  weightOf: (entry: LocatedFontEntry) => number | null = () => null,
): LocatedFontEntry[] {
  // `all_variants` keeps every entry and need not weigh the cuts.
  const weights = spec.allVariants ? [] : located.map((entry) => weightOf(entry));
  return kernelSelectLocated(
    located,
    spec.allVariants,
    spec.variableRequested,
    weights,
  ).map((index) => located[index]!);
}

export interface CutGroup {
  label: string;
  weight: number | null;
  entries: LocatedFontEntry[];
}

/** Group entries by `[style label, cut weight]`, preserving first-seen
 * order (Ruby `group_paths`). */
export function groupLocated(
  located: LocatedFontEntry[],
  weightOf: (entry: LocatedFontEntry) => number | null,
): CutGroup[] {
  const groups = kernelGroupLocated(
    located,
    located.map((entry) => weightOf(entry)),
  );
  return groups.map((group) => ({
    label: group.label,
    weight: group.weight,
    entries: group.indices.map((index) => located[index]!),
  }));
}
