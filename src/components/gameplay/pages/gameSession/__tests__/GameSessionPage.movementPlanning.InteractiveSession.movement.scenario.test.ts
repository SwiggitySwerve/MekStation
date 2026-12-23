/**
 * The game page's run overlay and movement plan commit what they preview.
 */
import { withUnitState } from '@/__tests__/helpers/sessionState';
import {
  buildMovementPlan,
  mergeRunMovementRangeHexes,
} from '@/components/gameplay/pages/gameSession/GameSessionPage.movementPlanning';
import {
  makeHex,
  makeGrid,
  setupSessionAtMovement,
  capability,
} from '@/engine/__tests__/InteractiveSession.movement.fixtures.test-helpers';
import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions';
import {
  Facing,
  GameEventType,
  MovementType,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachable';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

it('commits a run-overlay walk fallback as walking when water blocks running', () => {
  let session = setupSessionAtMovement({ facing: Facing.Southeast });
  session = withUnitState(session, 'blocker', {
    ...session.currentState.units.blocker,
    position: { q: 5, r: 0 },
  });
  const grid = makeGrid();
  grid.hexes.set('1,0', makeHex(1, 0, TerrainType.Clear));
  grid.hexes.set(
    '2,0',
    makeHex(
      2,
      0,
      terrainStringFromFeatures([{ type: TerrainType.Water, level: 2 }]),
    ),
  );
  const movementByUnit = capability({ walkMP: 5, runMP: 6, jumpMP: 0 });
  const unit = session.currentState.units.m1;
  const unitCapability = movementByUnit.get('m1')!;
  const run = deriveReachableHexes(
    unit,
    MovementType.Run,
    grid,
    unitCapability,
  );
  const walk = deriveReachableHexes(
    unit,
    MovementType.Walk,
    grid,
    unitCapability,
  );
  const projected = mergeRunMovementRangeHexes(run, walk).find(
    (entry) => entry.hex.q === 2 && entry.hex.r === 0,
  );

  expect(projected).toMatchObject({
    reachable: true,
    movementMode: 'walk',
    movementType: MovementType.Walk,
    mpCost: 5,
    heatGenerated: 1,
  });

  const plan = buildMovementPlan({
    hex: { q: 2, r: 0 },
    selectedUnitState: unit,
    movementRangeLookup: new Map([['2,0', projected!]]),
    movementType: MovementType.Run,
  });

  expect(plan).toMatchObject({
    movementType: MovementType.Walk,
    mpCost: projected!.mpCost,
    heatGenerated: projected!.heatGenerated,
    path: projected!.path,
  });

  const result = applyInteractiveSessionMovement({
    session,
    grid,
    movementByUnit,
    unitId: 'm1',
    to: plan!.destination,
    facing: plan!.facing,
    movementType: plan!.movementType,
    path: plan!.path,
  });

  expect(
    result.events.some((event) => event.type === GameEventType.MovementInvalid),
  ).toBe(false);

  const declared = result.events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  );
  expect(declared).toBeDefined();
  expect(declared!.payload as IMovementDeclaredPayload).toMatchObject({
    unitId: 'm1',
    to: projected!.hex,
    movementType: MovementType.Walk,
    mpUsed: projected!.mpCost,
    heatGenerated: projected!.heatGenerated,
  });
});
