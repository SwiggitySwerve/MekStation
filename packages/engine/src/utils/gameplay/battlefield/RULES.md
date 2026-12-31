# Battlefield generator

The same site, seed and radius give the same hexes on every machine.

- Arithmetic is `+ - * /`, `Math.sqrt` and what is exact: `floor`, `abs`, `min`, `max`, `imul` and bit operations. No `sin`, `cos`, `pow` or `exp`: they round differently between machines.
- Random numbers come only from `simulation/core/SeededRandom.ts`, passed in by the caller. Never the unseeded generator of JavaScript, and not the one in `terrainGeneratorTypes.ts`, which repeats after 10,466 numbers. `mixSeed` makes the seed of each try.
- The engine imports nothing outside itself: nothing here knows of planets or campaigns. A caller describes the place with an `ISiteProfile`.
- `board.ts` owns the hexes by index (`at` and `coordOf` turn a coordinate into an index and back), `draft.ts` the map while it is made and the hexes it amounts to.
- A finished map is walked in `crossing.ts`, which `guarantees.ts` (why a map is refused) and `figures.ts` (what is measured, never refused) both read. Every step is priced by `getMovementStepCostBreakdown` and every start hex judged by `startNeeds`: no second movement rule. A hex closed to a way of moving is no start hex for it either.
- A battle's needs (`IGeneratorNeeds`) may move the start rows. The draft's `board.rows` then carries them to everything that reads a start hex, and the guarantees are asked with them. Without needs no hex of any seed moves. A recipe code stands for the map of an ordinary battle; the map of a battle with needs is what that battle stores as hexes.
- `convoyWay.ts` lays the road of a convoy on a generated map after the ground and its ways are finished and before anything else is built, with a bridge over every water hex. A try whose road wheels cannot drive is refused (`wheeled_route`). A preset or loaded board gets `convoy/convoy.ts`'s road, laid over the finished board, unless it is a loaded board that has its road: every hex of the trucks' start row is road or bridge and wheels get from there to the far edge on road and bridge (`hasConvoyRoad`). So a stored generated convoy map opens as it was, without a flag.
- `prepare.ts` owns the grid of a battle from its map and needs; `createEncounterGrid` calls it for a recipe. A loaded board is never refused: its faults are returned as warnings.
- On start rows of a battle's own (hidden forces, a convoy) and behind them `cover` leaves no tree: the edge rows have few hexes (19 a side at radius 8, for 12 start hexes), and light woods keep wheels out. A map for the usual rows is not touched.
- `generate.ts` is the only way to make a map: it never returns one that lacks a guarantee. `lanes.ts` opens the ways for wheels in a try, priced by `crossing.ts`. A change that moves hexes of a stored map raises `GENERATOR_VERSION`.
- `opening.ts` measures a battle's opening, the chosen units where they stand, and is only shown: it takes no part in choosing or refusing a map.
- What is built lies on top of the ground. `settlement/roads.ts` lays roads, bridges and fords on a finished one and levels the roads; `settlement/site.ts` holds what the builders share.
- `scripts/battlefield/check-maps.ts` makes many maps and checks them; a step that changes the generator runs it.
