# Conflux.js v2

Conflux.js is a TypeScript-first meta-framework for [`@fluxerjs/core`](https://fluxer.js.org/) bots — featuring typed commands, declarative arguments, subcommands, cooldowns, precomputed middleware, scoped event pipelines, and a fast Rolldown-powered CLI.

## Quick Start

```bash
pnpm create @confluxjs/create-conflux
```

## Packages

- [`@confluxjs/conflux`](./packages/conflux) — Core runtime, command/event/middleware engines, and CLI (`dev`, `build`, `start`, `check`, `info`)
- [`@confluxjs/create-conflux`](./packages/create-conflux) — Interactive and non-interactive project scaffolder
- [`apps/website`](./apps/website) — VitePress 2 documentation site and TypeDoc API reference

## Documentation

- [V2 Release & Migration Guide](./V2.md)
- [Documentation Website](https://conflux.js.org)
- [Contributing Guide](./CONTRIBUTING.md)
- [Security Policy](./SECURITY.md)

## Development

```bash
pnpm install
pnpm run build:packages
pnpm run test
pnpm run lint
pnpm run check-types
pnpm run docgen
pnpm --filter website build
```

## License

[MIT](./LICENSE)
