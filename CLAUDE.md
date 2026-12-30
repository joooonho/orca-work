@AGENTS.md

# Development Notes

## Build

- After changing anything under `src/cli/`, run `pnpm run build:cli` so the dev CLI picks it up.
- After changing anything under `skill-guides/`, run `pnpm run generate:bundled-skill-guides`.

## Checks

```bash
pnpm run typecheck                                       # node, cli and web projects
pnpm run lint                                            # oxlint plus repository checks
pnpm test                                                # full unit test suite
pnpm exec vitest run --config config/vitest.config.ts <path>   # selected test files
```

- `pnpm run lint` has one known failure: switch-exhaustiveness in
  `src/renderer/src/components/skills/skill-freshness-group.tsx`. Leave it as is, and make sure your
  change adds no other errors.
