# Shared-kernel decision + wasm target (fontist-ts#23, #29)

Date: 2026-12-31 (decision, #23); 2027-01-01 (direction 2 implemented, #29).
Status: direction 2 implemented — the product kernel is shared from
`fontist/fontist-rs` as a vendored wasm32 artifact.

## Decision

**The product semantics (weights resolution, manifest locate, install
planning, CSS faces, the format spec contract) live in `fontist/fontist-rs`
and are consumed by the TypeScript port as a vendored wasm32 artifact — the
`fontisan-ts` vendor pattern.** The TypeScript modules keep only the public
API shape and the IO layers (download, extract, installed-font indexes,
CLI). The conformance corpus stays the arbiter across the swap.

Issue #23 originally chose direction 1 (keep the semantics in TypeScript)
because `fontist/fontist-rs` at `25352bb` lacked the manifest selection and
install-planning kernels, had no wasm surface, and the `fontist` crate was
not on crates.io; the decision kernels were isolated as pure modules for a
mechanical swap. That swap is issue #29:

- `fontist/fontist-rs` now carries the manifest locate contract
  (`manifest`), `weights_for` (`weights`), install planning (`plan`, `#591`
  / `#607`), the format spec (`format_spec`), CSS faces (`styles`), the v5
  formula model and the `[family_name, type]`-keyed declared weights
  (`formulas`), and the formula index build (`index`), with Ruby-tier
  corpus goldens (`crates/fontist/tests/goldens/corpus_goldens.json`).
- The crate is published on crates.io: `fontist` 0.1.0 carried the product
  kernels; 0.1.1 adds the wasm32 C-ABI surface (`crates/fontist/src/wasm.rs`,
  feature `wasm`).

### Kernel artifact (issue #29)

- **Build**: `fontist` built for `wasm32-unknown-unknown` with
  `--no-default-features --features wasm`. Without the `fontisan-engine`
  feature the crate carries only the pure decision kernels; the host reads
  each installed face's OS/2 weight through its own font reader and passes
  `(path, collection_index, weight)` rows to the kernel ops. The C ABI is
  JSON in / JSON out over linear memory (`fontist_kernel_abi_version`,
  `fontist_kernel_alloc`/`free`, `fontist_kernel_call`, `fontist_kernel_result_ptr`/`len`),
  ABI version 1.
- **Vendored**: `vendor/fontist-kernel.wasm` built from `KERNEL_REV`
  (fontist-rs), provenance in `vendor/FONTIST_KERNEL_BUILT_FROM.json`, sha256
  compiled into `src/kernel/integrity.ts`, and the same bytes embedded as
  base64 in `src/kernel/wasmBytes.ts` so no platform fetch/fs path is needed.
  `src/kernel/kernel.ts` compiles the embedded bytes once at module
  evaluation (top-level await, so browsers never need main-thread synchronous
  compilation of the large module) and the decision API stays synchronous in
  Node and browsers. The bytes are sha256-verified before compilation
  (`KernelIntegrityError`); the bundled sha256 is the pure-TS
  `src/kernel/sha256.ts` (crypto.subtle is async).
  `scripts/refresh-fontist-wasm.sh` rebuilds the artifact at the pinned rev
  and rewrites provenance, checksum and embedded bytes; CI's
  `refresh-builds` job rebuilds it.
- **Consumers**: `src/kernel/api.ts` adapts the JSON ops to the TypeScript
  types. `src/formula/weights.ts`, `manifestSelection.ts`, `cssStyles.ts`
  and `formatSpec.ts` delegate their decisions to the kernel while keeping
  their exported API; `Font.weightsFor`, `ManifestFont`'s locate
  (`stylePaths`/`groupPaths`/`toResponse`) and `FontInstaller`'s weights
  request plan run the kernel ops. `Formula.metadata()` /
  `kernelFormulaMetadata` use the `FORMULA_METADATA` (op 27) kernel
  projection for formula v6 metadata (fontist/formulas#364). The browser
  entry (`@fontist/fontist/browser`) re-exports the kernel-backed pure API
  plus the v6 metadata models; the Node entry adds the IO layers.
  The host reads OS/2 weights (`src/formula/fileWeight.ts`) only for the
  candidate faces the kernel's family lookups return.
- **Conformance**: `scripts/generate-kernel-goldens.rb` regenerates
  `spec/fixtures/kernel-goldens.json.gz` from the Ruby tier over the
  `fontist/formulas` corpus pinned in `FORMULAS_REV` (declared weights,
  `weights_for` cuts, manifest locate under the four format specs, install
  plan, canonical/pure-weight tables, per-formula SHA-256 digests).
  `spec/kernelConformance.spec.ts` runs the wasm kernel over the corpus and
  requires identical decisions; `spec/kernelWasm.spec.ts` checks provenance,
  embedded bytes, checksum and both entries' kernel-backed decisions.

## WASM engine artifact

- `vendor/fontisan.wasm` is the build output of `fontisan-ffi` (ABI 2) from
  `fontist/fontisan-rs` at the rev pinned in `ENGINE_REV`
  (`517ccdc6f51521d40a23bbb1ff024d7d6c280ec9`), with provenance in
  `vendor/BUILT_FROM.json` and the sha256 compiled into
  `src/engine/integrity.ts` (checked at load; a tampered or stale artifact
  throws `IntegrityError`).
- `scripts/refresh-wasm.sh` rebuilds the artifact from the pinned rev and
  rewrites `BUILT_FROM.json` and `integrity.ts`.
- The npm package ships a browser entry (`@fontist/fontist/browser`, and
  the `browser` condition of the package root) exporting the pure models,
  the kernel-backed weights/manifest/CSS/format-spec API, and the wasm
  engine (`loadFontisan`/`Fontisan`) for metadata read, conversion and
  variable-font instancing. `scripts/check-browser-entry.mjs` walks the
  built entry's import graph and fails on any Node built-in.
- The Node installer uses the same engine for weights instancing
  (`wght=<weight>` through `OP_INSTANCE`), so requested cuts are produced by
  the engine the Ruby gem also routes through, with no system binary.

## Consequences

- `fontist/fontist#591` (weights request / instancing / stale variable
  migration), `#601` (manifest locate static cut per style and weight) and
  `#607` (width-combined sibling families) are decided by the shared
  fontist-rs kernel and covered by TypeScript mirror tests and the Ruby-tier
  corpus conformance runs in CI (formula model goldens and kernel decision
  goldens).
- The `@fontist/fontist` npm package ships the vendored kernel wasm (raw
  artifact plus embedded bytes) alongside the fontisan engine.
- The Ruby gem remains the arbiter; any kernel change lands in
  `fontist/fontist-rs` with its own Ruby-tier conformance run first, and the
  TypeScript port re-vendors the wasm at the new `KERNEL_REV`.
