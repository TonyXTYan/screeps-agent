# Screeps agent

TypeScript agent for the Screeps game, bundled to `dist/main.js` using Rollup.

## Local verification

Use Node.js 24 (npm 11) and install the committed dependency graph with `npm ci --ignore-scripts`. Then run `npm test`, `npm run typecheck`, and `npm run build`. Tests use synthetic game memory and mocks, not a live server or account. The build-only GitHub Actions workflow runs these commands on pull requests and main pushes with read-only repository permissions.

The bundle embeds the current Git commit for its existing memory-audit behavior. `npm run push` and `npm run deploy` are manual game-server operations, outside verification; do not run them during tests or CI. No server credentials are required for the local checks.

The source type-check uses `--skipLibCheck` because the existing ambient Screeps and profiler declaration files conflict (`console` and `Game.profiler`). It checks application source, not declaration-file consistency. The locked legacy deployment dependencies also retain existing deprecation warnings; this change does not upgrade or run deployment tooling.

See [architecture](architecture/OVERVIEW.md) and [memory](architecture/MEMORY.md) for runtime conventions.
