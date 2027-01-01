/**
 * Format requirements for font installation and lookup, mirroring
 * `Fontist::FormatSpec` (fontist/fontist#591/#601). The contract decisions
 * (option precedence, variable-axis parsing, derived predicates, instance
 * coordinates) live in the shared fontist-rs kernel (`format_spec` module);
 * this class carries the field shape and the public API.
 */
import { InstanceError } from '../errors/errors.js';
import { KernelError } from '../kernel/kernel.js';
import {
  kernelFormatSpecBuild,
  kernelFormatSpecFromOptions,
  kernelFormatSpecInstanceCoordinates,
  kernelFormatSpecNeedsTranscode,
  kernelParseVariableAxes,
  type KernelFormatSpecOut,
} from '../kernel/api.js';

interface FormatSpecDerived {
  hasConstraints: boolean;
  variableRequested: boolean;
  staticRequested: boolean;
  subsetRequested: boolean;
  instanceRequested: boolean;
  specificCollectionIndex: boolean;
}

function derivedOf(built: KernelFormatSpecOut): FormatSpecDerived {
  return {
    hasConstraints: built.flags.has_constraints,
    variableRequested: built.flags.variable_requested,
    staticRequested: built.flags.static_requested,
    subsetRequested: built.flags.subset_requested,
    instanceRequested: built.flags.instance_requested,
    specificCollectionIndex: built.flags.specific_collection_index,
  };
}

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
  #derived: FormatSpecDerived;

  constructor(options: FormatSpecOptions = {}) {
    const built = kernelFormatSpecBuild({
      format: options.format ?? null,
      variable_axes: parseVariableAxes(options.variableAxes),
      prefer_variable: options.preferVariable === true,
      variable: options.variable ?? null,
      all_variants: options.allVariants === true,
      prefer_format: options.preferFormat ?? null,
      transcode_path: options.transcodePath ?? null,
      keep_original: options.keepOriginal ?? null,
      collection_index: options.collectionIndex ?? null,
      subset_unicodes: options.subsetUnicodes ?? null,
      subset_text: options.subsetText ?? null,
      instance: options.instance ?? null,
      weights: parseWeights(options.weights),
      fallback_to_original: options.fallbackToOriginal === true,
    });
    this.format = built.spec.format ?? null;
    this.variableAxes = built.spec.variable_axes ?? [];
    this.preferVariable = built.spec.prefer_variable === true;
    this.variable = built.spec.variable ?? null;
    this.allVariants = built.spec.all_variants === true;
    this.preferFormat = built.spec.prefer_format ?? null;
    this.transcodePath = built.spec.transcode_path ?? null;
    this.keepOriginal = built.spec.keep_original !== false;
    this.collectionIndex = built.spec.collection_index ?? null;
    this.subsetUnicodes = built.spec.subset_unicodes ?? null;
    this.subsetText = built.spec.subset_text ?? null;
    this.instance = built.spec.instance ?? null;
    this.weights = built.spec.weights ?? [];
    this.fallbackToOriginal = built.spec.fallback_to_original === true;
    this.#derived = derivedOf(built);
  }

  /** Ruby `FormatSpec.from_options`: explicit --static/--variable flags win
   * over legacy prefer_variable; --both maps to all_variants. */
  static fromOptions(options: FormatSpecFromOptions = {}): FormatSpec {
    const built = kernelFormatSpecFromOptions({
      format: options.format ?? null,
      variable_axes: parseVariableAxes(options.variableAxes ?? options.variable_axes),
      prefer_variable: options.preferVariable === true || options.prefer_variable === true,
      variable: options.variable === true,
      static_only: options.static === true,
      both:
        options.both === true ||
        options.allVariants === true ||
        options.all_variants === true,
      prefer_format: options.preferFormat ?? options.prefer_format ?? null,
      transcode_path: options.transcodePath ?? options.transcode_path ?? null,
      keep_original: options.keepOriginal ?? options.keep_original ?? true,
      collection_index: options.collectionIndex ?? options.collection_index ?? null,
      subset_unicodes: options.subsetUnicodes ?? options.subset_unicodes ?? null,
      subset_text: options.subsetText ?? options.subset_text ?? null,
      instance: options.instance ?? null,
      weights: parseWeights(options.weights),
      fallback_to_original:
        options.fallbackToOriginal ?? options.fallback_to_original ?? false,
    });
    const spec = built.spec;
    return new FormatSpec({
      format: spec.format,
      variableAxes: spec.variable_axes ?? [],
      preferVariable: spec.prefer_variable,
      variable: spec.variable,
      allVariants: spec.all_variants,
      preferFormat: spec.prefer_format,
      transcodePath: spec.transcode_path,
      keepOriginal: spec.keep_original,
      collectionIndex: spec.collection_index,
      subsetUnicodes: spec.subset_unicodes,
      subsetText: spec.subset_text,
      instance: spec.instance,
      weights: spec.weights,
      fallbackToOriginal: spec.fallback_to_original,
    });
  }

  hasConstraints(): boolean {
    return this.#derived.hasConstraints;
  }

  variableRequested(): boolean {
    return this.#derived.variableRequested;
  }

  staticRequested(): boolean {
    return this.#derived.staticRequested;
  }

  axes(): string[] {
    return this.variableAxes;
  }

  needsTranscode(availableFormats: string[]): boolean {
    return kernelFormatSpecNeedsTranscode(this.format, availableFormats);
  }

  subsetRequested(): boolean {
    return this.#derived.subsetRequested;
  }

  instanceRequested(): boolean {
    return this.#derived.instanceRequested;
  }

  /** Axis coordinates of the requested instance: {"wght": 300}. */
  instanceCoordinates(): Record<string, number> {
    return parseInstanceCoordinates(this.instance);
  }

  hasSpecificCollectionIndex(): boolean {
    return this.#derived.specificCollectionIndex;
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
  const parsed = kernelParseVariableAxes(value ?? null);
  return (parsed ?? []).filter((axis) => axis.length > 0);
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
  let rows: [string, number][];
  try {
    rows = kernelFormatSpecInstanceCoordinates(instance);
  } catch (error) {
    if (error instanceof KernelError) throw new InstanceError(error.message);
    throw error;
  }
  for (const [tag, value] of rows) {
    coordinates[tag] = value;
  }
  return coordinates;
}
