// Mirrors spec/fontist/css_styles_spec.rb (Ruby gem): the fixed style-name
// table and the deduplicated upright-first, weight-sorted face list.
import { describe, expect, it } from 'vitest';
import { FontStyle } from '../../src/formula/models.js';
import { cssFaces, cssFaceTuple, cssFaceToken, faceFor } from '../../src/formula/cssStyles.js';

function style(type: string, preferredType: string | null = null, font = `${type}.ttf`): FontStyle {
  return new FontStyle({ family_name: 'F', type, preferred_type: preferredType, font });
}

describe('Css::Styles', () => {
  it('resolves a style name to weight and italic', () => {
    expect(faceFor(style('Bold'))).toMatchObject({ weight: 700, italic: false });
    expect(faceFor(style('Italic'))).toMatchObject({ weight: 400, italic: true });
    expect(faceFor(style('SemiBold Italic'))).toMatchObject({ weight: 600, italic: true });
    expect(faceFor(style('Book'))).toMatchObject({ weight: 400, italic: false });
    expect(faceFor(style('Display'))).toBeNull();
  });

  it('prefers preferred_type over type', () => {
    expect(faceFor(style('Regular', 'Heavy'))).toMatchObject({ weight: 900 });
  });

  it('keeps upright faces first, weight-sorted, one per tuple', () => {
    const faces = cssFaces([
      style('Bold Italic'),
      style('Regular', null, 'Regular.ttf'),
      style('Bold', null, 'Bold.ttf'),
      style('Regular', null, 'Regular2.ttf'),
      style('Light'),
    ]);

    expect(faces.map(cssFaceTuple)).toEqual([
      [0, 300],
      [0, 400],
      [0, 700],
      [1, 700],
    ]);
    expect(faces.map(cssFaceToken)).toEqual(['300', '400', '700', '700i']);
    expect(faces[1]!.style.font).toBe('Regular.ttf');
  });
});
