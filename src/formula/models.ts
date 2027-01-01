import { type ModelDefinition, SerializableModel } from '../serialization/model.js';
import type { FormatMatcher } from './formatMatcher.js';

/** Per-style Unicode coverage from the font's cmap (formula v6,
 * fontist/formulas#364, schema/formula-v6.schema.json). */
export class UnicodeCoverage extends SerializableModel {
  declare totalCodepoints: number | null;
  declare ranges: string[];
  declare blocks: string[];
  declare scripts: string[];

  static override define(d: ModelDefinition) {
    d.attribute('totalCodepoints', 'integer');
    d.attribute('ranges', 'string', { collection: true, default: () => [] });
    d.attribute('blocks', 'string', {
      collection: true,
      default: () => [],
      omitWhen: (instance) => (instance as UnicodeCoverage).blocks.length === 0,
    });
    d.attribute('scripts', 'string', {
      collection: true,
      default: () => [],
      omitWhen: (instance) => (instance as UnicodeCoverage).scripts.length === 0,
    });

    d.mapping('totalCodepoints', { to: 'total_codepoints' });
    d.mapping('ranges');
    d.mapping('blocks');
    d.mapping('scripts');
  }
}

/** One variable-font axis from fvar: min <= default <= max. */
export class VariationAxis extends SerializableModel {
  declare tag: string | null;
  declare name: string | null;
  declare min: number | null;
  declare default: number | null;
  declare max: number | null;

  static override define(d: ModelDefinition) {
    d.attribute('tag', 'string');
    d.attribute('name', 'string');
    d.attribute('min', 'float');
    d.attribute('default', 'float');
    d.attribute('max', 'float');

    d.mapping('tag');
    d.mapping('name');
    d.mapping('min');
    d.mapping('default');
    d.mapping('max');
  }
}

/** One named instance from fvar: axis coordinates keyed by axis tag. */
export class NamedInstance extends SerializableModel {
  declare name: string | null;
  declare postscriptName: string | null;
  declare coordinates: Record<string, number>;

  static override define(d: ModelDefinition) {
    d.attribute('name', 'string');
    d.attribute('postscriptName', 'string');
    d.attribute('coordinates', 'hash', { default: () => ({}) });

    d.mapping('name');
    d.mapping('postscriptName', { to: 'postscript_name' });
    d.mapping('coordinates');
  }
}

/** One metadata-bearing style entry of the formula catalog projection
 * (`Formula.metadata()`): style identity plus the v6 metadata fields at the
 * same level, snake_case, empty arrays and false flags omitted. */
export class FormulaMetadataStyle extends SerializableModel {
  declare familyName: string | null;
  declare type: string | null;
  declare font: string | null;
  declare formats: string[];
  declare variableFont: boolean;
  declare variableAxes: string[];
  declare weight: number | null;
  declare unicode: UnicodeCoverage | null;
  declare opentypeFeatures: string[];
  declare colorFormats: string[];
  declare axes: VariationAxis[];
  declare namedInstances: NamedInstance[];
  declare fsType: number | null;
  declare embedding: string[];

  static override define(d: ModelDefinition) {
    const empty = (pick: (instance: FormulaMetadataStyle) => unknown[]) => (instance: object) =>
      pick(instance as FormulaMetadataStyle).length === 0;

    d.attribute('familyName', 'string');
    d.attribute('type', 'string');
    d.attribute('font', 'string');
    d.attribute('formats', 'string', {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.formats),
    });
    d.attribute('variableFont', 'boolean', {
      default: () => false,
      omitWhen: (instance) => (instance as FormulaMetadataStyle).variableFont !== true,
    });
    d.attribute('variableAxes', 'string', {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.variableAxes),
    });
    d.attribute('weight', 'integer');
    d.attribute('unicode', UnicodeCoverage);
    d.attribute('opentypeFeatures', 'string', {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.opentypeFeatures),
    });
    d.attribute('colorFormats', 'string', {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.colorFormats),
    });
    d.attribute('axes', VariationAxis, {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.axes),
    });
    d.attribute('namedInstances', NamedInstance, {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.namedInstances),
    });
    d.attribute('fsType', 'integer');
    d.attribute('embedding', 'string', {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.embedding),
    });

    d.mapping('familyName');
    d.mapping('type');
    d.mapping('font');
    d.mapping('formats');
    d.mapping('variableFont', { to: 'variable_font' });
    d.mapping('variableAxes', { to: 'variable_axes' });
    d.mapping('weight');
    d.mapping('unicode');
    d.mapping('opentypeFeatures', { to: 'opentype_features' });
    d.mapping('colorFormats', { to: 'color_formats' });
    d.mapping('axes');
    d.mapping('namedInstances', { to: 'named_instances' });
    d.mapping('fsType', { to: 'fs_type' });
    d.mapping('embedding');
  }

  static fromStyle(style: FontStyle): FormulaMetadataStyle {
    const entry = new FormulaMetadataStyle();
    entry.familyName = style.familyName;
    entry.type = style.type;
    entry.font = style.font;
    entry.formats = [...(style.formats ?? [])];
    entry.variableFont = style.variableFont === true;
    entry.variableAxes = [...(style.variableAxes ?? [])];
    entry.weight = style.weight;
    entry.unicode = style.unicode;
    entry.opentypeFeatures = [...(style.opentypeFeatures ?? [])];
    entry.colorFormats = [...(style.colorFormats ?? [])];
    entry.axes = [...(style.axes ?? [])];
    entry.namedInstances = [...(style.namedInstances ?? [])];
    entry.fsType = style.fsType;
    entry.embedding = [...(style.embedding ?? [])];
    return entry;
  }
}

/** The public formula metadata projection: declared schema version, whether
 * v5 selection applies (v5 and v6), whether any style carries metadata, and
 * the metadata-bearing styles in allFonts order. */
export class FormulaMetadata extends SerializableModel {
  declare schemaVersion: number | null;
  declare v5Compatible: boolean;
  declare hasMetadata: boolean;
  declare styles: FormulaMetadataStyle[];

  static override define(d: ModelDefinition) {
    d.attribute('schemaVersion', 'integer');
    d.attribute('v5Compatible', 'boolean', { default: () => false });
    d.attribute('hasMetadata', 'boolean', { default: () => false });
    d.attribute('styles', FormulaMetadataStyle, {
      collection: true,
      default: () => [],
    });

    d.mapping('schemaVersion', { to: 'schema_version' });
    d.mapping('v5Compatible', { to: 'v5_compatible' });
    d.mapping('hasMetadata', { to: 'has_metadata' });
    d.mapping('styles');
  }
}

export class FontStyle extends SerializableModel {
  declare familyName: string | null;
  declare type: string | null;
  declare preferredFamilyName: string | null;
  declare preferredType: string | null;
  declare defaultFamilyName: string | null;
  declare defaultType: string | null;
  declare fullName: string | null;
  declare postScriptName: string | null;
  declare version: string | null;
  declare description: string | null;
  declare copyright: string | null;
  declare font: string | null;
  declare sourceFont: string | null;
  declare override: string | null;
  declare formats: string[];
  declare variableFont: boolean | null;
  declare variableAxes: string[];
  declare sourceResource: string | null;
  declare weight: number | null;
  declare embedding: string[];
  declare unicode: UnicodeCoverage | null;
  declare opentypeFeatures: string[];
  declare colorFormats: string[];
  declare axes: VariationAxis[];
  declare namedInstances: NamedInstance[];
  declare fsType: number | null;

  static override define(d: ModelDefinition) {
    const empty = (pick: (instance: FontStyle) => unknown[]) => (instance: object) =>
      pick(instance as FontStyle).length === 0;

    d.attribute('familyName', 'string');
    d.attribute('type', 'string');
    d.attribute('preferredFamilyName', 'string');
    d.attribute('preferredType', 'string');
    d.attribute('defaultFamilyName', 'string');
    d.attribute('defaultType', 'string');
    d.attribute('fullName', 'string');
    d.attribute('postScriptName', 'string');
    d.attribute('version', 'string');
    d.attribute('description', 'string');
    d.attribute('copyright', 'string');
    d.attribute('font', 'string');
    d.attribute('sourceFont', 'string');
    d.attribute('override', 'string');
    d.attribute('formats', 'string', { collection: true, default: () => [] });
    d.attribute('variableFont', 'boolean');
    d.attribute('variableAxes', 'string', { collection: true, default: () => [] });
    d.attribute('sourceResource', 'string');
    d.attribute('weight', 'integer');
    d.attribute('embedding', 'string', {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.embedding),
    });
    d.attribute('unicode', UnicodeCoverage);
    d.attribute('opentypeFeatures', 'string', {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.opentypeFeatures),
    });
    d.attribute('colorFormats', 'string', {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.colorFormats),
    });
    d.attribute('axes', VariationAxis, {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.axes),
    });
    d.attribute('namedInstances', NamedInstance, {
      collection: true,
      default: () => [],
      omitWhen: empty((s) => s.namedInstances),
    });
    d.attribute('fsType', 'integer');

    d.mapping('familyName');
    d.mapping('type');
    d.mapping('preferredFamilyName');
    d.mapping('preferredType');
    d.mapping('defaultFamilyName');
    d.mapping('defaultType');
    d.mapping('fullName');
    d.mapping('postScriptName');
    d.mapping('version');
    d.mapping('description');
    d.mapping('copyright');
    d.mapping('font');
    d.mapping('sourceFont');
    d.mapping('override');
    d.mapping('formats');
    d.mapping('variableFont');
    d.mapping('variableAxes');
    d.mapping('sourceResource');
    d.mapping('weight');
    d.mapping('embedding');
    d.mapping('unicode');
    d.mapping('opentypeFeatures', { to: 'opentype_features' });
    d.mapping('colorFormats', { to: 'color_formats' });
    d.mapping('axes');
    d.mapping('namedInstances', { to: 'named_instances' });
    d.mapping('fsType', { to: 'fs_type' });
  }

  isVariableFont(): boolean {
    return this.variableFont === true;
  }

  /** Whether the style carries any formula v6 metadata field (the catalog
   * inclusion rule, matching Ruby `FontStyle#v6_metadata?`). */
  hasV6Metadata(): boolean {
    return (
      this.unicode !== null ||
      this.fsType !== null ||
      this.opentypeFeatures.length > 0 ||
      this.colorFormats.length > 0 ||
      this.axes.length > 0 ||
      this.namedInstances.length > 0 ||
      this.embedding.length > 0
    );
  }
}

export class FontModel extends SerializableModel {
  declare name: string | null;
  declare styles: FontStyle[];

  static override define(d: ModelDefinition) {
    d.attribute('name', 'string');
    d.attribute('styles', FontStyle, { collection: true, default: () => [] });
    d.mapping('name');
    d.mapping('styles');
  }
}

export class FontCollection extends SerializableModel {
  declare filename: string | null;
  declare sourceFilename: string | null;
  declare fonts: FontModel[];

  static override define(d: ModelDefinition) {
    d.attribute('filename', 'string');
    d.attribute('sourceFilename', 'string');
    d.attribute('fonts', FontModel, { collection: true, default: () => [] });
    d.mapping('filename');
    d.mapping('sourceFilename');
    d.mapping('fonts');
  }
}

export class ExtractOptions extends SerializableModel {
  declare file: string | null;
  declare fontsSubDir: string | null;

  static override define(d: ModelDefinition) {
    d.attribute('file', 'string');
    d.attribute('fontsSubDir', 'string');
    d.mapping('file');
    d.mapping('fontsSubDir', { to: 'fonts_sub_dir' });
  }
}

export class Extract extends SerializableModel {
  declare format: string | null;
  declare file: string | null;
  declare options: ExtractOptions[];

  static override define(d: ModelDefinition) {
    d.attribute('format', 'string');
    d.attribute('file', 'string');
    d.attribute('options', ExtractOptions, { collection: true, default: () => [] });
    d.mapping('format');
    d.mapping('file');
    d.mapping('options');
  }
}

export type ResourceFormat = 'ttf' | 'otf' | 'woff' | 'woff2' | 'ttc' | 'otc' | string;

export class Resource extends SerializableModel {
  declare name: string | null;
  declare source: string | null;
  declare urls: string[];
  declare sha256: string[];
  declare fileSize: number | null;
  declare family: string | null;
  declare files: string[];
  declare format: ResourceFormat | null;
  declare variableAxes: string[];
  declare capabilityName: string | null;

  static override define(d: ModelDefinition) {
    d.attribute('name', 'string');
    d.attribute('source', 'string');
    d.attribute('urls', 'string', { collection: true, default: () => [] });
    d.attribute('sha256', 'string', { collection: true, default: () => [] });
    d.attribute('fileSize', 'integer');
    d.attribute('family', 'string');
    d.attribute('files', 'string', { collection: true, default: () => [] });
    d.attribute('format', 'string');
    d.attribute('variableAxes', 'string', { collection: true, default: () => [] });
    d.attribute('capabilityName', 'string');

    d.mapping('name');
    d.mapping('source');
    d.mapping('urls');
    d.mapping('sha256');
    d.mapping('fileSize');
    d.mapping('family');
    d.mapping('files');
    d.mapping('format');
    d.mapping('variableAxes');
    d.mapping('capabilityName');
  }

  isVariableFont(): boolean {
    return this.variableAxes.length > 0;
  }

  isCollectionFile(): boolean {
    return this.format === 'ttc' || this.format === 'otc';
  }

  isEmpty(): boolean {
    return this.urls.length === 0 && this.files.length === 0;
  }

  /** Whether any of the requested axes are covered by this resource. */
  axesSubsetOf(requestedAxes: string[]): boolean {
    return requestedAxes.every((axis) => this.variableAxes.includes(axis));
  }

  matchesFormatMatcher(matcher: FormatMatcher): boolean {
    return matcher.matchesResource(this);
  }
}
