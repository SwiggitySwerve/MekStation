import {
  GameEventType,
  GamePhase,
  MovementType,
  type IGameEvent,
  type IMovementCapability,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { SeededRandom } from '../../../core/SeededRandom';
import { runScriptedMove } from '../../__tests__/movementPhase.behavior.test-helpers';
import { runHeatPhase } from '../postCombatHeat';

// MegaMek 48fcb2f64 Entity.java:3997-3999 and QuadVee.java:311-343.
// The validated move knows its mode before conversion reserves are cleared.
function move(capability: Partial<IMovementCapability>, converting = false) {
  const grid = createHexGrid({ radius: 6 });
  const { next, events } = runScriptedMove(
    grid,
    { q: 0, r: -1 },
    {
      heatSinks: 0,
      ...(capability.unitHeightProfile?.kind === 'quadvee'
        ? { conversionMode: 'tracked' as const, unitType: 'BattleMech' }
        : {}),
      ...(converting
        ? { pendingConversionStepCount: 1, pendingConversionMpCost: 2 }
        : {}),
    },
    {
      movementType: MovementType.Walk,
      capability: { walkMP: 5, runMP: 8, jumpMP: 0, ...capability },
    },
  );
  const event = events.find((e) => e.type === GameEventType.MovementDeclared);
  if (!event) throw new Error('Expected a committed walk');
  expect(event.payload).toMatchObject({
    movementType: MovementType.Walk,
    hexesMoved: 1,
  });
  return { next, event, events };
}

function charge({ next }: ReturnType<typeof move>, events: IGameEvent[]) {
  const updated = runHeatPhase({
    state: { ...next, phase: GamePhase.Heat },
    events,
    gameId: next.gameId,
    random: new SeededRandom(47),
  });
  const generated = events.filter(
    (e) => e.type === GameEventType.HeatGenerated,
  );
  expect(generated).toHaveLength(1);
  const result = updated.units['player-1'].heat;
  expect(generated[0].payload).toMatchObject({
    unitId: 'player-1',
    amount: result,
  });
  return result;
}

const quadVee: IMovementCapability['unitHeightProfile'] = {
  kind: 'quadvee',
  standingHeight: 1,
};

it.each([
  [
    'tracked vehicle',
    { movementMode: 'tracked', movementHeatProfile: 'none' },
    false,
    0,
  ],
  [
    'settled QuadVee',
    { unitHeightProfile: quadVee, movementHeatProfile: 'mek' },
    false,
    0,
  ],
  [
    'converting QuadVee',
    { unitHeightProfile: quadVee, movementHeatProfile: 'mek' },
    true,
    1,
  ],
  ['Mek', { movementHeatProfile: 'mek' }, false, 1],
] as const)(
  'preserves the actual movement heat for %s',
  (_, cap, converting, expected) => {
    const movement = move(cap, converting);
    expect(
      (movement.event.payload as IMovementDeclaredPayload).heatGenerated,
    ).toBe(expected);
    expect(charge(movement, movement.events)).toBe(expected);
  },
);

it('ignores a prior turn, another actor, and another game when reading the declaration', () => {
  const movement = move({
    movementMode: 'tracked',
    movementHeatProfile: 'none',
  });
  const other = move({ movementHeatProfile: 'mek' }).event;
  expect(
    charge(movement, [
      { ...other, turn: other.turn - 1 },
      { ...other, actorId: 'opponent' },
      { ...other, gameId: 'unrelated' },
      ...movement.events,
    ]),
  ).toBe(0);
});

it('retains state-only heat accounting when no event was recorded', () => {
  expect(charge(move({ movementHeatProfile: 'mek' }), [])).toBe(1);
});
