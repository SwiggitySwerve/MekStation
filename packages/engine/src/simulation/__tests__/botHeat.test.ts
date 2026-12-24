import type { IUnitGameState } from '@/types/gameplay';

import { makeMediumLaser } from '@/engine/__tests__/attackSessionFixtures';
import { toAIUnitState } from '@/engine/GameEngine.helpers';
import { Facing, GameSide, MovementType } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import type { IWeapon } from '../ai/types';

import { BotPlayer } from '../ai/BotPlayer';
import { SeededRandom } from '../core/SeededRandom';
import { createMinimalUnitState } from '../runner/SimulationRunnerSupport';

const ppc = (id: string) =>
  makeMediumLaser(id, { name: 'PPC', damage: 10, heat: 10, longRange: 18 });

function shots(weapons: IWeapon[], unit: Partial<IUnitGameState> = {}) {
  const attacker = {
    ...createMinimalUnitState('a', GameSide.Player, { q: 0, r: 0 }),
    facing: Facing.South,
    secondaryFacing: Facing.South,
    ...unit,
  };
  const target = createMinimalUnitState('t', GameSide.Opponent, {
    q: 0,
    r: 3,
  });
  return (
    new BotPlayer(new SeededRandom(1)).playAttackPhase(
      toAIUnitState(attacker, weapons, 4),
      [toAIUnitState(target, [], 4)],
    )?.payload.weapons ?? []
  );
}

describe('heat when the computer player chooses shots', () => {
  const battery = ['1', '2', '3'].map(ppc);

  it('fires what its own heat sinks can carry', () => {
    expect(shots(battery, { heatSinks: 20 })).toHaveLength(3);
    expect(shots(battery, { heatSinks: 10 })).toHaveLength(2);
  });

  it('holds back when it is already hot', () => {
    expect(shots(battery, { heatSinks: 10, heat: 10 })).toHaveLength(1);
  });

  it('fires everything from a vehicle, which keeps no heat', () => {
    const sides: Record<string, number> = { Front: 20, Rear: 20 };
    const combatState = {
      kind: 'vehicle' as const,
      state: createVehicleCombatState({
        unitId: 'a',
        motionType: GroundMotionType.TRACKED,
        originalCruiseMP: 4,
        armor: sides,
        structure: sides,
      }),
    };
    expect(shots(battery, { heatSinks: 10, combatState })).toHaveLength(3);
  });
});

describe('heat when the computer player chooses a move', () => {
  function moveTypes(heat: number): Set<MovementType | undefined> {
    const unit = createMinimalUnitState('a', GameSide.Player, { q: 0, r: 0 });
    return new Set(
      Array.from({ length: 30 }, (_, seed) =>
        new BotPlayer(new SeededRandom(seed)).playMovementPhase(
          toAIUnitState({ ...unit, heat, heatSinks: 10 }, [], 4),
          createHexGrid({ radius: 6 }),
          // At 22 heat the unit has lost four of these six walking points.
          { walkMP: 6, runMP: 9, jumpMP: 4 },
          [],
        ),
      ).map((move) => move?.payload.movementType),
    );
  }

  it('uses every movement type while cool', () => {
    expect(moveTypes(0)).toEqual(
      new Set([MovementType.Walk, MovementType.Run, MovementType.Jump]),
    );
  });

  it('drops to a cooler movement type rather than risk a shutdown', () => {
    expect(moveTypes(21)).toEqual(
      new Set([MovementType.Walk, MovementType.Run]),
    );
    expect(moveTypes(22)).toEqual(new Set([MovementType.Walk]));
  });
});
