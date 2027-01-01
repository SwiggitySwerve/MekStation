# Battlefield generator

The same site, seed and radius give the same hexes on every machine.

- Arithmetic is `+ - * /`, `Math.sqrt` and what is exact: `floor`, `abs`, `min`, `max`, `imul` and bit operations. No `sin`, `cos`, `pow` or `exp`: they round differently between machines.
- Random numbers come only from `simulation/core/SeededRandom.ts`, passed in by the caller. Never the unseeded generator of JavaScript, and not the one in `terrainGeneratorTypes.ts`, which repeats after 10,466 numbers. `mixSeed` makes the seed of each try.
- The engine imports nothing outside itself: nothing here knows of planets or campaigns. A caller describes the place with an `ISiteProfile`.
- `board.ts` owns the hexes by index (`at` and `coordOf` turn a coordinate into an index and back), `draft.ts` the map while it is made and the hexes it amounts to.
- A finished map is walked in `crossing.ts`, which `guarantees.ts` (why a map is refused) and `figures.ts` (what is measured, never refused) both read. Every step is priced by `getMovementStepCostBreakdown` and every start hex judged by `startNeeds`: no second movement rule. A hex closed to a way of moving is no start hex for it either.
- `generate.ts` is the only way to make a map: it never returns one that lacks a guarantee. `lanes.ts` opens the ways for wheels in a try, priced by `crossing.ts`. A change that moves hexes of a stored map raises `GENERATOR_VERSION`.
- `opening.ts` measures a battle's opening, the chosen units where they stand, and is only shown: it takes no part in choosing or refusing a map.
- A sea belongs to the coast and the islands only (`water.ts`, `sea`): one level, 1 deep beside land and a level deeper for every two hexes out, at most 4.
- `pairs.ts` also owns how small a map of a landform may be (`LEAST_RADIUS`, `sizeRefusal`): `generate.ts`, `siteRefusal`, `siteOptions`, the form and the map check ask it.
- On islands walkers wade and jump and hovercraft cross anywhere. Wheels and tracks cross only where `lanes.ts` lays a ford; a map without such a way for them is never returned.
- What is built lies on top of the ground. `settlement/roads.ts` lays roads, bridges and fords on a finished one and levels the roads; `settlement/site.ts` holds what the builders share.
- `climate.ts` owns which sites a planet can have (its table in `climateTable.ts`, its rules in `climateRules.ts`). With a planet, only the places nature gives that world exist: a chosen climate picks one of them and moves no temperature. Without a planet a chosen climate draws its temperature from its own range.
- `pairs.ts` owns which landform, water and settlement can be made (`canMake`). The ground, the recipe, the generator and `siteOptions` ask it, so a new landform or settlement is added there and then appears. It imports no shape, so the climate table loads without the generator. The generator itself asks only for the landform: whoever builds a site from a planet asks `siteRefusal` first.
- On a frozen site a try with ice over water on a start row is used only when no try without it has a map.
- `scripts/battlefield/check-maps.ts` makes many maps and checks them; a step that changes the generator runs it.
