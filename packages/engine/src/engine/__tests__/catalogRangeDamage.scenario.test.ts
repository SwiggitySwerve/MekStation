/**
 * Weapons that lose damage with distance, in a player's battle, in the
 * simulator and in the previews (ISSnubNosePPC.java:66-105, ISHGaussRifle
 * .java:78-118, ISVariableSpeedPulseLaser*.java, MegaMek 48fcb2f64a1b).
 */
import type { IWeapon } from '@/simulation/ai/types';
import type { IAttackResolvedPayload, IGameEvent } from '@/types/gameplay';

import {
  buildScenario,
  runPhaseWithResult,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackEvents.test-helpers';
import { GameEventType } from '@/types/gameplay';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { expectedDamage } from '@/utils/gameplay/damage/expectedDamage';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
  type ICatalogBattle,
} from './catalogBattle';

const files = catalogUnitFiles('battlemechs');

function damageOf(events: readonly IGameEvent[]): number | undefined {
  const shot = events.find((e) => e.type === GameEventType.AttackResolved)
    ?.payload as IAttackResolvedPayload | undefined;
  return shot?.damage;
}

/** What the map says a hit would do. */
function onTheMap(battle: ICatalogBattle, weaponId: string) {
  const session = battle.session.getSession();
  const { units } = session.currentState;
  const { attacker, target } = battle;
  return projectCommittedAttack({
    input: {
      session,
      grid: createRecoveredGridFromSession(session),
      attackerId: attacker.id,
      targetId: target.id,
    },
    weaponAttacks: buildWeaponAttacks(
      [weaponId],
      attacker.weapons,
      attacker.id,
      undefined,
      { attackerUnit: units[attacker.id] },
    ),
    targetHex: units[target.id].position,
  })?.weaponRangeOptions[0].damage;
}

function inTheSimulator(
  { session, attacker }: ICatalogBattle,
  weapon: IWeapon,
  distance: number,
) {
  const { ammoState } = session.getSession().currentState.units[attacker.id];
  const { events } = runPhaseWithResult({
    ...buildScenario({
      attackerWeapons: [weapon],
      attackerStateOverride: {
        gunnery: 0,
        ammoState: { ...ammoState },
      },
      targetPosition: { q: distance, r: 0 },
    }),
    botPlayer: new ScriptedAttackAI(weapon.id),
    random: new SequenceRandom([6, 6, 3, 4, 2, 3, 4]),
  });
  return damageOf(events);
}

const SNUB = ['Atlas AS8-D', 'Snub-Nose PPC'] as const;
const HEAVY = ['Atlas AS7-S2', 'Heavy Gauss Rifle'] as const;
const SMALL = [
  'Aquagladius AQS-5 MAM',
  'Small Variable Speed Pulse Laser',
] as const;
const MEDIUM = [
  'Agrotera AGT-1A',
  'Medium Variable Speed Pulse Laser',
] as const;
const LARGE = ['Albatross ALB-5W', 'Large Variable Speed Pulse Laser'] as const;

it.each([
  [...SNUB, 9, 10],
  [...SNUB, 10, 8],
  [...SNUB, 13, 8],
  [...SNUB, 14, 5],
  [...HEAVY, 6, 25],
  [...HEAVY, 7, 20],
  [...HEAVY, 14, 10],
  [...SMALL, 2, 5],
  [...SMALL, 4, 4],
  [...SMALL, 5, 3],
  [...MEDIUM, 2, 9],
  [...MEDIUM, 5, 7],
  [...MEDIUM, 6, 5],
  [...LARGE, 4, 11],
  [...LARGE, 8, 9],
  [...LARGE, 9, 7],
  // Every other weapon does the same at any distance.
  ['Atlas AS8-S', 'Improved Heavy Gauss Rifle', 14, 22],
  ['Atlas AS7-D', 'AC/20', 9, 20],
])(
  '%s hits with its %s at %i hexes for %i',
  (name, mount, distance, damage) => {
    const file = files.find((path) => path.endsWith(`/${name}`));
    if (!file) throw new Error(`No unit file ${name}`);
    const battle = catalogBattle(readCatalogUnit(file), distance);
    battle.nextWeaponPhase();
    const weapon = battle.attacker.weapons.find((w) => w.name === mount);
    if (!weapon) {
      throw new Error(battle.attacker.weapons.map((w) => w.name).join(', '));
    }

    expect(expectedDamage(weapon, 1, { range: distance })).toBe(damage);
    expect(onTheMap(battle, weapon.id)).toBe(damage);
    expect(inTheSimulator(battle, weapon, distance)).toBe(damage);
    expect(damageOf(battle.fire([weapon.id], [6, 6, 3, 4]).events)).toBe(
      damage,
    );
  },
);
