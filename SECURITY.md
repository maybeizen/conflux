# Security Policy

## Supported Versions

| Version | Supported                                |
| ------- | ---------------------------------------- |
| `2.x`   | Yes                                      |
| `0.x`   | Security fixes only via upgrade to `2.x` |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via [GitHub Security Advisories](https://github.com/maybeizen/conflux/security/advisories/new). Include:

- A clear description of the vulnerability and its impact
- Reproduction steps or a minimal proof of concept
- Affected package(s) and version(s)

We aim to acknowledge reports within 48 hours and release a patched version as quickly as possible.

## Security Practices

- **CodeQL Static Analysis**: Automated CodeQL (`javascript-typescript`, `security-extended`) runs on every push/PR to `main` and on a weekly schedule.
- **Dependency Auditing & Updates**: `pnpm audit --audit-level=high` runs in CI on every PR, and Dependabot checks npm dependencies and GitHub Actions weekly.
- **Least-Privilege Workflows**: All GitHub Actions workflows default to `contents: read` and grant elevated permissions only to the specific job that requires them.
- **Keyless Publishing & Provenance**: Published npm packages (`@confluxjs/conflux` and `@confluxjs/create-conflux`) use **npm Trusted Publishing (OIDC)** with short-lived GitHub OIDC tokens (`id-token: write`) and cryptographic Sigstore provenance attestations (`pnpm publish --provenance`) — no long-lived `NPM_TOKEN` secrets are stored in CI.
- **Secret Hygiene**: Bot tokens are automatically redacted from default Conflux error logs and written with `0600` permissions by `create-conflux`.
