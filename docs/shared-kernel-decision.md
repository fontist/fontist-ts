# Shared-kernel decision + wasm target (fontist-ts#23)

Date: 2026-12-31. Status: decided and implemented for this issue.

## Decision

**The TypeScript port keeps its own implementation of the product semantics
(formulas, weights resolution, manifest selection, install planning), and
consumes the Rust font engine as a vendored wasm32 artifact — the `fontisan-ts`
vendor pattern.** A later move of the product kernels to `fontist/fontist-rs`
through wasm-bindgen remains the target architecture (fontist/fontist#609) and
is unblocked by keeping the kernels as pure data-in/data-out modules.

### Evidence considered

- `fontist/fontist-rs` at `25352bb` (checked 2026-12-31) carries
  `weights::canonical_for`, the v5 formula model and `[family_name, type]`-
  keyed declared weights, the formula index build, and the CSS style-face
  resolution. It does **not** yet carry the manifest static/variable selection
  contract (`fontist/fontist#601`), the `weights_for` resolution or the install
  planning (`fontist/fontist#591`, `#607`), or any wasm-bindgen/C-ABI surface
  (open work: fontist/fontist-rs#2).
- The `fontist` crate is **not published on crates.io** (the registry API
  reports `crate 'fontist' does not exist`); only the repository's git history
  exists. `fontist-py` pins it by `RS_REV`.
- `fontist/fontist-ts` already implements the rest of the product stack
  (formula repository and indexes, installed-font indexes, SFNT/OS2 parsing,
  download/extract/install locations, CLI). Blocking the #591/#601/#607
  surfaces on an unpublished Rust kernel would leave the port without the
  manifest contract the Ruby gem ships.
- The conformance corpus is the arbiter: the Ruby tier generates goldens
  (`scripts/generate-corpus-goldens.rb`) over the pinned `fontist/formulas` v5
  corpus, and `spec/corpusConformance.spec.ts` requires the TypeScript port to
  decide identically (declared weights, css faces, formula indexes).

### Boundary kept for a future kernel swap

The decisions that would live in a shared kernel are isolated as pure modules
with no IO and no Node built-ins, so replacing them with a fontist-rs wasm
kernel is mechanical:

- `src/formula/weights.ts` — canonical CSS weight mapping, `pureWeightName`,
  `DeclaredWeights`, `resolveWeight`.
- `src/formula/manifestSelection.ts` — `styleLabel`, static/variable cut
  selection, `[style label, cut weight]` grouping.
- `src/formula/formatSpec.ts` — static/variable/weights request contract.
- `src/formula/cssStyles.ts` — the fixed style-name face table.

### Exact dependency needs on `fontist/fontist-rs` for direction 2

1. A published crate (crates.io `fontist`, or a git rev pinned like
   `fontist-py`'s `RS_REV`) that reaches the same revision as the faces.
2. The manifest selection kernel: static/variable cut selection per style
   label, variable-file fallback, `variable`/`all_variants` requests, and
   `[style label, cut weight]` grouping.
3. `weights_for` resolution: declared-weight lookup keyed by
   `[family_name, type]`, OS/2 weight reading (or fontisan documents), folded
   named-instance labels, typographic-family and sibling-family cuts.
4. Install planning: named-instance and width-combined sibling selection under
   a weights request, `weights_in_formula_directory`, and instancing requests.
5. A wasm-bindgen (or C-ABI) surface for browser use, checksum-verified at
   load like the engine artifact below.

## WASM target

- `vendor/fontisan.wasm` is the build output of `fontisan-ffi` (ABI 2) from
  `fontist/fontisan-rs` at the rev pinned in `ENGINE_REV`
  (`517ccdc6f51521d40a23bbb1ff024d7d6c280ec9`), with provenance in
  `vendor/BUILT_FROM.json` and the sha256 compiled into
  `src/engine/integrity.ts` (checked at load; a tampered or stale artifact
  throws `IntegrityError`).
- `scripts/refresh-wasm.sh` rebuilds the artifact from the pinned rev and
  rewrites `BUILT_FROM.json` and `integrity.ts`.
- The npm package now ships a browser entry (`@fontist/fontist/browser`, and
  the `browser` condition of the package root) exporting the pure models,
  `FormatSpec`/`FormatMatcher`, weights and manifest selection, the CSS face
  table, and the wasm engine (`loadFontisan`/`Fontisan`) for metadata read,
  conversion and variable-font instancing. `scripts/check-browser-entry.mjs`
  walks the built entry's import graph and fails on any Node built-in.
- The Node installer uses the same vendored engine for weights instancing
  (`wght=<weight>` through `OP_INSTANCE`), so requested cuts are produced by
  the engine the Ruby gem also routes through, with no system binary.

## Consequences

- `fontist/fontist#591` (weights request / instancing / stale variable
  migration), `#601` (manifest locate static cut per style and weight) and
  `#607` (width-combined sibling families) are implemented in the TypeScript
  port and covered by mirror tests and the corpus conformance run in CI.
- The `@fontist/fontist` npm package gains the browser entry and the vendored wasm
  artifact; no product-kernel behaviour depends on an unpublished crate.
- Revisit when fontist-rs ships the kernels and a wasm surface; the conformance
  goldens stay the arbiter across the swap.
