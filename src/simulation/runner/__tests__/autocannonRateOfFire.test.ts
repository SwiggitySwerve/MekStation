/**
 * Ultra and Rotary autocannon rate of fire in the battle runner, checked
 * against MegaMek 48fcb2f64a1b (UltraWeaponHandler.java, RACHandler.java).
 */
import {
  GameEventType,
  type IAttackResolvedPayload,
  type IUnitGameState,
} from '@/types/gameplay';

import { toAIWeapon, type ICatalogWeaponStats } from '../UnitHydration';
import {
  buildScenario,
  createAmmoBin,
  runPhaseWithResult,
  ScriptedAttackAI,
  SequenceRandom,
  weaponLookup,
} from './weaponAttackEvents.test-helpers';

/** Every die pair after the scripted ones: a 7, which hits the center torso. */
const SEVENS = Array.from({ length: 40 }, () => [3, 4]).flat();

/** Fire one catalog autocannon once from an adjacent hex with scripted dice. */
function fire(options: {
  readonly weapon: string;
  readonly mode: string;
  readonly dice: readonly number[];
  readonly rounds?: number;
  readonly gunnery?: number;
  readonly attacker?: Partial<IUnitGameState>;
  readonly target?: Partial<IUnitGameState>;
}) {
  const weapon = toAIWeapon(
    weaponLookup(options.weapon) as ICatalogWeaponStats,
    0,
  );
  const bin = createAmmoBin({
    weaponType: options.weapon,
    remainingRounds: options.rounds ?? 20,
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [weapon],
    attackerStateOverride: {
      gunnery: options.gunnery ?? 0,
      ammoState: { [bin.binId]: bin },
      ...options.attacker,
    },
    targetStateOverride: options.target,
  });
  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id, options.mode),
    random: new SequenceRandom([...options.dice, ...SEVENS]),
  });
  const of = (type: GameEventType) =>
    result.events.filter((event) => event.type === type);
  const attacker = result.state.units['player-1'];
  return {
    declared: of(GameEventType.AttackDeclared).length,
    resolved: of(GameEventType.AttackResolved).map(
      (event) => event.payload as IAttackResolvedPayload,
    ),
    invalid: of(GameEventType.AttackInvalid).length,
    jammed: attacker.jammedWeapons?.includes(weapon.id) ?? false,
    roundsLeft: attacker.ammoState?.[bin.binId].remainingRounds,
    shotsHeated: attacker.weaponsFiredThisTurn?.length,
  };
}

const diceFor = (total: number): readonly [number, number] =>
  total <= 7 ? [1, total - 1] : [6, total - 6];

describe('Rotary autocannon jams (RACHandler.java:122-129)', () => {
  // Highest attack roll that jams at each rate of fire; 0 never jams.
  it.each([
    [1, 0],
    [2, 2],
    [3, 2],
    [4, 3],
    [5, 3],
    [6, 4],
  ])('%i shots jam on an attack roll of %i or less', (shots, threshold) => {
    const jamsOn = [2, 3, 4, 5].filter(
      (roll) =>
        fire({ weapon: 'rac-2', mode: `rof-${shots}`, dice: diceFor(roll) })
          .jammed,
    );
    expect(jamsOn).toEqual([2, 3, 4, 5].filter((roll) => roll <= threshold));
  });

  it('still hits with the attack that jammed the weapon', () => {
    const shot = fire({ weapon: 'rac-5', mode: 'rof-6', dice: diceFor(4) });
    expect(shot.jammed).toBe(true);
    expect(shot.resolved[0]).toMatchObject({ roll: 4, hit: true });
  });
});

describe('Ultra and ordinary autocannon jams (UltraWeaponHandler.java:164)', () => {
  it.each([
    ['uac-5', 'single', 2, false],
    ['uac-5', 'double', 2, true],
    ['uac-5', 'double', 3, false],
    ['ac-5', 'single', 2, false],
  ])('%s firing %s on a roll of %i: jammed %s', (weapon, mode, roll, jams) => {
    expect(fire({ weapon, mode, dice: diceFor(roll) }).jammed).toBe(jams);
  });
});
