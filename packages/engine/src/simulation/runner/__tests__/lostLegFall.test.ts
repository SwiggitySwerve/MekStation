/**
 * The simulator's side of `catalogLostLeg.scenario.test.ts`: a lost leg fells
 * a standing 'Mech without a roll (MegaMek 48fcb2f64 Mek.java:6279-6284).
 */
import {
  FiringArc,
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IPSRResolvedPayload,
  type IUnitGameState,
  PSRTrigger,
} from '@/types/gameplay';
import { buildDefaultCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { SeededRandom } from '../../core/SeededRandom';
import { applyPhysicalDamage } from '../phases/physicalAttackDamageApplication';
import { runPSRPhase } from '../phases/postCombatPsr';
import { resolveWeaponHit } from '../phases/weaponAttackHitResolution';
import {
  buildPrimedRunnerScenario,
  createCritProbeWeapon,
  scriptedRoller,
} from './criticalHitEvents.test-helpers';

const FRONT_LEFT_LEG = [4, 6];
const LEFT_LEG = [4, 5];
const NO_CRITICAL = [1, 1];
const BLOWN_OFF = [6, 6];

/** One hit of five points at a unit whose legs hold `structure` points. */
function hitLeg(
  dice: readonly number[],
  structure: number,
  target: Partial<IUnitGameState> = {},
) {
  const { state: opening } = buildPrimedRunnerScenario();
  const before = opening.units['opponent-1'];
  const thin = { left_leg: structure, left_arm: structure };
  const events: IGameEvent[] = [];
  const weapon = createCritProbeWeapon('leg-probe');
  const hit = resolveWeaponHit({
    currentState: {
      ...opening,
      units: {
        ...opening.units,
        'opponent-1': {
          ...before,
          armor: { ...before.armor, left_leg: 0, left_arm: 0 },
          structure: { ...before.structure, ...thin },
          ...target,
        },
      },
    },
    events,
    gameId: opening.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    weaponId: weapon.id,
    weapon,
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    d6Roller: scriptedRoller(dice),
    getOrSeedManifest: () => buildDefaultCriticalSlotManifest(),
  });
  const run = (state: typeof hit) =>
    runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: new SeededRandom(1),
    });
  const after = run(hit);
  // A second look in the same turn finds nothing left to settle.
  run(after);
  const lostLeg = events.filter(
    ({ type, payload }) =>
      type === GameEventType.PSRResolved &&
      (payload as IPSRResolvedPayload).reasonCode === PSRTrigger.LegDestroyed,
  );
  return {
    checks: lostLeg.map(({ payload }) => payload),
    falls: events.filter(({ type }) => type === GameEventType.UnitFell).length,
    prone: after.units['opponent-1'].prone,
  };
}

describe('a lost leg in the simulator', () => {
  it.each<[string, readonly number[], number, Partial<IUnitGameState>]>([
    ['is destroyed', [...LEFT_LEG, ...NO_CRITICAL], 3, {}],
    ['is blown off', [...LEFT_LEG, ...BLOWN_OFF], 20, {}],
    [
      "is a quad's front one",
      [...FRONT_LEFT_LEG, ...NO_CRITICAL],
      3,
      { isQuad: true },
    ],
  ])('fells the unit once when it %s', (_, dice, structure, target) => {
    const { checks, falls, prone } = hitLeg(dice, structure, target);
    expect(checks).toEqual([
      expect.objectContaining({ automaticFailure: true, roll: 0 }),
    ]);
    expect({ falls, prone }).toEqual({ falls: 1, prone: true });
  });

  it('fells the unit when a kick takes the leg off', () => {
    const { state } = buildPrimedRunnerScenario();
    const events: IGameEvent[] = [];
    const leg = state.units['opponent-1'];
    const kicked = applyPhysicalDamage({
      state,
      events,
      gameId: state.gameId,
      unitId: 'opponent-1',
      hitLocation: 'left_leg',
      damage: leg.armor.left_leg + leg.structure.left_leg,
      d6Roller: () => 1,
    });
    const after = runPSRPhase({
      state: { ...kicked, phase: GamePhase.PhysicalAttack },
      events,
      gameId: state.gameId,
      random: new SeededRandom(1),
    });
    expect(kicked.units['opponent-1'].destroyed).toBe(false);
    expect(after.units['opponent-1'].prone).toBe(true);
    expect(
      events.filter(({ type }) => type === GameEventType.UnitFell),
    ).toHaveLength(1);
  });

  it('does not fell a unit that already lies', () => {
    const { checks, falls } = hitLeg([...LEFT_LEG, ...NO_CRITICAL], 3, {
      prone: true,
    });
    expect({ checks, falls }).toEqual({ checks: [], falls: 0 });
  });

  it('does not fell a two-legged unit that loses an arm', () => {
    const { checks } = hitLeg([...FRONT_LEFT_LEG, ...NO_CRITICAL], 3);
    expect(checks).toEqual([]);
  });
});
