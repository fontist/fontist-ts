/**
 * Browser entry point of the `fontist` npm package.
 *
 * The Node entry installs fonts (filesystem, git, archives, CLI); the browser
 * entry is the portable subset: formula/style models, format selection,
 * weights resolution, the manifest locate selection kernel, and the vendored
 * fontisan wasm engine for font-binary operations (read, instance, convert).
 * It imports no Node built-ins — enforced by scripts/check-browser-entry.mjs.
 */
export {
  FormatSpec,
  parseVariableAxes,
  parseInstanceCoordinates,
  type FormatSpecOptions,
  type FormatSpecFromOptions,
} from './formula/formatSpec.js';
export {
  FormatMatcher,
  canConvert,
  DESKTOP_FORMATS,
  WEB_FORMATS,
  ALL_FORMATS,
  type InstallationStrategy,
} from './formula/formatMatcher.js';
export {
  FontStyle,
  FontModel,
  FontCollection,
  Resource,
  Extract,
  ExtractOptions,
} from './formula/models.js';
export {
  CANONICAL,
  canonicalFor,
  pureWeightName,
  resolveWeight,
  DeclaredWeights,
  type DeclaredWeightEntry,
  type LocatedCut,
} from './formula/weights.js';
export {
  styleLabel,
  weightFoldedIntoFamily,
  selectStaticDefaultCuts,
  selectPerCut,
  selectLocated,
  groupLocated,
  type LocatedFontEntry,
  type SelectionSpec,
  type CutGroup,
} from './formula/manifestSelection.js';
export {
  loadFontisan,
  sharedFontisan,
  Fontisan,
  EngineTrapError,
  FontisanError,
  UnsupportedError,
  IntegrityError,
  ENGINE_REV,
  WASM_SHA256,
  type ConvertTarget,
  type ReadOptions,
  type ErrorCause,
  type LoadOptions,
} from './engine/browser.js';
export {
  CSS_STYLE_WEIGHTS,
  faceFor,
  cssFaces,
  cssFaceTuple,
  cssFaceToken,
  type CssStyleFace,
} from './formula/cssStyles.js';
export { Engine } from './engine/wasm.js';
export { InstanceError } from './errors/errors.js';
