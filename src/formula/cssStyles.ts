import type { FontStyle } from './models.js';

/** Fixed table: style name (case and separators ignored) => weight. Mirrors
 * `Fontist::Css::Styles::WEIGHTS` (note "book" is 400 here, unlike the
 * canonical CSS keyword table in ./weights.ts). */
export const CSS_STYLE_WEIGHTS: Readonly<Record<string, number>> = Object.freeze({
  thin: 100,
  hairline: 100,
  extralight: 200,
  ultralight: 200,
  light: 300,
  regular: 400,
  normal: 400,
  book: 400,
  medium: 500,
  semibold: 600,
  demibold: 600,
  bold: 700,
  extrabold: 800,
  ultrabold: 800,
  black: 900,
  heavy: 900,
});

export interface CssStyleFace {
  weight: number;
  italic: boolean;
  style: FontStyle;
}

/** Face for one formula style; null when its name is not in the table. */
export function faceFor(style: FontStyle): CssStyleFace | null {
  const name = (style.preferredType ?? style.type ?? '').toString();
  const italic = /italic|oblique/i.test(name);
  const base = name
    .replace(/italic|oblique/gi, '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  const weight = CSS_STYLE_WEIGHTS[base.length === 0 ? 'regular' : base];
  if (weight === undefined) return null;
  return { weight, italic, style };
}

/** Faces a formula lists, upright first and weight-sorted, one per
 * `(italic, weight)` tuple (Ruby `Fontist::Css::Styles.faces`). */
export function cssFaces(styles: FontStyle[]): CssStyleFace[] {
  const seen = new Set<string>();
  const faces: CssStyleFace[] = [];
  for (const style of styles) {
    const face = faceFor(style);
    if (!face) continue;
    const key = `${face.italic ? 1 : 0},${face.weight}`;
    if (seen.has(key)) continue;
    seen.add(key);
    faces.push(face);
  }
  return faces.sort((a, b) => {
    const at = a.italic ? 1 : 0;
    const bt = b.italic ? 1 : 0;
    return at - bt || a.weight - b.weight;
  });
}

export function cssFaceTuple(face: CssStyleFace): [number, number] {
  return [face.italic ? 1 : 0, face.weight];
}

export function cssFaceToken(face: CssStyleFace): string {
  return `${face.weight}${face.italic ? 'i' : ''}`;
}
