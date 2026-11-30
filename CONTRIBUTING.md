# Contributing to Conflux

Thank you for helping improve Conflux!

## Development Setup

```bash
pnpm install
pnpm run build:packages
pnpm run test
```

## Branching & Commit Conventions

`main` is the single protected release branch. All changes land on `main` via pull requests.

We use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages and squash-merge PR titles so [Release Please](https://github.com/googleapis/release-please) can calculate semantic version bumps and generate per-package changelogs automatically:

- `feat:` / `feat(conflux):` — new feature (minor bump)
- `fix:` / `fix(create-conflux):` — bug fix (patch bump)
- `perf:` — performance improvement (patch bump)
- `feat!:` or `BREAKING CHANGE:` footer — breaking change (major bump)
- `docs:`, `refactor:`, `test:`, `chore:`, `ci:`, `build:` — maintenance changes (no release bump unless accompanied by a breaking change)

Recommended scopes: `conflux`, `create-conflux`, `website`, `ci`, `deps`.

## Code Review Standards

Every pull request is reviewed against the following standards:

1. **Correctness & Coverage**: New features and bug fixes must include Vitest unit or integration tests. Run `pnpm run test:coverage` locally — CI enforces coverage thresholds on Node 24 and uploads coverage reports as artifacts.
2. **Type Safety**: Strict TypeScript with explicit public return types and `import type` for type-only imports.
3. **Security**: Never log tokens or secrets; validate external/user input; keep `pnpm audit --audit-level=high` clean.
4. **Formatting & Linting**: Run `pnpm run format` and `pnpm run lint` before pushing.
5. **Package Integrity**: Run `pnpm run pack:check` when modifying `package.json` exports, `files`, or build outputs.
6. **Documentation**: Exported APIs must have JSDoc comments so `pnpm run docgen` keeps the API reference up to date.

## Release Workflow (Release Please + npm Trusted Publishing)

Releases are fully automated via `.github/workflows/release-please.yml`, `release-please-config.json`, and `.release-please-manifest.json`:

1. **Independent Versioning Rationale**: `@confluxjs/conflux` and `@confluxjs/create-conflux` are versioned independently (`separate-pull-requests: false`). Because `@confluxjs/create-conflux` does not depend on `@confluxjs/conflux` at runtime (it only scaffolds projects referencing `^2.0.0`), independent versioning avoids unnecessary empty releases when only one package changes, while still batching simultaneous updates into a single atomic Release PR.
2. **Release PRs**: Every push to `main` runs `googleapis/release-please-action@v4`. When releasable commits accumulate, Release Please opens or updates a Release PR that bumps `package.json`, updates `.release-please-manifest.json`, and updates each package's `CHANGELOG.md`.
3. **Tagging & Publishing**: Merging the Release PR creates the GitHub Release(s) and tags (`conflux-vX.Y.Z`, `create-conflux-vX.Y.Z`) and immediately runs the `publish` job in the same workflow (avoiding GitHub's restriction where `GITHUB_TOKEN`-created releases do not trigger `on: release: published` workflows).
4. **Keyless npm Trusted Publishing (OIDC)**: Packages are published in dependency order (`@confluxjs/conflux` first, then `@confluxjs/create-conflux`) using Node 24 + `pnpm publish --access public --no-git-checks --provenance` with `id-token: write`. No `NPM_TOKEN` secret is required or stored. Already-published versions are skipped automatically.

### Maintainer Setup Checklist (GitHub + npm)

Before the first automated release, a repository maintainer must complete these one-time settings:

1. **GitHub Branch Protection (`main`)**:
   - Require a pull request before merging (squash merge recommended with PR title as commit message).
   - Require status checks to pass before merging:
     - `Format, Lint & Typecheck`
     - `Test & Coverage (Node 20)`
     - `Test & Coverage (Node 22)`
     - `Test & Coverage (Node 24)`
     - `Build, Pack & Website`
     - `Security Audit`
   - Disallow force pushes and branch deletions.
2. **GitHub Actions Permissions**:
   - Under **Settings → Actions → General → Workflow permissions**, enable **"Allow GitHub Actions to create and approve pull requests"** so Release Please can open Release PRs.
3. **GitHub Pages**:
   - Under **Settings → Pages**, set **Source** to **GitHub Actions** (served by `.github/workflows/pages.yml`).
4. **npm Trusted Publishing (OIDC)** — configure for **both** `@confluxjs/conflux` and `@confluxjs/create-conflux` on `npmjs.com`:
   - Open the package on `npmjs.com` → **Settings → Trusted Publisher**.
   - Select **GitHub Actions** and fill in:
     - **Organization or user**: `maybeizen`
     - **Repository**: `conflux`
     - **Workflow filename**: `release-please.yml`
     - **Environment name**: _(leave blank)_
   - Remove any legacy `NPM_TOKEN` secret from GitHub Actions secrets once Trusted Publishing is active.

## Useful Commands

| Command                     | Description                                                |
| --------------------------- | ---------------------------------------------------------- |
| `pnpm run build:packages`   | Build `@confluxjs/conflux` and `@confluxjs/create-conflux` |
| `pnpm run pack:check`       | Dry-run `pnpm pack` for both publishable packages          |
| `pnpm run test`             | Run all Vitest test suites                                 |
| `pnpm run test:coverage`    | Run Vitest with V8 coverage and threshold enforcement      |
| `pnpm run check-types`      | Typecheck all packages and website                         |
| `pnpm run lint`             | Run ESLint across the monorepo                             |
| `pnpm run format:check`     | Check Prettier formatting                                  |
| `pnpm run docgen`           | Regenerate TypeDoc API reference pages                     |
| `pnpm --filter website dev` | Preview the VitePress documentation site locally           |
