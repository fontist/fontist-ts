/**
 * Typed adapters over the fontist-rs kernel ops (`src/wasm.rs`). Every
 * product decision the TypeScript port used to re-implement — weight
 * resolution, manifest cut selection and grouping, install planning, CSS
 * faces, the format spec contract — is answered by the Rust kernel here;
 * the TypeScript modules keep only the public API shape and IO.
 */
import { Op, kernel } from './kernel.js';
import type { Formula } from '../formula/formula.js';

/** The located-font entry shape the kernel reads (snake_case, as serde
 * serializes `fontist::located::LocatedFont`). */
export interface KernelLocatedFont {
  path: string;
  full_name: string;
  family_name: string;
  type: string;
  preferred_family_name: string | null;
  preferred_subfamily_name: string | null;
  collection_index: number | null;
  variable_font: boolean;
  variable_axes: string[];
  format: string | null;
}

/** The camelCase located-font shape the TypeScript ports expose. */
export interface KernelLocatedInput {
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

/** Convert a TypeScript located entry to the kernel's serde shape. */
export function toKernelLocated(entry: KernelLocatedInput): KernelLocatedFont {
  return {
    path: entry.path,
    full_name: entry.fullName ?? '',
    family_name: entry.familyName ?? '',
    type: entry.subfamily ?? '',
    // The TypeScript tier treats an empty preferred name as absent; keep the
    // same reading on the kernel side where Ruby only checks truthiness.
    preferred_family_name: entry.preferredFamilyName ? entry.preferredFamilyName : null,
    preferred_subfamily_name: entry.preferredSubfamilyName
      ? entry.preferredSubfamilyName
      : null,
    collection_index: entry.collectionIndex ?? null,
    variable_font: entry.variableFont === true,
    variable_axes: entry.variableAxes ?? [],
    format: entry.format ?? null,
  };
}

/** Convert a kernel located entry back to the TypeScript shape. */
export function fromKernelLocated(entry: KernelLocatedFont): KernelLocatedInput {
  return {
    path: entry.path,
    fullName: entry.full_name ? entry.full_name : null,
    familyName: entry.family_name ? entry.family_name : null,
    subfamily: entry.type ? entry.type : null,
    preferredFamilyName: entry.preferred_family_name ?? null,
    preferredSubfamilyName: entry.preferred_subfamily_name ?? null,
    format: entry.format ?? null,
    variableFont: entry.variable_font === true,
    variableAxes: entry.variable_axes ?? [],
    collectionIndex: entry.collection_index ?? null,
  };
}

export interface KernelCut {
  type: string;
  full_name: string;
  weight: number | null;
  paths: string[];
}

export interface KernelGroup {
  label: string;
  weight: number | null;
  indices: number[];
}

export interface KernelWeightCut {
  family: string;
  style: string;
  path: string;
  weight: number;
}

/** `(path, collection_index, weight)` rows read by the host's font reader. */
export type KernelFileWeightRow = [string, number | null, number];

export interface KernelPlanStyle {
  family_name: string;
  type: string;
  font: string | null;
  source_font: string | null;
  weight: number | null;
}

export interface KernelInstancingRequest {
  family_name: string;
  type: string;
  font: string | null;
  source_font: string | null;
  weight: number;
}

export interface KernelInstallPlan {
  styles: KernelPlanStyle[];
  instances: KernelInstancingRequest[];
  unreachable: number[];
}

export interface KernelFormulaStyle {
  family_name: string;
  type?: string | null;
  preferred_family_name?: string | null;
  preferred_type?: string | null;
  weight?: number | null;
  font?: string | null;
  source_font?: string | null;
  formats?: string[];
  variable_font?: boolean | null;
  variable_axes?: string[];
  source_resource?: string | null;
  full_name?: string | null;
  post_script_name?: string | null;
  unicode?: {
    total_codepoints: number;
    ranges: string[];
    blocks?: string[];
    scripts?: string[];
  } | null;
  opentype_features?: string[];
  color_formats?: string[];
  axes?: {
    tag: string;
    name?: string;
    min: number;
    default: number;
    max: number;
  }[];
  named_instances?: {
    name: string;
    postscript_name?: string;
    coordinates: Record<string, number>;
  }[];
  fs_type?: number | null;
  embedding?: string[];
}

export interface KernelFormula {
  schema_version?: number | null;
  name?: string | null;
  fonts?: { name?: string; styles?: KernelFormulaStyle[] }[];
  font_collections?: {
    filename?: string | null;
    source_filename?: string | null;
    fonts?: { name?: string; styles?: KernelFormulaStyle[] }[];
  }[];
}

/** The formula shape the install-planning kernel reads (`fontist::Formula`),
 * built from the parsed formula model (`allFonts` already applies the
 * collection `filename`/`source_filename` substitution). */
export function kernelFormulaFrom(formula: Formula): KernelFormula {
  return {
    schema_version: formula.schemaVersion,
    name: formula.name ?? null,
    fonts: formula.allFonts().map((font) => ({
      name: font.name ?? '',
      styles: font.styles.map((style) => ({
        family_name: style.familyName ?? '',
        type: style.type ?? '',
        preferred_family_name: style.preferredFamilyName ?? null,
        preferred_type: style.preferredType ?? null,
        weight: style.weight ?? null,
        font: style.font ?? null,
        source_font: style.sourceFont ?? null,
        formats: style.formats ?? [],
        variable_font: style.variableFont ?? null,
        variable_axes: style.variableAxes ?? [],
        source_resource: style.sourceResource ?? null,
        full_name: style.fullName ?? null,
        post_script_name: style.postScriptName ?? null,
        unicode: style.unicode
          ? {
              total_codepoints: style.unicode.totalCodepoints ?? 0,
              ranges: style.unicode.ranges ?? [],
              ...(style.unicode.blocks?.length ? { blocks: style.unicode.blocks } : {}),
              ...(style.unicode.scripts?.length ? { scripts: style.unicode.scripts } : {}),
            }
          : null,
        opentype_features: style.opentypeFeatures ?? [],
        color_formats: style.colorFormats ?? [],
        axes: (style.axes ?? []).map((axis) => ({
          tag: axis.tag ?? '',
          ...(axis.name ? { name: axis.name } : {}),
          min: axis.min ?? 0,
          default: axis.default ?? 0,
          max: axis.max ?? 0,
        })),
        named_instances: (style.namedInstances ?? []).map((instance) => ({
          name: instance.name ?? '',
          ...(instance.postscriptName ? { postscript_name: instance.postscriptName } : {}),
          coordinates: instance.coordinates ?? {},
        })),
        fs_type: style.fsType ?? null,
        embedding: style.embedding ?? [],
      })),
    })),
    font_collections: [],
  };
}

export interface KernelFormulaMetadataAxis {
  tag: string;
  name?: string;
  min: number;
  default: number;
  max: number;
}

export interface KernelFormulaMetadataStyle {
  family_name: string;
  type: string;
  font?: string;
  formats?: string[];
  variable_font?: boolean;
  variable_axes?: string[];
  weight?: number;
  unicode?: {
    total_codepoints: number;
    ranges: string[];
    blocks?: string[];
    scripts?: string[];
  };
  opentype_features?: string[];
  color_formats?: string[];
  axes?: KernelFormulaMetadataAxis[];
  named_instances?: {
    name: string;
    postscript_name?: string;
    coordinates: Record<string, number>;
  }[];
  fs_type?: number;
  embedding?: string[];
}

export interface KernelFormulaMetadata {
  schema_version?: number;
  v5_compatible: boolean;
  has_metadata: boolean;
  styles: KernelFormulaMetadataStyle[];
}

/** The v6 formula metadata projection decided by the kernel
 * (`FORMULA_METADATA`, op 27), mirroring Ruby `Formula#metadata` and
 * `fontist::Formula::metadata`. */
export function kernelFormulaMetadata(formula: Formula): KernelFormulaMetadata {
  return call<KernelFormulaMetadata>(Op.FORMULA_METADATA, {
    formula: kernelFormulaFrom(formula),
  });
}

export interface KernelFormatSpec {
  format: string | null;
  variable_axes: string[] | null;
  prefer_variable: boolean;
  variable: boolean | null;
  all_variants: boolean;
  prefer_format: string | null;
  transcode_path: string | null;
  keep_original: boolean;
  collection_index: number | null;
  subset_unicodes: string | null;
  subset_text: string | null;
  instance: string | null;
  weights: number[];
  fallback_to_original: boolean;
}

export interface KernelFormatSpecFlags {
  has_constraints: boolean;
  variable_requested: boolean;
  static_requested: boolean;
  subset_requested: boolean;
  instance_requested: boolean;
  specific_collection_index: boolean;
}

export interface KernelFormatSpecOut {
  spec: KernelFormatSpec;
  flags: KernelFormatSpecFlags;
}

export interface KernelFormatSpecBuildInput {
  format: string | null;
  variable_axes: string[] | string | null;
  prefer_variable: boolean;
  variable: boolean | null;
  all_variants: boolean;
  prefer_format: string | null;
  transcode_path: string | null;
  keep_original: boolean | null;
  collection_index: number | null;
  subset_unicodes: string | null;
  subset_text: string | null;
  instance: string | null;
  weights: number[] | null;
  fallback_to_original: boolean;
}

export interface KernelFormatSpecOptions {
  format: string | null;
  variable_axes: string[] | string | null;
  prefer_variable: boolean;
  variable: boolean;
  static_only: boolean;
  both: boolean;
  prefer_format: string | null;
  transcode_path: string | null;
  keep_original: boolean | null;
  collection_index: number | null;
  subset_unicodes: string | null;
  subset_text: string | null;
  instance: string | null;
  weights: number[] | null;
  fallback_to_original: boolean;
}

function call<T>(op: number, request?: unknown): T {
  return kernel().call(op, request) as T;
}

export function kernelCanonicalWeights(): [string, number][] {
  return call<[string, number][]>(Op.CANONICAL_WEIGHTS);
}

export function kernelCanonicalFor(styleName: string | null | undefined): number | null {
  return call<number | null>(Op.CANONICAL_FOR, styleName ?? null);
}

export function kernelPureWeightName(suffix: string | null | undefined): boolean {
  return call<boolean>(Op.PURE_WEIGHT_NAME, suffix ?? null);
}

export function kernelResolveWeight(
  styleName: string | null | undefined,
  declaredWeight: number | null | undefined,
  fileWeightValue: number | null | undefined,
): number | null {
  return call<number | null>(Op.RESOLVE_WEIGHT, [
    styleName ?? null,
    declaredWeight ?? null,
    fileWeightValue ?? null,
  ]);
}

export function kernelDeclaredWeights(
  rows: [string, string | null, number][],
): [string, string | null, number][] {
  return call<[string, string | null, number][]>(
    Op.DECLARED_WEIGHTS,
    rows.map(([familyName, styleType, weight]) => [familyName, styleType ?? null, weight]),
  );
}

export function kernelDeclaredWeightFor(
  rows: [string, string | null, number][],
  familyName: string | null | undefined,
  styleType: string | null | undefined,
): number | null {
  return call<number | null>(Op.DECLARED_WEIGHT_FOR, {
    rows: rows.map(([family, type, weight]) => [family, type ?? null, weight]),
    family_name: familyName ?? null,
    style_type: styleType ?? null,
  });
}

export function kernelStyleLabel(entry: KernelLocatedInput): string {
  return call<string>(Op.STYLE_LABEL, toKernelLocated(entry));
}

export function kernelWeightFoldedIntoFamily(entry: KernelLocatedInput): boolean {
  return call<boolean>(Op.WEIGHT_FOLDED_INTO_FAMILY, toKernelLocated(entry));
}

export function kernelSelectStaticDefaultCuts(located: readonly KernelLocatedInput[]): number[] {
  return call<number[]>(
    Op.SELECT_STATIC_DEFAULT_CUTS,
    located.map((entry) => toKernelLocated(entry)),
  );
}

export function kernelSelectLocated(
  located: readonly KernelLocatedInput[],
  allVariants: boolean,
  variableRequested: boolean,
  weights: readonly (number | null | undefined)[],
): number[] {
  return call<number[]>(Op.SELECT_LOCATED, {
    located: located.map((entry) => toKernelLocated(entry)),
    all_variants: allVariants,
    variable_requested: variableRequested,
    weights: weights.map((weight) => weight ?? null),
  });
}

export function kernelGroupLocated(
  located: readonly KernelLocatedInput[],
  weights: readonly (number | null | undefined)[],
): KernelGroup[] {
  return call<KernelGroup[]>(Op.GROUP_LOCATED, {
    located: located.map((entry) => toKernelLocated(entry)),
    weights: weights.map((weight) => weight ?? null),
  });
}

export function kernelCutWeight(
  entry: KernelLocatedInput,
  fileWeight: number | null | undefined,
): number | null {
  return call<number | null>(Op.CUT_WEIGHT, {
    entry: toKernelLocated(entry),
    file_weight: fileWeight ?? null,
  });
}

export function kernelEntriesForFamily(
  located: readonly KernelLocatedInput[],
  family: string,
  style: string | null = null,
): KernelLocatedFont[] {
  return call<KernelLocatedFont[]>(Op.ENTRIES_FOR_FAMILY, {
    located: located.map((entry) => toKernelLocated(entry)),
    family,
    style: style ?? null,
  });
}

export interface KernelManifestRequest {
  family: string;
  styles: string[];
  located: readonly KernelLocatedInput[];
  allVariants: boolean;
  variableRequested: boolean;
  fileWeights: KernelFileWeightRow[];
}

function manifestPayload(request: KernelManifestRequest): unknown {
  return {
    family: request.family,
    styles: request.styles,
    located: request.located.map((entry) => toKernelLocated(entry)),
    spec: {
      all_variants: request.allVariants,
      variable_requested: request.variableRequested,
    },
    file_weights: request.fileWeights,
  };
}

export function kernelManifestSelect(request: KernelManifestRequest): KernelLocatedFont[] {
  return call<KernelLocatedFont[]>(Op.MANIFEST_SELECT, manifestPayload(request));
}

export function kernelManifestLocate(request: KernelManifestRequest): KernelCut[] {
  return call<KernelCut[]>(Op.MANIFEST_LOCATE, manifestPayload(request));
}

export function kernelWeightsFor(
  family: string,
  located: readonly KernelLocatedInput[],
  declaredRows: readonly [string, string | null, number][] | null,
  fileWeights: KernelFileWeightRow[],
): KernelWeightCut[] {
  return call<KernelWeightCut[]>(Op.WEIGHTS_FOR, {
    family,
    located: located.map((entry) => toKernelLocated(entry)),
    declared_rows:
      declaredRows === null
        ? null
        : declaredRows.map(([familyName, styleType, weight]) => [
            familyName,
            styleType ?? null,
            weight,
          ]),
    file_weights: fileWeights,
  });
}

export function kernelPlanInstall(
  formula: KernelFormula,
  family: string,
  requestedWeights: readonly number[],
  presentWeights: readonly number[],
): KernelInstallPlan {
  return call<KernelInstallPlan>(Op.PLAN_INSTALL, {
    formula,
    family,
    requested_weights: [...requestedWeights],
    present_weights: [...presentWeights],
  });
}

export function kernelCssStyleWeights(): [string, number][] {
  return call<[string, number][]>(Op.CSS_STYLE_WEIGHTS);
}

export function kernelFaceFor(name: string): [number, boolean] | null {
  return call<[number, boolean] | null>(Op.FACE_FOR, name);
}

export function kernelCssFaces(names: readonly string[]): [number, boolean, number][] {
  return call<[number, boolean, number][]>(Op.CSS_FACES, [...names]);
}

export function kernelCssFaceToken(italic: boolean, weight: number): string {
  return call<string>(Op.CSS_FACE_TOKEN, { italic, weight });
}

export function kernelParseVariableAxes(value: string | string[] | null): string[] | null {
  return call<string[] | null>(Op.PARSE_VARIABLE_AXES, value ?? null);
}

export function kernelFormatSpecBuild(
  input: KernelFormatSpecBuildInput,
): KernelFormatSpecOut {
  return call<KernelFormatSpecOut>(Op.FORMAT_SPEC_BUILD, input);
}

export function kernelFormatSpecFromOptions(
  input: KernelFormatSpecOptions,
): KernelFormatSpecOut {
  return call<KernelFormatSpecOut>(Op.FORMAT_SPEC_FROM_OPTIONS, input);
}

export function kernelFormatSpecNeedsTranscode(
  format: string | null,
  availableFormats: readonly string[],
): boolean {
  return call<boolean>(Op.FORMAT_SPEC_NEEDS_TRANSCODE, {
    format: format ?? null,
    available_formats: [...availableFormats],
  });
}

export function kernelFormatSpecInstanceCoordinates(
  instance: string | null | undefined,
): [string, number][] {
  return call<[string, number][]>(
    Op.FORMAT_SPEC_INSTANCE_COORDINATES,
    instance ?? null,
  );
}
