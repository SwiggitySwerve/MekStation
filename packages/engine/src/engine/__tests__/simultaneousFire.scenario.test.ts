/**
 * Weapon fire is simultaneous: every unit declares, then all of it resolves
 * (TWPhaseEndManager.java:193-199, MegaMek 48fcb2f64a1b).
 */
import type { IAIUnitState } from '@/simulation/ai/types';
import type { IGameEvent } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { InvariantRunner } from '@/simulation/invariants/InvariantRunner';
import { runAttackPhase } from '@/simulation/runner/phases/weaponAttack';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import { resolveDeclaredWeaponShot } from '@/simulation/runner/phases/weaponAttackShots';
import { declareWeaponAttacksForUnit } from '@/simulation/runner/phases/weaponAttackUnit';
import { GameEventType } from '@/types/gameplay';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** Every die shows six: each shot hits the head. */
class Sixes extends SeededRandom {
  override next(): number {
    return 0.99;
  }
}

it('two Atlases that shoot each other in the head both go down', () => {
  const { session, attacker, target } = catalogBattle(ATLAS, 3, ATLAS);
  const live = session.getSession();
  const autocannon = attacker.weapons.find(({ id }) => id.includes('ac-20'));
  if (!autocannon) throw new Error('No AC/20');
  const gunner = new BotPlayer(new SeededRandom(1));
  gunner.playAttackPhase = ({ unitId }: IAIUnitState) => ({
    type: GameEventType.AttackDeclared,
    payload: {
      attackerId: unitId,
      targetId: unitId === 'target' ? 'attacker' : 'target',
      weapons: [autocannon.id],
    },
  });
  const events: IGameEvent[] = [];
  const { units } = runAttackPhase({
    state: live.currentState,
    botPlayer: gunner,
    grid: createRecoveredGridFromSession(live),
    invariantRunner: new InvariantRunner(),
    violations: [],
    events,
    gameId: live.id,
    random: new Sixes(1),
    weaponsByUnit: new Map([
      ['attacker', attacker.weapons],
      ['target', target.weapons],
    ]),
  });

  expect(units.target.destroyed).toBe(true);
  expect(units.attacker.destroyed).toBe(true);
  expect(
    events
      .map(({ type }) => type)
      .filter((type) =>
        [GameEventType.AttackDeclared, GameEventType.AttackResolved].includes(
          type,
        ),
      ),
  ).toEqual([
    GameEventType.AttackDeclared,
    GameEventType.AttackDeclared,
    GameEventType.AttackResolved,
    GameEventType.AttackResolved,
  ]);
});

it('an indirect shot misses when its spotter goes down first', () => {
  const battle = catalogBattle(
    'battlemechs/4-clan-invasion/standard/Bombard BMB-013',
    8,
    undefined,
    [],
    {
      friend: ATLAS,
      woods: [
        { q: -2, r: 1 },
        { q: -2, r: 2 },
      ],
    },
  );
  battle.nextWeaponPhase();
  const live = battle.session.getSession();
  const { units } = live.currentState;
  const launcher = battle.attacker.weapons.find(({ name }) =>
    name.startsWith('Thunderbolt'),
  );
  if (!launcher) throw new Error('No Thunderbolt');
  const gunner = new BotPlayer(new SeededRandom(1));
  gunner.playAttackPhase = () => ({
    type: GameEventType.AttackDeclared,
    payload: {
      attackerId: 'attacker',
      targetId: 'target',
      weapons: [launcher.id],
      weaponModes: { [launcher.id]: 'Indirect' },
    },
  });
  const events: IGameEvent[] = [];
  const { state, shots } = declareWeaponAttacksForUnit({
    currentState: live.currentState,
    unitId: 'attacker',
    botPlayer: gunner,
    allAIUnits: Object.values(units).map((unit) =>
      toAIUnitState(unit, battle.attacker.weapons, 4),
    ),
    events,
    gameId: live.id,
    d6Roller: () => 6,
    grid: createRecoveredGridFromSession(live),
    weaponsByUnit: new Map([['attacker', battle.attacker.weapons]]),
    getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
  });
  expect(shots).toHaveLength(1);
  const spotterId = shots[0].indirectFireResolution?.spotterId ?? '';
  expect(units[spotterId]).toBeDefined();

  resolveDeclaredWeaponShot(
    {
      ...state,
      units: {
        ...state.units,
        [spotterId]: { ...state.units[spotterId], destroyed: true },
      },
    },
    shots[0],
  );
  expect(events.map(({ type }) => type)).toContain(
    GameEventType.IndirectFireSpotterLost,
  );
  expect(
    events.filter(({ type }) => type === GameEventType.AttackResolved),
  ).toEqual([
    expect.objectContaining({
      payload: expect.objectContaining({ hit: false }),
    }),
  ]);
});
