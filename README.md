# fontist (TypeScript)

TypeScript port of the [Fontist](https://github.com/fontist/fontist) Ruby gem:
**install openly-licensed fonts** from a single command or a few lines of code,
on macOS, Linux and Windows. Fonts are described by *formulas* — YAML recipes
maintained in the [fontist/formulas](https://github.com/fontist/formulas)
repository — covering download URLs, checksums, licenses, and font metadata.

This package answers fontist/fontist#463 (TypeScript port) and #351 (npm
support).

## Install

```bash
npm install @fontist/fontist   # library
npx @fontist/fontist --help    # CLI without installing
```

Requires Node >= 20.

## First run

Fontist keeps its data under `~/.fontist` (override with `FONTIST_PATH`). On
first use it clones the formulas repository (shallow, branch `v5`) and builds
its indexes:

```bash
fontist update             # clone/update formulas repos, rebuild indexes
```

## CLI

```bash
fontist install "Overpass"                  # install a font by name
fontist install "Crimson Text" --accept-all-licenses
fontist install overpass --formula          # install a whole formula by key
fontist install "Overpass" --location user  # fontist | user | system
fontist install "Overpass" --format woff2 --prefer-variable
fontist uninstall "Overpass"
fontist status                              # paths of installed fonts
fontist list                                # formula -> font -> style status
fontist update                              # update formulas + rebuild indexes
fontist manifest locations manifest.yml     # locate fonts in a manifest
fontist manifest install manifest.yml       # install fonts from a manifest
fontist fontconfig update                   # refresh fontconfig cache
fontist repo setup NAME URL                 # private formulas repositories
fontist config set no_progress true
fontist cache clear
```

Fonts with a required license agreement display the license text and ask for
confirmation; pass `--accept-all-licenses` to accept non-interactively.

### Font formats

Desktop formats (ttf, otf, ttc, dfont) and web formats (woff, woff2) are
understood throughout: woff/woff2 files are indexed like desktop fonts, and
`--format woff2` / `--format woff` transcodes plain TTF/OTF fonts to web
formats during install (the transcode re-packages the font's own tables —
no quality change). Archives: zip, tar/gzip natively; 7z, cab, msi and
SFX executables through a system 7-Zip binary (`7z`/`7zz`) when available.

## Library API

```ts
import { Font, Manifest, createContext } from '@fontist/fontist';

const ctx = await createContext();

// Find a font already on the system (or learn why not)
const paths = await Font.find('Overpass', ctx);

// Install: downloads, verifies sha256, extracts, and installs
const installed = await Font.install('Overpass', ctx, {
  confirmation: 'yes',        // accept license prompts non-interactively
  location: 'fontist',        // fontist | user | system
});

// Declarative manifests
const manifest = await Manifest.fromFile('./fonts.yml');
const located = await manifest.locate(ctx, { locations: true });
await manifest.install(ctx, { confirmation: 'yes' });

// Numeric weights per installed family (one cut per located style)
const cuts = await Font.weightsFor('Source Sans 3', ctx);
// => [{ family, style, path, weight }, ...]

// A weights request installs/instances the requested static cuts
await Font.install('Source Sans 3', ctx, {
  confirmation: 'yes',
  weights: [400, 600, 700, 800],
});

// Uninstall
await Font.uninstall('Overpass', ctx);
```

Manifest entries may carry the format/variant options next to `styles`:

```yaml
Source Sans 3:
  styles: [Regular]
  weights: [400, 600]
  format: ttf
Work Sans:
  variable: true          # or: all_variants: true / (default: static when offered)
```

A weights request is satisfied by the formula's named-instance families and
width-combined siblings first; a weight no static file carries is instanced
from the family's variable font through the vendored fontisan engine. A weight
the family cannot reach warns instead of raising. A plain locate returns one
static cut per style and weight, fontist-managed first, and no variable file
where a static of the same label exists (fontist/fontist#591, #601, #607).

### Formula v6 metadata

Formula schema version 6 (`fontist/formulas#364`,
`schema/formula-v6.schema.json`) adds optional per-style font metadata on
top of v5. v6 is backward compatible with v5 selection — `Formula.isV5()`
and `Formula.isV5Compatible()` are true for schema versions 5 and 6, and
`Formula.isV6()` reports 6 — while v4/v5 formulas keep parsing unchanged.

`FontStyle` carries the typed fields: `unicode` (`UnicodeCoverage`:
`totalCodepoints`, CSS `ranges`, optional `blocks`/`scripts`),
`opentypeFeatures`, `colorFormats`, fvar `axes` (`VariationAxis`:
`tag`, `name`, `min`, `default`, `max`), `namedInstances`
(`NamedInstance`: `name`, `postscriptName`, `coordinates`), `fsType`
and `embedding`. `FontStyle.hasV6Metadata()` reports metadata presence.

`Formula.metadata()` projects the public catalog contract as a
`FormulaMetadata` model (`schemaVersion`, `v5Compatible`, `hasMetadata`,
and the metadata-bearing styles in `allFonts` order; snake_case keys,
absent/empty fields omitted; collection styles use the collection
filename). The same projection is available from the shared kernel as
`kernelFormulaMetadata(formula)` (`FORMULA_METADATA`, op 27), and
`FontFinder` results include it under `metadata` when present. The v6
models and metadata classes are exported from both the Node and browser
entries.

### Browser entry

The package ships a browser entry for the portable subset (no Node built-ins):
formula/style models, `FormatSpec`/`FormatMatcher`, weights resolution, the
manifest locate-selection kernel, the CSS face table, the embedded fontist-rs
kernel wasm, and the vendored fontisan wasm engine.

```ts
import { loadFontisan, FormatSpec, canonicalFor } from '@fontist/fontist/browser';

const engine = await loadFontisan();           // verifies vendor/fontisan.wasm sha256
const rows = engine.read(fontBytes, { metadata: true });
const cut = engine.instance(variableFontBytes, { wght: 600 });
```

The package root also resolves to the browser entry under the `browser` export
condition; Node consumers keep the full API (filesystem, downloads, CLI).

### WASM engine artifact

`vendor/fontisan.wasm` is the wasm32 build of `fontisan-ffi` from
`fontist/fontisan-rs` at the rev in `ENGINE_REV`; provenance is in
`vendor/BUILT_FROM.json` and the sha256 is compiled into
`src/engine/integrity.ts`, checked at load (a tampered or stale artifact
throws `IntegrityError`). `npm run refresh-wasm` rebuilds it at the pinned rev
and rewrites the provenance and checksum. The same engine performs weights
instancing during Node installs.

### WASM kernel artifact

The shared product kernel — weights resolution, manifest locate, install
planning, CSS faces, the format spec contract and formula v6 metadata — is
the Rust crate `fontist/fontist-rs`, built for wasm32 and vendored the same
way:
`vendor/fontist-kernel.wasm` (ABI 1) is built from the rev in `KERNEL_REV`,
with provenance in `vendor/FONTIST_KERNEL_BUILT_FROM.json` and the sha256 in
`src/kernel/integrity.ts`. The same bytes are embedded in the package
(`src/kernel/wasmBytes.ts`), verified, and compiled once at module evaluation
(top-level await), so `@fontist/fontist/browser` and the Node entry share the
kernel's decisions with a synchronous call API.
`npm run refresh-kernel-wasm` rebuilds it at the pinned rev; the host reads
OS/2 weights (`fileWeight`) for the candidate faces and passes them to the
kernel.

Everything is context-injectable (`createContext({ paths, ui, config,
platform })`), so library embedders can redirect where Fontist reads and
writes; nothing touches global state.

### Install locations

| Location | Path (macOS) | Managed |
|----------|--------------|---------|
| `fontist` (default) | `~/.fontist/fonts/{formula-key}/` | yes |
| `user` | `~/Library/Fonts/fontist/` | yes |
| `system` | `/Library/Fonts/fontist/` (elevated permissions) | yes |

macOS supplementary (MobileAsset) fonts install into their
`com_apple_MobileAsset_Font*` asset directories.

## Environment variables

| Variable | Purpose |
|----------|---------|
| `FONTIST_PATH` | Root of the Fontist data directory (default `~/.fontist`) |
| `FONTIST_INSTALL_LOCATION` | Default install location |
| `FONTIST_USER_FONTS_PATH` | Override the user font directory |
| `FONTIST_SYSTEM_FONTS_PATH` | Override the system font directory |
| `FONTIST_PLATFORM_OVERRIDE` | Simulate `macos-font<N>` / `linux` / `windows` |
| `GITHUB_API_TOKEN` | Authenticated GitHub downloads |

## Relationship to the Ruby gem

The behavior, formula schema (v4/v5/v6), file layout (`~/.fontist/versions/v5/...`)
and CLI surface mirror the Ruby gem; both can share a `~/.fontist` directory.
Remaining gaps are tracked in `TODO.impl/`: the full macOS MobileAsset catalog
discovery used by the import tooling, and WOFF2 table transforms (the decoder
reads metadata tables and the encoder writes null transforms — both validated
against fontTools).

## Development

```bash
npm install
npm run build         # tsc -> dist/
npm test              # vitest
npm run lint          # eslint
npm run typecheck     # tsc --noEmit
npm run check:browser # no Node built-ins in the built browser entry
npm run mirror:check  # Ruby spec mirror registry check (Ruby gem pinned by RUBY_REV)
```

Tests are fully hermetic: synthetic font binaries, in-memory zips, local HTTP
and git servers — no network, no writes to `~/.fontist`.

### Formula corpus conformance

The Ruby gem is the arbiter. `scripts/generate-corpus-goldens.rb` generates
`spec/fixtures/corpus-goldens.json.gz` from the Ruby tier over the
`fontist/formulas` v5 corpus pinned in `FORMULAS_REV` (declared weights, CSS
faces, and the default-family/preferred-family/filename indexes).
`spec/corpusConformance.spec.ts` runs the TypeScript port over the same corpus
and requires identical decisions. `scripts/generate-kernel-goldens.rb`
generates `spec/fixtures/kernel-goldens.json.gz` from the Ruby tier for the
shared fontist-rs kernel decisions (`weights_for`, manifest locate, install
planning, canonical weight tables); `spec/kernelConformance.spec.ts` runs the
vendored kernel wasm over the same corpus and requires identical digests.
`spec/formulaV6Metadata.spec.ts` compares the TypeScript model and the kernel
`FORMULA_METADATA` op with the Ruby-tier metadata golden in
`spec/fixtures/v6-formula-metadata.json` over the v4/v5/v6 fixtures.
CI fetches the pinned corpus (`node scripts/corpus-fetch.mjs`, cached by
`FORMULAS_REV`) and sets `FONTIST_REQUIRE_CORPUS=1` so a missing corpus fails
the job.

The shared-kernel decision (issues #23 and #29) is recorded in
[`docs/shared-kernel-decision.md`](docs/shared-kernel-decision.md).

## License

BSD-2-Clause, same as the Fontist gem.
