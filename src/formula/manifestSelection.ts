import { equalsIgnoreCase } from '../util/compare.js';

/** The font-index entry shape the manifest and weights selectors read
 * (Ruby `SystemIndexFont`). Pure data so the selection can run in a browser. */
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
  return (
    entry.preferredFamilyName !== null &&
    entry.preferredFamilyName !== undefined &&
    entry.preferredFamilyName.length > 0 &&
    !equalsIgnoreCase(entry.preferredFamilyName, entry.familyName ?? '')
  );
}

/** A folded cut's label is its typographic subfamily; a plain style uses its
 * subfamily. Mirrors Ruby `ManifestFont#style_label`. */
export function styleLabel(entry: LocatedFontEntry): string {
  if (weightFoldedIntoFamily(entry) && entry.preferredSubfamilyName) {
    return entry.preferredSubfamilyName;
  }
  return entry.subfamily ?? '';
}

/** Drop variable files where a static of the same label exists: a variable
 * file's own weight is one point on a range, not the cut it sits beside
 * (fontist/fontist#601). */
export function selectStaticDefaultCuts(
  located: LocatedFontEntry[],
): LocatedFontEntry[] {
  const staticLabels = new Set(
    located.filter((entry) => !entry.variableFont).map(styleLabel),
  );
  return located.filter((entry) => !(entry.variableFont && staticLabels.has(styleLabel(entry))));
}

/** Group entries by `[style label, cut weight]` and pick one entry per cut
 * with `picker`, preserving first-seen cut order. */
export function selectPerCut(
  located: LocatedFontEntry[],
  picker: (entries: LocatedFontEntry[]) => LocatedFontEntry,
  weightOf: (entry: LocatedFontEntry) => number | null = () => null,
): LocatedFontEntry[] {
  const groups = groupLocated(located, weightOf);
  return groups.map((group) => picker(group.entries)).filter((entry): entry is LocatedFontEntry => Boolean(entry));
}

/** One file per style and weight for a renderer to use: the fontist-managed
 * file first, a variable file only when the label has no static, or as the
 * variable request asks (fontist/fontist#591, #601). */
export function selectLocated(
  located: LocatedFontEntry[],
  spec: SelectionSpec,
  weightOf: (entry: LocatedFontEntry) => number | null = () => null,
): LocatedFontEntry[] {
  if (spec.allVariants) return located;
  if (spec.variableRequested) {
    return selectPerCut(
      located,
      (entries) => entries.find((entry) => entry.variableFont) ?? entries[0]!,
      weightOf,
    );
  }
  return selectPerCut(selectStaticDefaultCuts(located), (entries) => entries[0]!, weightOf);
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
  const groups = new Map<string, CutGroup>();
  for (const entry of located) {
    const label = styleLabel(entry);
    const weight = weightOf(entry);
    const key = `${label}\u0000${weight === null ? '' : weight}`;
    const group = groups.get(key);
    if (group) group.entries.push(entry);
    else groups.set(key, { label, weight, entries: [entry] });
  }
  return Array.from(groups.values());
}
