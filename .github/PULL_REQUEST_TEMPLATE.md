## Summary

<!-- Describe what this PR changes and why. Link any related issues. -->

## Type of Change

- [ ] Bug fix (`fix:`)
- [ ] New feature (`feat:`)
- [ ] Breaking change (`feat!:` / `BREAKING CHANGE:` — documented in migration guide)
- [ ] Performance improvement (`perf:`)
- [ ] Security fix / dependency update (`fix:` / `chore(deps):`)
- [ ] Documentation / website update (`docs:`)
- [ ] Refactor / chore (`refactor:` / `chore:`)

## Code Review Checklist

- [ ] PR title follows [Conventional Commits](https://www.conventionalcommits.org/)
- [ ] `pnpm run format:check` passes
- [ ] `pnpm run lint` passes
- [ ] `pnpm run check-types` passes
- [ ] `pnpm run test:coverage` passes and meets coverage thresholds
- [ ] `pnpm run build` and `pnpm run pack:check` pass
- [ ] `pnpm audit --audit-level=high` reports no high/critical vulnerabilities
- [ ] No secrets, tokens, or `.env` files committed
- [ ] Public API changes include JSDoc comments and documentation updates
