# Simulation terrain and recovery

`packages/engine/src/utils/gameplay/scenarioTerrain.ts` owns seeded preset generation and axial
coordinates. The simulation adapter in `presetTerrain.ts` uses the grid and
recording functions in `packages/engine/src/utils/gameplay/sessionTerrain.ts`. The runner
records nondefault initial terrain in `GameCreated.payload.hexTerrain`.

Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):

- `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`LosEffects.java:1142-1157`, `ComputeTerrainMods.java:154-155,240-291` — partial cover, hull-down cover, and LOS geometry depend on each hex's real elevation and terrain features).

A run starts with exactly one `GameCreated`, as `events[0]` with `sequence: 0`, before any turn or phase event. Replay, fog filtering and scenario tests all start from it. Its `payload.units` holds one entry per slot, with the slot's own id (`player-N`, `opponent-N`) and side, and its `mapRadius` and `turnLimit` equal the run's config. Names, references and skills come from the unit data when the run has it. Otherwise the slot id and the runner's default skills stand in.

- **Opt-in only (omitted `mapPreset` invariance):**
  When `config.mapPreset` is omitted, `SimulationRunner.run` builds a flat clear elevation-0 board via `createMinimalGrid` (re-exported from `packages/engine/src/utils/gameplay/sessionTerrain.ts` with identical `(q, r)` Map insertion order), omits `hexTerrain` from `GameCreated.payload`, and consumes zero additional draws from `SimulationRunner.random`. The terrain adapter leaves the flat board and random stream unchanged. Other gameplay decisions can change newly generated games.
- **Seeded preset generation & full feature/elevation preservation:**
  When `config.mapPreset` is provided, `createGridFromMapPreset(config.mapRadius, config.mapPreset, config.seed)` invokes `generateTerrainMap` on a `(2R + 1) x (2R + 1)` rectangular grid with `scenarioBiomeToTerrainBiome(preset.biome)` and `config.seed` (using `terrainGenerator`'s own seeded RNG, never advancing `SimulationRunner.random`), shifts coordinates to axial `(q - R, r - R)`, and populates the in-bounds hexes via `createGridFromHexTerrain`. Full `elevation` values and structured `ITerrainFeature` arrays (including building `buildingId` metadata and water depth `level`) are preserved through `terrainStringFromFeatures`.
- **Initial live vs recovery equality (`GameCreated.hexTerrain`):**
  Before any turn-loop mutation (such as damageable-cover `TerrainChanged`), `SimulationRunner.run` calls `seedHexTerrainFromGrid(grid)` and stamps `hexTerrain` onto `GameCreated.payload` only when non-empty. Every emitted entry is in-bounds, omits only default clear elevation-0 tiles without feature metadata, validates strictly under `hexTerrainSchema`, and round-trips through `createGridFromHexTerrain` / `createRecoveredGridFromSession` / `recordedSessionGrid` to match the live initial board hex-for-hex and in exact Map insertion order.
- **`ScenarioGenerator` sharing:**
  `packages/engine/src/simulation/generator/ScenarioGenerator.ts` delegates preset tile generation and preset map creation to `packages/engine/src/simulation/presetTerrain.ts` while preserving `generatePresetTerrain(radius, preset, seed): Map<string, string>` and the legacy weighted-table RNG cadence when `config.mapPreset` is omitted.
