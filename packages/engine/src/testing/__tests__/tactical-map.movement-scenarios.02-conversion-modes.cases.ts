import * as movementScenario from './tactical-map.movement-scenarios.test-context';

it('shows infantry mount-state height changes in the browser projection', () => {
  const [mountedProjection, dismountedProjection] =
    movementScenario.tacticalMapInfantryMountStateMovementRange;

  expect(mountedProjection).toMatchObject({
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

  expect(dismountedProjection).toMatchObject({
    hex: { q: 1, r: 0 },
    reachable: true,
    mpCost: 1,
    terrainCost: 0,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 0,
    movementMode: 'naval',
    movementType: 'walk',
  });
});

it('shows occupied destination blocking in the browser projection', () => {
  const projection =
    movementScenario.tacticalMapOccupiedDestinationMovementRange[0];

  expect(projection).toMatchObject({
    hex: { q: 1, r: 0 },
    reachable: false,
    mpCost: 1,
    terrainCost: 0,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 0,
    movementMode: 'walk',
    movementType: 'walk',
    blockedReason: 'Destination hex is occupied',
    movementInvalidReason: 'DestinationOccupied',
    movementInvalidDetails: 'Destination hex is occupied',
  });
});

it('shows occupied jump landing blocking in the browser projection', () => {
  const projection =
    movementScenario.tacticalMapOccupiedDestinationJumpMovementRange[0];

  expect(projection).toMatchObject({
    hex: { q: 1, r: 0 },
    reachable: false,
    mpCost: 1,
    terrainCost: 0,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 0,
    movementMode: 'jump',
    movementType: 'jump',
    blockedReason: 'Destination hex is occupied',
    movementInvalidReason: 'DestinationOccupied',
    movementInvalidDetails: 'Destination hex is occupied',
  });
});

it('shows QuadVee runtime conversion mode in the browser projection', () => {
  const mekProjection = movementScenario.tacticalMapQuadveeMekMovementRange[0];
  const vehicleProjection =
    movementScenario.tacticalMapQuadveeVehicleMovementRange[0];

  expect(mekProjection).toMatchObject({
    hex: { q: 1, r: 0 },
    reachable: true,
    mpCost: 3,
    terrainCost: 0,
    elevationDelta: 2,
    elevationCost: 2,
    heatGenerated: 1,
    movementMode: 'walk',
    movementType: 'walk',
  });
  expect(movementScenario.tacticalMapQuadveeMekMpLegend).toMatchObject({
    movementMode: 'walk',
    jumpMP: 3,
    jumpAvailable: true,
  });

  expect(vehicleProjection).toMatchObject({
    hex: { q: 1, r: 0 },
    reachable: false,
    terrainCost: 0,
    elevationDelta: 2,
    elevationCost: 4,
    heatGenerated: 0,
    movementMode: 'tracked',
    movementType: 'walk',
    blockedReason: 'Elevation change of 2 exceeds Tracked movement limit',
    movementInvalidReason: 'TerrainBlocked',
    movementInvalidDetails:
      'Elevation change of 2 exceeds Tracked movement limit',
  });
  expect(movementScenario.tacticalMapQuadveeVehicleMpLegend).toMatchObject({
    movementMode: 'tracked',
    jumpMP: 0,
    jumpAvailable: false,
  });
});

it('shows LAM AirMek runtime conversion mode in the browser projection', () => {
  const mekProjection = movementScenario.tacticalMapLamMekMovementRange[0];
  const airMekProjection =
    movementScenario.tacticalMapLamAirMekMovementRange[0];

  expect(mekProjection).toMatchObject({
    hex: { q: 3, r: 0 },
    reachable: false,
    mpCost: 5,
    terrainCost: 0,
    elevationDelta: 2,
    elevationCost: 2,
    heatGenerated: 0,
    movementMode: 'walk',
    movementType: 'walk',
    blockedReason: 'Path costs 5 MP, but only 4 MP is available',
    movementInvalidReason: 'InsufficientMP',
    movementInvalidDetails: 'Path costs 5 MP, but only 4 MP is available',
  });
  expect(movementScenario.tacticalMapLamMekMpLegend).toMatchObject({
    movementMode: 'walk',
    walkMP: 4,
    runMP: 6,
    jumpMP: 2,
    jumpAvailable: true,
  });

  expect(airMekProjection).toMatchObject({
    hex: { q: 3, r: 0 },
    reachable: true,
    mpCost: 3,
    terrainCost: 0,
    elevationDelta: 2,
    elevationCost: 0,
    heatGenerated: 1,
    movementMode: 'wige',
    movementType: 'walk',
  });
  expect(movementScenario.tacticalMapLamAirMekMpLegend).toMatchObject({
    movementMode: 'wige',
    walkMP: 6,
    runMP: 9,
    jumpMP: 2,
    jumpAvailable: true,
  });
});

it('shows LAM AirMek long cruise heat in the browser projection', () => {
  const airMekProjection =
    movementScenario.tacticalMapLamAirMekLongCruiseMovementRange[0];

  expect(airMekProjection).toMatchObject({
    hex: { q: 6, r: 0 },
    reachable: true,
    mpCost: 6,
    terrainCost: 0,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 2,
    movementMode: 'wige',
    movementType: 'walk',
  });
});
