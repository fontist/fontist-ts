/** Ruby `Utils::SafeFilename.truncate`: cut a source filename to 255
 * characters, preserving its extension (the download cache's 255-byte cut). */
export const SAFE_FILENAME_MAX_LENGTH = 255;

export function safeFilenameTruncate(filename: string): string {
  if (filename.length <= SAFE_FILENAME_MAX_LENGTH) return filename;
  const dot = filename.lastIndexOf('.');
  const extension = dot > 0 ? filename.slice(dot) : '';
  return `${filename.slice(0, SAFE_FILENAME_MAX_LENGTH - extension.length)}${extension}`;
}
