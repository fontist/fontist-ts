/**
 * Style matching: `Fontist::Css::Styles`'s face resolution over a formula's
 * fonts — the fixed style-name table mapped to CSS weight/italic tuples, and
 * the deduplicated upright-first, weight-sorted face list. The table and
 * face resolution live in the shared fontist-rs kernel (`styles` module).
 */
import type { FontStyle } from './models.js';
import {
  kernelCssFaceToken,
  kernelCssFaces,
  kernelCssStyleWeights,
  kernelFaceFor,
} from '../kernel/api.js';

/** Fixed table: style name (case and separators ignored) => weight. Mirrors
 * `Fontist::Css::Styles::WEIGHTS` (note "book" is 400 here, unlike the
 * canonical CSS keyword table in ./weights.ts). */
export const CSS_STYLE_WEIGHTS: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(kernelCssStyleWeights()),
);

export interface CssStyleFace {
  weight: number;
  italic: boolean;
  style: FontStyle;
}

function styleName(style: FontStyle): string {
  return (style.preferredType ?? style.type ?? '').toString();
}

/** Face for one formula style; null when its name is not in the table. */
export function faceFor(style: FontStyle): CssStyleFace | null {
  const face = kernelFaceFor(styleName(style));
  if (face === null) return null;
  return { weight: face[0], italic: face[1], style };
}

/** Faces a formula lists, upright first and weight-sorted, one per
 * `(italic, weight)` tuple (Ruby `Fontist::Css::Styles.faces`). */
export function cssFaces(styles: FontStyle[]): CssStyleFace[] {
  return kernelCssFaces(styles.map(styleName)).map(([weight, italic, styleIndex]) => ({
    weight,
    italic,
    style: styles[styleIndex]!,
  }));
}

export function cssFaceTuple(face: CssStyleFace): [number, number] {
  return [face.italic ? 1 : 0, face.weight];
}

export function cssFaceToken(face: CssStyleFace): string {
  return kernelCssFaceToken(face.italic, face.weight);
}
