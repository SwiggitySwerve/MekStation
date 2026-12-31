# Battlefield generator

The same site, seed and radius give the same hexes on every machine.

- Arithmetic is `+ - * /`, `Math.sqrt` and what is exact: `floor`, `abs`, `min`, `max`, `imul` and bit operations. No `sin`, `cos`, `pow` or `exp`: they round differently between machines.
- Random numbers come only from `simulation/core/SeededRandom.ts`, passed in by the caller. Never the unseeded generator of JavaScript, and not the one in `terrainGeneratorTypes.ts`, which repeats after 10,466 numbers. `mixSeed` makes the seed of each try.
- The engine imports nothing outside itself: nothing here knows of planets or campaigns. A caller describes the place with an `ISiteProfile`.
- `board.ts` owns the hexes by index (`at` and `coordOf` turn a coordinate into an index and back), `draft.ts` the map while it is made and the hexes it amounts to.
