# Clario

See what your AI actually built.

Clario scans a codebase, finds its entry points, traces every call path, groups them into features, and writes a portable `.cgraph` map. AI agents read the map instead of the whole repo. You open it in a viewer that lights up one path at a time.

> Status: early development. The `.cgraph` format and JavaScript/TypeScript function extraction are in; call graphs, entry points and the viewer come next. Nothing is published to npm yet.

## Docs

- [Architecture](docs/ARCHITECTURE.md)
- [`.cgraph` format](docs/SCHEMA.md)
- [Execution plan](docs/EXECUTION-PLAN.md)
- [Brand](docs/BRAND.md)
- [Releasing](docs/RELEASING.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)

## Develop

Requires Node 22+ and pnpm 11.

```sh
pnpm install
pnpm check      # lint, typecheck, build, test
```

## License

[Apache License 2.0](LICENSE). "Clario" and the Clario logo are trademarks of the project owner and are not covered by the code license.
