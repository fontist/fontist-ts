# Releasing

The npm package is **`fontist`** (unscoped; source repo `fontist/fontist-ts`).
Releases go through `.github/workflows/release.yml` and npm Trusted
Publishing (GitHub OIDC). Never push release tags by hand and never
re-publish a version number.

1. **Pick the version.** The version number is a maintainer decision — never
   guessed. `package.json` declares the version to publish; bump it
   deliberately (patch releases are the default) and commit it through a PR.
2. **Run the gates** (also enforced by `prepublishOnly`):
   `npm run lint && npm run typecheck && npm run build && npm run check:browser && npm test`
3. **Smoke-test the CLI** from the build:
   `FONTIST_PATH=/tmp/fontist-home node dist/cli/cli.js update && \
    FONTIST_PATH=/tmp/fontist-home node dist/cli/cli.js install akabara-cinderella`
4. **Publish through the release workflow** on `main`:
   `gh workflow run release.yml -f version=<x.y.z>`.
   The workflow runs the gates, publishes `fontist@<x.y.z>`
   (`npm publish --access public`), and creates the `v<version>` tag and
   GitHub release with generated notes.
5. **First-publish bootstrap.** Before the npm Trusted Publisher exists for
   the `fontist` package, the package owner publishes once with
   `npm publish --access public` (or an authorized token) from this
   repository, then configures the Trusted Publisher on npmjs.com:
   GitHub Actions, repository `fontist/fontist-ts`, workflow file
   `release.yml`. Every later release runs through `release.yml` with OIDC;
   do not keep using long-lived tokens once Trusted Publishing is configured.

npm versions are permanent: a version number can never be re-published, even
after `npm unpublish`. Never "try" a version.
