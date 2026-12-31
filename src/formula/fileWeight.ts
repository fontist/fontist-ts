import { FontFile } from '../fonts/fontFile.js';

/** OS/2.usWeightClass read from the font file at `fontPath`, or null when
 * the file is unreadable or lacks OS/2. `fontIndex` selects the face inside
 * a font collection (.ttc/.otc): without it the load reads the collection's
 * first face, whose weight describes only that face
 * (metanorma/metanorma-pdfa#134).
 *
 * Mirrors Ruby `Fontist::Weights.file_weight` (fontisan metadata mode). */
export async function fileWeight(
  fontPath: string | null | undefined,
  fontIndex: number | null = null,
): Promise<number | null> {
  if (!fontPath) return null;
  try {
    const font = await FontFile.fromPath(fontPath, { collectionIndex: fontIndex ?? 0 });
    return font.weightClass;
  } catch {
    return null;
  }
}
