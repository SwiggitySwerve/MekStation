/**
 * The abilities that move the cluster roll: Sandblaster (+4/+3/+2 at short,
 * medium and long range with its chosen weapon), Cluster Master +2 and Cluster
 * Hitter +1, the best one only. MegaMek 48fcb2f64a1b,
 * WeaponHandler.java:2358-2371.
 */
import type { IAttackResolvedPayload, IGameEvent } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import { GameEventType } from '@/types/gameplay';
import { rateOfFireHits } from '@/utils/gameplay/clusterWeapons/autocannonFire';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit';
import { previewAttackOutcome } from '@/utils/gameplay/toHit/preview';
import { weaponFireModes } from '@/utils/gameplay/weaponAttackBuilder';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';

const ARCHER = 'battlemechs/1-age-of-war/standard/Archer ARC-2R';
/** Attack roll of 12, then the cluster roll. */
const shot = (clusterDice: readonly number[]) => [6, 6, ...clusterDice];
const ROLL_7 = [3, 4];
const ROLL_8 = [4, 4];
const ROLL_5 = [2, 3];

const sandblaster = {
  abilities: ['sandblaster'],
  designatedClusterWeaponType: 'LRM-20',
};

function lrm20(distance: number, pilot: object = {}) {
  const battle = catalogBattle(ARCHER, distance, undefined, [], {
    attackerPilot: pilot,
  });
  const weapon = battle.attacker.weapons.find(({ name }) => name === 'LRM 20');
  if (!weapon) throw new Error('No LRM 20 on the Archer');
  return { battle, weapon };
}

const landed = (events: readonly IGameEvent[]): number =>
  (
    events.find(({ type }) => type === GameEventType.AttackResolved)
      ?.payload as IAttackResolvedPayload
  ).damage as number;

/** Missiles of a player's battle that land. */
function volley(distance: number, dice: readonly number[], pilot?: object) {
  const { battle, weapon } = lrm20(distance, pilot);
  return landed(battle.fire([weapon.id], shot(dice)).events);
}

/** The same volley fired by the simulator. */
function simulatedVolley(
  distance: number,
  dice: readonly number[],
  pilot?: object,
) {
  const { battle, weapon } = lrm20(distance, pilot);
  const live = battle.session.getSession();
  const { units } = live.currentState;
  const events: IGameEvent[] = [];
  const shooter = new BotPlayer(new SeededRandom(1));
  shooter.playAttackPhase = () => ({
    type: GameEventType.AttackDeclared,
    payload: {
      attackerId: 'attacker',
      targetId: 'target',
      weapons: [weapon.id],
    },
  });
  const queue = shot(dice);
  runWeaponAttackForUnit({
    unitId: 'attacker',
    events,
    gameId: live.id,
    grid: createRecoveredGridFromSession(live),
    currentState: live.currentState,
    botPlayer: shooter,
    allAIUnits: [toAIUnitState(units.attacker, battle.attacker.weapons, 4)],
    d6Roller: () => queue.shift() ?? 3,
    weaponsByUnit: new Map([['attacker', battle.attacker.weapons]]),
    getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
  });
  return landed(events);
}

describe.each([
  ['a player battle', volley],
  ['the simulator', simulatedVolley],
])('pilot cluster abilities in %s', (_name, fire) => {
  // The 20-missile column: 5 -> 12, 7 -> 12, 8 -> 12, 9 and 10 -> 16,
  // 11 and 12 -> 20.
  it('gives Cluster Hitter +1', () => {
    expect(fire(7, ROLL_8)).toBe(12);
    expect(fire(7, ROLL_8, { abilities: ['cluster_hitter'] })).toBe(16);
  });

  it('gives Cluster Master +2', () => {
    expect(fire(7, ROLL_7, { abilities: ['cluster_hitter'] })).toBe(12);
    expect(fire(7, ROLL_7, { abilities: ['cluster_master'] })).toBe(16);
  });

  it('gives Sandblaster +4, +3 and +2 by range with its weapon', () => {
    // Short range: 7 + 4 = 11. Medium: 8 + 3 = 11. Long: 7 + 2 = 9.
    expect(fire(7, ROLL_7, sandblaster)).toBe(20);
    expect(fire(10, ROLL_8, sandblaster)).toBe(20);
    expect(fire(15, ROLL_7, sandblaster)).toBe(16);
  });

  it('never adds the three together', () => {
    // 5 + 4 = 9, not 5 + 4 + 2 + 1.
    expect(
      fire(7, ROLL_5, {
        abilities: ['sandblaster', 'cluster_master', 'cluster_hitter'],
        designatedClusterWeaponType: 'LRM 20',
      }),
    ).toBe(16);
  });

  it('falls back to Cluster Master with another weapon than the chosen', () => {
    const other = {
      abilities: ['sandblaster', 'cluster_master'],
      designatedClusterWeaponType: 'LRM 15',
    };
    expect(fire(7, ROLL_7, other)).toBe(16);
    expect(fire(7, ROLL_8, other)).toBe(16);
  });
});

describe('pilot cluster abilities elsewhere', () => {
  it('counts the same gun of a Clan launcher', () => {
    const archer = lrm20(7).battle.attacker;
    const clan = {
      ...archer.weapons.find(({ name }) => name === 'LRM 20')!,
      name: 'LRM 20 (Clan)',
    };
    expect(
      rateOfFireHits({
        weapon: clan,
        shotsFired: 6,
        d6Roller: () => 2,
        clusterContext: {
          attackerAbilities: ['sandblaster'],
          designatedClusterWeaponType: 'LRM 20',
          attackRange: 1,
        },
      }),
    ).toBeGreaterThan(
      rateOfFireHits({
        weapon: clan,
        shotsFired: 6,
        d6Roller: () => 2,
        clusterContext: {},
      }),
    );
  });

  it.each([['cluster_hitter'], ['cluster_master']])(
    'gives %s to the shots of a rapid-fire autocannon',
    (ability) => {
      const weapon = lrm20(7).battle.attacker.weapons[0];
      const hits = (abilities: string[]) =>
        rateOfFireHits({
          weapon,
          shotsFired: 6,
          // A roll of 4 is 3 hits of 6; 5 and 6 are 3 and 4.
          d6Roller: () => 2,
          clusterContext: { attackerAbilities: abilities },
        });
      expect(hits([ability, 'cluster_master'])).toBeGreaterThan(hits([]));
    },
  );

  it('counts the ability in the damage preview', () => {
    const mean = (pilot: object) => {
      const { battle, weapon } = lrm20(7, pilot);
      const { units } = battle.session.getSession().currentState;
      return previewAttackOutcome({
        attacker: buildWeaponAttackAttackerToHitState(
          units.attacker,
          4,
          weapon,
        ),
        target: buildWeaponAttackTargetToHitState(units.target, false),
        weapon,
        range: 7,
      }).clusterHitsMean;
    };

    expect(mean({ abilities: ['cluster_master'] })).toBeGreaterThan(mean({}));
    expect(mean(sandblaster)).toBeGreaterThan(
      mean({ abilities: ['cluster_master'] }),
    );
  });
});

/**
 * No fire mode picks an LB-X cluster round or a rate of fire yet, so a player's
 * battle has no cluster roll for these guns and no cluster ability applies.
 */
describe("autocannons in a player's battle", () => {
  it.each([
    ['2-star-league/advanced/Champion CHP-1N', 'LB 10-X AC', 10],
    ['2-star-league/advanced/Sentinel STN-3L', 'Ultra AC/5', 5],
    ['4-clan-invasion/advanced/Centurion CN9-D5', 'Rotary AC/5', 5],
  ])('fires one slug or shot from the %s', (unit, name, damage) => {
    const battle = catalogBattle(`battlemechs/${unit}`, 3, undefined, [], {
      attackerPilot: { abilities: ['cluster_master'] },
    });
    const gun = battle.attacker.weapons.find((w) => w.name === name);
    if (!gun) throw new Error(`No ${name}`);
    expect(weaponFireModes(gun.id, gun.name)).toEqual([]);

    const { units } = battle.session.getSession().currentState;
    const preview = previewAttackOutcome({
      attacker: buildWeaponAttackAttackerToHitState(units.attacker, 4, gun),
      target: buildWeaponAttackTargetToHitState(units.target, false),
      weapon: gun,
      range: 3,
    });
    expect(preview.clusterHitsMean).toBe(1);

    // Attack roll and hit location; no cluster dice.
    const { events, diceDrawn } = battle.fire([gun.id], [6, 6, 3, 4]);
    expect(diceDrawn).toBe(4);
    expect(landed(events)).toBe(damage);
    expect(
      events.filter(({ type }) => type === GameEventType.DamageApplied),
    ).toHaveLength(1);
  });
});
