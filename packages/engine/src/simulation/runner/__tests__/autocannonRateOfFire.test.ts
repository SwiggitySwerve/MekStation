/**
 * Ultra and Rotary autocannon rate of fire in the battle runner, checked
 * against MegaMek 48fcb2f64a1b (UltraWeaponHandler.java, RACHandler.java).
 */
import {
  GameEventType,
  type IAttackResolvedPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState';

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
    /** The shots the log's events give back when folded. */
    shotsRebuilt: result.events.reduce(applyEvent, state).units['player-1']
      .weaponsFiredThisTurn?.length,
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
        fire({
          weapon: 'rac-2',
          mode: shots === 1 ? 'Direct' : `Burst${shots}`,
          dice: diceFor(roll),
        }).jammed,
    );
    expect(jamsOn).toEqual([2, 3, 4, 5].filter((roll) => roll <= threshold));
  });

  it('still hits with the attack that jammed the weapon', () => {
    const shot = fire({ weapon: 'rac-5', mode: 'Burst6', dice: diceFor(4) });
    expect(shot.jammed).toBe(true);
    expect(shot.resolved[0]).toMatchObject({ roll: 4, hit: true });
  });
});

describe('a crew clearing a jammed Rotary (TWGameManager.java:11742-11780)', () => {
  // Gunnery 4: a 7 or more clears it. The crew rolls and fires nothing.
  it.each([
    [6, true],
    [7, false],
  ])('on a roll of %i leaves it jammed: %s', (roll, jammed) => {
    const gun = toAIWeapon(weaponLookup('rac-5') as ICatalogWeaponStats, 0);
    const jam = { weaponId: gun.id, weaponName: gun.name };
    const shot = fire({
      weapon: 'rac-5',
      mode: 'Burst2',
      dice: diceFor(roll),
      gunnery: 4,
      attacker: {
        clearingJams: true,
        jammedWeapons: [gun.id],
        rotaryJams: [jam],
      },
    });
    expect(shot).toMatchObject({ jammed, declared: 0, roundsLeft: 20 });
  });
});

describe('Ultra and ordinary autocannon jams (UltraWeaponHandler.java:164)', () => {
  it.each([
    ['uac-5', 'Direct', 2, false],
    ['uac-5', 'Burst2', 2, true],
    ['uac-5', 'Burst2', 3, false],
    ['ac-5', 'Direct', 2, false],
  ])('%s firing %s on a roll of %i: jammed %s', (weapon, mode, roll, jams) => {
    expect(fire({ weapon, mode, dice: diceFor(roll) }).jammed).toBe(jams);
  });
});

describe('Rate of fire: one attack roll, then the cluster table (UltraWeaponHandler.java:112-160)', () => {
  // [weapon, mode, cluster roll, hits] from the 2d6 cluster hit table.
  it.each([
    ['uac-5', 'Burst2', 7, 1],
    ['uac-5', 'Burst2', 8, 2],
    ['uac-20', 'Burst2', 2, 1],
    ['rac-2', 'Burst6', 2, 2],
    ['rac-2', 'Burst6', 7, 4],
    ['rac-2', 'Burst6', 12, 6],
    ['rac-5', 'Burst3', 5, 2],
  ])(
    '%s %s with a cluster roll of %i lands %i hits',
    (weapon, mode, roll, hits) => {
      const shot = fire({ weapon, mode, dice: [6, 5, ...diceFor(roll)] });
      const damage = (weaponLookup(weapon) as ICatalogWeaponStats).damage;

      expect(shot.declared).toBe(1);
      expect(shot.resolved.map((hit) => hit.damage)).toEqual(
        Array.from({ length: hits }, () => damage),
      );
      expect(shot.resolved.every((hit) => hit.hit && hit.roll === 11)).toBe(
        true,
      );
    },
  );

  it('rolls a location for each hit', () => {
    // Attack 11, cluster 8 (both shots), then locations 7 and 10.
    const shot = fire({
      weapon: 'uac-5',
      mode: 'Burst2',
      dice: [6, 5, 4, 4, 3, 4, 5, 5],
    });
    expect(shot.resolved.map((hit) => hit.location)).toEqual([
      'center_torso',
      'left_arm',
    ]);
  });

  it.each([
    ['a miss', 12, [1, 1]],
    ['a hit with one shot landing', 0, [6, 5, 1, 1]],
  ])('spends every shot on %s', (_name, gunnery, dice) => {
    const shot = fire({ weapon: 'uac-5', mode: 'Burst2', gunnery, dice });
    const heat = shot.resolved.reduce((sum, hit) => sum + (hit.heat ?? 0), 0);
    expect(shot.resolved).toHaveLength(1);
    expect(shot.roundsLeft).toBe(18);
    expect(shot.shotsHeated).toBe(2);
    expect(shot.shotsRebuilt).toBe(2);
    expect(heat).toBe(2 * (weaponLookup('uac-5') as ICatalogWeaponStats).heat);
  });

  it('fires only the rounds it has (RACHandler.java:166-176)', () => {
    // Two rounds left: a roll of 4 no longer jams, cluster 8 lands both.
    const shot = fire({
      weapon: 'rac-5',
      mode: 'Burst6',
      rounds: 2,
      dice: [1, 3, 4, 4],
    });
    expect(shot.jammed).toBe(false);
    expect(shot.resolved).toHaveLength(2);
    expect(shot.roundsLeft).toBe(0);
    // Heat follows the rate chosen, not the rounds left (WeaponMounted.java:143-205).
    expect(shot.shotsHeated).toBe(6);
    expect(shot.invalid).toBe(0);
  });

  it('adds Sandblaster to the cluster roll', () => {
    // Cluster roll 4 lands one shot; +4 at short range makes it 8 and lands two.
    const fired = (attacker?: Partial<IUnitGameState>) =>
      fire({
        weapon: 'uac-5',
        mode: 'Burst2',
        dice: [6, 5, 1, 3],
        attacker,
      }).resolved.length;
    expect(fired()).toBe(1);
    expect(
      fired({
        abilities: ['sandblaster'],
        designatedClusterWeaponType: 'Ultra AC/5',
      }),
    ).toBe(2);
  });
});

describe('a prototype Ultra in a simulated battle (PrototypeCLUltraWeaponHandler.java:77-84)', () => {
  const id = 'prototype-ultra-autocannon-10-0';
  const gun = {
    ...toAIWeapon(weaponLookup('uac-10') as ICatalogWeaponStats, 0),
    id,
  };

  it.each([
    ['Burst2', 3, 20, [id]],
    ['Burst2', 4, 20, []],
    ['Direct', 3, 20, []],
    // One round is one shot (UltraWeaponHandler.java:85-90).
    ['Burst2', 3, 1, []],
  ])('%s on a roll of %i with %i rounds destroys %j', (...row) => {
    const [mode, roll, remainingRounds, destroyed] = row;
    const bin = createAmmoBin({ weaponType: 'uac-10', remainingRounds });
    const { state, weaponsByUnit } = buildScenario({
      attackerWeapons: [gun],
      attackerStateOverride: {
        gunnery: 0,
        ammoState: { [bin.binId]: bin },
        criticalSlotManifest: {
          right_torso: [
            {
              slotIndex: 0,
              componentType: 'weapon',
              componentName: gun.name,
              weaponId: id,
              destroyed: false,
            },
          ],
        },
      },
    });
    const { events, state: after } = runPhaseWithResult({
      state,
      weaponsByUnit,
      botPlayer: new ScriptedAttackAI(id, mode),
      random: new SequenceRandom([...diceFor(roll), ...SEVENS]),
    });
    expect(after.units['player-1'].componentDamage?.weaponsDestroyed).toEqual(
      destroyed,
    );
    // The log alone gives the same unit back.
    expect(
      events.reduce(applyEvent, state).units['player-1'].componentDamage
        ?.weaponsDestroyed,
    ).toEqual(destroyed);
  });
});
