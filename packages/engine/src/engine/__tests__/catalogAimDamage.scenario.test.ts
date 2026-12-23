/**
 * What destroyed sensors do to a unit's shots, in a player's battle, in the
 * preview before it and in the computer player's estimate (Compute.java:
 * 2563-2612, ComputeToHitIsImpossible.java:396-414, MegaMek 48fcb2f64a1b).
 */
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
} from '@/types/gameplay';

import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { GameEventType } from '@/types/gameplay';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit';
import {
  buildToHitForecast,
  weaponToForecastInput,
} from '@/utils/gameplay/toHit/forecast';

import { toAIUnitState } from '../GameEngine.helpers';
import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';
import { loseSystem } from './damagedUnit';

const files = ['battlemechs', 'vehicles'].flatMap(catalogUnitFiles);

type Hit = readonly [location: string, component: string, type?: string];

const HEAD_SENSOR: Hit = ['head', 'Sensors', 'sensor'];
const TORSO_SENSOR: Hit = ['center_torso', 'Sensors', 'sensor'];

/** Two units standing still three hexes apart; the shooter then takes `hits`. */
function damagedShot(name: string, weaponName: string, hits: readonly Hit[]) {
  const file = files.find((path) => path.endsWith(`/${name}`));
  if (!file) throw new Error(`No unit file ${name}`);
  const battle = catalogBattle(readCatalogUnit(file), 3);
  battle.nextWeaponPhase();
  for (const hit of hits)
    loseSystem(battle.session, battle.attacker.id, ...hit);
  const weapon = battle.attacker.weapons.find((w) => w.name === weaponName);
  if (!weapon) {
    throw new Error(battle.attacker.weapons.map((w) => w.name).join(', '));
  }

  const { units } = battle.session.getSession().currentState;
  const attacker = units[battle.attacker.id];
  const target = units[battle.target.id];
  const [preview] = buildToHitForecast(
    buildWeaponAttackAttackerToHitState(attacker, 4, weapon),
    buildWeaponAttackTargetToHitState(target, false),
    [weaponToForecastInput(weapon)],
    3,
  );
  const computer = estimateAIAttackToHit(
    toAIUnitState(attacker, battle.attacker.weapons, 4),
    toAIUnitState(target, battle.target.weapons, 4),
    { weapon },
  );
  battle.session.applyAttack(battle.attacker.id, battle.target.id, [weapon.id]);
  const answer = battle.session
    .getSession()
    .events.filter(
      ({ type }) =>
        type === GameEventType.AttackDeclared ||
        type === GameEventType.AttackInvalid,
    )
    .at(-1);
  return {
    declared:
      answer?.type === GameEventType.AttackDeclared
        ? (answer.payload as IAttackDeclaredPayload).toHitNumber
        : (answer?.payload as IAttackInvalidPayload).details,
    preview: preview.hitProbability === 0 ? 'impossible' : preview.finalToHit,
    computer: computer.impossible ? 'impossible' : computer.finalToHit,
  };
}

const all = (toHit: number) => ({
  declared: toHit,
  preview: toHit,
  computer: toHit,
});
const REFUSED = {
  declared: 'Attacker sensors destroyed',
  preview: 'impossible',
  computer: 'impossible',
};

describe('sensor hits', () => {
  it.each<
    [string, string, readonly Hit[], ReturnType<typeof all> | typeof REFUSED]
  >([
    // Gunnery 4 at short range. One hit costs a 'Mech 2 and the second blinds it.
    ['Atlas AS7-D', 'Medium Laser', [], all(4)],
    ['Atlas AS7-D', 'Medium Laser', [HEAD_SENSOR], all(6)],
    ['Atlas AS7-D', 'Medium Laser', [HEAD_SENSOR, HEAD_SENSOR], REFUSED],
    // A torso-mounted cockpit has a third sensor.
    ['Hunchback HBK-7X-4', 'ER Medium Laser', [TORSO_SENSOR], all(6)],
    [
      'Hunchback HBK-7X-4',
      'ER Medium Laser',
      [HEAD_SENSOR, TORSO_SENSOR],
      all(8),
    ],
    [
      'Hunchback HBK-7X-4',
      'ER Medium Laser',
      [HEAD_SENSOR, HEAD_SENSOR, TORSO_SENSOR],
      REFUSED,
    ],
    // An IndustrialMech is blind at the first hit.
    ['Peacekeeper PK-6 SecurityMech', 'Medium Laser', [HEAD_SENSOR], REFUSED],
  ])('%s fires its %s after %j', (name, weaponName, hits, expected) => {
    expect(damagedShot(name, weaponName, hits)).toEqual(expected);
  });
});
