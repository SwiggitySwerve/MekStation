/**
 * What destroyed sensors and arm actuators do to a unit's shots, in a player's battle, in the
 * preview before it and in the computer player's estimate (Compute.java:
 * 2551-2612, ComputeToHitIsImpossible.java:396-414, MegaMek 48fcb2f64a1b).
 */
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
} from '@/types/gameplay';

import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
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

/** Two units standing still three hexes apart; the shooter then takes `hits`.
 * `mount` is a weapon's name, and its location when it has several. */
function damagedShot(name: string, mount: string, hits: readonly Hit[]) {
  const file = files.find((path) => path.endsWith(`/${name}`));
  if (!file) throw new Error(`No unit file ${name}`);
  const battle = catalogBattle(readCatalogUnit(file), 3);
  battle.nextWeaponPhase();
  for (const hit of hits)
    loseSystem(battle.session, battle.attacker.id, ...hit);
  const weapon = battle.attacker.weapons.find(
    (w) => mount === w.name || mount === `${w.name} ${w.location}`,
  );
  if (!weapon) {
    throw new Error(
      battle.attacker.weapons.map((w) => `${w.name} ${w.location}`).join(', '),
    );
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

describe('arm actuator hits', () => {
  const arm = (location: string, actuator: ActuatorType): Hit => [
    location,
    actuator,
  ];
  const SHOULDER = arm('left_arm', ActuatorType.SHOULDER);
  const UPPER = arm('left_arm', ActuatorType.UPPER_ARM);
  const LOWER = arm('left_arm', ActuatorType.LOWER_ARM);

  it.each<[string, string, readonly Hit[], number]>([
    ['Atlas AS7-D', 'Medium Laser LEFT_ARM', [UPPER], 5],
    ['Atlas AS7-D', 'Medium Laser LEFT_ARM', [UPPER, LOWER], 6],
    // The shoulder stands for the rest of the arm.
    ['Atlas AS7-D', 'Medium Laser LEFT_ARM', [SHOULDER], 8],
    ['Atlas AS7-D', 'Medium Laser LEFT_ARM', [SHOULDER, UPPER, LOWER], 8],
    // The other arm and the torso do not feel it.
    ['Atlas AS7-D', 'Medium Laser RIGHT_ARM', [SHOULDER], 4],
    ['Atlas AS7-D', 'AC/20 RIGHT_TORSO', [SHOULDER], 4],
    // Eight of this gun's ten slots are in the arm.
    ['King Crab KGC-000', 'AC/20 LEFT_TORSO', [SHOULDER], 8],
    ['King Crab KGC-000', 'LRM 15 LEFT_TORSO', [], 8],
    ['King Crab KGC-000', 'LRM 15 LEFT_TORSO', [SHOULDER], 8],
  ])('%s fires its %s after %j at %i', (name, mount, hits, toHit) => {
    expect(damagedShot(name, mount, hits)).toEqual(all(toHit));
  });
});
