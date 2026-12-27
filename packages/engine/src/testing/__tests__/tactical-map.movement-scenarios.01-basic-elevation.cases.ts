import * as movementScenario from './tactical-map.movement-scenarios.test-context';

/** The commit is valid and matches the projection's MP, heat and path. */
function expectCommitToMatch(
  projection: (typeof movementScenario.tacticalMapJumpElevationMovementRange)[number],
  input: ReturnType<
    typeof movementScenario.tacticalMapJumpElevationCommitInput
  >,
): void {
  const result = movementScenario.validateCommittedMovement(input);

  expect(result.valid).toBe(true);
  if (!result.valid) {
    throw new Error(result.details);
  }

  expect(result.mpCost).toBe(projection.mpCost);
  expect(result.heatGenerated).toBe(projection.heatGenerated);
  expect(result.path).toEqual(projection.path);
}

it('keeps biped walk run and jump browser options aligned with commit validation', () => {
  expect(movementScenario.tacticalMapBipedOptionMovementRange).toHaveLength(3);
  expect(movementScenario.tacticalMapBipedOptionMovementRange).toMatchObject([
    {
      hex: { q: 0, r: 1 },
      reachable: true,
      mpCost: 3,
      terrainCost: 1,
      elevationDelta: 1,
      elevationCost: 1,
      heatGenerated: 1,
      movementMode: 'walk',
      movementType: 'walk',
    },
    {
      hex: { q: 0, r: 1 },
      reachable: true,
      mpCost: 3,
      terrainCost: 1,
      elevationDelta: 1,
      elevationCost: 1,
      heatGenerated: 2,
      movementMode: 'run',
      movementType: 'run',
    },
    {
      hex: { q: 0, r: 1 },
      reachable: true,
      mpCost: 1,
      terrainCost: 0,
      elevationDelta: 1,
      elevationCost: 0,
      heatGenerated: 3,
      movementMode: 'jump',
      movementType: 'jump',
    },
  ]);

  const commitInputs = movementScenario.tacticalMapBipedOptionCommitInputs();
  expect(commitInputs).toHaveLength(
    movementScenario.tacticalMapBipedOptionMovementRange.length,
  );

  movementScenario.tacticalMapBipedOptionMovementRange.forEach(
    (projection, index) => {
      const result = movementScenario.validateCommittedMovement(
        commitInputs[index],
      );

      expect(result.valid).toBe(true);
      if (!result.valid) {
        throw new Error(result.details);
      }

      expect(result.mpCost).toBe(projection.mpCost);
      expect(result.heatGenerated).toBe(projection.heatGenerated);
      expect(result.path).toEqual(projection.path);
    },
  );
});

it('keeps selectable legend projections aligned with the biped option source projections', () => {
  expect(
    movementScenario.tacticalMapLegendSelectionMovementRangeByMode.walk,
  ).toEqual([movementScenario.tacticalMapBipedOptionMovementRange[0]]);
  expect(
    movementScenario.tacticalMapLegendSelectionMovementRangeByMode.run,
  ).toEqual([movementScenario.tacticalMapBipedOptionMovementRange[1]]);
  expect(
    movementScenario.tacticalMapLegendSelectionMovementRangeByMode.jump,
  ).toEqual([movementScenario.tacticalMapBipedOptionMovementRange[2]]);
  expect(
    movementScenario.tacticalMapLegendSelectionMpLegend('jump'),
  ).toMatchObject({
    active: 'jump',
    jumpAvailable: true,
    walkMP: 4,
    runMP: 6,
    jumpMP: 3,
  });
});

it('keeps the jump elevation browser projection aligned with commit validation', () => {
  const projection = movementScenario.tacticalMapJumpElevationMovementRange[0];

  expect(projection).toMatchObject({
    hex: { q: 0, r: 1 },
    reachable: true,
    mpCost: 2,
    terrainCost: 0,
    elevationDelta: -4,
    elevationCost: 0,
    heatGenerated: 3,
    movementMode: 'jump',
    movementType: 'jump',
  });

  expectCommitToMatch(
    projection,
    movementScenario.tacticalMapJumpElevationCommitInput(),
  );
});

it('keeps the VTOL elevation browser projection aligned with commit validation', () => {
  const projection = movementScenario.tacticalMapVtolElevationMovementRange[0];

  expect(projection).toMatchObject({
    reachable: true,
    mpCost: 2,
    terrainCost: 0,
    elevationDelta: 4,
    elevationCost: 0,
    heatGenerated: 0,
    movementMode: 'vtol',
    movementType: 'run',
  });

  expectCommitToMatch(
    projection,
    movementScenario.tacticalMapVtolElevationCommitInput(),
  );
});

it('projects runtime-height bridge clearance as blocked in the browser', () => {
  const projection = movementScenario.tacticalMapRuntimeHeightMovementRange[0];

  expect(projection).toMatchObject({
    hex: { q: 1, r: 0 },
    reachable: false,
    mpCost: Infinity,
    terrainCost: 0,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 0,
    movementMode: 'naval',
    movementType: 'walk',
    blockedReason: 'Naval movement lacks bridge clearance',
    movementInvalidReason: 'TerrainBlocked',
    movementInvalidDetails: 'Naval movement lacks bridge clearance',
  });
});
