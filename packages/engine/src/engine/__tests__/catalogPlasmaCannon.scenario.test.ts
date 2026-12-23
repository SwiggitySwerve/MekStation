/**
 * A Clan Plasma Cannon burns a target that does not track heat for 3D6, five
 * points to a location (PlasmaCannonHandler.java:256-309, MegaMek 48fcb2f64a1b).
 */
import type { IAttackResolvedPayload, IGameEvent } from '@/types/gameplay';

import {
  buildScenario,
  runPhaseWithResult,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackEvents.test-helpers';
import { GameEventType } from '@/types/gameplay';

import { catalogBattle, catalogUnitFiles } from './catalogBattle';

const HIT = [6, 6];
const TWELVE = [4, 5, 3];

function find(family: string, name: string): string {
  const file = catalogUnitFiles(family).find((path) =>
    path.endsWith(`/${name}`),
  );
  if (!file) throw new Error(`No unit file ${name}`);
  return file;
}

function battleAgainst(target: string) {
  const battle = catalogBattle(find('battlemechs', 'Arctic Wolf J'), 6, target);
  battle.nextWeaponPhase();
  const cannon = battle.attacker.weapons.find((w) =>
    /plasma cannon/i.test(w.name),
  );
  if (!cannon) throw new Error('No Plasma Cannon');
  return { ...battle, cannon };
}

const shotOf = (events: readonly IGameEvent[]) =>
  events.find((e) => e.type === GameEventType.AttackResolved)
    ?.payload as IAttackResolvedPayload;

const groupsOf = (shot: IAttackResolvedPayload) =>
  shot.hitGroups?.map((group) => group.damage);

it.each([
  ['vehicles', 'Demolisher II Heavy Tank'],
  ['aerospace', 'Boeing Jump Bomber'],
])('burns %s (%s) for 3D6 in groups of five', (family, name) => {
  const { fire, cannon } = battleAgainst(find(family, name));

  const shot = shotOf(fire([cannon.id], [...HIT, ...TWELVE]).events);

  expect(shot).toMatchObject({ hit: true, damage: 12 });
  expect(groupsOf(shot)).toEqual([5, 5, 2]);
});

it.each([
  ['battlemechs', 'Atlas AS7-D'],
  ['aerospace', 'Ahab AHB-443'],
])('does not damage %s (%s), which track heat', (family, name) => {
  const { fire, cannon } = battleAgainst(find(family, name));

  expect(shotOf(fire([cannon.id], [...HIT, ...TWELVE]).events)).toMatchObject({
    hit: true,
    damage: 0,
  });
});

it('burns a vehicle in the simulator too', () => {
  const { session, cannon } = battleAgainst(
    find('vehicles', 'Demolisher II Heavy Tank'),
  );
  const { units } = session.getSession().currentState;
  const scenario = buildScenario({
    attackerWeapons: [cannon],
    attackerStateOverride: {
      gunnery: 0,
      ammoState: { ...units.attacker.ammoState },
    },
    targetPosition: { q: 6, r: 0 },
  });
  const targetId = Object.keys(scenario.state.units).find((id) =>
    id.startsWith('opponent'),
  )!;
  const { position, facing, side } = scenario.state.units[targetId];
  const { events } = runPhaseWithResult({
    ...scenario,
    state: {
      ...scenario.state,
      units: {
        ...scenario.state.units,
        [targetId]: {
          ...units.target,
          id: targetId,
          position,
          facing,
          side,
        },
      },
    },
    botPlayer: new ScriptedAttackAI(cannon.id),
    random: new SequenceRandom([...HIT, ...TWELVE]),
  });

  const shot = shotOf(events);
  expect(shot).toMatchObject({ hit: true, damage: 12 });
  expect(groupsOf(shot)).toEqual([5, 5, 2]);
});
