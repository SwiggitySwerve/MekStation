import * as movementScenario from './tactical-map.movement-scenarios.test-context';

it('keeps hover water crossing legal in the browser projection', () => {
  const projection = movementScenario.tacticalMapHoverWaterMovementRange[0];

  expect(projection).toMatchObject({
    hex: { q: 1, r: 0 },
    reachable: true,
    movementMode: 'hover',
    movementType: 'walk',
    mpCost: 1,
    terrainCost: 0,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 0,
  });
});

it('keeps Mek swim elevation movement legal in the browser projection', () => {
  const projection = movementScenario.tacticalMapSwimMovementRange[0];

  expect(projection).toMatchObject({
    hex: { q: 1, r: 0 },
    reachable: true,
    movementMode: 'biped_swim',
    movementType: 'walk',
    mpCost: 1,
    terrainCost: 0,
    elevationDelta: 3,
    elevationCost: 0,
    heatGenerated: 1,
  });
});

it('keeps Frogman deep-water movement legal in the browser projection', () => {
  const projection = movementScenario.tacticalMapFrogmanMovementRange[0];

  expect(projection).toMatchObject({
    hex: { q: 1, r: 0 },
    reachable: true,
    movementMode: 'walk',
    movementType: 'walk',
    mpCost: 3,
    terrainCost: 2,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 1,
  });
});

it('keeps TacOps battlefield wreck rough terrain in the browser projection', () => {
  expect(movementScenario.tacticalMapBattlefieldWreckHexTerrain).toMatchObject([
    {
      coordinate: { q: 1, r: 0 },
      elevation: 0,
      features: [{ type: 'rough', level: 1 }],
    },
  ]);

  const projection =
    movementScenario.tacticalMapBattlefieldWreckMovementRange[0];

  expect(projection).toMatchObject({
    hex: { q: 1, r: 0 },
    reachable: true,
    movementMode: 'walk',
    movementType: 'walk',
    mpCost: 2,
    terrainCost: 1,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 1,
  });
});

it('keeps prone stand-up movement legal in the browser projection', () => {
  const projection = movementScenario.tacticalMapStandUpMovementRange[0];

  expect(projection).toMatchObject({
    hex: { q: 2, r: 0 },
    reachable: true,
    movementMode: 'walk',
    movementType: 'walk',
    mpCost: 4,
    terrainCost: 0,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 2, // walking 1, the try to stand 1
    standUpRequired: true,
    standUpMode: 'normal',
    standUpCost: 2,
    standUpPsrRequired: true,
    standUpPsrReason: 'Standing up',
    standUpPsrTargetNumber: 5,
    standUpPsrModifier: 0,
  });
});
