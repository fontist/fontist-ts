import { InstanceError } from '../errors/errors.js';

/** Encapsulates format requirements (format, variable axes, static/variable
 * selection, transcode hints, weights, font operations) passed through the
 * whole pipeline: CLI → Font → FormulaPicker → installer.
 * Mirrors Ruby `Fontist::FormatSpec` (fontist/fontist#591/#601). */
export class FormatSpec {
  readonly format: string | null;
  readonly variableAxes: string[];
  readonly preferVariable: boolean;
  /** Static/variable selection: null = any, true = variable only,
   * false = static only. */
  readonly variable: boolean | null;
  /** Install both static and variable variants in one call (--both). */
  readonly allVariants: boolean;
  readonly preferFormat: string | null;
  readonly transcodePath: string | null;
  readonly keepOriginal: boolean;
  readonly collectionIndex: number | null;
  readonly subsetUnicodes: string | null;
  readonly subsetText: string | null;
  /** Static instance of a variable font: "wght=300,wdth=90". */
  readonly instance: string | null;
  /** Numeric weights the family must offer as static cuts, whatever its
   * formula ships: each missing one is instanced from the variable file. */
  readonly weights: number[];
  readonly fallbackToOriginal: boolean;

  constructor(options: FormatSpecOptions = {}) {
    this.format = options.format ?? null;
    this.variableAxes = parseVariableAxes(options.variableAxes);
    this.preferVariable = options.preferVariable ?? false;
    this.variable = options.variable ?? null;
    this.allVariants = options.allVariants ?? false;
    this.preferFormat = options.preferFormat ?? null;
    this.transcodePath = options.transcodePath ?? null;
    this.keepOriginal = options.keepOriginal ?? true;
    this.collectionIndex = options.collectionIndex ?? null;
    this.subsetUnicodes = options.subsetUnicodes ?? null;
    this.subsetText = options.subsetText ?? null;
    this.instance = options.instance ?? null;
    this.weights = parseWeights(options.weights);
    this.fallbackToOriginal = options.fallbackToOriginal ?? false;
  }

  /** Ruby `FormatSpec.from_options`: explicit --static/--variable flags win
   * over legacy prefer_variable; --both maps to all_variants. */
  static fromOptions(options: FormatSpecFromOptions = {}): FormatSpec {
    let preference: boolean | null = null;
    if (options.variable === true) preference = true;
    else if (options.static === true) preference = false;

    const preferVariable =
      preference === null &&
      (options.preferVariable === true ||
        options.variable === true ||
        options.prefer_variable === true);

    return new FormatSpec({
      format: options.format ?? null,
      variableAxes: parseVariableAxes(options.variableAxes ?? options.variable_axes),
      preferVariable,
      variable: preference,
      allVariants:
        options.both === true ||
        options.allVariants === true ||
        options.all_variants === true,
      preferFormat: options.preferFormat ?? options.prefer_format ?? null,
      transcodePath: options.transcodePath ?? options.transcode_path ?? null,
      keepOriginal:
        options.keepOriginal ?? options.keep_original ?? true,
      collectionIndex: options.collectionIndex ?? options.collection_index ?? null,
      subsetUnicodes: options.subsetUnicodes ?? options.subset_unicodes ?? null,
      subsetText: options.subsetText ?? options.subset_text ?? null,
      instance: options.instance ?? null,
      weights: options.weights ?? null,
      fallbackToOriginal:
        options.fallbackToOriginal ?? options.fallback_to_original ?? false,
    });
  }

  hasConstraints(): boolean {
    return Boolean(
      this.format ||
        this.variableAxes.length > 0 ||
        this.preferVariable ||
        this.variable !== null ||
        this.allVariants ||
        this.preferFormat,
    );
  }

  variableRequested(): boolean {
    return this.variable === true || this.variableAxes.length > 0 || this.preferVariable;
  }

  staticRequested(): boolean {
    return this.variable === false;
  }

  axes(): string[] {
    return this.variableAxes;
  }

  needsTranscode(availableFormats: string[]): boolean {
    return this.format !== null && !availableFormats.includes(this.format);
  }

  subsetRequested(): boolean {
    return !(
      (this.subsetUnicodes ?? '').trim().length === 0 &&
      (this.subsetText ?? '').length === 0
    );
  }

  instanceRequested(): boolean {
    return (this.instance ?? '').trim().length > 0;
  }

  /** Axis coordinates of the requested instance: {"wght": 300}. */
  instanceCoordinates(): Record<string, number> {
    return parseInstanceCoordinates(this.instance);
  }

  hasSpecificCollectionIndex(): boolean {
    return this.collectionIndex !== null;
  }

  /** Ruby `specific_collection_index?` alias. */
  specificCollectionIndex(): boolean {
    return this.hasSpecificCollectionIndex();
  }
}

export interface FormatSpecOptions {
  format?: string | null;
  variableAxes?: string | string[] | null;
  preferVariable?: boolean | null;
  variable?: boolean | null;
  allVariants?: boolean | null;
  preferFormat?: string | null;
  transcodePath?: string | null;
  keepOriginal?: boolean | null;
  collectionIndex?: number | null;
  subsetUnicodes?: string | null;
  subsetText?: string | null;
  instance?: string | null;
  weights?: number[] | string | null;
  fallbackToOriginal?: boolean | null;
}

/** Options accepted by `FormatSpec.fromOptions` (CLI-flag shape). */
export interface FormatSpecFromOptions extends FormatSpecOptions {
  static?: boolean | null;
  both?: boolean | null;
  prefer_variable?: boolean | null;
  variable_axes?: string | string[] | null;
  prefer_format?: string | null;
  transcode_path?: string | null;
  keep_original?: boolean | null;
  collection_index?: number | null;
  subset_unicodes?: string | null;
  subset_text?: string | null;
  fallback_to_original?: boolean | null;
  all_variants?: boolean | null;
}

export function parseVariableAxes(value: string | string[] | null | undefined): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.filter(Boolean);
  return value
    .split(',')
    .map((axis) => axis.trim())
    .filter((axis) => axis.length > 0);
}

function parseWeights(value: number[] | string | null | undefined): number[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    return value.map((weight) => Number(weight)).filter((weight) => Number.isFinite(weight));
  }
  return value
    .split(',')
    .map((weight) => Number(weight.trim()))
    .filter((weight) => Number.isFinite(weight));
}

/** Ruby `FontOperations::Instance.parse`: "wght=300,wdth=90" → axis values. */
export function parseInstanceCoordinates(
  instance: string | null | undefined,
): Record<string, number> {
  const coordinates: Record<string, number> = {};
  if (instance === null || instance === undefined) return coordinates;
  for (const part of instance.split(',').map((s) => s.trim()).filter((s) => s.length > 0)) {
    const match = /^([A-Za-z][A-Za-z0-9 ]{2,3})=(-?\d+(?:\.\d+)?)$/.exec(part);
    if (!match) {
      throw new InstanceError(
        `Invalid instance '${part}'. Use e.g. wght=300,wdth=90`,
      );
    }
    coordinates[match[1]!] = Number.parseFloat(match[2]!);
  }
  return coordinates;
}
