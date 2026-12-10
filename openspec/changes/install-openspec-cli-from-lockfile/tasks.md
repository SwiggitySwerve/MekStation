## Implementation

- [x] Add `tools/openspec` with a lockfile pinning `@fission-ai/openspec` 1.5.0 and 1.14.0.
- [x] Add `tools/openspec/run.mjs` and route `openspec:validate`, the strict-modal test and the combat suite through it.
- [x] Cache and install `tools/openspec` in PR static checks and the combat suite shard; run strict validation with npm offline.
- [x] Update the exact-string contracts and their tests.
- [x] Prove the same strict validation result as main and a cache hit on a second hosted run.
