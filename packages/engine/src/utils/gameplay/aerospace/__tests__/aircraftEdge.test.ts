/**
 * The ammunition of a struck gun, and what Edge saves an aircraft from
 * (MegaMek 48fcb2f64 TWGameManager.java:18735-18756, 21430-21462, 21736-21791,
 * 23091-23106).
 */
import type { IGameEvent, IUnitGameState } from '@/types/gameplay';

import { overflown } from '@/engine/__tests__/strafing.test-helpers';
import { AerospaceArc } from '@/types/unit/AerospaceInterfaces';
import { emitAerospaceDamage } from '@/utils/gameplay/gameSessionAerospaceAttackResolution';
import { applyEvent } from '@/utils/gameplay/gameState/eventDispatch';

import { aerospaceControlChecks } from '../controlRoll';
import { AerospaceAttackDirection } from '../state';

const { FRONT, REAR } = AerospaceAttackDirection;
const { currentState } = overflown(5).getSession();
const flying = currentState.units.fighter!;

const owning = (trigger: string, extra: Partial<IUnitGameState> = {}) => ({
  ...flying,
  abilities: [trigger],
  edgePointsRemaining: 1,
  ...extra,
});

/** Dice in order; asking for one more than given fails the test. */
const dice = (faces: number[]) => () => {
  const face = faces.shift();
  if (face === undefined) throw new Error('The test ran out of dice');
  return face;
};

/** One point of damage to the nose or aft, after a 12 to hit. */
function struck(
  unit: IUnitGameState,
  location: { direction: AerospaceAttackDirection; total: number },
  faces: number[],
) {
  if (unit.combatState?.kind !== 'aero') throw new Error('No aircraft');
  const events: IGameEvent[] = [];
  emitAerospaceDamage(
    {
      unitId: unit.id,
      sourceUnitId: 'foe',
      state: unit.combatState.state,
      arc: location.direction === FRONT ? AerospaceArc.NOSE : AerospaceArc.AFT,
      damage: 1,
      luckyHit: true,
      location,
      unit,
      diceRoller: dice(faces),
    },
    {
      gameId: 'game',
      turn: 1,
      get nextSequence() {
        return events.length;
      },
      emit: (event) => events.push(event),
    },
  );
  expect(faces).toEqual([]);
  const after = events.reduce(applyEvent, {
    ...currentState,
    units: { [unit.id]: unit },
  }).units[unit.id]!;
  if (after.combatState?.kind !== 'aero') throw new Error('No aircraft');
  return { events, unit: after, state: after.combatState.state };
}

const LAUNCHER = 'lrm-10-1';
const launcher: Partial<IUnitGameState> = {
  weaponFirepowerById: {
    [LAUNCHER]: {
      damage: 10,
      longRange: 21,
      ammoType: 'lrm-10',
      name: 'LRM 10',
      arc: AerospaceArc.NOSE,
    },
  },
  ammoState: {
    bin: {
      binId: 'bin',
      weaponType: 'lrm-10',
      location: 'fuselage',
      remainingRounds: 6,
      maxRounds: 12,
      damagePerRound: 10,
      isExplosive: true,
    },
  },
};
const NOSE_GUN = { direction: FRONT, total: 2 };

describe('the ammunition of a struck launcher', () => {
  it('blows up on 10 or more, empties the bin and leaves the launcher', () => {
    const { events, unit, state } = struck(
      { ...flying, ...launcher },
      NOSE_GUN,
      // The critical, the only gun, the ammunition, the pilot's knock-out.
      [4, 4, 1, 1, 5, 5, 6, 6],
    );
    const before = flying.combatState;
    if (before?.kind !== 'aero') throw new Error('No aircraft');
    expect(state.currentSI).toBe(before.state.currentSI - 6);
    expect(unit.ammoState?.bin?.remainingRounds).toBe(0);
    expect(unit.destroyedEquipment).not.toContain(LAUNCHER);
    expect(unit.pilotWounds).toBe(1);
    expect(events.map(({ type }) => type)).toContain('ammo_explosion');
  });

  it('is safe below 10, and the launcher is lost', () => {
    const { events, unit } = struck(
      { ...flying, ...launcher },
      NOSE_GUN,
      [4, 4, 1, 1, 5, 4],
    );
    expect(unit.ammoState?.bin?.remainingRounds).toBe(6);
    expect(events.map(({ type }) => type)).toContain('component_destroyed');
  });
});

describe('Edge in an aircraft', () => {
  it('skips the critical of a 12 to hit', () => {
    const { events, unit } = struck(
      owning('edge_when_aero_lucky_crit'),
      { direction: FRONT, total: 6 },
      [],
    );
    expect(unit.edgePointsRemaining).toBe(0);
    expect(events[0]?.payload).toMatchObject({
      edgeTrigger: 'edge_when_aero_lucky_crit',
      edgePointsRemaining: 0,
      aerospaceEvents: [],
    });
  });

  it('rolls once more for a fuel tank that explodes', () => {
    const fuel = { direction: REAR, total: 4 };
    const saved = struck(
      owning('edge_when_aero_explosion'),
      fuel,
      [4, 4, 6, 6, 1, 1],
    );
    expect(saved.state.destroyed).toBe(false);
    expect(saved.unit.edgePointsRemaining).toBe(0);
    const lost = struck(
      owning('edge_when_aero_explosion', { edgePointsRemaining: 0 }),
      fuel,
      [4, 4, 6, 6],
    );
    expect(lost.state.destroyed).toBe(true);
  });

  it('rolls once more for ammunition that explodes', () => {
    const { unit } = struck(
      owning('edge_when_aero_explosion', launcher),
      NOSE_GUN,
      [4, 4, 1, 1, 5, 5, 1, 1],
    );
    expect(unit.edgePointsRemaining).toBe(0);
    expect(unit.ammoState?.bin?.remainingRounds).toBe(6);
  });

  it('rolls once more for a loss of altitude that would crash it', () => {
    const stalled = (altitude: number) => {
      const unit = owning('edge_when_aero_alt_loss');
      if (unit.combatState?.kind !== 'aero') throw new Error('No aircraft');
      return {
        ...unit,
        combatState: {
          kind: 'aero' as const,
          state: { ...unit.combatState.state, altitude, currentVelocity: 0 },
        },
      };
    };
    const [saved] = aerospaceControlChecks(stalled(3), [], dice([1, 1, 3, 1]));
    expect(saved).toMatchObject({
      altitudeLost: 1,
      edgeTrigger: 'edge_when_aero_alt_loss',
      edgePointsRemaining: 0,
    });
    // It would not help at altitude 1, nor is it needed for a smaller loss.
    for (const [altitude, loss] of [
      [1, 3],
      [5, 3],
    ] as const) {
      const [check] = aerospaceControlChecks(
        stalled(altitude),
        [],
        dice([1, 1, loss]),
      );
      expect(check).toMatchObject({ altitudeLost: loss });
      expect(check).not.toHaveProperty('edgeTrigger');
    }
  });
});
